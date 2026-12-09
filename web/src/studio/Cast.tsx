// Roles on a piece: which Brand asset fills each role its format names. Shown on the piece and changeable there. The
// studio asks for it, here, before anything is made: a required role still open, or picks not yet confirmed, stop
// the making and open this instead.
import { useEffect, useState } from 'react';
import type { Doc } from '@studio/shared/domain';
import { castHold, castOf, filled, openRoles, REAL_ONLY, ROLE_KIND_LABEL, type Role, type RolePick } from '@studio/shared/roles';
import { workflowsFor } from '@studio/shared/workflows';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';

/** The roles of a piece's format, what fills each, and why nothing can be made yet (or ''). */
export function useCast(project: Doc<'project'>) {
  const ws = project.workspaceId!;
  const flow = workflowsFor(useDocs('workflow', ws), ws).find((w) => w.key === project.data.workflowKey);
  const assets = useDocs('libraryItem', ws).filter((a) => a.workspaceId === ws);
  const roles: Role[] = flow?.roles ?? [];
  const cast = castOf(project.data);
  return { roles, cast, assets, format: flow?.title ?? '', hold: castHold(roles, cast, flow?.title ?? '') };
}

const MAKE = '__make', SKIP = '__skip', NONE = '';

function RoleRow({ role, pick, assets, busy, send }: {
  role: Role; pick: RolePick | undefined; assets: Doc<'libraryItem'>[]; busy: boolean;
  send: (pick: { role: string; assetIds?: string[]; make?: string; skip?: boolean }) => void;
}) {
  const fits = assets.filter((a) => a.data.kind === role.kind);
  const real = REAL_ONLY.includes(role.kind);
  const [making, setMaking] = useState<string | null>(pick?.make ? pick.make : null);
  useEffect(() => { setMaking(pick?.make ? pick.make : null); }, [pick?.make]);
  const chosen = pick?.assetIds ?? [];
  const value = making !== null ? MAKE : pick?.skipped ? SKIP : chosen[0] ?? NONE;
  const choose = (v: string) => {
    if (v === MAKE) return setMaking(pick?.make ?? '');
    setMaking(null);
    if (v === SKIP) return send({ role: role.key, skip: true });
    send({ role: role.key, assetIds: v ? [v, ...chosen.slice(1).filter((x) => x !== v)] : [] });
  };
  const more = fits.filter((a) => !chosen.includes(a.id));
  const done = filled(role, { picks: pick ? { [role.key]: pick } : {}, confirmedAt: '' });
  return (
    <div className="role-row">
      <div className="rr-top"><b>{role.name}</b><span className="tag">{ROLE_KIND_LABEL[role.kind]}</span><span className={`tag${role.required && !done ? ' warn' : ''}`}>{role.required ? 'Required' : 'Optional'}</span></div>
      {role.for && <p className="rr-for">{role.for}</p>}
      <div className="rr-picks">
        <select value={value} disabled={busy} aria-label={`What fills ${role.name}`} onChange={(e) => choose(e.target.value)}>
          <option value={NONE}>{fits.length ? 'Pick from Brand' : `Nothing of this kind in Brand yet`}</option>
          {fits.map((a) => <option key={a.id} value={a.id}>{a.data.name}{a.data.approved ? '' : ' (draft)'}</option>)}
          <option value={MAKE}>{real ? 'Add a new one from real photos' : 'Make a new one'}</option>
          {!role.required && <option value={SKIP}>Skip it for this piece</option>}
        </select>
        {chosen.slice(1).map((a) => <span className="tag" key={a}>{assets.find((x) => x.id === a)?.data.name ?? 'Removed'}<button type="button" className="lk" disabled={busy} onClick={() => send({ role: role.key, assetIds: chosen.filter((x) => x !== a) })}>Remove</button></span>)}
        {making === null && chosen.length > 0 && chosen.length < role.count && more.length > 0 && (
          <select value="" disabled={busy} aria-label={`Add another to ${role.name}`} onChange={(e) => e.target.value && send({ role: role.key, assetIds: [...chosen, e.target.value] })}>
            <option value="">Add another</option>{more.map((a) => <option key={a.id} value={a.id}>{a.data.name}</option>)}
          </select>
        )}
      </div>
      {making !== null && (
        <form className="rr-picks" onSubmit={(e) => { e.preventDefault(); if (making.trim().length >= 3) send({ role: role.key, make: making.trim() }); }}>
          <input type="text" value={making} maxLength={300} autoFocus={!pick?.make} placeholder={real ? 'What is it? The agent asks you for its real photos or capture and builds the sheet. It is never invented.' : 'Who or what should it be? The agent makes its sheet first, for you to approve.'} aria-label="What the new one should be" onChange={(e) => setMaking(e.target.value)} />
          <button className="btn sm" disabled={busy || making.trim().length < 3 || making.trim() === pick?.make}>Ask for it</button>
        </form>
      )}
      {pick?.by === 'agent' && done && <p className="rr-why"><b>Suggested by the agent.</b> {pick.why}</p>}
      {!fits.length && making === null && <p className="rr-why">Add one under <button type="button" className="lk" onClick={() => go('brand', 'assets')}>Brand, Assets</button>, {real ? 'or add a new one from real photos. It is never invented.' : 'or ask for a new one to be made.'}</p>}
    </div>
  );
}

