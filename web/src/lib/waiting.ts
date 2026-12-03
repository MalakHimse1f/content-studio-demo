import { useMemo } from 'react';

import { useDocs } from './store.ts';

/** Conversations where an agent cannot go on without the person: a permission question or a spend to approve. */
export function useWaiting() {
  const threads = useDocs('thread');
  const estimates = useDocs('estimate');
  return useMemo(() => {
    const spend = new Set(estimates.filter((e) => e.data.status === 'waiting' && e.data.threadId).map((e) => e.data.threadId));
    return threads.filter((t) => t.data.status === 'waiting' || spend.has(t.id)).map((t) => ({ threadId: t.id, place: t.data.place, workspaceId: t.workspaceId }));
  }, [threads, estimates]);
}
