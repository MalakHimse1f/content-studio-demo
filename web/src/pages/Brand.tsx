// Who this workspace is for: one page, top to bottom, with a way to jump to each part.
// Fields the person is not editing follow along when an agent changes them.
import { useEffect, useState, type FormEvent } from 'react';

import { noteRev, type Data, type Doc } from '@studio/shared/domain';
import { Offered } from '../agent/SavedNote.tsx';
import { Suggested } from '../agent/Suggested.tsx';
import { Accounts } from '../brand/Accounts.tsx';
import { Peers } from '../brand/Peers.tsx';
import { Strategy } from '../brand/Strategy.tsx';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { useDocs } from '../lib/store.ts';
import { readSite } from '../lib/tasks.ts';
import { NoteRow } from '../shell/NoteRow.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Voice } from './Voice.tsx';
import { Kind } from './WorkspaceForm.tsx';

const GROUPS: Array<[Data<'note'>['topic'], string]> = [
  ['facts', 'Facts to get right'], ['taste', 'Taste'], ['visual', 'Look'], ['video', 'Video'], ['process', 'How you work'], ['other', 'Everything else'],
];

const SECTIONS = [['accounts', 'Accounts'], ['strategy', 'Strategy'], ['voice', 'Voice'], ['competitors', 'Competitors'], ['creators', 'Creators'], ['about', 'About'], ['spending', 'Spending']] as const;

const jump = (id: string) => document.getElementById(`b-${id}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });

export function Brand({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const data = workspace.data;
  const [edits, setEdits] = useState<Partial<Data<'workspace'>>>({});
  const [saving, setSaving] = useState(false);
  const every = useDocs('note', workspace.id);
  const notes = every.filter((n) => n.data.active).slice().reverse();
  const offered = every.filter((n) => n.data.proposed);
  const asked = useDocs('suggestion', workspace.id).filter((s) => s.data.status === 'open');
  const keepAll = async () => {
    try {
      for (const n of offered) await op('note_decide', { id: n.id, rev: noteRev(n), keep: true }, workspace.id);
    } catch (error) {
      failed(error as Error);
    }
  };
  const now = { ...data, ...edits };
  const dirty = Object.entries(edits).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(data[k as keyof typeof data]));
  const edit = (patch: Partial<Data<'workspace'>>) => setEdits((e) => ({ ...e, ...patch }));
  const task = useTask(workspace.id, 'brand');
  const site = readSite(workspace);
  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!now.name.trim() || !dirty) return;
    setSaving(true);
    op('workspace_update', { id: workspace.id, patch: edits }, workspace.id)
      .then(() => { setEdits({}); toast('Saved'); })
      .catch(failed)
      .finally(() => setSaving(false));
  };
  // Arriving from elsewhere with something picked brings it into view.
  useEffect(() => {
    if (selected) requestAnimationFrame(() => document.getElementById(`b-${selected}`)?.scrollIntoView({ block: 'nearest' }));
  }, [selected]);
  return (
    <div className="doc-in brandpage">
      <div className="pg-h"><div><h1>{data.name}</h1><p className="doc-l">Who posts, what it is for and how it sounds. Every agent reads this before it writes.</p></div></div>
      <nav className="lchips" aria-label="On this page">{SECTIONS.map(([id, label]) => <button type="button" key={id} className="chip" onClick={() => jump(id)}>{label}</button>)}</nav>
      {offered.length + asked.length > 0 && (
        <section className="bsec">
          <h2>Waiting for your OK <i className="tag">{offered.length + asked.length}</i></h2>
          <div className="offers">
            {asked.map((s) => <Suggested key={s.id} asked={s} />)}
            {offered.map((n) => <Offered key={n.id} note={n} workspace={workspace} />)}
            {offered.length > 1 && <button type="button" className="btn sm all" onClick={() => void keepAll()}>Keep all {offered.length}</button>}
          </div>
        </section>
      )}
      <section className="bsec" id="b-accounts">
        <h2>Accounts</h2>
        <Accounts workspace={workspace} selected={selected} />
      </section>
      <section className="bsec" id="b-strategy">
        <h2>Strategy</h2>
        <p>Once locked, it changes only when you apply a change.</p>
        <Strategy workspace={workspace} />
      </section>
      <section className="bsec" id="b-voice">
        <h2>Voice</h2>
        <p>Checked on every idea, draft and fix.</p>
        <Voice workspace={workspace} notes={notes.filter((n) => n.data.topic === 'voice')} />
      </section>
      <section className="bsec" id="b-competitors">
        <h2>Competitors</h2>
        <Peers workspace={workspace} kind="competitor" selected={selected} />
      </section>
      <section className="bsec" id="b-creators">
        <h2>Creators</h2>
        <p>Borrow how they build a piece, never their footage or words.</p>
        <Peers workspace={workspace} kind="creator" selected={selected} />
      </section>
      <form className="bsec" id="b-about" onSubmit={save}>
        <h2>About</h2>
        <div className="form">
          <label className="field"><span>Name</span><input className="nin" value={now.name} onChange={(e) => edit({ name: e.target.value })} maxLength={120} required /></label>
          <Kind value={now.kind} onChange={(kind) => edit({ kind })} />
          <label className="field"><span>Website <em>optional</em></span><input className="nin" value={now.website} onChange={(e) => edit({ website: e.target.value })} maxLength={300} placeholder="No website yet is fine" inputMode="url" /></label>
          {site && !('website' in edits) && <button type="button" className="btn sm task" disabled={!task.ready || task.busy} onClick={() => task.run(site.label, site.text)}>{site.label}</button>}
          <label className="field"><span>What they do, who it’s for, what makes them different</span><textarea className="nin area" value={now.about} onChange={(e) => edit({ about: e.target.value })} maxLength={4000} rows={6} /></label>
          <label className="field short"><span>Time zone</span><input className="nin" value={now.timezone} onChange={(e) => edit({ timezone: e.target.value })} maxLength={60} /></label>
        </div>
        <button hidden />
      </form>
      {GROUPS.map(([topic, title]) => {
        const group = notes.filter((n) => n.data.topic === topic);
        return group.length > 0 && (
          <section className="bsec" key={topic}>
            <h2>{title}</h2>
            <div className="notes">{group.map((n) => <NoteRow key={n.id} note={n} workspace={workspace} />)}</div>
          </section>
        );
      })}
      <form className="bsec" id="b-spending" onSubmit={save}>
        <h2>Spending</h2>
        <p>Paid images, video and audio always ask you first. A monthly limit stops anything that would pass it.</p>
        <div className="field-row">
          <label className="field short"><span>Monthly limit <em>0 is none</em></span><input className="nin" type="number" min={0} value={now.budget.monthlyLimit} onChange={(e) => edit({ budget: { ...now.budget, monthlyLimit: Math.max(0, Number(e.target.value) || 0) } })} /></label>
          <label className="field short"><span>Counted in</span><input className="nin" value={now.budget.unit} onChange={(e) => edit({ budget: { ...now.budget, unit: e.target.value } })} maxLength={20} /></label>
        </div>
        <button hidden />
      </form>
      <div className={`savebar${dirty ? ' on' : ''}`} inert={!dirty}>
        <span>Unsaved changes</span>
        <button type="button" className="btn sm" onClick={() => setEdits({})}>Discard</button>
        <button type="button" className="btn sm pri" disabled={saving} onClick={() => save()}>Save</button>
      </div>
    </div>
  );
}
