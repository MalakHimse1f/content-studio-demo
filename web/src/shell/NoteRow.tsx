// One note as a line, where it sits among other things: the Brand page's voice and facts.
import { useState, type ReactNode } from 'react';

import { noteRev, type Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { failed } from './Toasts.tsx';

export function NoteRow({ note, workspace, lead = '', from }: { note: Doc<'note'>; workspace: Doc<'workspace'>; lead?: string; from?: ReactNode }) {
  const [editing, setEditing] = useState<{ text: string; rev: number } | null>(null);
  const everyone = note.data.scope === 'everyone';
  const save = () => op('note_save', { id: note.id, text: editing!.text }, workspace.id).then(() => setEditing(null)).catch(failed);
  // Not a form: these rows also sit inside the Brand page's form, and must never submit it.
  if (editing) {
    const moved = noteRev(note) !== editing.rev && note.data.text !== editing.text;
    return (
      <div className="note-row edit">
        <textarea className="nin area" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} autoFocus rows={3} aria-label="Note" />
        {moved && <p className="note-moved">{note.updatedBy} changed this while you were editing: “{note.data.text}” <button type="button" className="lk" onClick={() => setEditing({ text: note.data.text, rev: noteRev(note) })}>Use theirs</button></p>}
        <div className="note-acts">
          <button type="button" className="lk" onClick={() => setEditing(null)}>Cancel</button>
          <button type="button" className="btn sm pri" disabled={editing.text.trim().length < 3} onClick={save}>{moved ? 'Save mine' : 'Save'}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="note-row">
      <p>{lead && <b>{lead}</b>}{note.data.text}</p>
      <div className="note-meta">
        <span>{from ?? <>{everyone ? 'Everyone' : workspace.data.name} · {note.createdBy === 'you' ? 'you' : note.createdBy} · {ago(note.createdAt)}</>}</span>
        <span className="note-acts">
          <button type="button" className="lk" onClick={() => setEditing({ text: note.data.text, rev: noteRev(note) })}>Edit</button>
          {!note.data.accountId && <button type="button" className="lk" onClick={() => op('note_save', { id: note.id, scope: everyone ? 'workspace' : 'everyone', workspaceId: workspace.id }, workspace.id).catch(failed)}>{everyone ? `Only ${workspace.data.name}` : 'Apply to all'}</button>}
          <button type="button" className="lk" onClick={() => op('note_remove', { id: note.id }, workspace.id).catch(failed)}>Remove</button>
        </span>
      </div>
    </div>
  );
}

