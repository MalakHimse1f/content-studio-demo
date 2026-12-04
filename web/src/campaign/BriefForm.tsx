// Starting a campaign from what the person knows: what it is for, who for, how long, where it posts.
// The agent plans the rest. The same form changes the brief later.
import { useMemo, useState, type FormEvent } from 'react';

import { PLATFORMS, type Data, type Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { useDocs } from '../lib/store.ts';
import { dayIn, zoneOf } from '../schedule/when.ts';
import { typeOf } from '@studio/shared/posts';
import { TypePick, usePostTypes } from '../backlog/TypePick.tsx';

export type Brief = Pick<Data<'campaign'>, 'name' | 'goal' | 'audience' | 'from' | 'to' | 'platforms' | 'accountIds' | 'known' | 'postTypes'>;

const LENGTHS: Array<[number, string]> = [[7, '1 week'], [14, '2 weeks'], [28, '4 weeks']];
const plus = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const between = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
/** A name from the first words of what it is for, when the person gives none. */
const named = (goal: string) => {
  const words = goal.replace(/[.:;,].*$/s, '').trim().split(/\s+/).slice(0, 6).join(' ');
  return words ? words[0]!.toUpperCase() + words.slice(1) : 'New campaign';
};

export function BriefForm({ workspace, current, saveLabel, onSave, onCancel }: {
  workspace: Doc<'workspace'>; current?: Brief; saveLabel: string; onSave: (brief: Brief) => Promise<unknown>; onCancel?: () => void;
}) {
  const accounts = useDocs('account', workspace.id).filter((a) => a.workspaceId === workspace.id);
  // Where the accounts post comes first; any other platform is a tap away.
  const theirs = useMemo(() => [...new Set(accounts.flatMap((a) => a.data.platforms.map((p) => p.platform)))], [accounts]);
  const tomorrow = plus(dayIn(Date.now(), zoneOf(workspace)), 1);
  const [goal, setGoal] = useState(current?.goal ?? '');
  const [audience, setAudience] = useState(current?.audience ?? '');
  const [from, setFrom] = useState(current?.from ?? tomorrow);
  const [length, setLength] = useState(current ? between(current.from, current.to) : 14);
  const [platforms, setPlatforms] = useState<Brief['platforms']>(current?.platforms ?? theirs.slice(0, 2));
  const [known, setKnown] = useState(current?.known ?? '');
  const [picked, setPicked] = useState<string[]>(current?.accountIds ?? []);
  const [name, setName] = useState(current?.name ?? '');
  const remembered = usePostTypes(workspace.id);
  const [kinds, setKinds] = useState<Brief['postTypes']>(current?.postTypes?.length ? [...new Set(current.postTypes.map(typeOf))] : remembered.types);
  const [all, setAll] = useState(false);
  const [sending, setSending] = useState(false);
  const shown = all || !theirs.length ? [...PLATFORMS] : [...new Set([...theirs, ...platforms])];
  const to = plus(from, Math.max(length, 1) - 1);
  const ready = goal.trim().length > 3 && /^\d{4}-\d{2}-\d{2}$/.test(from);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    setSending(true);
    onSave({ name: name.trim() || named(goal), goal: goal.trim(), audience: audience.trim(), from, to, platforms, accountIds: picked.filter((id) => accounts.some((a) => a.id === id)), known: known.trim(), postTypes: kinds }).finally(() => setSending(false));
  };
  const toggle = (p: Brief['platforms'][number]) => setPlatforms(platforms.includes(p) ? platforms.filter((x) => x !== p) : [...platforms, p]);

  return (
    <form className="form cp-form" onSubmit={submit}>
      <label className="field">
        <span>What is it for?</span>
        <textarea className="nin area" rows={2} value={goal} onChange={(e) => setGoal(e.target.value)} maxLength={600} placeholder="Launch the winter blend: 600 bags, shipping by the 18th" autoFocus={!current} />
      </label>
      <label className="field">
        <span>Who is it for?</span>
        <input className="nin" value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={600} placeholder="Regulars who already buy beans online" />
      </label>
      <div className="field">
        <span>How long?</span>
        <div className="cp-len">
          <div className="chips" role="group" aria-label="How long">
            {LENGTHS.map(([days, label]) => <button type="button" key={days} className={`rchip${length === days ? ' on' : ''}`} aria-pressed={length === days} onClick={() => setLength(days)}>{label}</button>)}
          </div>
          <label className="cp-from"><small>from</small><input type="date" className="nin" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="Starts" /></label>
          <label className="cp-from"><small>to</small><input type="date" className="nin" value={to} min={from} onChange={(e) => e.target.value && setLength(between(from, e.target.value))} aria-label="Ends" /></label>
        </div>
      </div>
      <div className="field">
        <span>Where does it post?<em>{platforms.length ? '' : 'the agent will choose'}</em></span>
        <div className="chips" role="group" aria-label="Where it posts">
          {shown.map((p) => <button type="button" key={p} className={`rchip${platforms.includes(p) ? ' on' : ''}`} aria-pressed={platforms.includes(p)} onClick={() => toggle(p)}>{PLATFORM_LABEL[p]}</button>)}
          {!all && theirs.length > 0 && theirs.length < PLATFORMS.length && <button type="button" className="lk" onClick={() => setAll(true)}>More</button>}
        </div>
      </div>
      <div className="field">
        <span>What kinds of posts?</span>
        <TypePick value={kinds} onChange={setKinds} />
      </div>
      {accounts.length > 1 && (
        <div className="field">
          <span>Which accounts?<em>{picked.length ? '' : 'any that fit'}</em></span>
          <div className="chips" role="group" aria-label="Which accounts">
            {accounts.map((a) => <button type="button" key={a.id} className={`rchip${picked.includes(a.id) ? ' on' : ''}`} aria-pressed={picked.includes(a.id)} onClick={() => setPicked(picked.includes(a.id) ? picked.filter((x) => x !== a.id) : [...picked, a.id])}>{a.data.name}</button>)}
          </div>
        </div>
      )}
      <label className="field">
        <span>Anything else to know?<em>optional</em></span>
        <textarea className="nin area" rows={2} value={known} onChange={(e) => setKnown(e.target.value)} maxLength={2000} placeholder="$22 for 12 oz. No discounts. The roaster can be filmed on Tuesdays." />
      </label>
      <label className="field short">
        <span>Call it<em>optional</em></span>
        <input className="nin" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={goal ? named(goal) : 'Winter blend launch'} />
      </label>
      <div className="form-f cp-form-f">
        {onCancel && <button type="button" className="btn sm" onClick={onCancel}>Cancel</button>}
        <button className="btn sm pri" disabled={!ready || sending}>{saveLabel}</button>
      </div>
    </form>
  );
}
