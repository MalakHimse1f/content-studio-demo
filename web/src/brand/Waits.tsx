// What waits on the person in the Agent popover, as seen from a page: the changes an agent asks to make, put in the
// popover with InChat, and the yellow sign on the page that says they wait there. The page never holds the asks
// themselves. See docs/superpowers/specs/2026-12-08-ux-rules.md, rules 4 and 5.
import type { ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { openChat } from '../agent/Chat.tsx';
import { InChat } from '../agent/InChat.tsx';
import { Suggested } from '../agent/Suggested.tsx';
import { placeOf, useRoute } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';

/** "1 change", "3 changes". */
export const changesWord = (n: number) => `${n} ${n === 1 ? 'change' : 'changes'}`;

/**
 * The changes that are not already in the conversation about this place. Those the popover shows on its own, from
 * that thread; listing them again would ask twice.
 */
export function notInThread(asked: Doc<'suggestion'>[], threads: Array<Pick<Doc<'thread'>, 'id' | 'data'>>, place: string) {
  const here = new Set(threads.filter((t) => t.data.place === place && !t.data.aside).map((t) => t.id));
  return asked.filter((s) => !(s.data.threadId && here.has(s.data.threadId)));
}

/** Changes an agent asks to make, waiting for the person's OK, in the Agent popover. Opens it once. */
export function ChangesInChat({ id, workspaceId, asked, about }: { id: string; workspaceId: string; asked: Doc<'suggestion'>[]; about?: string }) {
  const place = placeOf(useRoute());
  const left = notInThread(asked, useDocs('thread', workspaceId), place);
  if (!left.length) return null;
  return (
    <InChat id={id} waiting={`${changesWord(left.length)} to OK`} open title="Changes an agent asks for">
      {about && <p>{about}</p>}
      <div className="seclist offers">{left.map((s) => <Suggested key={s.id} asked={s} />)}</div>
    </InChat>
  );
}

/** The yellow sign on a page: what waits in the Agent popover, and the way there. */
export function WaitsInChat({ children }: { children: ReactNode }) {
  return (
    <button type="button" className="you-go" data-you onClick={openChat}>
      <Icon svg={IC.you} /><span>{children}</span><span className="you-go-k">In the Agent chat</span>
    </button>
  );
}
