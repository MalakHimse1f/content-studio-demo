// One line for ideas about something in particular.
import { useState, type FormEvent } from 'react';

import { useResearch } from '../lib/research.ts';

export function AskIdeas({ workspaceId, onDone }: { workspaceId: string; onDone: () => void }) {
  const research = useResearch(workspaceId);
  const [wanted, setWanted] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (wanted.trim().length < 3) return;
    void research.start(wanted.trim(), 'ask');
    onDone();
  };
  return (
    <form className="reqline" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && onDone()}>
      <input className="nin" value={wanted} onChange={(e) => setWanted(e.target.value)} placeholder="Ideas about what? e.g. gifts for the winter blend" aria-label="Ideas about what" maxLength={600} autoFocus />
      <button className="btn sm pri" disabled={!research.ready || research.busy || wanted.trim().length < 3}>Ask</button>
      <button type="button" className="lk" onClick={onDone}>Cancel</button>
    </form>
  );
}
