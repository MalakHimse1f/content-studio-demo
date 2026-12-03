// Who this workspace is for. Fields the person is not editing follow along when an agent changes them.
import { useState, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { readSite } from '../lib/tasks.ts';
import { useDocs } from '../lib/store.ts';
import { NoteRow } from '../shell/Learning.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Kind } from './WorkspaceForm.tsx';

export function Brand({ workspace }: { workspace: Doc<'workspace'> }) {
  const data = workspace.data;
  const [edits, setEdits] = useState<Partial<Data<'workspace'>>>({});
  const [saving, setSaving] = useState(false);
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active && n.data.topic === 'facts').slice().reverse();
  const now = { ...data, ...edits };
  const dirty = Object.entries(edits).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(data[k as keyof typeof data]));
  const edit = (patch: Partial<Data<'workspace'>>) => setEdits((e) => ({ ...e, ...patch }));
  const task = useTask(workspace.id, 'brand');
  const site = readSite(workspace);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!now.name.trim()) return;
    setSaving(true);
    op('workspace_update', { id: workspace.id, patch: edits }, workspace.id)
      .then(() => { setEdits({}); toast('Saved'); })
      .catch(failed)
      .finally(() => setSaving(false));
  };
  return (
    <form className="doc-in" onSubmit={save}>
      <div className="pg-h"><div><h1>{data.name}</h1><p className="doc-l">What every agent knows before it writes a word.</p></div></div>
      <section className="sec">
        <h2>Basics</h2>
        <label className="field"><span>Name</span><input className="nin" value={now.name} onChange={(e) => edit({ name: e.target.value })} maxLength={120} required /></label>
        <Kind value={now.kind} onChange={(kind) => edit({ kind })} />
        <label className="field"><span>Website <em>optional</em></span><input className="nin" value={now.website} onChange={(e) => edit({ website: e.target.value })} maxLength={300} placeholder="No website yet is fine" inputMode="url" /></label>
        {site && !('website' in edits) && <button type="button" className="btn sm task" disabled={!task.ready || task.busy} onClick={() => task.run(site.label, site.text)}>{site.label}</button>}
        <label className="field"><span>What they do, who it’s for, what makes them different</span><textarea className="nin area" value={now.about} onChange={(e) => edit({ about: e.target.value })} maxLength={4000} rows={6} /></label>
        <label className="field short"><span>Time zone</span><input className="nin" value={now.timezone} onChange={(e) => edit({ timezone: e.target.value })} maxLength={60} /></label>
      </section>
      {notes.length > 0 && (
        <section className="sec">
          <h2>Facts agents have saved</h2>
          <div className="notes">{notes.map((n) => <NoteRow key={n.id} note={n} workspace={workspace} />)}</div>
        </section>
      )}
      <section className="sec">
        <h2>Spending</h2>
        <p>Paid images, video and audio always ask you first. A monthly limit stops anything that would pass it.</p>
        <div className="field-row">
          <label className="field short"><span>Monthly limit <em>0 is none</em></span><input className="nin" type="number" min={0} value={now.budget.monthlyLimit} onChange={(e) => edit({ budget: { ...now.budget, monthlyLimit: Math.max(0, Number(e.target.value) || 0) } })} /></label>
          <label className="field short"><span>Counted in</span><input className="nin" value={now.budget.unit} onChange={(e) => edit({ budget: { ...now.budget, unit: e.target.value } })} maxLength={20} /></label>
        </div>
      </section>
      <div className={`savebar${dirty ? ' on' : ''}`} inert={!dirty}>
        <span>Unsaved changes</span>
        <button type="button" className="btn sm" onClick={() => setEdits({})}>Discard</button>
        <button className="btn sm pri" disabled={saving}>Save</button>
      </div>
    </form>
  );
}
