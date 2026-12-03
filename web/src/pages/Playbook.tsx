// A playbook: how something gets made here, what last changed, and every version before it.
import { useState, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { BUILTIN, versionOf, type Playbook as Book } from '@studio/shared/playbooks';
import { Markdown } from '../agent/Markdown.tsx';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';

type Version = { rev: number; at: string; by: string; data: Data<'playbook'>; doc?: string };

export function Playbook({ workspace, book }: { workspace: Doc<'workspace'>; book: Book }) {
  const docs = useDocs('playbook', workspace.id);
  // Everything this client or everyone ever had for this playbook, dropped or not.
  const kept = docs.filter((d) => d.data.key === book.key && (d.data.scope === 'everyone' || d.workspaceId === workspace.id));
  const { doc } = book;
  const [writing, setWriting] = useState<{ body: string; why: string; everyone: boolean; from: Book['from']; version: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const save = (input: object) => {
    setSaving(true);
    return op('playbook_save', { key: book.key, workspaceId: workspace.id, ...input }, workspace.id)
      .then(() => { setWriting(null); setVersions(null); toast('Saved. Agents read it before they next make anything.'); })
      .catch(failed)
      .finally(() => setSaving(false));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const scope = writing!.everyone ? 'everyone' : 'workspace';
    // Saving a client's own version over everyone's is a choice, not a conflict, so only that skips the check.
    void save({ scope, body: writing!.body, changeNote: writing!.why.trim() || 'Edited by hand', ...(scope === 'workspace' || writing!.from !== 'workspace' ? { version: writing!.version } : {}) });
  };
  const start = () => setWriting({ body: book.body, why: '', everyone: false, from: book.from, version: versionOf(book) });
  const ask = () => document.querySelector<HTMLTextAreaElement>('.right textarea')?.focus();
  const [dropping, setDropping] = useState(false);
  const [seen, setSeen] = useState('');
  // A playbook the studio doesn't ship disappears with its changes, so that one asks twice.
  const reset = () => op('playbook_reset', { id: doc!.id }, workspace.id).then(() => { setVersions(null); if (!shipped) go('library'); }).catch(failed);
  // After a first change, undoing it and dropping the changes are the same thing.
  const first = doc?.rev === 1;
  const shipped = BUILTIN.some((b) => b.key === book.key);
  const earlier = () => Promise.all(kept.map((d) => op<Version[]>('history', { id: d.id }).then((all) => all.map((v) => ({ ...v, doc: d.id })))))
    .then((all) => setVersions(all.flat().filter((v) => !v.data.off && !(v.doc === doc?.id && v.rev === doc.rev)).sort((a, b) => b.at.localeCompare(a.at))))
    .catch(failed);
  const hasEarlier = kept.some((d) => d.rev > 1);
  const who = book.from === 'studio' ? 'As the studio ships it' : `Changed for ${book.from === 'everyone' ? 'everyone' : workspace.data.name} by ${doc!.updatedBy} · ${ago(doc!.updatedAt)}`;

  if (writing) {
    return (
      <form className="doc-in playbook" onSubmit={submit}>
        <div className="pg-h"><div><h1>{book.title}</h1><p className="doc-l">{book.purpose}</p></div></div>
        <textarea className="nin area body-edit" value={writing.body} onChange={(e) => setWriting({ ...writing, body: e.target.value })} aria-label="Playbook" autoFocus />
        <label className="field"><span>What changed <em>optional</em></span><input className="nin" value={writing.why} onChange={(e) => setWriting({ ...writing, why: e.target.value })} maxLength={600} /></label>
        <div className="chips" role="radiogroup" aria-label="Who it applies to">
          {[false, true].map((everyone) => <button type="button" key={String(everyone)} role="radio" aria-checked={writing.everyone === everyone} className={`chip${writing.everyone === everyone ? ' on' : ''}`} onClick={() => setWriting({ ...writing, everyone })}>{everyone ? 'Everyone' : `Only ${workspace.data.name}`}</button>)}
        </div>
        <div className="form-f">
          <button className="btn sm pri" disabled={saving || writing.body.trim().length < 40}>Save</button>
          <button type="button" className="lk" onClick={() => setWriting(null)}>Cancel</button>
        </div>
      </form>
    );
  }
  return (
    <div className="doc-in playbook">
      <div className="pg-h">
        <div><h1>{book.title}</h1><p className="doc-l">{book.purpose}</p></div>
        <div className="acts">
          <button type="button" className="btn sm pri" onClick={ask}>Ask for a change</button>
          <button type="button" className="btn sm" onClick={start}>Edit by hand</button>
        </div>
      </div>
      <p className="limit">{who}</p>
      {doc && doc.data.changeNote && (
        <section className="changed">
          <b>Last change</b>
          <p>{doc.data.changeNote}</p>
          <Changes key={doc.rev} before={doc.data.before} after={doc.data.body} first={12} />
          <div className="form-f">
            {!first && doc.data.before && <button type="button" className="lk" disabled={saving} onClick={() => void save({ scope: doc.data.scope, version: versionOf(book), body: doc.data.before, changeNote: `Undid: ${doc.data.changeNote}`.slice(0, 600) })}>Undo this change</button>}
            {doc.data.scope === 'workspace' && <button type="button" className="lk" disabled={saving} onClick={() => void save({ scope: 'everyone', body: doc.data.body, title: doc.data.title, purpose: doc.data.purpose, changeNote: `From ${workspace.data.name}: ${doc.data.changeNote}`.slice(0, 600) })}>Use for every client</button>}
            {shipped ? <button type="button" className="lk" onClick={() => void reset()}>{first ? 'Undo this change' : doc.data.scope === 'everyone' ? 'Drop all changes' : 'Drop the changes made here'}</button>
              : dropping ? <><button type="button" className="lk" onClick={() => void reset()}>Yes, delete it</button><button type="button" className="lk" onClick={() => setDropping(false)}>Keep it</button></>
              : <button type="button" className="lk" onClick={() => setDropping(true)}>Delete this playbook</button>}
          </div>
        </section>
      )}
      <Markdown text={book.body} />
      {hasEarlier && (
        <section className="sec">
          {versions === null ? <button type="button" className="lk" onClick={() => void earlier()}>Earlier versions</button> : (
            <>
              <h2>Earlier versions</h2>
              {versions.map((v) => (
                <div key={`${v.doc}:${v.rev}`}>
                  <div className="version">
                    <span><b>{v.data.changeNote || 'Change'}</b><small>{v.by} · {ago(v.at)}{v.data.scope === 'everyone' ? ' · every client' : ''}</small></span>
                    {v.data.body !== book.body && <button type="button" className="lk" aria-expanded={seen === `${v.doc}:${v.rev}`} onClick={() => setSeen((s) => (s === `${v.doc}:${v.rev}` ? '' : `${v.doc}:${v.rev}`))}>{seen === `${v.doc}:${v.rev}` ? 'Hide' : 'Compare'}</button>}
                    <button type="button" className="lk" disabled={saving || v.data.body === book.body} onClick={() => void save({ scope: v.data.scope, ...(v.data.scope === 'workspace' || book.from !== 'workspace' ? { version: versionOf(book) } : {}), title: v.data.title, purpose: v.data.purpose, body: v.data.body, changeNote: `Went back to: ${v.data.changeNote}`.slice(0, 600) })}>Go back to this</button>
                  </div>
                  {seen === `${v.doc}:${v.rev}` && <div className="changed"><b>What going back would change</b><Changes before={book.body} after={v.data.body} first={20} /></div>}
                </div>
              ))}
            </>
          )}
        </section>
      )}
      <p className="limit">Playbooks can’t switch off spending approval or your OK. The studio enforces those itself.</p>
    </div>
  );
}
