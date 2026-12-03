import { useMemo } from 'react';

import { useDocs } from './store.ts';

/** Things waiting on the person: a permission question, a spend to approve, or something to OK. */
export function useWaiting() {
  const threads = useDocs('thread');
  const estimates = useDocs('estimate');
  const notes = useDocs('note');
  const suggestions = useDocs('suggestion');
  const proposals = useDocs('proposal');
  const strategies = useDocs('strategy');
  const checkins = useDocs('checkin');
  const slots = useDocs('slot');
  return useMemo(() => {
    const open = estimates.filter((e) => e.data.status === 'waiting');
    const offered = suggestions.filter((s) => s.data.status === 'open');
    const spend = new Set([...open.map((e) => e.data.threadId), ...offered.map((o) => o.data.threadId)]);
    return [
      ...threads.filter((t) => t.data.status === 'waiting' || spend.has(t.id)).map((t) => ({ key: t.id, place: t.data.place, workspaceId: t.workspaceId })),
      // An agent connected from outside asks from nowhere in the studio, so it waits on the Backlog.
      ...open.filter((e) => !e.data.threadId).map((e) => ({ key: e.id, place: 'backlog', workspaceId: e.workspaceId })),
      // Without a client it applies to all of them, and shows on whichever Brand page is open.
      ...offered.filter((o) => !o.data.threadId).map((o) => ({ key: o.id, place: 'brand', workspaceId: o.workspaceId })),
      // A note to keep or discard is answered on its own page.
      ...notes.filter((n) => n.data.proposed).map((n) => ({ key: n.id, place: `knowledge:${n.id}`, workspaceId: n.workspaceId })),
      // A drafted strategy to lock, or a change to answer.
      ...strategies.filter((d) => !d.data.locked).map((d) => ({ key: d.id, place: 'brand:strategy', workspaceId: d.workspaceId })),
      // A time to approve, numbers read from a screenshot to check, or a check-in that has come due.
      ...slots.filter((s) => s.data.status === 'proposed').map((s) => ({ key: s.id, place: `schedule:${s.id}`, workspaceId: s.workspaceId })),
      ...checkins.filter((c) => c.data.status === 'review' || (c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= Date.now())).map((c) => ({ key: c.id, place: `schedule:${c.data.slotId}`, workspaceId: c.workspaceId })),
      ...proposals.filter((p) => p.data.status === 'open').map((p) => ({ key: p.id, place: p.data.origin === 'research' ? 'brand:strategy' : 'brand:proposal', workspaceId: p.workspaceId })),
    ];
  }, [threads, estimates, notes, suggestions, proposals, strategies, slots, checkins]);
}
