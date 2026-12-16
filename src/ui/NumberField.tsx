import { useEffect, useState } from "react";
import { getLang, numberLocale, tr } from "../core/i18n";

/** Parst deutsche und englische Dezimalschreibweise ("12,5" / "12.5"). Tausenderpunkte werden nur bei eindeutigem Format entfernt. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/\s|mm|°/g, "");
  if (t === "") return null;
  let norm = t;
  if (getLang() === "de" && /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) norm = t.replace(/\./g, "").replace(",", ".");
  else norm = t.replace(",", ".");
  const v = Number(norm);
  return Number.isFinite(v) ? v : null;
}

export function fmtNum(v: number, digits = 2): string {
  return v.toLocaleString(numberLocale(), { maximumFractionDigits: digits, useGrouping: false });
}

interface Props {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  title?: string;
  testId?: string;
}

/** Numerisches Eingabefeld: übernimmt bei Enter/Verlassen, Pfeiltasten ändern um step (Umschalt: ×10). */
export function NumberField({ label, value, onCommit, unit = "mm", min, max, step = 1, disabled, title, testId }: Props) {
  const [text, setText] = useState(fmtNum(value));
  const [error, setError] = useState(false);
  useEffect(() => {
    setText(fmtNum(value));
    setError(false);
  }, [value]);
  const commit = (raw: string) => {
    const v = parseNumber(raw);
    if (v === null || (min !== undefined && v < min) || (max !== undefined && v > max)) {
      setError(true);
      return;
    }
    setError(false);
    if (v !== value) onCommit(v);
  };
  return (
    <label className={`field ${error ? "invalid" : ""}`} title={title ?? (min !== undefined || max !== undefined ? tr("Bereich {0} … {1} {2}", min ?? "−∞", max ?? "∞", unit) : undefined)}>
      <span className="field-label">{label}</span>
      <span className="field-input">
        <input
          data-testid={testId}
          value={text}
          disabled={disabled}
          inputMode="decimal"
          onChange={(e) => setText(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
            if (e.key === "Escape") setText(fmtNum(value));
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const cur = parseNumber(text) ?? value;
              const d = (e.shiftKey ? step * 10 : step) * (e.key === "ArrowUp" ? 1 : -1);
              let nv = Math.round((cur + d) * 1e6) / 1e6;
              if (min !== undefined) nv = Math.max(min, nv);
              if (max !== undefined) nv = Math.min(max, nv);
              setText(fmtNum(nv));
              onCommit(nv);
            }
          }}
        />
        <span className="unit">{unit}</span>
      </span>
    </label>
  );
}
