import { useMemo } from 'react';

import { useDocs } from './store.ts';

/** Things where an agent cannot go on without the person: a permission question or a spend to approve. */
export function useWaiting() {
  const threads = useDocs('thread');
  const estimates = useDocs('estimate');
  return useMemo(() => {
    const open = estimates.filter((e) => e.data.status === 'waiting');
    const spend = new Set(open.map((e) => e.data.threadId));
    return [
      ...threads.filter((t) => t.data.status === 'waiting' || spend.has(t.id)).map((t) => ({ key: t.id, place: t.data.place, workspaceId: t.workspaceId })),
      // An agent connected from outside asks from nowhere in the studio, so it waits on the Backlog.
      ...open.filter((e) => !e.data.threadId).map((e) => ({ key: e.id, place: 'backlog', workspaceId: e.workspaceId })),
    ];
  }, [threads, estimates]);
}
