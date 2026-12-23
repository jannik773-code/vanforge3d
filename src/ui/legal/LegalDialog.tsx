import { Fragment, useEffect, useState } from "react";
import { getLang, tr } from "../../core/i18n";
import { LEGAL_REVISION, LEGAL_TABS, OPERATOR, operatorMissing, type LegalTab } from "../../core/legal";
import { useStore } from "../../state/store";
import { Modal } from "../Dialogs";
import { DE } from "./texts.de";
import { EN } from "./texts.en";
import type { LegalBlock, LegalContext, LegalTexts } from "./types";

const LINK = /(https:\/\/[^\s)]+|[\w.+-]+@[\w-]+\.[\w.-]+\w)/g;

/** Text with URLs and e-mail addresses as links (external links open in a new window). */
function Linked({ text }: { text: string }) {
  const parts = text.split(LINK);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <a key={i} href={p.startsWith("https://") ? p : `mailto:${p}`} target="_blank" rel="noreferrer noopener">
            {p}
          </a>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

function Address({ c }: { c: LegalContext }) {
  const lines = [c.op.name, c.op.street, c.op.city, c.op.country].map((l) => (l.trim() ? l : c.missing));
  return (
    <p className="legal-address">
      {lines.map((l, i) => (
        <Fragment key={i}>
          {l}
          {i < lines.length - 1 && <br />}
        </Fragment>
      ))}
    </p>
  );
}

function Block({ b, c }: { b: LegalBlock; c: LegalContext }) {
  if (typeof b === "string") return <p><Linked text={b} /></p>;
  if (Array.isArray(b))
    return (
      <ul>
        {b.map((li, i) => (
          <li key={i}><Linked text={li} /></li>
        ))}
      </ul>
    );
  return <Address c={c} />;
}

type Notices = { npm: string; rust: string };

/** Third-party license texts, loaded on demand (the desktop build includes ~1.5 MB of Rust crate licenses). */
function NoticesView() {
  const [notices, setNotices] = useState<Notices | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    import("virtual:third-party-notices")
      .then((m) => alive && setNotices(m.default))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);
  if (failed) return <p className="hint">{tr("Die Lizenztexte konnten nicht geladen werden.")}</p>;
  if (!notices) return <p className="hint">{tr("Lizenztexte werden geladen …")}</p>;
  return (
    <>
      <pre className="legal-notices" data-testid="legal-notices-npm">{notices.npm}</pre>
      {notices.rust && <pre className="legal-notices" data-testid="legal-notices-rust">{notices.rust}</pre>}
    </>
  );
}

/** "Rechtliches": legal notice, privacy policy, terms and third-party licenses in one dialog with tabs. */
export function LegalDialog() {
  const setUi = useStore((s) => s.setUi);
  const tab = useStore((s) => s.ui.legalTab);
  const texts: LegalTexts = getLang() === "en" ? EN : DE;
  const missing = operatorMissing();
  const ctx: LegalContext = {
    op: OPERATOR,
    revision: new Date(LEGAL_REVISION).toLocaleDateString(getLang() === "en" ? "en-GB" : "de-DE", { day: "numeric", month: "long", year: "numeric" }),
    year: Number(LEGAL_REVISION.slice(0, 4)),
    missing: tr("[noch nicht eingetragen]"),
  };
  const doc = texts.docs[tab](ctx);
  const close = () => {
    setUi({ dialog: null });
    if (globalThis.location?.hash && LEGAL_TABS.some((t) => globalThis.location.hash.toLowerCase().includes(t))) {
      history.replaceState(null, "", location.pathname + location.search);
    }
  };
  return (
    <Modal title={tr("Rechtliches")} onClose={close}>
      <div className="tabs legal-tabs" role="tablist">
        {LEGAL_TABS.map((k: LegalTab) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setUi({ legalTab: k })} role="tab" aria-selected={tab === k} data-testid={`legal-tab-${k}`}>
            {texts.tabLabels[k]}
          </button>
        ))}
      </div>
      <div className="legal" data-testid="legal-body">
        {missing.length > 0 && tab !== "lizenzen" && (
          <p className="legal-missing" role="note">
            {tr("Die Betreiberangaben sind in dieser Version noch nicht eingetragen (src/core/legal.ts).")}
          </p>
        )}
        <h4 className="legal-title">{doc.title}</h4>
        {doc.intro && <p className="hint">{doc.intro}</p>}
        {doc.sections.map((s, i) => (
          <section key={i}>
            <h5>{s.h}</h5>
            {s.blocks.map((b, j) => (
              <Block key={j} b={b} c={ctx} />
            ))}
          </section>
        ))}
        {tab === "lizenzen" && <NoticesView />}
      </div>
    </Modal>
  );
}
