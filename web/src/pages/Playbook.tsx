// A style: how one kind of thing gets made here, what last changed, and every version before it.
import { useState, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { playbooksFor, typeName, versionOf, type Playbook as Book } from '@studio/shared/playbooks';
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
  // Everything this brand or every brand ever had for this style, dropped or not.
  const kept = docs.filter((d) => d.data.key === book.key && (d.data.scope === 'everyone' || d.workspaceId === workspace.id));
  const { doc } = book;
  const [writing, setWriting] = useState<{ body: string; why: string; everyone: boolean; versions: Record<'workspace' | 'everyone', string> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const save = (input: object) => {
    setSaving(true);
    return op('playbook_save', { key: book.key, workspaceId: workspace.id, ...input }, workspace.id)
      .then(() => { setWriting(null); setVersions(null); setSharing(false); setSeen(''); toast('Saved. Agents read it before they next make anything.'); })
      .catch(failed)
      .finally(() => setSaving(false));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const scope = writing!.everyone ? 'everyone' : 'workspace';
    void save({ scope, version: writing!.versions[scope], body: writing!.body, changeNote: writing!.why.trim() || 'Edited by hand' });
  };
  // Whichever scope a change lands in, it names the text it would replace there.
  const there = (scope: 'workspace' | 'everyone') => (scope === 'workspace' ? book : playbooksFor(kept, null).find((b) => b.key === book.key));
  const standing = (scope: 'workspace' | 'everyone') => versionOf(there(scope));
  const start = () => setWriting({ body: book.body, why: '', everyone: false, versions: { workspace: standing('workspace'), everyone: standing('everyone') } });
  const ask = () => document.querySelector<HTMLTextAreaElement>('.right textarea')?.focus();
  const [dropping, setDropping] = useState(false);
  const [seen, setSeen] = useState('');
  // A crafted style with nothing underneath goes with its changes, so that one asks twice.
  const reset = () => op('playbook_reset', { id: doc!.id, rev: doc!.rev }, workspace.id).then(() => setVersions(null)).catch(failed);
  const remove = () => op('playbook_remove', { key: book.key, workspaceId: workspace.id }, workspace.id).then(() => { toast('Style removed. It can be brought back from Removed.'); go('how'); }).catch(failed);
  const shipped = book.shipped;
  const resettable = shipped || (doc?.data.scope === 'workspace' && !book.brandOnly);
  // What would apply without these changes. Undoing back to exactly that means dropping them, not keeping a copy of it.
  const under = doc ? playbooksFor(kept.filter((d) => d.id !== doc.id), doc.data.scope === 'everyone' ? null : workspace.id).find((b) => b.key === book.key) : undefined;
  const first = Boolean(doc) && (under ? doc!.data.before === under.body : doc!.rev === 1);
  const [sharing, setSharing] = useState(false);
  const earlier = () => Promise.all(kept.map((d) => op<Version[]>('history', { id: d.id }).then((all) => all.map((v) => ({ ...v, doc: d.id })))))
    .then((all) => setVersions(all.flat().filter((v) => !v.data.off && !(v.doc === doc?.id && v.rev === doc.rev)).sort((a, b) => b.at.localeCompare(a.at))))
    .catch(failed);
  const hasEarlier = kept.some((d) => d.rev > 1);
  const kind = `A style of ${typeName(book.type, playbooksFor(docs, workspace.id)).toLowerCase()} · ${book.brandOnly ? `${workspace.data.name} only` : 'every brand'}`;
  const who = book.from === 'studio' ? `${kind} · as the studio ships it` : `${kind} · ${book.shipped ? 'changed' : 'saved'} for ${book.from === 'everyone' ? 'every brand' : workspace.data.name} by ${doc!.updatedBy} · ${ago(doc!.updatedAt)}`;

  if (writing) {
    return (
      <form className="doc-in playbook" onSubmit={submit}>
        <div className="pg-h"><div><h1>{book.title}</h1><p className="doc-l">{book.purpose}</p></div></div>
        <textarea className="nin area body-edit" value={writing.body} onChange={(e) => setWriting({ ...writing, body: e.target.value })} aria-label="Style" autoFocus />
        <label className="field"><span>What changed <em>optional</em></span><input className="nin" value={writing.why} onChange={(e) => setWriting({ ...writing, why: e.target.value })} maxLength={600} /></label>
        <div className="chips" role="radiogroup" aria-label="Who it applies to">
          {[false, true].map((everyone) => <button type="button" key={String(everyone)} role="radio" aria-checked={writing.everyone === everyone} className={`chip${writing.everyone === everyone ? ' on' : ''}`} onClick={() => setWriting({ ...writing, everyone })}>{everyone ? 'Every brand' : `Only ${workspace.data.name}`}</button>)}
        </div>
        {writing.everyone && there('everyone')?.body !== writing.body && (
          <div className="changed"><b>What this changes for every brand</b><Changes before={there('everyone')?.body ?? ''} after={writing.body} first={20} /></div>
        )}
        <div className="form-f">
          <button type="button" className="lk" onClick={() => setWriting(null)}>Cancel</button>
          <button className="btn sm pri" disabled={saving || writing.body.trim().length < 40}>Save</button>
        </div>
      </form>
    );
  }
  return (
    <div className="doc-in playbook">
      <div className="pg-h">
        <div><h1>{book.title}</h1><p className="doc-l">{book.purpose}</p></div>
        <div className="acts">
          <button type="button" className="btn sm" onClick={start}>Edit by hand</button>
          <button type="button" className="btn sm pri" onClick={ask}>Ask for a change</button>
        </div>
      </div>
      <p className="limit">{who}</p>
      {doc && doc.data.changeNote && (
        <section className="changed">
          <b>Last change</b>
          <p>{doc.data.changeNote}</p>
          <Changes key={doc.rev} before={doc.data.before} after={doc.data.body} first={12} />
          <div className="form-f">
            {!first && doc.data.before && <button type="button" className="lk" disabled={saving} onClick={() => void save({ scope: doc.data.scope, version: standing(doc.data.scope), body: doc.data.before, changeNote: `Undid: ${doc.data.changeNote}`.slice(0, 600) })}>Undo this change</button>}
            {doc.data.scope === 'workspace' && !sharing && there('everyone')?.body !== doc.data.body && <button type="button" className="lk" onClick={() => setSharing(true)}>Use for every brand</button>}
            {resettable && <button type="button" className="lk" onClick={() => void reset()}>{first ? 'Undo this change' : doc.data.scope === 'everyone' ? 'Drop all changes' : 'Drop the changes made here'}</button>}
            {!shipped && (dropping ? <><button type="button" className="lk" onClick={() => setDropping(false)}>Keep it</button><button type="button" className="lk" onClick={() => void remove()}>{book.brandOnly ? 'Yes, remove it' : 'Yes, remove it for every brand'}</button></>
              : <button type="button" className="lk" onClick={() => setDropping(true)}>Remove this style</button>)}
          </div>
          {sharing && doc.data.scope === 'workspace' && (
            <>
              <b>What every brand would get instead</b>
              <Changes before={there('everyone')?.body ?? ''} after={doc.data.body} />
              <div className="form-f">
                <button type="button" className="lk" onClick={() => setSharing(false)}>Not now</button>
                <button type="button" className="btn sm pri" disabled={saving} onClick={() => void save({ scope: 'everyone', version: standing('everyone'), body: doc.data.body, title: doc.data.title, purpose: doc.data.purpose, changeNote: `From ${workspace.data.name}: ${doc.data.changeNote}`.slice(0, 600) })}>Use it for every brand</button>
              </div>
            </>
          )}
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
                    <span><b>{v.data.changeNote || 'Change'}</b><small>{v.by} · {ago(v.at)}{v.data.scope === 'everyone' ? ' · every brand' : ''}</small></span>
                    {v.data.body !== there(v.data.scope)?.body && <button type="button" className="lk" aria-expanded={seen === `${v.doc}:${v.rev}`} onClick={() => setSeen((s) => (s === `${v.doc}:${v.rev}` ? '' : `${v.doc}:${v.rev}`))}>{seen === `${v.doc}:${v.rev}` ? 'Hide' : 'Compare'}</button>}
                    <button type="button" className="lk" disabled={saving || v.data.body === there(v.data.scope)?.body} onClick={() => void save({ scope: v.data.scope, version: standing(v.data.scope), title: v.data.title, purpose: v.data.purpose, body: v.data.body, changeNote: `Went back to: ${v.data.changeNote}`.slice(0, 600) })}>Go back to this</button>
                  </div>
                  {seen === `${v.doc}:${v.rev}` && <div className="changed"><b>What going back would change</b><Changes before={there(v.data.scope)?.body ?? ''} after={v.data.body} first={20} /></div>}
                </div>
              ))}
            </>
          )}
        </section>
      )}
      <p className="limit">Styles can’t switch off spending approval or your OK. The studio enforces those itself.</p>
    </div>
  );
}
