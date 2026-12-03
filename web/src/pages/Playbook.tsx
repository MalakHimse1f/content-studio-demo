// A playbook: how something gets made here, what last changed, and every version before it.
import { useState, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { BUILTIN, type Playbook as Book } from '@studio/shared/playbooks';
import { Markdown } from '../agent/Markdown.tsx';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';

type Version = { rev: number; at: string; by: string; data: Data<'playbook'> };

export function Playbook({ workspace, book }: { workspace: Doc<'workspace'>; book: Book }) {
  const { doc } = book;
  const [writing, setWriting] = useState<{ body: string; why: string; everyone: boolean; rev: number } | null>(null);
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
    // The version check only means something when saving over the version that was opened.
    void save({ scope, body: writing!.body, changeNote: writing!.why.trim() || 'Edited by hand', ...(scope === (doc?.data.scope ?? 'workspace') ? { rev: writing!.rev } : {}) });
  };
  const start = () => setWriting({ body: book.body, why: '', everyone: doc?.data.scope === 'everyone', rev: doc?.rev ?? 0 });
  const reset = () => op('playbook_reset', { id: doc!.id }, workspace.id).then(() => setVersions(null)).catch(failed);
  // After a first change, undoing it and dropping the changes are the same thing.
  const first = doc?.rev === 1;
  const shipped = BUILTIN.some((b) => b.key === book.key);
  const earlier = () => op<Version[]>('history', { id: doc!.id }).then((all) => setVersions(all.filter((v) => v.rev < doc!.rev))).catch(failed);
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
        <button type="button" className="btn sm" onClick={start}>Edit by hand</button>
      </div>
      <p className="limit">{who}</p>
      {doc && doc.data.changeNote && (
        <section className="changed">
          <b>Last change</b>
          <p>{doc.data.changeNote}</p>
          <Changes before={doc.data.before} after={doc.data.body} />
          <div className="form-f">
            {!first && doc.data.before && <button type="button" className="lk" disabled={saving} onClick={() => void save({ scope: doc.data.scope, body: doc.data.before, changeNote: `Undid: ${doc.data.changeNote}`.slice(0, 600) })}>Undo this change</button>}
            <button type="button" className="lk" onClick={() => void reset()}>{first ? (shipped ? 'Undo this change' : 'Delete this playbook') : !shipped ? 'Delete this playbook' : doc.data.scope === 'everyone' ? 'Drop all changes' : 'Drop the changes made here'}</button>
          </div>
        </section>
      )}
      <Markdown text={book.body} />
      {doc && doc.rev > 1 && (
        <section className="sec">
          {versions === null ? <button type="button" className="lk" onClick={() => void earlier()}>Earlier versions</button> : (
            <>
              <h2>Earlier versions</h2>
              {versions.map((v) => (
                <div className="version" key={v.rev}>
                  <span><b>{v.data.changeNote || 'Change'}</b><small>{v.by} · {ago(v.at)}</small></span>
                  <button type="button" className="lk" disabled={saving || v.data.body === book.body} onClick={() => void save({ scope: doc.data.scope, body: v.data.body, changeNote: `Went back to: ${v.data.changeNote}`.slice(0, 600) })}>Go back to this</button>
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
