// The app's own copy of the records, read the way the knowledge registry reads the store.
import { useMemo } from 'react';

import type { Doc, Kind } from '@studio/shared/domain';
import type { Reads } from '@studio/shared/knowledge';
import { useStudio } from '../lib/store.ts';

export function useReads(): Reads {
  const docs = useStudio((s) => s.docs);
  return useMemo(() => {
    const byKind = new Map<string, Doc[]>();
    for (const doc of docs.values()) {
      const list = byKind.get(doc.kind);
      if (list) list.push(doc); else byKind.set(doc.kind, [doc]);
    }
    return { list: <K extends Kind>(kind: K, workspaceId: string) => ((byKind.get(kind) ?? []) as Doc<K>[]).filter((d) => d.id === workspaceId || d.workspaceId === workspaceId || d.workspaceId === null) };
  }, [docs]);
}
