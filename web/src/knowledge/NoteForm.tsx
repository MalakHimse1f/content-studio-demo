// A note being written or rewritten, in place in the grid.
import { useState, type FormEvent } from 'react';

import { noteRev, type Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { TOPICS, useTitleAgent, type Note, type Topic } from './about.ts';

type Fields = { text: string; title: string; topic: Topic };

function Inputs({ fields, set, voice, focusTitle }: { fields: Fields; set: (change: Partial<Fields>) => void; voice: boolean; focusTitle?: boolean }) {
  return (
    <>
      <label><span>Note</span><textarea className="nin area" rows={4} value={fields.text} maxLength={1500} autoFocus={!focusTitle} onChange={(e) => set({ text: e.target.value })} /></label>
      <label><span>Title <i>optional</i></span><input className="nin" value={fields.title} maxLength={80} autoFocus={focusTitle} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="kf-2">
        <label><span>Topic</span><select className="nin" value={fields.topic} disabled={voice} onChange={(e) => set({ topic: e.target.value as Topic })}>{TOPICS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      </div>
    </>
  );
}

export function AddNote({ workspace, topic, onDone }: { workspace: Doc<'workspace'>; topic: Topic; onDone: (saved: boolean) => void }) {
  const [fields, setFields] = useState<Fields>({ text: '', title: '', topic });
  const [name, setName] = useState(true);
  const [saving, setSaving] = useState(false);
  const agent = useTitleAgent();
  const offer = Boolean(agent) && !fields.title.trim();
  const ready = fields.text.trim().length >= 3;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    op<{ id: string }>('note_save', { text: fields.text.trim(), original: fields.text.slice(0, 2000), title: fields.title.trim() || undefined, topic: fields.topic, workspaceId: workspace.id }, workspace.id)
      .then((saved) => {
        onDone(true);
        toast('Note saved');
        // The note is saved either way; a title that can't be asked for just stays missing.
        if (offer && name) void op('notes_title_start', { ids: [saved.id] }, workspace.id).catch(failed);
      })
      .catch((error) => { setSaving(false); failed(error); });
  };
  return (
    <form className="kform add" onSubmit={save} aria-label="Add a note">
      <Inputs fields={fields} set={(change) => setFields((f) => ({ ...f, ...change }))} voice={false} />
      {offer && <label className="kf-check"><input type="checkbox" checked={name} onChange={(e) => setName(e.target.checked)} /><span>Have {agent!.label} write the title<small>Uses your agent subscription.</small></span></label>}
      <div className="kf-a">
        <button type="button" className="btn sm" onClick={() => onDone(false)}>Cancel</button>
        <button className="btn sm pri" disabled={!ready || saving}>Save note</button>
      </div>
    </form>
  );
}

export function EditNote({ note, workspace, removed, onDone }: { note: Note; workspace: Doc<'workspace'>; removed: boolean; onDone: () => void }) {
  const start = () => ({ rev: noteRev(note), text: note.data.text, title: note.data.title, topic: note.data.topic });
  const [from, setFrom] = useState(start);
  const [fields, setFields] = useState<Fields>({ text: note.data.text, title: note.data.title, topic: note.data.topic });
  const [titled, setTitled] = useState(false);
  const [kept, setKept] = useState(false);
  const [saving, setSaving] = useState(false);
  const moved = noteRev(note) !== from.rev;
  // A title that arrives while the field is untouched shows up in it.
  const shown = { ...fields, title: titled ? fields.title : note.data.title };
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (fields.text.trim().length < 3 || saving || (moved && !removed)) return;
    setSaving(true);
    // Gone from under the form: what was typed can still be kept, as a new note.
    if (removed) {
      op('note_save', { text: fields.text.trim(), title: shown.title.trim() || undefined, topic: fields.topic, workspaceId: workspace.id }, workspace.id)
        .then(() => { onDone(); toast('Saved as a new note'); }).catch((error) => { setSaving(false); failed(error); });
      return;
    }
    op('note_save', {
      id: note.id, ifRev: from.rev, text: fields.text.trim(), topic: fields.topic,
      title: titled ? fields.title.trim() : undefined,
      workspaceId: workspace.id,
    }, workspace.id).then(() => { onDone(); toast('Note saved'); }).catch((error) => { setSaving(false); failed(error); });
  };
  return (
    <form className="kform" onSubmit={save} aria-label="Edit note">
      <Inputs fields={shown} set={(change) => { if (change.title !== undefined) setTitled(true); setFields((f) => ({ ...f, ...change })); }}
        voice={Boolean(note.data.voiceKind)} focusTitle={Boolean(note.data.title)} />
      {removed && <div className="kf-moved" role="alert"><p>This note was removed while you were editing.</p></div>}
      {moved && !removed && (
        <div className="kf-moved" role="alert">
          <p>This note changed while you were editing.{kept ? ` It now reads: “${note.data.text}”` : ''}</p>
          <div className="kf-a">
            <button type="button" className="btn sm" onClick={() => { setFields((f) => ({ ...f, text: note.data.text, title: note.data.title, topic: note.data.topic })); setFrom(start()); setTitled(false); setKept(false); }}>Use latest</button>
            {/* First show what is there now; only then may theirs be saved over it. */}
            <button type="button" className="btn sm" onClick={() => (kept ? (setFrom(start()), setKept(false)) : setKept(true))}>{kept ? 'Save over it' : 'Keep editing'}</button>
          </div>
        </div>
      )}
      <div className="kf-a">
        <button type="button" className="btn sm" onClick={onDone}>Cancel</button>
        <button className="btn sm pri" disabled={fields.text.trim().length < 3 || saving || (moved && !removed)}>{removed ? 'Save as new note' : 'Save changes'}</button>
      </div>
    </form>
  );
}
