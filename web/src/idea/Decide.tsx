// Yes or no to an idea. A no can carry a reason, which every agent reads before it pitches again.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Reason } from './Reason.tsx';

export type Decision = 'keep' | 'reject' | 'reopen';

/** Saying yes or no to an idea, with an undo for a turn-down, from anywhere it is shown. */
export function decideIdea(idea: Doc<'concept'>, decision: Decision, reason?: string): Promise<unknown> {
  return op<{ waits?: 'study' | 'format' | null }>('concept_decide', { id: idea.id, decision, reason }, idea.workspaceId).then((r) => {
    const undo = { label: 'Undo', run: () => void op('concept_decide', { id: idea.id, decision: 'reopen' }, idea.workspaceId).catch(failed) };
    if (decision === 'keep') toast(r?.waits === 'study' ? 'Kept. It waits until its format is studied: no piece is made before that.' : r?.waits === 'format' ? 'Kept. It has no format yet, so no piece is made until one is settled.' : 'Kept. It’s in Making.', undo);
    if (decision === 'reject') toast('Turned down', undo);
  });
}

export function Decide({ idea }: { idea: Doc<'concept'> }) {
  const [saying, setSaying] = useState(false);
  const [sending, setSending] = useState(false);
  const piece = useDocs('project', idea.workspaceId).find((p) => p.data.conceptId === idea.id);
  const decide = (decision: Decision, why?: string) => {
    setSending(true);
    decideIdea(idea, decision, why).then(() => setSaying(false)).catch(failed).finally(() => setSending(false));
  };
  const { status, rejectReason } = idea.data;

  if (status !== 'new') {
    return (
      <div className="decided">
        <span>{status === 'accepted' ? 'Kept' : rejectReason ? `Turned down: ${rejectReason}` : 'Turned down'}</span>
        <button type="button" className="btn sm" disabled={sending} onClick={() => decide('reopen')}>{status === 'accepted' ? 'Undo' : 'Bring back'}</button>
        {status === 'accepted' && piece && <button type="button" className="btn sm pri" onClick={() => go('project', piece.id)}>Open in the studio</button>}
        {status === 'accepted' && !piece && <span className="limit">{idea.data.studyId ? 'Waiting on its format being studied.' : 'Waiting on a format.'}</span>}
      </div>
    );
  }
  if (saying) return <Reason sending={sending} onCancel={() => setSaying(false)} onSave={(why) => decide('reject', why)} />;
  return (
    <div className="decide">
      <button type="button" className="btn sm" disabled={sending} onClick={() => setSaying(true)}>Not for us</button>
      <button type="button" className="btn sm pri" disabled={sending} onClick={() => decide('keep')}>Keep</button>
    </div>
  );
}
