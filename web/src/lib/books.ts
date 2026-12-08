// The playbooks in force for a brand, as the app has them.
import { useMemo } from 'react';

import { playbooksFor, type Playbook } from '@studio/shared/playbooks';
import { useDocs } from './store.ts';

export function useBooks(workspaceId: string | null): Playbook[] {
  const docs = useDocs('playbook', workspaceId);
  return useMemo(() => playbooksFor(docs, workspaceId), [docs, workspaceId]);
}

/** The words of one playbook as this brand has it. */
export const useBook = (workspaceId: string | null, key: string): string | undefined => useBooks(workspaceId).find((b) => b.key === key)?.body;
