// Why an idea isn't for us: one tap on a common reason, or a few words. Every agent reads it before pitching again.
import { useState, type FormEvent } from 'react';

import { REASONS } from './reasons.ts';

/**
 * `pick` saves on the tap of a reason (used once the idea is already turned down);
 * otherwise a tap fills the reason in and the button turns it down.
 */
export function Reason({ onSave, onCancel, saveLabel = 'Turn down', cancelLabel = 'Cancel', pick = false, sending = false }: {
  onSave: (reason: string) => void; onCancel: () => void; saveLabel?: string; cancelLabel?: string; pick?: boolean; sending?: boolean;
}) {
  const [reason, setReason] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pick && !reason.trim()) return;
    onSave(reason.trim());
  };
  return (
    <form className="reason" onSubmit={submit}>
      <div className="reason-c" role="group" aria-label="Common reasons">
        {REASONS.map((r) => (
          <button type="button" key={r} className={`rchip${reason === r ? ' on' : ''}`} aria-pressed={reason === r} disabled={sending} onClick={() => (pick ? onSave(r) : setReason(reason === r ? '' : r))}>{r}</button>
        ))}
      </div>
      <input className="nin" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={600} placeholder={pick ? 'Or in your own words' : 'Or in your own words (optional)'} aria-label="Why it isn’t for us" />
      <p className="reason-n">Agents read this before they pitch again.</p>
      <div className="reason-a">
        <button type="button" className="btn sm" onClick={onCancel}>{cancelLabel}</button>
        <button className="btn sm pri" disabled={sending || (pick && !reason.trim())}>{saveLabel}</button>
      </div>
    </form>
  );
}
