import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface TooltipProps {
  /** The tooltip text. */
  content: string;
  /** Class names for the trigger element, which wraps `children`. */
  className?: string;
  /** True when the trigger is one tab stop that opens the tooltip on focus. Leave false inside tables, where the same text is reachable another way. */
  focusable?: boolean;
  children: ReactNode;
}

const SHOW_DELAY_MS = 300;
const HIDE_DELAY_MS = 150;
const GAP = 4;
const MARGIN = 8;

/**
 * A hover tooltip that meets WCAG 1.4.13: hoverable (the pointer can move onto it), persistent
 * (it stays until the pointer leaves both parts, focus leaves, or Escape) and dismissible (Escape
 * closes it without moving focus). While open the trigger carries `aria-describedby`.
 */
export function Tooltip({ content, className, focusable = false, children }: TooltipProps) {
  const id = useId();
  // The tooltip is open for one text; a changed text (the chip re-rendered for another level) leaves it closed.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === content;
  const setOpen = useCallback((next: boolean) => setOpenFor(next ? content : null), [content]);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const clear = () => window.clearTimeout(timer.current);
  const show = (delay: number) => {
    clear();
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = (delay: number) => {
    clear();
    timer.current = window.setTimeout(() => setOpen(false), delay);
  };
  useEffect(() => clear, []);

  // Close on Escape (capture phase, so a dialog or menu behind it does not also close),
  // on scroll, and when the content changes under a stale tooltip.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, setOpen]);

  // Place below the trigger, flip above when there is no room, and keep inside the viewport.
  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!trigger || !tip) return;
    const t = trigger.getBoundingClientRect();
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const below = t.bottom + GAP;
    const top = below + h + MARGIN > window.innerHeight && t.top - GAP - h >= MARGIN ? t.top - GAP - h : below;
    const left = Math.max(MARGIN, Math.min(t.left, window.innerWidth - w - MARGIN));
    setPos({ top, left });
  }, []);
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  return (
    <span
      ref={triggerRef}
      className={className}
      aria-describedby={open ? id : undefined}
      // A focusable trigger is a deliberate single tab stop: it opens the tooltip for keyboard users.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={focusable ? 0 : undefined}
      onMouseEnter={() => show(SHOW_DELAY_MS)}
      onMouseLeave={() => hide(HIDE_DELAY_MS)}
      onFocus={focusable ? () => { clear(); setOpen(true); } : undefined}
      onBlur={focusable ? () => { clear(); setOpen(false); } : undefined}
    >
      {children}
      {open &&
        createPortal(
          <span
            ref={tipRef}
            id={id}
            role="tooltip"
            className="tooltip"
            style={{ top: pos?.top ?? 0, left: pos?.left ?? 0 }}
            onMouseEnter={clear}
            onMouseLeave={() => hide(HIDE_DELAY_MS)}
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
}
