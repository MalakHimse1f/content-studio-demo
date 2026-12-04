import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';

/** Tab goes round the buttons of a dialog, never out of it. */
export function holdFocus(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return;
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('button, a[href], input, textarea, select')]
    .filter((el) => !el.matches(':disabled') && el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible');
  if (!stops.length) return;
  e.preventDefault();
  const next = stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1);
  stops.at(next % stops.length)?.focus();
}

/**
 * Keeps the keyboard's place in a list: when the button that had it goes, with its row or without,
 * the row now standing there gets it.
 */
export function useKeptPlace<T extends HTMLElement>(rows: string) {
  const ref = useRef<T>(null);
  const last = useRef<{ el: Element; index: number } | null>(null);
  const onFocusCapture = (e: FocusEvent) => {
    const row = (e.target as Element).closest(rows);
    if (row && ref.current?.contains(row)) last.current = { el: e.target, index: [...ref.current.querySelectorAll(rows)].indexOf(row) };
  };
  useLayoutEffect(() => {
    const was = last.current;
    if (!was || was.el.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
    last.current = null;
    const list = ref.current?.querySelectorAll(rows);
    const next = list?.length ? list[Math.min(was.index, list.length - 1)] : undefined;
    (next?.querySelector<HTMLElement>('button:not(:disabled)') ?? ref.current)?.focus({ preventScroll: true });
  });
  return { ref, onFocusCapture };
}

