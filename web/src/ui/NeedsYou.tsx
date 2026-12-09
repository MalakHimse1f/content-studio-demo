// "Needs you": something only the person can do, such as picking an asset for a slot, approving a price or answering
// a question. It is yellow (the --you tokens), and it always carries the hand and words too, so it never depends on
// colour alone. Use it for nothing else: a failure is --warn, something running is a status line.
import type { ReactNode } from 'react';

import { IC, Icon } from './icons.tsx';

/** A yellow pill that says what the person has to do: "Pick a voice", "Approve the price". */
export function NeedsYou({ children = 'Needs you', title, compact }: { children?: ReactNode; title?: string; compact?: boolean }) {
  return (
    <span className={`you-tag${compact ? ' sm' : ''}`} title={title}>
      <Icon svg={IC.you} /><span className={compact ? 'you-sr' : undefined}>{children}</span>
    </span>
  );
}

/**
 * Props that mark a whole box (a card, a slot on the canvas, a row) as needing the person: the yellow edge and fill,
 * plus words for a screen reader. Put a <NeedsYou> inside it as the visible label.
 */
export function needsYou(on: boolean, what = 'Needs you'): { 'data-you'?: true; 'aria-description'?: string } {
  return on ? { 'data-you': true, 'aria-description': what } : {};
}
