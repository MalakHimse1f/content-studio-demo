// Yes or no to an idea. A no can carry a reason, which every agent reads before it pitches again.
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { REASONS } from './reasons.ts';

export function Decide({ idea }: { idea: Doc<'concept'> }) {
  const [saying, setSaying] = useState(false);
  const [reason, setReason] = useState('');
  const [sending, setSending] = useState(false);
  const piece = useDocs('project', idea.workspaceId).find((p) => p.data.conceptId === idea.id);
  const decide = (decision: 'keep' | 'reject' | 'reopen', why?: string) => {
    setSending(true);
    op('concept_decide', { id: idea.id, decision, reason: why }, idea.workspaceId)
      .then(() => { setSaying(false); setReason(''); })
      .catch(failed)
      .finally(() => setSending(false));
  };
  const { status, rejectReason } = idea.data;

  if (status !== 'new') {
    return (
      <div className="decided">
        {status === 'accepted' && piece && <button type="button" className="btn sm pri" onClick={() => go('project', piece.id)}>Open in studio</button>}
        <span>{status === 'accepted' ? 'Kept' : rejectReason ? `Turned down: ${rejectReason}` : 'Turned down'}</span>
        <button type="button" className="lk" disabled={sending} onClick={() => decide('reopen')}>{status === 'accepted' ? 'Undo' : 'Bring back'}</button>
      </div>
    );
  }
  if (!saying) {
    return (
      <div className="decide">
        <button type="button" className="btn sm pri" disabled={sending} onClick={() => decide('keep')}>Keep</button>
        <button type="button" className="btn sm" disabled={sending} onClick={() => setSaying(true)}>Not for us</button>
      </div>
    );
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    decide('reject', reason);
  };
  return (
    <form className="why-not" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && setSaying(false)}>
      <div className="chips">
        {REASONS.map((r) => (
          <button type="button" key={r} className={`chip${reason.startsWith(r) ? ' on' : ''}`} onClick={() => setReason(r)}>{r}</button>
        ))}
      </div>
      <input className="nin" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={600} placeholder="Why? Agents read this before pitching" aria-label="Why it isn’t for us" autoFocus />
      <div className="decide">
        <button className="btn sm pri" disabled={sending}>{reason.trim() ? 'Turn down' : 'Turn down without a reason'}</button>
        <button type="button" className="lk" onClick={() => setSaying(false)}>Cancel</button>
      </div>
    </form>
  );
}
