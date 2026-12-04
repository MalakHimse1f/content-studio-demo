import type { KeyboardEvent } from 'react';

/** Tab goes round the buttons of a dialog, never out of it. */
export function holdFocus(e: KeyboardEvent<HTMLElement>) {
  if (e.key !== 'Tab') return;
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input, textarea, select')];
  if (!stops.length) return;
  e.preventDefault();
  const next = stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1);
  stops.at(next % stops.length)?.focus();
}
