import { useState, type FormEvent } from 'react';

import { fromWall, myZone, wallIn } from './when.ts';

/** A date and time in the workspace's zone. */
export function SetTime({ at, zone, label, onSave, onCancel }: { at?: string; zone: string; label: string; onSave: (iso: string) => Promise<unknown>; onCancel: () => void }) {
  const [wall, setWall] = useState(() => wallIn(at ?? new Date(Date.now() + 86_400_000).setMinutes(0, 0, 0), zone));
  const [busy, setBusy] = useState(false);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!wall) return;
    setBusy(true);
    void onSave(fromWall(wall, zone)).finally(() => setBusy(false));
  };
  return (
    <form className="settime" onSubmit={save}>
      <input className="nin" type="datetime-local" value={wall} onChange={(e) => setWall(e.target.value)} aria-label={`Date and time${zone === myZone() ? '' : `, ${zone}`}`} required />
      <button type="button" className="lk" onClick={onCancel}>Cancel</button>
      <button className="btn sm pri" disabled={busy || !wall}>{label}</button>
      {zone !== myZone() && <small>Time in {zone}</small>}
    </form>
  );
}
