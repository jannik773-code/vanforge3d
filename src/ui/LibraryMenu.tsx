import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

const MENU_WIDTH = 320;
const MENU_MAX_HEIGHT = 460;
/** Below this height the menu opens upwards if there is more room */
const MENU_MIN_HEIGHT = 300;
const GAP = 4;
const MARGIN = 8;

/** Places the menu at its trigger, inside the window, on the side with enough room. */
function menuStyle(r: DOMRect): CSSProperties {
  const width = Math.min(Math.max(MENU_WIDTH, r.width), window.innerWidth - 2 * MARGIN);
  const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - width - MARGIN));
  const below = window.innerHeight - r.bottom - GAP - MARGIN;
  const above = r.top - GAP - MARGIN;
  return below >= MENU_MIN_HEIGHT || below >= above
    ? { left, width, top: r.bottom + GAP, maxHeight: Math.min(MENU_MAX_HEIGHT, below) }
    : { left, width, bottom: window.innerHeight - r.top + GAP, maxHeight: Math.min(MENU_MAX_HEIGHT, above) };
}

/**
 * Dropdown of the parts library: a trigger row with title and count, and a floating list.
 * The list is rendered outside the panel, so it neither lengthens nor is clipped by the scrolling panel.
 */
export function LibraryMenu({ id, title, count, variant, children }: { id: string; title: string; count: number; variant: "head" | "field"; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const close = useCallback(() => setOpen(false), []);

  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    setStyle(menuStyle(trigger.current.getBoundingClientRect()));
    menu.current?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target;
      if (t instanceof Node && (menu.current?.contains(t) || trigger.current?.contains(t))) return;
      setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", key, true);
    };
  }, [open, close]);

  const onKeyDown = (e: ReactKeyboardEvent) => {
    // The app's single-key shortcuts must not fire while the list has the focus
    e.stopPropagation();
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button.lib-item") ?? [])];
    if (items.length === 0) return;
    const i = items.findIndex((b) => b === document.activeElement);
    const next = e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : e.key === "ArrowDown" ? (i + 1) % items.length : (i <= 0 ? items.length : i) - 1;
    items[next]!.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        className={`${variant === "head" ? "lib-head" : "lib-field"}${open ? " open" : ""}`}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-testid={`lib-head-${id}`}
      >
        <span className="lib-title">{title}</span>
        <span className="lib-count">{count}</span>
        <ChevronDown className="lib-chev" size={15} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={menu}
            id={menuId}
            className="lib-menu"
            role="group"
            aria-label={title}
            tabIndex={-1}
            style={style}
            onKeyDown={onKeyDown}
            onDragEnd={close}
            onBlur={(e) => {
              const to = e.relatedTarget;
              if (to && !e.currentTarget.contains(to) && to !== trigger.current) close();
            }}
            data-testid={`lib-menu-${id}`}
          >
            {children(close)}
          </div>,
          document.querySelector(".app") ?? document.body,
        )}
    </>
  );
}
