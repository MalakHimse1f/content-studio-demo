// The person's answer to a note that is waiting for it.
import { useState } from 'react';

import { noteRev, type Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { settled, type Note } from './about.ts';

export function useDecision(note: Note, workspaceId: string) {
  const old = useStudio((s) => (note.data.replaces ? s.docs.get(note.data.replaces) : undefined)) as Doc<'note'> | undefined;
  const [sending, setSending] = useState(false);
  /** The note it would change has changed or gone, so it can only be discarded. */
  const stale = Boolean(note.data.replaces) && (!old || (note.data.replacesRev > 0 && noteRev(old) !== note.data.replacesRev));
  const decide = (keep: boolean) => {
    setSending(true);
    settled.add(note.id);
    return op('note_decide', { id: note.id, rev: noteRev(note), keep }, workspaceId)
      .then(() => { toast(!keep ? 'Suggestion discarded' : note.data.replaces ? 'Changes kept' : 'Note kept'); return true; })
      .catch((error) => { settled.delete(note.id); failed(error); return false; })
      .finally(() => setSending(false));
  };
  return { old, stale, sending, decide, keepWords: note.data.replaces ? 'Keep changes' : 'Keep note' };
}
