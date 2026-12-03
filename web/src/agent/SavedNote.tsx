// A quiet receipt when an agent remembers something, with the ways to take it back or widen it.
import { useState } from 'react';

import { noteRev, type Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';

/** Something an agent read on the web and wants every agent to follow. Nothing happens until the person says. */
export function Offered({ note, workspace }: { note: Doc<'note'>; workspace: Doc<'workspace'> }) {
  const old = useStudio((s) => (note.data.replaces ? s.docs.get(note.data.replaces) : undefined)) as Doc<'note'> | undefined;
  const [sending, setSending] = useState(false);
  const decide = (keep: boolean) => {
    setSending(true);
    op('note_decide', { id: note.id, rev: noteRev(note), keep }, workspace.id).catch(failed).finally(() => setSending(false));
  };
  return (
    <div className="saved offered">
      <b>Remember this {note.data.scope === 'everyone' ? 'for everyone' : `for ${workspace.data.name}`}?</b>
      <p>{note.data.text}</p>
      {old && <span>Instead of: {old.data.text}</span>}
      <span>Suggested after reading the web, so check it.</span>
      <div className="acts">
        <button type="button" className="lk" onClick={() => go('knowledge', note.id)}>View note</button>
        <button type="button" className="btn sm" disabled={sending} onClick={() => decide(false)}>Discard</button>
        <button type="button" className="btn sm pri" disabled={sending} onClick={() => decide(true)}>Keep</button>
      </div>
    </div>
  );
}

export function SavedNote({ note, workspace }: { note: Doc<'note'>; workspace: Doc<'workspace'> }) {
  return note.data.proposed ? <Offered note={note} workspace={workspace} /> : <Receipt note={note} workspace={workspace} />;
}

function Receipt({ note, workspace }: { note: Doc<'note'>; workspace: Doc<'workspace'> }) {
  const { receipt, text, scope } = note.data;
  const everyone = scope === 'everyone';
  const before = receipt?.before ?? null;
  // Undo takes back only what the agent did here; once anyone has changed the words since, it is not offered.
  const untouched = receipt !== null && text === receipt.text;
  const undone = before !== null && text === before.text && text !== receipt?.text;
  const undo = () => (before ? op('note_save', { id: note.id, text: before.text, topic: before.topic, active: before.active, workspaceId: workspace.id }, workspace.id) : op('note_remove', { id: note.id }, workspace.id)).catch(failed);
  return (
    <div className="saved">
      <b>{undone ? 'Put back in' : before ? 'Updated' : 'Saved to'} {everyone ? 'notes for everyone' : `${workspace.data.name} notes`}</b>
      <p>{text}</p>
      <div className="acts">
        <button className="lk" onClick={() => go('knowledge', note.id)}>View note</button>
        {untouched && <button className="lk" onClick={undo}>Undo</button>}
        {!untouched && !undone && receipt && <span>Edited since</span>}
        <button className="lk" onClick={() => op('note_save', { id: note.id, scope: everyone ? 'workspace' : 'everyone', workspaceId: workspace.id }, workspace.id).catch(failed)}>{everyone ? `Only ${workspace.data.name}` : 'Apply to all'}</button>
      </div>
    </div>
  );
}
