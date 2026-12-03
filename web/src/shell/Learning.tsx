// Everything agents have been told to remember, in the person's hands.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useDocs } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { failed } from './Toasts.tsx';

export function NoteRow({ note, workspace, lead = '', from }: { note: Doc<'note'>; workspace: Doc<'workspace'>; lead?: string; from?: ReactNode }) {
  const [editing, setEditing] = useState<{ text: string; rev: number } | null>(null);
  const everyone = note.data.scope === 'everyone';
  const save = () => op('note_save', { id: note.id, text: editing!.text }, workspace.id).then(() => setEditing(null)).catch(failed);
  // Not a form: these rows also sit inside the Brand page's form, and must never submit it.
  if (editing) {
    const moved = note.rev !== editing.rev && note.data.text !== editing.text;
    return (
      <div className="note-row edit">
        <textarea className="nin area" value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} autoFocus rows={3} aria-label="Note" />
        {moved && <p className="note-moved">{note.updatedBy} changed this while you were editing: “{note.data.text}” <button type="button" className="lk" onClick={() => setEditing({ text: note.data.text, rev: note.rev })}>Use theirs</button></p>}
        <div className="note-acts">
          <button type="button" className="btn sm pri" disabled={editing.text.trim().length < 3} onClick={save}>{moved ? 'Save mine' : 'Save'}</button>
          <button type="button" className="lk" onClick={() => setEditing(null)}>Cancel</button>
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
          <button type="button" className="lk" onClick={() => setEditing({ text: note.data.text, rev: note.rev })}>Edit</button>
          {!note.data.accountId && <button type="button" className="lk" onClick={() => op('note_save', { id: note.id, scope: everyone ? 'workspace' : 'everyone', workspaceId: workspace.id }, workspace.id).catch(failed)}>{everyone ? `Only ${workspace.data.name}` : 'Apply to all'}</button>}
          <button type="button" className="lk" onClick={() => op('note_remove', { id: note.id }, workspace.id).catch(failed)}>Remove</button>
        </span>
      </div>
    </div>
  );
}

export function Learning({ workspace, open, onClose }: { workspace: Doc<'workspace'>; open: boolean; onClose: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 80);
  }, [open]);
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
          <div><h2>What agents know</h2><p>Every agent reads this before it works. Tell one something anywhere in the studio and it lands here.</p></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon svg={IC.x} /></button>
        </div>
        <div className="dr-b">
          {notes.length ? notes.map((n) => <NoteRow key={n.id} note={n} workspace={workspace} />) : <p className="empty">Nothing yet. For example: “Never use stock-photo smiles” or “Our founder writes in short sentences”.</p>}
        </div>
        <form className="dr-f row" onSubmit={add}>
          <input ref={input} className="nin" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add something to remember" aria-label="Add something to remember" />
          <button className="btn sm pri" disabled={text.trim().length < 3}>Add</button>
        </form>
      </aside>
    </>
  );
}
