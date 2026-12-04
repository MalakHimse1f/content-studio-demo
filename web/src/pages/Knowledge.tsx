// What agents know: everything they have been told to remember, to search, change and prune.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { noteRev, type Doc } from '@studio/shared/domain';
import { AddNote, EditNote } from '../knowledge/NoteForm.tsx';
import { Card } from '../knowledge/Card.tsx';
import { matches, settled, TOPICS, useNotes, useScope, useTitleAgent, type Note, type Topic } from '../knowledge/about.ts';
import { op } from '../lib/api.ts';
import { go, swap } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { chooseWorkspace } from '../lib/workspace.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { holdFocus } from '../ui/focus.ts';
import { IC, Icon } from '../ui/icons.tsx';

function DeleteNote({ note, workspaceId, onClose }: { note: Note; workspaceId: string; onClose: (deleted: boolean) => void }) {
  const [rev] = useState(() => noteRev(note));
  const [sending, setSending] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), onClose(false));
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]);
  const remove = () => {
    setSending(true);
    settled.add(note.id);
    op('note_remove', { id: note.id, ifRev: rev }, workspaceId).then(() => { toast('Note deleted'); onClose(true); })
      .catch((error) => {
        setSending(false);
        settled.delete(note.id);
        failed(error);
        // It reads differently now: show it before it can be deleted.
        if (noteRev(note) !== rev) { onClose(false); go('knowledge', note.id); }
      });
  };
  return createPortal(
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="modal-c kdel" role="alertdialog" aria-modal="true" aria-labelledby="kdel-t" onKeyDown={holdFocus}>
        <h2 id="kdel-t">Delete this note?</h2>
        <p><b>{note.data.title || 'Untitled note'}</b></p>
        <p>Agents will stop using it.</p>
        <div className="kf-a">
          <button type="button" className="btn sm" ref={cancel} onClick={() => onClose(false)}>Cancel</button>
          <button type="button" className="btn sm pri" disabled={sending} onClick={remove}>Delete note</button>
        </div>
      </div>
    </div>,
    document.querySelector('.app') ?? document.body,
  );
}

