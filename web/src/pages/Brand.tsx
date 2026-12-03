// Who this workspace is for. Fields the person is not editing follow along when an agent changes them.
import { useState, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { readSite } from '../lib/tasks.ts';
import { useDocs } from '../lib/store.ts';
import { NoteRow } from '../shell/Learning.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Voice } from './Voice.tsx';
import { Kind } from './WorkspaceForm.tsx';
import { Offered } from '../agent/SavedNote.tsx';
import { Suggested } from '../agent/Suggested.tsx';

const GROUPS: Array<[Data<'note'>['topic'], string]> = [
  ['facts', 'Facts to get right'], ['taste', 'Taste'], ['visual', 'Look'], ['video', 'Video'], ['process', 'How you work'], ['other', 'Everything else'],
];

export function Brand({ workspace }: { workspace: Doc<'workspace'> }) {
  const data = workspace.data;
  const [edits, setEdits] = useState<Partial<Data<'workspace'>>>({});
  const [saving, setSaving] = useState(false);
  const every = useDocs('note', workspace.id);
  const notes = every.filter((n) => n.data.active).slice().reverse();
  const offered = every.filter((n) => n.data.proposed);
  const asked = useDocs('suggestion', workspace.id).filter((s) => s.data.status === 'open' && s.workspaceId === workspace.id);
  const keepAll = async () => {
    try {
      for (const n of offered) await op('note_decide', { id: n.id, rev: n.rev, keep: true }, workspace.id);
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
  return (
    <div className="doc-in">
      <div className="pg-h"><div><h1>{data.name}</h1><p className="doc-l">What every agent knows before it writes a word.</p></div></div>
      {offered.length + asked.length > 0 && (
        <section className="sec">
          <h2>Waiting for your OK <i className="tag">{offered.length + asked.length}</i></h2>
          <div className="offers">
            {asked.map((s) => <Suggested key={s.id} asked={s} />)}
            {offered.map((n) => <Offered key={n.id} note={n} workspace={workspace} />)}
          </div>
          {offered.length > 1 && <button type="button" className="btn sm task" onClick={() => void keepAll()}>Keep all {offered.length}</button>}
        </section>
      )}
      <form className="sec" onSubmit={save}>
        <h2>Basics</h2>
        <label className="field"><span>Name</span><input className="nin" value={now.name} onChange={(e) => edit({ name: e.target.value })} maxLength={120} required /></label>
        <Kind value={now.kind} onChange={(kind) => edit({ kind })} />
        <label className="field"><span>Website <em>optional</em></span><input className="nin" value={now.website} onChange={(e) => edit({ website: e.target.value })} maxLength={300} placeholder="No website yet is fine" inputMode="url" /></label>
        {site && !('website' in edits) && <button type="button" className="btn sm task" disabled={!task.ready || task.busy} onClick={() => task.run(site.label, site.text)}>{site.label}</button>}
        <label className="field"><span>What they do, who it’s for, what makes them different</span><textarea className="nin area" value={now.about} onChange={(e) => edit({ about: e.target.value })} maxLength={4000} rows={6} /></label>
        <label className="field short"><span>Time zone</span><input className="nin" value={now.timezone} onChange={(e) => edit({ timezone: e.target.value })} maxLength={60} /></label>
        <button hidden />
      </form>
      <Voice workspace={workspace} notes={notes.filter((n) => n.data.topic === 'voice')} />
      {GROUPS.map(([topic, title]) => {
        const group = notes.filter((n) => n.data.topic === topic);
        return group.length > 0 && (
          <section className="sec" key={topic}>
            <h2>{title}</h2>
            <div className="notes">{group.map((n) => <NoteRow key={n.id} note={n} workspace={workspace} />)}</div>
          </section>
        );
      })}
      <form className="sec" onSubmit={save}>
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
