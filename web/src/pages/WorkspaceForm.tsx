// A new brand or client: only the name is needed, everything else can come later.
import { useState, type FormEvent, type ReactNode } from 'react';

import { op } from '../lib/api.ts';
import { chooseWorkspace } from '../lib/workspace.ts';
import { failed } from '../shell/Toasts.tsx';

export function Kind({ value, onChange }: { value: 'brand' | 'client'; onChange: (v: 'brand' | 'client') => void }) {
  return (
    <div className="chips" role="radiogroup" aria-label="Whose is it">
      {(['brand', 'client'] as const).map((k) => <button type="button" key={k} role="radio" aria-checked={value === k} className={`chip${value === k ? ' on' : ''}`} onClick={() => onChange(k)}>{k === 'brand' ? 'My own brand' : 'A client'}</button>)}
    </div>
  );
}

export function WorkspaceForm({ submit, onDone, children }: { submit: string; onDone: () => void; children?: ReactNode }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'brand' | 'client'>('brand');
  const [website, setWebsite] = useState('');
  const [about, setAbout] = useState('');
  const [saving, setSaving] = useState(false);
  const create = (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    op<{ id: string }>('workspace_create', { name: name.trim(), kind, website: website.trim(), about: about.trim(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      .then((made) => { chooseWorkspace(made.id); onDone(); })
      .catch((error) => { failed(error); setSaving(false); });
  };
  return (
    <form className="form" onSubmit={create}>
      <label className="field"><span>Name</span><input className="nin" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus required /></label>
      <Kind value={kind} onChange={setKind} />
      <label className="field"><span>Website <em>optional</em></span><input className="nin" value={website} onChange={(e) => setWebsite(e.target.value)} maxLength={300} placeholder="No website yet is fine" inputMode="url" /></label>
      <label className="field"><span>What they do, in your words <em>optional</em></span><textarea className="nin area" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={4000} rows={3} placeholder="We roast coffee in Leeds. Our buyers brew at home and hate snobbery." /></label>
      <div className="form-f">
        {children}
        <button className="btn pri" disabled={!name.trim() || saving}>{submit}</button>
      </div>
    </form>
  );
}