export function Knowledge({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const { saved, waiting } = useNotes(workspace.id);
  const scopeName = useScope();
  const agent = useTitleAgent();
  const thing = useStudio((s) => s.docs.get(selected));
  const [view, setView] = useState<'saved' | 'waiting'>('saved');
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState<Topic | ''>('');
  const [scope, setScope] = useState<'' | 'everyone' | 'workspace'>('');
  const [adding, setAdding] = useState<Topic | null>(null);
  /** The card being rewritten, with the note as it was, in case it goes from under the form. */
  const [editing, setEditing] = useState<{ id: string; scope?: 'everyone' | 'workspace'; was: Note } | null>(null);
  /** The note being asked about, and where its card sat. */
  const [deleting, setDeleting] = useState<{ id: string; at: number } | null>(null);
  const clear = () => { setQuery(''); setTopic(''); setScope(''); };

  // The address can ask for the form, for the voice, or for one note.
  useEffect(() => {
    if (selected === 'add-taste') { setAdding('taste'); setView('saved'); swap('knowledge'); return; }
    if (selected === 'voice') { setTopic('voice'); setView('saved'); swap('knowledge'); return; }
    if (!selected) return;
    if (thing?.kind !== 'note') { if (!settled.has(selected)) toast('This note is no longer available.'); swap('knowledge'); return; }
    const note = thing as Note;
    if (note.workspaceId && note.workspaceId !== workspace.id) chooseWorkspace(note.workspaceId);
    setView(note.data.proposed ? 'waiting' : 'saved');
    if (!matches(note, query, scopeName(note))) setQuery('');
    if (topic && note.data.topic !== topic) setTopic('');
    if (scope && note.data.scope !== scope) setScope('');
  }, [selected, thing?.kind]);

  const here = view === 'saved' ? saved : waiting;
  const found = here.filter((n) => (!topic || n.data.topic === topic) && (!scope || n.data.scope === scope) && matches(n, query, scopeName(n)));
  const narrowed = Boolean(query || topic || scope);
  // What is being rewritten stays on screen, whatever an agent does to it or the filters meanwhile.
  const now = editing && [...saved, ...waiting].find((n) => n.id === editing.id);
  const cards = editing && !found.some((n) => n.id === editing.id) ? [now ?? editing.was, ...found] : found;
  const untitled = saved.filter((n) => !n.data.title && (n.data.titling === '' || n.data.titling === 'failed'));
  const open = (n: Note) => (selected ? swap('knowledge', n.id) : go('knowledge', n.id));
  const doomed = [...saved, ...waiting].find((n) => n.id === deleting?.id);
  /** After a delete the focus goes to the card that took its place. */
  const settle = (at: number) => setTimeout(() => {
    const menus = document.querySelectorAll<HTMLElement>('.kn .kmenu-b');
    (menus[Math.min(at, menus.length - 1)] ?? document.querySelector<HTMLElement>('.kn .btn.pri'))?.focus({ preventScroll: true });
  }, 60);
  const add = () => { setAdding(topic || 'other'); setView('saved'); };
  // Asked about a note that has meanwhile gone: say so rather than just closing.
  useEffect(() => {
    if (!deleting || doomed || settled.has(deleting.id)) return;
    toast('That note was already removed.');
    setDeleting(null);
    settle(deleting.at);
  }, [deleting, Boolean(doomed)]);

  return (
    <div className="doc-in kn">
      <div className="kn-in">
        <div className="kn-h">
          <div><h1>What agents know</h1><p>Read before they work. {workspace.data.name} and notes for everyone.</p></div>
          {!(view === 'saved' && !saved.length) && <button type="button" className="btn pri" disabled={adding !== null} onClick={add}><Icon svg={IC.plus} />Add note</button>}
        </div>
        <div className="kn-find">
          <label className="kn-q"><Icon svg={IC.research} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" aria-label="Search notes" />{query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><Icon svg={IC.x} /></button>}</label>
          <select className="nin" value={topic} onChange={(e) => setTopic(e.target.value as Topic | '')} aria-label="Topic"><option value="">All topics</option>{TOPICS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select>
          <select className="nin" value={scope} onChange={(e) => setScope(e.target.value as typeof scope)} aria-label="Applies to"><option value="">All scopes</option><option value="workspace">{workspace.data.name}</option><option value="everyone">Everyone</option></select>
        </div>
        <div className="kn-tabs">
          <button type="button" aria-pressed={view === 'saved'} onClick={() => setView('saved')}>Saved</button>
          <button type="button" aria-pressed={view === 'waiting'} onClick={() => setView('waiting')}>Waiting for your OK{waiting.length > 0 && <em>{waiting.length}</em>}</button>
          <span aria-live="polite">{here.length ? `${found.length} ${found.length === 1 ? 'note' : 'notes'}` : ''}</span>
        </div>
        {untitled.length > 0 && (
          <div className="kn-untitled">
            <span>{untitled.length} {untitled.length === 1 ? 'note needs a title' : 'notes need titles'}{agent && <small> · uses your {agent.label} subscription</small>}</span>
            {agent
              ? <button type="button" className="btn sm" onClick={() => void op('notes_title_start', { ids: untitled.slice(0, 40).map((n) => n.id) }, workspace.id).catch(failed)}>Write missing titles</button>
              : <button type="button" className="btn sm" onClick={() => go('agents')}>Open Agents</button>}
          </div>
        )}
        {adding !== null && view === 'saved' && <AddNote key={adding} workspace={workspace} topic={adding} onDone={(done) => { setAdding(null); if (done) clear(); }} />}
        {cards.length ? (
          <div className="kn-grid">
            {cards.map((n) => (editing?.id === n.id
              ? <EditNote key={n.id} note={n} workspace={workspace} scope={editing.scope} removed={!now} onDone={() => setEditing(null)} />
              : <Card key={n.id} note={n} workspace={workspace} on={n.id === selected} onOpen={() => open(n)} onEdit={(to) => setEditing({ id: n.id, scope: to, was: n })} onDelete={() => setDeleting({ id: n.id, at: found.indexOf(n) })} />))}
          </div>
        ) : here.length && narrowed ? (
          <div className="kn-none"><h3>No matching notes</h3><button type="button" className="btn sm" onClick={clear}>Clear filters</button></div>
        ) : view === 'waiting' ? (
          <div className="kn-none"><h3>You’re all caught up</h3><button type="button" className="btn sm" onClick={() => setView('saved')}>Back to saved notes</button></div>
        ) : adding === null ? (
          <div className="kn-none"><h3>No saved notes yet</h3><p>For example: “Never use stock-photo smiles” or “Our founder writes in short sentences”.</p><button type="button" className="btn sm pri" onClick={add}>Add note</button></div>
        ) : null}
      </div>
      {doomed && <DeleteNote note={doomed} workspaceId={workspace.id} onClose={(deleted) => { setDeleting(null); if (!deleted) return; settle(deleting!.at); if (selected === doomed.id) swap('knowledge'); }} />}
    </div>
  );
}
