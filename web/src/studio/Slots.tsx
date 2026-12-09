// What a piece is made from, on the Board itself: one slot for each role its format names (a presenter, a product, a
// setting). An open required slot is yellow and says what to pick. The person fills it right there with a matching
// Brand asset, a new one to be made, or a file of their own, or leaves an optional one out, and can change it later.
// Nothing is made until every required slot is filled and they press "Use these and make it" at the top right.
import { useRef, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { REAL_ONLY, ROLE_KIND_LABEL, slotState, type Role, type RolePick } from '@studio/shared/roles';
import { op, upload } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { NeedsYou, needsYou } from '../ui/NeedsYou.tsx';
import { useCast } from './Cast.tsx';

type Pick = { role: string; assetIds?: string[]; make?: string; skip?: boolean };
/** How wide the slots stand on the board, so the canvas can keep them clear of the cards. */
export const SLOTS_W = 330;

const kindWord = (role: Role) => ROLE_KIND_LABEL[role.kind].toLowerCase().replace(/, screenshot or recording$/, '');
const ASK: Partial<Record<Role['kind'], string>> = { guidelines: 'Pick the guidelines', brand_kit: 'Pick the brand kit', environment: 'Pick a place' };
/** What an open slot asks of the person, in a few words. */
export const askOf = (role: Role) => ASK[role.kind] ?? `Pick a ${kindWord(role)}`;

function Tile({ asset, on, busy, onClick }: { asset: Doc<'libraryItem'>; on: boolean; busy: boolean; onClick: () => void }) {
  const pic = asset.data.media[0]?.media;
  return (
    <button type="button" className={`sl-tile${on ? ' on' : ''}`} aria-pressed={on} disabled={busy} onClick={onClick} title={asset.data.approved ? asset.data.name : `${asset.data.name} (not approved in Brand yet)`}>
      {pic ? <img src={`/media/${pic}`} alt="" draggable={false} /> : <span className="sl-ini" aria-hidden="true">{asset.data.name.slice(0, 1).toUpperCase()}</span>}
      <span className="sl-n">{asset.data.name}</span>
      {on && <i className="sl-ok" aria-hidden="true"><Icon svg={IC.ok} /></i>}
    </button>
  );
}

function Slot({ project, role, pick, confirmed, assets, busy, send }: {
  project: Doc<'project'>; role: Role; pick: RolePick | undefined; confirmed: boolean; assets: Doc<'libraryItem'>[]; busy: boolean; send: (pick: Pick) => Promise<unknown>;
}) {
  const state = slotState(role, { picks: pick ? { [role.key]: pick } : {}, confirmedAt: confirmed ? 'yes' : '' });
  const fits = assets.filter((a) => a.data.kind === role.kind);
  const real = REAL_ONLY.includes(role.kind);
  const sound = role.kind === 'voice';
  const [changing, setChanging] = useState(false);
  const [making, setMaking] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const chosen = pick?.assetIds ?? [];
  const picking = state === 'open' || state === 'empty' || changing;
  const toggle = (id: string) => {
    const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : role.count === 1 ? [id] : [...chosen, id].slice(0, role.count);
    void send({ role: role.key, assetIds: next }).then(() => role.count === 1 && setChanging(false));
  };
  const ask = (e: FormEvent) => {
    e.preventDefault();
    if ((making ?? '').trim().length < 3) return;
    void send({ role: role.key, make: making!.trim() }).then(() => { setMaking(null); setChanging(false); });
  };
  // A file of their own: a picture becomes a Brand asset of this kind; a voice recording is named for the agent to use.
  const add = async (given: File | undefined) => {
    if (!given) return;
    setAdding(true);
    try {
      const media = await upload(given);
      const name = given.name.replace(/\.\w+$/, '').slice(0, 120) || role.name;
      if (sound || !media.mime.startsWith('image/')) {
        await send({ role: role.key, make: `Their own file: ${name} (media ${media.id}). Use it as it is.`.slice(0, 300) });
      } else {
        const sheet = await op<{ id: string }>('library_save', { workspaceId: project.workspaceId, item: { kind: role.kind, name, isAi: false } }, project.workspaceId!);
        await op('library_picture', { id: sheet.id, media: media.id }, project.workspaceId!);
        await send({ role: role.key, assetIds: [sheet.id] });
      }
      setChanging(false);
    } catch (error) {
      failed(error as Error);
    } finally {
      setAdding(false);
    }
  };
  const named = chosen.map((a) => assets.find((x) => x.id === a)).filter((a): a is Doc<'libraryItem'> => Boolean(a));
  const open = state === 'open';
  return (
    <section className={`slot s-${state}`} aria-label={`${role.name}: ${open ? 'needs picking' : state}`} {...needsYou(open, `${askOf(role)} for ${role.name}`)}>
      <header className="sl-h">
        <b>{role.name}</b>
        <span className="tag">{ROLE_KIND_LABEL[role.kind]}</span>
        <span className="tag">{role.required ? 'Required' : 'Optional'}</span>
      </header>
      {role.for && <p className="sl-for">{role.for}</p>}
      {open && <p className="sl-you"><NeedsYou>{askOf(role)}</NeedsYou></p>}
      {!picking && (
        <div className="sl-now">
          {named.length > 0 && <div className="sl-tiles">{named.map((a) => <Tile key={a.id} asset={a} on busy={busy} onClick={() => setChanging(true)} />)}</div>}
          {pick?.make && <p className="sl-make"><b>{pick.make.startsWith('Their own file:') ? 'Your file' : real ? 'A new one, from your real photos' : 'A new one, made first'}</b> {pick.make.replace(/ \(media [^)]+\)\. Use it as it is\.$/, '').replace(/^Their own file: /, '')}</p>}
          {state === 'skipped' && <p className="sl-make">Left out of this piece.</p>}
          {state === 'suggested' && pick?.why && <p className="sl-why"><b>Suggested by the agent.</b> {pick.why}</p>}
          <button type="button" className="lk" disabled={busy} onClick={() => setChanging(true)}>Change</button>
        </div>
      )}
      {picking && (
        <div className="sl-pick">
          {fits.length > 0
            ? <div className="sl-tiles" role="group" aria-label={`Brand assets that can fill ${role.name}`}>{fits.map((a) => <Tile key={a.id} asset={a} on={chosen.includes(a.id)} busy={busy} onClick={() => toggle(a.id)} />)}</div>
            : <p className="sl-none">Nothing of this kind in <button type="button" className="lk" onClick={() => go('brand', 'assets')}>Brand</button> yet.</p>}
          {making !== null ? (
            <form className="sl-form" onSubmit={ask}>
              <input className="nin" value={making} maxLength={280} autoFocus placeholder={real ? 'What is it? You give its real photos, it is never invented' : 'Who or what should it be?'} aria-label={`What the new ${kindWord(role)} should be`}
                onChange={(e) => setMaking(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setMaking(null); }} />
              <button className="btn sm" disabled={busy || (making ?? '').trim().length < 3}>Ask for it</button>
            </form>
          ) : (
            <div className="sl-acts">
              <button type="button" className="btn sm" disabled={busy} onClick={() => setMaking(pick?.make && !pick.make.startsWith('Their own file:') ? pick.make : '')}><Icon svg={IC.spark} />{real ? 'A new one from real photos' : 'Make a new one'}</button>
              <button type="button" className="btn sm" disabled={busy || adding} onClick={() => file.current?.click()}><Icon svg={IC.add} />{adding ? 'Adding' : sound ? 'Add a recording' : 'Add a file'}</button>
              {!role.required && <button type="button" className="btn sm" disabled={busy} onClick={() => void send({ role: role.key, skip: true }).then(() => setChanging(false))}>Skip it</button>}
              {changing && <button type="button" className="lk" onClick={() => setChanging(false)}>Done</button>}
              <input ref={file} type="file" hidden accept={sound ? 'audio/*' : 'image/png,image/jpeg,image/webp'} onChange={(e) => { void add(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** The slots of a piece's roles, as one object on the Board. Nothing when its format names no roles. */
export function AssetSlots({ project, x, y }: { project: Doc<'project'>; x: number; y: number }) {
  const { roles, cast, assets, format } = useCast(project);
  const [busy, setBusy] = useState(false);
  if (!roles.length) return null;
  const send = (pick: Pick) => {
    setBusy(true);
    return op('piece_cast', { projectId: project.id, picks: [pick] }, project.workspaceId!).catch(failed).finally(() => setBusy(false));
  };
  const open = roles.filter((r) => slotState(r, cast) === 'open').length;
  return (
    <div className="slots" data-bid="slots:board" data-ws="board" style={{ left: x, top: y, width: SLOTS_W }} onPointerDown={(e) => e.stopPropagation()}>
      <div className="sl-top">
        <b>Made from</b>
        <span>{open ? `${open} to pick` : cast.confirmedAt ? 'Confirmed' : 'Ready to use'}</span>
      </div>
      <p className="sl-lead">{format ? `“${format}” needs these. ` : ''}Pick what fills each one for this piece. They are the reference for every picture and clip.</p>
      {roles.map((r) => <Slot key={r.key} project={project} role={r} pick={cast.picks[r.key]} confirmed={Boolean(cast.confirmedAt)} assets={assets} busy={busy} send={send} />)}
    </div>
  );
}
