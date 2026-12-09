// What in the Agent popover waits on the person, for the thing on screen. The Agent button shows the needs-you sign
// while this is not empty, so the person can tell from anywhere that the agent is waiting on them and not working.
import type { Doc } from '@studio/shared/domain';

type Threadish = Pick<Doc<'thread'>, 'id'> & { data: Pick<Doc<'thread'>['data'], 'place' | 'status' | 'aside'> };
type Messageish = { data: Pick<Doc<'message'>['data'], 'threadId' | 'role' | 'parts'> };
type Estimateish = Pick<Doc<'estimate'>, 'id' | 'workspaceId'> & { data: Pick<Doc<'estimate'>['data'], 'threadId' | 'status'> };
type Suggestionish = Pick<Doc<'suggestion'>, 'id'> & { data: Pick<Doc<'suggestion'>['data'], 'threadId' | 'status'> };

export type Asked = { key: string; what: string };

/**
 * Everything waiting on the person in the conversation about `place`: a permission the agent asked for, a choice it
 * offered, a price to approve, a change to OK, and whatever a screen put in the popover itself (`extra`). A thread that
 * says it is waiting with nothing more specific counts once.
 */
export function waitingAt(place: string, workspaceId: string, docs: {
  threads: Threadish[]; messages: Messageish[]; estimates: Estimateish[]; suggestions: Suggestionish[]; extra?: readonly Asked[];
}): Asked[] {
  const here = docs.threads.filter((t) => t.data.place === place && !t.data.aside);
  const ids = new Set(here.map((t) => t.id));
  const out: Asked[] = [];
  const has = new Set<string>();
  const add = (threadId: string | null, item: Asked) => {
    out.push(item);
    if (threadId) has.add(threadId);
  };
  for (const m of docs.messages) {
    if (m.data.role !== 'agent' || !ids.has(m.data.threadId)) continue;
    for (const p of m.data.parts) {
      if (p.type === 'ask' && p.state === 'waiting') add(m.data.threadId, { key: p.askId, what: p.title || 'The agent asks before it goes on' });
      if (p.type === 'choice' && !p.picked) add(m.data.threadId, { key: p.askId, what: p.title || 'The agent asks you to choose' });
      if (p.type === 'skill' && p.state === 'waiting') add(m.data.threadId, { key: p.askId, what: 'A skill to add, or not' });
      if (p.type === 'skillWhich' && !p.answered) add(m.data.threadId, { key: p.askId, what: p.title || 'Which workflows you meant' });
      if (p.type === 'skillGive' && p.state === 'waiting') add(m.data.threadId, { key: p.askId, what: 'A skill to give yourself' });
    }
  }
  for (const e of docs.estimates) {
    if (e.data.status !== 'waiting') continue;
    // A price an agent outside the app asked for has no conversation of its own, so it waits on the Backlog.
    const ours = e.data.threadId ? ids.has(e.data.threadId) : place === 'backlog' && e.workspaceId === workspaceId;
    if (ours) add(e.data.threadId, { key: e.id, what: 'A price to approve' });
  }
  for (const s of docs.suggestions) {
    if (s.data.status === 'open' && s.data.threadId && ids.has(s.data.threadId)) add(s.data.threadId, { key: s.id, what: 'A change to OK' });
  }
  for (const t of here) {
    if (t.data.status === 'waiting' && !has.has(t.id)) out.push({ key: t.id, what: 'The agent asks before it goes on' });
  }
  return [...out, ...(docs.extra ?? [])];
}
