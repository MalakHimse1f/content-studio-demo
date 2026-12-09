// How any screen puts something the agent says or asks into the Agent popover, instead of on its own page: questions
// with choices, an approval, a price, the result of Act, an error and what to do about it. The screen keeps the logic
// and renders the card; the card is drawn inside the popover, under the conversation about that screen.
//
//   <InChat id={`idea-questions:${idea.id}`} waiting={open ? 'Questions about this idea' : undefined} title="The agent asks">
//     <Questions ... />
//   </InChat>
//
// `waiting` puts the needs-you sign on the Agent button. `open` opens the popover once when the card first arrives
// (once per id, so closing it is respected). See docs/superpowers/specs/2026-12-08-ux-rules.md.
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import type { Asked } from './needsYou.ts';

const SLOT = 'chat-extra';
let held: ReadonlyArray<Asked> = [];
const entries = new Map<string, Asked>();
const listeners = new Set<() => void>();
const publish = () => {
  held = [...entries.values()];
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** What screens have put in the popover that waits on the person. */
export const useHeldInChat = () => useSyncExternalStore(subscribe, () => held);

/** Opened once per card id for this page load, so the popover never keeps springing open on the person. */
const opened = new Set<string>();
const OPEN_CHAT = 'studio:open-chat';
/**
 * A card can arrive in the same render as the popover itself (a fresh page load), and a page's effects run before the
 * popover's, so the event would go out before anyone listens. The ask is kept until the popover takes it.
 */
let pendingOpen = false;
/** Whether a card asked for the popover to open before it was listening. Taking it clears it. */
export const takeOpenAsk = (): boolean => {
  const was = pendingOpen;
  pendingOpen = false;
  return was;
};

type Props = {
  id: string;
  /** Says what waits on the person, when something does. Puts the needs-you sign on the Agent button. */
  waiting?: string;
  /** Opens the popover the first time this card arrives. Use for questions and approvals, not for results. */
  open?: boolean;
  /** A short line over the card: "The agent asks", "Result of Act", "That did not finish". */
  title?: string;
  children: ReactNode;
};

/** Which instance draws a card, by id: the same card asked for twice on one screen (the pane and a preview) shows once. */
const owners = new Map<string, symbol>();

export function InChat({ id, waiting, open, title, children }: Props) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [me] = useState(() => Symbol(id));
  // The popover is always mounted, so its slot is there from the first frame.
  useLayoutEffect(() => {
    if (!owners.has(id)) owners.set(id, me);
    setSlot(document.getElementById(SLOT));
    return () => { if (owners.get(id) === me) owners.delete(id); };
  }, [id, me]);
  useEffect(() => {
    if (!waiting) return;
    entries.set(id, { key: id, what: waiting });
    publish();
    return () => { entries.delete(id); publish(); };
  }, [id, waiting]);
  useEffect(() => {
    if (!open || opened.has(id)) return;
    opened.add(id);
    pendingOpen = true;
    dispatchEvent(new Event(OPEN_CHAT));
  }, [id, open]);
  if (!slot || owners.get(id) !== me) return null;
  return createPortal(
    <section className={`in-chat${waiting ? ' you' : ''}`} data-in-chat={id} data-you={waiting ? true : undefined}>
      {title && <h4 className="in-chat-h">{title}</h4>}
      {children}
    </section>,
    slot,
  );
}
