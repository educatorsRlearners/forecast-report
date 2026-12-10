import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface TooltipProps {
  /** The tooltip text. */
  content: string;
  /** Class names for the trigger element, which wraps `children`. */
  className?: string;
  /** True when the trigger is one tab stop that opens the tooltip on focus. Leave false inside tables, where the same text is reachable another way. */
  focusable?: boolean;
  /** The widest the tooltip may be, in px; default 320. It is capped to the viewport less its 8 px margins either way. */
  maxWidth?: number;
  /** When set, a spot beside the cell that is too cramped is retried 20 px narrower at a time, down to this width, before the next spot. Unset, the width never shrinks. */
  minWidth?: number;
  /** With `minWidth`: every spot is first tried down to this wider floor only, and the shrink to `minWidth` is a second pass, used only when no spot fits at this width or wider. */
  preferredMinWidth?: number;
  children: ReactNode;
}

const SHOW_DELAY_MS = 300;
const HIDE_DELAY_MS = 150;
const GAP = 4;
const MARGIN = 8;
const MAX_WIDTH = 320;
const SHRINK_STEP = 20;

/**
 * A hover tooltip that meets WCAG 1.4.13: hoverable (the pointer can move onto it), persistent
 * (it stays until the pointer leaves both parts, focus leaves, or Escape) and dismissible (Escape
 * closes it without moving focus). While open the trigger carries `aria-describedby`.
 */
export function Tooltip({ content, className, focusable = false, maxWidth = MAX_WIDTH, minWidth, preferredMinWidth, children }: TooltipProps) {
  const id = useId();
  // The tooltip is open for one text; a changed text (the chip re-rendered for another level) leaves it closed.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === content;
  const setOpen = useCallback((next: boolean) => setOpenFor(next ? content : null), [content]);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const clear = useCallback(() => window.clearTimeout(timer.current), []);
  const show = (delay: number) => {
    clear();
    timer.current = window.setTimeout(() => setOpen(true), delay);
  };
  const hide = useCallback(
    (delay: number) => {
      clear();
      timer.current = window.setTimeout(() => setOpen(false), delay);
    },
    [clear, setOpen],
  );
  useEffect(() => clear, [clear]);

  // Close on Escape (capture phase, so a dialog or menu behind it does not also close),
  // on scroll, and when the content changes under a stale tooltip.
  // Register before paint, so a pointer move cannot slip in before the listeners are attached.
  useLayoutEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    const close = () => setOpen(false);
    // A layout shift can move the trigger from under a still pointer, and then no mouseleave fires. A
    // pointer move that lands outside both the trigger and the tooltip closes it, unless focus holds it open.
    const onMove = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target || triggerRef.current?.contains(target) || tipRef.current?.contains(target)) return;
      if (triggerRef.current === document.activeElement) return;
      hide(HIDE_DELAY_MS);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, setOpen, hide]);

  // Place to the side of the trigger's cell (right, else left) and clear of its row: above the row, or below
  // it when there is no room above, and never over another level chip. Then the pointer moving down a column never lands on the tooltip, a
  // chip in the next row is not covered, and the trigger's own row text stays readable. Only when neither
  // side has room (a narrow screen) does it sit above or below the chip itself. The width is measured once
  // at the left edge and then fixed, so the text cannot re-wrap after the move.
  const place = useCallback(() => {
    const trigger = triggerRef.current;
    const tip = tipRef.current;
    if (!trigger || !tip) return;
    const t = trigger.getBoundingClientRect();
    const cell = trigger.closest("td, th")?.getBoundingClientRect();
    const row = trigger.closest("tr")?.getBoundingClientRect() ?? t;
    const rightEdge = Math.max(t.right, cell?.right ?? t.right);
    const leftEdge = Math.min(t.left, cell?.left ?? t.left);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    tip.style.width = "";
    tip.style.left = "0";
    const cap = Math.min(maxWidth, vw - 2 * MARGIN);
    tip.style.maxWidth = `${cap}px`;
    const w = Math.ceil(tip.getBoundingClientRect().width);
    const h = tip.offsetHeight;
    const clampTop = (y: number) => Math.max(MARGIN, Math.min(y, vh - h - MARGIN));
    const clampLeft = (x: number) => Math.max(MARGIN, Math.min(x, vw - w - MARGIN));
    const apply = (top: number, left: number, width = w) => {
      tip.style.width = `${width}px`;
      tip.style.top = `${top}px`;
      tip.style.left = `${left}px`;
    };
    // Candidates in order of preference. A candidate is rejected when it leaves the viewport or covers any
    // level chip other than the trigger, so the pointer can always reach the chips in the rows around it.
    const aboveChip = t.top - GAP - h;
    const belowChip = t.bottom + GAP;
    const right = rightEdge + GAP;
    const chips = Array.from(document.querySelectorAll(".level-chip"))
      .filter((chip) => chip !== trigger && !trigger.contains(chip))
      .map((chip) => chip.getBoundingClientRect());
    const fits = (top: number, x: number, width: number, height: number) =>
      top >= MARGIN && top + height <= vh - MARGIN && x >= MARGIN && x + width <= vw - MARGIN &&
      !chips.some((c) => x < c.right && c.left < x + width && top < c.bottom && c.top < top + height);
    // Beside the cell, at a given width and height: above the row on the right, below it, then the same on the left.
    // With `minWidth`, each is retried 20 px narrower at a time, down to `minWidth`, before the next is tried; the
    // height is re-measured at each width, since the text wraps to more lines. With `preferredMinWidth` too, a first
    // pass shrinks only down to it, so a wide screen keeps a wide tooltip, and a second pass goes down to `minWidth`.
    const beside: ((width: number, height: number) => [number, number])[] = [
      (_, height) => [row.top - GAP - height, right],
      () => [row.bottom + GAP, right],
      (width, height) => [row.top - GAP - height, leftEdge - GAP - width],
      (width) => [row.bottom + GAP, leftEdge - GAP - width],
    ];
    const widthsDownTo = (minimum: number | undefined) => {
      const widths = [w];
      if (minimum === undefined) return widths;
      const floor = Math.min(minimum, cap);
      for (let width = w - SHRINK_STEP; width > floor; width -= SHRINK_STEP) widths.push(width);
      if (floor < w) widths.push(floor);
      return widths;
    };
    const passes = minWidth !== undefined && preferredMinWidth !== undefined && preferredMinWidth > minWidth
      ? [widthsDownTo(preferredMinWidth), widthsDownTo(minWidth)]
      : [widthsDownTo(minWidth)];
    const heights = new Map([[w, h]]);
    const heightAt = (width: number) => {
      if (!heights.has(width)) {
        tip.style.width = `${width}px`;
        heights.set(width, tip.offsetHeight);
      }
      return heights.get(width) as number;
    };
    for (const widths of passes) {
      for (const at of beside) {
        for (const width of widths) {
          const height = heightAt(width);
          const [top, x] = at(width, height);
          if (fits(top, x, width, height)) return apply(top, x, width);
        }
      }
    }
    for (const top of [aboveChip, belowChip]) if (fits(top, clampLeft(t.left), w, h)) return apply(top, clampLeft(t.left));
    apply(clampTop(belowChip), clampLeft(t.left));
  }, [maxWidth, minWidth, preferredMinWidth]);
  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  return (
    <span
      ref={triggerRef}
      className={className}
      aria-describedby={open ? id : undefined}
      // A focusable trigger is a deliberate single tab stop: it opens the tooltip for keyboard users.
      role={focusable ? "note" : undefined}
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
