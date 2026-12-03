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
  return useMemo(() => {
    const open = estimates.filter((e) => e.data.status === 'waiting');
    const offered = [...notes.filter((n) => n.data.proposed), ...suggestions.filter((s) => s.data.status === 'open')];
    const spend = new Set([...open.map((e) => e.data.threadId), ...offered.map((o) => o.data.threadId)]);
    return [
      ...threads.filter((t) => t.data.status === 'waiting' || spend.has(t.id)).map((t) => ({ key: t.id, place: t.data.place, workspaceId: t.workspaceId })),
      // An agent connected from outside asks from nowhere in the studio, so it waits on the Backlog.
      ...open.filter((e) => !e.data.threadId).map((e) => ({ key: e.id, place: 'backlog', workspaceId: e.workspaceId })),
      // Without a client it applies to all of them, and shows on whichever Brand page is open.
      ...offered.filter((o) => !o.data.threadId).map((o) => ({ key: o.id, place: 'brand', workspaceId: o.workspaceId })),
      // A drafted strategy to lock, or a change to answer.
      ...strategies.filter((d) => !d.data.locked).map((d) => ({ key: d.id, place: 'brand:strategy', workspaceId: d.workspaceId })),
      ...proposals.filter((p) => p.data.status === 'open').map((p) => ({ key: p.id, place: p.data.origin === 'research' ? 'brand:strategy' : 'brand:proposal', workspaceId: p.workspaceId })),
    ];
  }, [threads, estimates, notes, suggestions, proposals, strategies]);
}
