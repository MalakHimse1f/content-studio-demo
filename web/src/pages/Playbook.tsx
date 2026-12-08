// A playbook: shared how-to that steps read. What it says, which steps follow it, what last changed and every
// version before it. A change is for this brand only; the studio's default is always kept. Locked ones are read only.
import { useState, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { ALWAYS_BOOKS, lockedWhy, playbooksFor, typeName, versionOf, type Playbook as Book } from '@studio/shared/playbooks';
import { playbooksOf, workflowsFor } from '@studio/shared/workflows';
import { Markdown } from '../agent/Markdown.tsx';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';

type Version = { rev: number; at: string; by: string; data: Data<'playbook'>; doc?: string };

export function Playbook({ workspace, book }: { workspace: Doc<'workspace'>; book: Book }) {
  const docs = useDocs('playbook', workspace.id);
  // Everything this brand or every brand ever had for this style, dropped or not.
  const kept = docs.filter((d) => d.data.key === book.key && (d.data.scope === 'everyone' || d.workspaceId === workspace.id));
  const { doc } = book;
  const locked = lockedWhy(book.key);
  const brands = useDocs('workspace').filter((w) => w.id !== workspace.id);
  const flows = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const always = (ALWAYS_BOOKS as readonly string[]).includes(book.key);
  const followers = flows.flatMap((w) => w.steps.filter((st) => playbooksOf(st).includes(book.key)).map((st) => ({ key: w.key, title: w.title, step: st.title })));
  const [copying, setCopying] = useState<HTMLElement | null>(null);
  const copy = (to: Doc<'workspace'>) => op('playbook_copy', { key: book.key, workspaceId: workspace.id, toWorkspaceId: to.id }, workspace.id)
    .then(() => toast(`Copied to ${to.data.name}.`)).catch(failed).finally(() => setCopying(null));
  const [writing, setWriting] = useState<{ body: string; why: string; everyone: boolean; versions: Record<'workspace' | 'everyone', string> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const save = (input: object) => {
    setSaving(true);
    return op('playbook_save', { key: book.key, workspaceId: workspace.id, ...input }, workspace.id)
      .then(() => { setWriting(null); setVersions(null); setSeen(''); toast('Saved as a new version. Steps that follow it read it from now on.'); })
      .catch(failed)
      .finally(() => setSaving(false));
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const scope = 'workspace' as const;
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
  const remove = () => op('playbook_remove', { key: book.key, workspaceId: workspace.id }, workspace.id).then(() => { toast('Playbook removed. It can be brought back from Removed.'); go('workflows', 'playbooks'); }).catch(failed);
  const shipped = book.shipped;
  const resettable = shipped || (doc?.data.scope === 'workspace' && !book.brandOnly);
  // What would apply without these changes. Undoing back to exactly that means dropping them, not keeping a copy of it.
  const under = doc ? playbooksFor(kept.filter((d) => d.id !== doc.id), doc.data.scope === 'everyone' ? null : workspace.id).find((b) => b.key === book.key) : undefined;
  const first = Boolean(doc) && (under ? doc!.data.before === under.body : doc!.rev === 1);
  const earlier = () => Promise.all(kept.map((d) => op<Version[]>('history', { id: d.id }).then((all) => all.map((v) => ({ ...v, doc: d.id })))))
    .then((all) => setVersions(all.flat().filter((v) => !v.data.off && !(v.doc === doc?.id && v.rev === doc.rev)).sort((a, b) => b.at.localeCompare(a.at))))
    .catch(failed);
  const hasEarlier = kept.some((d) => d.rev > 1);
  const tags = (
    <p className="pb-tags">
      {locked ? <span className="tag"><Icon svg={W.lock} />Locked</span> : doc ? <span className="tag ink">Yours v{doc.rev}</span> : <span className="tag">Default</span>}
      <span>{locked ? 'The same for every brand' : doc ? `${book.shipped ? 'from the default' : book.brandOnly ? 'made here' : 'for every brand'} · changed by ${doc.updatedBy} · ${ago(doc.updatedAt)}` : 'As shipped with the studio'}</span>
      {book.type !== book.key && <span>· a style of {typeName(book.type, playbooksFor(docs, workspace.id)).toLowerCase()}</span>}
    </p>
  );

  if (writing) {
    return (
      <form className="doc-in playbook" onSubmit={submit}>
        <div className="pg-h"><div><h1>{book.title}</h1><p className="doc-l">{book.purpose}</p></div></div>
        <textarea className="nin area body-edit" value={writing.body} onChange={(e) => setWriting({ ...writing, body: e.target.value })} aria-label="Playbook" autoFocus />
        <label className="field"><span>What changed <em>optional</em></span><input className="nin" value={writing.why} onChange={(e) => setWriting({ ...writing, why: e.target.value })} maxLength={600} /></label>
        <p className="limit">Saved for {workspace.data.name} only, as a new version. The studio’s default is kept.</p>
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
        {!locked && (
          <div className="acts">
            {brands.length > 0 && <button type="button" className="btn sm" onClick={(e) => setCopying(e.currentTarget)}>Copy to another brand</button>}
            {resettable && doc && <button type="button" className="btn sm" onClick={() => void reset()}><Icon svg={W.reset} />Reset to default</button>}
            <button type="button" className="btn sm" onClick={start}>Edit</button>
            <button type="button" className="btn sm pri" onClick={ask}>Ask for a change</button>
          </div>
        )}
      </div>
      {tags}
      {locked && <p className="pb-lock"><Icon svg={W.lock} />{locked}</p>}
      <section className="pb-used">
        <b>{always ? 'Read by every agent step' : followers.length ? `Followed by ${followers.length} ${followers.length === 1 ? 'step' : 'steps'}` : 'No step follows it yet'}</b>
        {!always && followers.length > 0 && <div>{followers.slice(0, 12).map((f) => <button type="button" key={`${f.key}/${f.step}`} className="lk" onClick={() => go('workflow', f.key)}>{f.title}: {f.step}</button>)}{followers.length > 12 && <span>and {followers.length - 12} more</span>}</div>}
        {!always && !followers.length && <span>Add it to a step under “Follows these playbooks”, or an agent picks it up when its kind of work comes up.</span>}
      </section>
      {doc && doc.data.changeNote && (
        <section className="changed">
          <b>Last change</b>
          <p>{doc.data.changeNote}</p>
          <Changes key={doc.rev} before={doc.data.before} after={doc.data.body} first={12} />
          <div className="form-f">
            {!first && doc.data.before && <button type="button" className="lk" disabled={saving} onClick={() => void save({ scope: doc.data.scope, version: standing(doc.data.scope), body: doc.data.before, changeNote: `Undid: ${doc.data.changeNote}`.slice(0, 600) })}>Undo this change</button>}
            {resettable && <button type="button" className="lk" onClick={() => void reset()}>{first ? 'Undo this change' : 'Reset to default'}</button>}
            {!shipped && (dropping ? <><button type="button" className="lk" onClick={() => setDropping(false)}>Keep it</button><button type="button" className="lk" onClick={() => void remove()}>{book.brandOnly ? 'Yes, remove it' : 'Yes, remove it for every brand'}</button></>
              : <button type="button" className="lk" onClick={() => setDropping(true)}>Remove this playbook</button>)}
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
      <p className="limit">Playbooks can’t switch off spending approval or your OK. The studio enforces those itself.</p>
      {copying && (
        <Pop anchor={copying} title="Copy to another brand" sub="It gets its own copy of this version. The two are changed apart from then on." onClose={() => setCopying(null)} width={320}>
          <div className="bw kpop"><ul className="pick">{brands.map((b, i) => <li key={b.id}><button type="button" data-first={i === 0 || undefined} onClick={() => void copy(b)}>{b.data.name}<small>{b.data.kind === 'client' ? 'client' : 'brand'}</small></button></li>)}</ul></div>
        </Pop>
      )}
    </div>
  );
}
