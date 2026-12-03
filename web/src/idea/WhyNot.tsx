// Asked just after turning one down. One tap answers; skipping it is fine.
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';
import { REASONS } from './reasons.ts';

export function WhyNot({ idea, onDone }: { idea: Doc<'concept'>; onDone: () => void }) {
  const [other, setOther] = useState('');
  const [sending, setSending] = useState(false);
  const say = (reason: string) => {
    setSending(true);
    op('concept_decide', { id: idea.id, decision: 'reject', reason }, idea.workspaceId).then(onDone).catch(failed).finally(() => setSending(false));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (other.trim()) say(other.trim());
  };
  return (
    <section className="whyask" aria-label="Why not">
      <h4>Why not this one?<button type="button" className="lk" onClick={onDone}>Skip</button></h4>
      <p className="whose">{idea.data.title}</p>
      <div className="chips">{REASONS.map((r) => <button type="button" key={r} className="chip" disabled={sending} onClick={() => say(r)}>{r}</button>)}</div>
      <form onSubmit={submit}>
        <input className="nin" value={other} onChange={(e) => setOther(e.target.value)} maxLength={600} placeholder="Or in your own words" aria-label="Why it isn’t for us" />
        <button className="btn sm" disabled={sending || !other.trim()}>Save</button>
      </form>
      <p>Every agent reads this before it pitches again.</p>
    </section>
  );
}
