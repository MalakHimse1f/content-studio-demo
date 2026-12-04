// A note being written or rewritten, in place in the grid.
import { useState, type FormEvent } from 'react';

import { noteRev, type Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { TOPICS, useTitleAgent, type Note, type Topic } from './about.ts';

type Fields = { text: string; title: string; topic: Topic; scope: 'everyone' | 'workspace' };

function Inputs({ fields, set, client, fixed, voice, focusTitle }: { fields: Fields; set: (change: Partial<Fields>) => void; client: string; fixed: boolean; voice: boolean; focusTitle?: boolean }) {
  return (
    <>
      <label><span>Note</span><textarea className="nin area" rows={4} value={fields.text} maxLength={1500} autoFocus={!focusTitle} onChange={(e) => set({ text: e.target.value })} /></label>
      <label><span>Title <i>optional</i></span><input className="nin" value={fields.title} maxLength={80} autoFocus={focusTitle} onChange={(e) => set({ title: e.target.value })} /></label>
      <div className="kf-2">
        <label><span>Topic</span><select className="nin" value={fields.topic} disabled={voice} onChange={(e) => set({ topic: e.target.value as Topic })}>{TOPICS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
        <label><span>Applies to</span><select className="nin" value={fields.scope} disabled={fixed} onChange={(e) => set({ scope: e.target.value as Fields['scope'] })}><option value="workspace">{client}</option><option value="everyone">Everyone</option></select></label>
      </div>
      {fixed && <p className="kf-say">Account notes stay with their client.</p>}
    </>
  );
}

export function AddNote({ workspace, topic, onDone }: { workspace: Doc<'workspace'>; topic: Topic; onDone: (saved: boolean) => void }) {
  const [fields, setFields] = useState<Fields>({ text: '', title: '', topic, scope: 'workspace' });
  const [name, setName] = useState(true);
  const [saving, setSaving] = useState(false);
  const agent = useTitleAgent();
  const offer = Boolean(agent) && !fields.title.trim();
  const ready = fields.text.trim().length >= 3;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    op<{ id: string }>('note_save', { text: fields.text.trim(), original: fields.text.slice(0, 2000), title: fields.title.trim() || undefined, topic: fields.topic, scope: fields.scope, workspaceId: workspace.id }, workspace.id)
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
      <Inputs fields={fields} set={(change) => setFields((f) => ({ ...f, ...change }))} client={workspace.data.name} fixed={false} voice={false} />
      {offer && <label className="kf-check"><input type="checkbox" checked={name} onChange={(e) => setName(e.target.checked)} /><span>Have {agent!.label} write the title<small>Uses your agent subscription.</small></span></label>}
      <div className="kf-a">
        <button type="button" className="btn sm" onClick={() => onDone(false)}>Cancel</button>
        <button className="btn sm pri" disabled={!ready || saving}>Save note</button>
      </div>
    </form>
  );
}

export function EditNote({ note, workspace, scope, removed, onDone }: { note: Note; workspace: Doc<'workspace'>; scope?: Fields['scope']; removed: boolean; onDone: () => void }) {
  const start = () => ({ rev: noteRev(note), text: note.data.text, title: note.data.title, topic: note.data.topic });
  const [from, setFrom] = useState(start);
  const [fields, setFields] = useState<Fields>({ text: note.data.text, title: note.data.title, topic: note.data.topic, scope: scope ?? note.data.scope });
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
      op('note_save', { text: fields.text.trim(), title: shown.title.trim() || undefined, topic: fields.topic, scope: fields.scope, workspaceId: workspace.id }, workspace.id)
        .then(() => { onDone(); toast('Saved as a new note'); }).catch((error) => { setSaving(false); failed(error); });
      return;
    }
    const changed = fields.scope !== note.data.scope;
    op('note_save', {
      id: note.id, ifRev: from.rev, text: fields.text.trim(), topic: fields.topic,
      title: titled ? fields.title.trim() : undefined,
      scope: changed ? fields.scope : undefined, workspaceId: workspace.id,
    }, workspace.id).then(() => { onDone(); toast('Note saved'); }).catch((error) => { setSaving(false); failed(error); });
  };
  return (
    <form className="kform" onSubmit={save} aria-label="Edit note">
      <Inputs fields={shown} set={(change) => { if (change.title !== undefined) setTitled(true); setFields((f) => ({ ...f, ...change })); }}
        client={workspace.data.name} fixed={Boolean(note.data.accountId)} voice={Boolean(note.data.voiceKind)} focusTitle={Boolean(note.data.title)} />
      {removed && <div className="kf-moved" role="alert"><p>This note was removed while you were editing.</p></div>}
      {moved && !removed && (
        <div className="kf-moved" role="alert">
          <p>This note changed while you were editing.{kept ? ` It now reads: “${note.data.text}”` : ''}</p>
          <div className="kf-a">
            <button type="button" className="btn sm" onClick={() => { setFields((f) => ({ ...f, text: note.data.text, title: note.data.title, topic: note.data.topic, scope: note.data.scope })); setFrom(start()); setTitled(false); setKept(false); }}>Use latest</button>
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