/** The roles of a piece and what fills them, to read and change. `onConfirmed` runs once the person says these are the ones. */
export function Cast({ project, onConfirmed, bare }: { project: Doc<'project'>; onConfirmed?: () => void; bare?: boolean }) {
  const { roles, cast, assets, format } = useCast(project);
  const [busy, setBusy] = useState(false);
  if (!roles.length) return null;
  const call = (input: object, then?: () => void) => {
    setBusy(true);
    return op('piece_cast', { projectId: project.id, ...input }, project.workspaceId!).then(() => then?.()).catch(failed).finally(() => setBusy(false));
  };
  const open = openRoles(roles, cast);
  return (
    <section className={bare ? 'roles' : 'in-sec roles'} aria-label="Roles">
      {!bare && <div className="roles-h"><h3>Roles</h3><span>what fills each for this piece</span></div>}
      {!bare && <p className="limit">“{format}” names these roles. You pick which Brand asset fills each one for this piece. Nothing is made until you confirm.</p>}
      {roles.map((r) => <RoleRow key={r.key} role={r} pick={cast.picks[r.key]} assets={assets} busy={busy} send={(pick) => void call({ picks: [pick] })} />)}
      <div className="cast-acts">
        <span className="mono">{open.length ? `Still to pick: ${open.map((r) => r.name).join(', ')}` : cast.confirmedAt ? 'Confirmed. Change any of them and you are asked again.' : 'Not confirmed yet'}</span>
        <span className="grow" />
        {(!cast.confirmedAt || onConfirmed) && <button type="button" className="btn sm pri" disabled={busy || open.length > 0} onClick={() => void (cast.confirmedAt ? Promise.resolve(onConfirmed?.()) : call({ confirm: true }, () => { toast('Confirmed. These are what the piece is made from.'); onConfirmed?.(); }))}>{onConfirmed ? 'Use these and make it' : 'These are the ones'}</button>}
      </div>
    </section>
  );
}

// ---- The studio asks before anything is made --------------------------------------------------------------------

type Held = { projectId: string; then: () => void; cancel: () => void };
let ask: ((held: Held) => void) | null = null;

/** Runs `then` once the piece's roles are filled and confirmed: straight away when they are, after asking when not. */
export function whenCast(project: { id: string } | undefined, hold: string, then: () => void, cancel: () => void = () => {}): void {
  if (!project || !hold || !ask) return then();
  ask({ projectId: project.id, then, cancel });
}

/** The dialog that asks which Brand asset fills each role, when making is about to start. Mounted once. */
export function CastHost() {
  const [held, setHeld] = useState<Held | null>(null);
  useEffect(() => { ask = setHeld; return () => { ask = null; }; }, []);
  const project = useDoc('project', held?.projectId);
  useEffect(() => {
    if (!held) return;
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { held.cancel(); setHeld(null); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [held]);
  if (!held || !project) return null;
  return (
    <div className="cast-veil" onClick={(e) => { if (e.target === e.currentTarget) { held.cancel(); setHeld(null); } }}>
      <div className="cast-box bw" role="dialog" aria-modal="true" aria-label="Pick what fills each role">
        <h2>What is this piece made from?</h2>
        <p>Before anything is made or priced, pick which Brand asset fills each role of the format. They are used as the reference for every picture and clip. You can change them later under Piece.</p>
        <Cast bare project={project} onConfirmed={() => { const go = held.then; setHeld(null); go(); }} />
        <div className="cast-acts"><button type="button" className="lk" onClick={() => { held.cancel(); setHeld(null); }}>Not now</button></div>
      </div>
    </div>
  );
}
