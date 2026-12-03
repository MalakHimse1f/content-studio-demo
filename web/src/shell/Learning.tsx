// Everything agents have been told to remember, in the person's hands.
import { useEffect, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useDocs } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { failed } from './Toasts.tsx';

export function NoteRow({ note, workspaceId }: { note: Doc<'note'>; workspaceId: string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.data.text);
  const everyone = note.data.scope === 'everyone';
  const save = (e: FormEvent) => {
    e.preventDefault();
    op('note_save', { id: note.id, text }, workspaceId).then(() => setEditing(false)).catch(failed);
  };
  if (editing) {
    return (
      <form className="note-row edit" onSubmit={save}>
        <textarea className="nin area" value={text} onChange={(e) => setText(e.target.value)} autoFocus rows={3} />
        <div className="note-acts">
          <button className="btn sm pri" disabled={text.trim().length < 3}>Save</button>
          <button type="button" className="lk" onClick={() => { setText(note.data.text); setEditing(false); }}>Cancel</button>
        </div>
      </form>
    );
  }
  return (
    <div className="note-row">
      <p>{note.data.text}</p>
      <div className="note-meta">
        <span>{everyone ? 'Every client' : 'This one'} · {note.createdBy === 'you' ? 'you' : note.createdBy} · {ago(note.createdAt)}</span>
        <span className="note-acts">
          <button className="lk" onClick={() => setEditing(true)}>Edit</button>
          <button className="lk" onClick={() => op('note_save', { id: note.id, scope: everyone ? 'workspace' : 'everyone', workspaceId }, workspaceId).catch(failed)}>{everyone ? 'Only this one' : 'Apply to all'}</button>
          <button className="lk" onClick={() => op('note_remove', { id: note.id }, workspaceId).catch(failed)}>Remove</button>
        </span>
      </div>
    </div>
  );
}

export function Learning({ workspace, open, onClose }: { workspace: Doc<'workspace'>; open: boolean; onClose: () => void }) {
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active).slice().reverse();
  const [text, setText] = useState('');
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [open, onClose]);
  const add = (e: FormEvent) => {
    e.preventDefault();
    op('note_save', { text, original: text, workspaceId: workspace.id }, workspace.id).then(() => setText('')).catch(failed);
  };
  return (
    <>
      <div className={`scrim${open ? ' on' : ''}`} onClick={onClose} />
      <aside className={`drawer${open ? ' on' : ''}`} aria-label="What agents know" aria-hidden={!open}>
        <div className="dr-h">
          <div><h2>What agents know</h2><p>Every agent reads this before it works. Tell one something in a conversation and it lands here.</p></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button>
        </div>
        <div className="dr-b">
          {notes.length ? notes.map((n) => <NoteRow key={n.id} note={n} workspaceId={workspace.id} />) : <p className="empty">Nothing yet. For example: “Never use stock-photo smiles” or “Our founder writes in short sentences”.</p>}
        </div>
        <form className="dr-f row" onSubmit={add}>
          <input className="nin" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add something to remember" aria-label="Add something to remember" />
          <button className="btn sm pri" disabled={text.trim().length < 3}>Add</button>
        </form>
      </aside>
    </>
  );
}
