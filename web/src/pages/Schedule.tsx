// What goes out and when, across the accounts of one workspace. First what waits on you, each with the
// button that settles it; then the weeks ahead, day by day; then what went out. How often each account posts
// sits behind the Posting plan button in the header.
import { useRef, useState, type DragEvent, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { useTick } from '../lib/now.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { needsOf, type Need } from '../schedule/needs.ts';
import { useMoved } from '../schedule/moved.tsx';
import { usePastedPicture, useScreenshot } from '../schedule/screenshot.ts';
import { TimePop } from '../schedule/TimePop.tsx';
import { addDays, dateIn, dayIn, fullIn, myZone, timeIn, weekdayIn, weekOf, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { useKeptPlace } from '../ui/focus.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { NeedsYou, needsYou } from '../ui/NeedsYou.tsx';

type Slot = Doc<'slot'>;
type Account = Doc<'account'>;
type OpenArticle = (slotId: string, source: HTMLButtonElement) => void;
function openSlot(id: string, selected: boolean, source: HTMLButtonElement, article?: OpenArticle) {
  if (article) article(id, source);
  go('schedule', selected && !article ? '' : id);
}
type Tone = 'you' | 'set' | 'done';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clockWords = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};
const noon = (day: string) => `${day}T12:00:00Z`;

export function slotState(slot: Slot, checkins: Doc<'checkin'>[]): { label: string; tone: Tone } {
  const mine = checkins.filter((c) => c.data.slotId === slot.id);
  if (mine.some((c) => c.data.status === 'review')) return { label: 'Numbers to check', tone: 'you' };
  if (mine.some((c) => c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= Date.now())) return { label: 'Check-in due', tone: 'you' };
  if (slot.data.status === 'posted') return { label: mine.some((c) => c.data.status === 'done') ? 'Posted, checked' : 'Posted', tone: 'done' };
  if (slot.data.status === 'proposed') return { label: 'Needs your yes', tone: 'you' };
  if (Date.parse(slot.data.at) < Date.now()) return { label: 'Did it go out?', tone: 'you' };
  return { label: 'Scheduled', tone: 'set' };
}

/** Which account each workspace's schedule was left showing. */
const chosen = new Map<string, string>();

export function Schedule({ workspace, selected, onArticleSelect }: { workspace: Doc<'workspace'>; selected: string; onArticleSelect?: OpenArticle }) {
  const ws = workspace.id;
  const accounts = useDocs('account', ws).filter((a) => a.workspaceId === ws);
  const [only, setPicked] = useState(() => chosen.get(ws) ?? '');
  const setOnly = (id: string) => { chosen.set(ws, id); setPicked(id); };
  const place = useKeptPlace<HTMLElement>('li.need');
  useTick();
  const mine = (accountId: string | null) => !only || accountId === only;
  const every = useDocs('slot', ws).filter((s) => s.workspaceId === ws && s.data.status !== 'skipped');
  const slots = every.filter((s) => mine(s.data.accountId));
  const projects = useDocs('project', ws).filter((p) => p.workspaceId === ws);
  const checkins = useDocs('checkin', ws).filter((c) => c.workspaceId === ws);
  const plans = useDocs('plan', ws).filter((p) => p.workspaceId === ws);
  const [more, setMore] = useState(false);
  const [planAt, setPlanAt] = useState<HTMLElement | null>(null);
  const zone = zoneOf(workspace);
  const today = dayIn(Date.now(), zone);
  const week = weekOf(today);

  const needs = needsOf(projects.filter((p) => mine(p.data.accountId)), slots, checkins);
  const project = (id: string) => projects.find((p) => p.id === id);
  const account = (id: string | null) => accounts.find((a) => a.id === id);
  const sortedSlots = [...slots].sort((a, b) => a.data.at.localeCompare(b.data.at));
  // From the start of this week on, everything is on the calendar; before it, only what went out.
  const ahead = sortedSlots.filter((s) => weekOf(dayIn(s.data.at, zone)) >= week);
  const before = sortedSlots.filter((s) => s.data.status === 'posted' && weekOf(dayIn(s.data.at, zone)) < week).reverse();
  const weeks = [...new Set(ahead.map((s) => weekOf(dayIn(s.data.at, zone))))];
  if (!weeks.includes(week)) weeks.unshift(week);
  const planned = plans.filter((p) => mine(p.data.accountId)).reduce((n, p) => n + p.data.perWeek, 0);
  const used = accounts.filter((a) => hasWork(a.id, every, projects));
  const next = ahead.find((s) => s.data.status !== 'posted' && Date.parse(s.data.at) >= Date.now());
  // A paste says nothing about which post it is of, so the page takes one only when a single post is asking.
  const waitingFor = needs.filter((n): n is Extract<Need, { kind: 'check' }> => n.kind === 'check' && n.checkin.data.status === 'waiting');
  const pasteTo = !selected && waitingFor.length === 1 ? waitingFor[0]!.id : undefined;
  const nothing = slots.length === 0 && needs.length === 0;
  const earlier = more ? before : before.slice(0, 4);

  return (
    <div className="doc-in sc">
      <div className="pg-h">
        <div><h1>Schedule</h1><p className="doc-l">You post by hand. The studio keeps the times, the files and what to do after.{zone !== myZone() ? ` Times are in ${zone}.` : ''}</p></div>
        <div className="sc-tools">
          {accounts.length > 1 && (
            <Combobox className="sc-acct" label="Show one account" value={only} onChange={setOnly}
              choices={[{ value: '', label: 'Every account' }, ...(used.length ? used : accounts).map((a) => ({ value: a.id, label: a.data.name }))]} />
          )}
          <button type="button" className="btn sm sc-set" onClick={(e) => setPlanAt(planAt ? null : e.currentTarget)} aria-haspopup="dialog" aria-expanded={Boolean(planAt)}>
            <Icon svg={IC.tune} />Posting plan
          </button>
        </div>
      </div>
      {planAt && <Plan anchor={planAt} onClose={() => setPlanAt(null)} workspace={workspace} accounts={accounts.filter((a) => mine(a.id))} plans={plans} only={only ? account(only) : undefined} />}

      {nothing && only ? (
        <div className="kn-none">
          <h3>Nothing for {account(only)?.data.name ?? 'this account'}</h3>
          <button type="button" className="btn sm" onClick={() => setOnly('')}>Show every account</button>
        </div>
      ) : nothing ? (
        <div className="kn-none">
          <h3>Nothing on the schedule yet</h3>
          <p>A piece lands here once you approve its final, ready for a time.</p>
          <button type="button" className="btn sm" onClick={() => go('backlog')}>Go to the backlog</button>
        </div>
      ) : (
        <>
          <section className="sc-sec" aria-label="Needs you" tabIndex={-1} {...place}>
            <h2>Needs you{needs.length > 0 && <em>{needs.length}</em>}</h2>
            {needs.length ? (
              <ul className="need-l">
                {needs.map((n) => <NeedRow key={`${n.kind}-${n.id}`} need={n} account={n.project ? account(n.project.data.accountId) : undefined} zone={zone} selected={'slot' in n && selected === n.slot.id} listens={pasteTo === n.id} onArticleSelect={onArticleSelect} />)}
              </ul>
            ) : (
              <p className="sc-calm">{next ? <>All caught up. Next out: <b>{project(next.data.projectId)?.data.title ?? 'a post'}</b>, {fullIn(next.data.at, zone)}.</> : 'All caught up.'}</p>
            )}
          </section>

          {weeks.map((w) => {
            const list = ahead.filter((s) => weekOf(dayIn(s.data.at, zone)) === w);
            const days = [...new Set(list.map((s) => dayIn(s.data.at, zone)))];
            const name = w === week ? 'This week' : w === addDays(week, 7) ? 'Next week' : `Week of ${dateIn(noon(w), 'UTC')}`;
            return (
              <section className="sc-sec" key={w} aria-label={name}>
                <h2>{name}<span>{dateIn(noon(w), 'UTC')} – {dateIn(noon(addDays(w, 6)), 'UTC')}</span>{planned > 0 && <Pips have={list.length} want={planned} />}</h2>
                {days.length ? (
                  <ol className="ag">
                    {days.map((day) => (
                      <li key={day} className={`ag-day${day === today ? ' today' : ''}${day < today ? ' past' : ''}`}>
                        <div className="ag-d"><b>{day === today ? 'Today' : weekdayIn(noon(day), 'UTC')}</b><small>{dateIn(noon(day), 'UTC')}</small></div>
                        <ol>{list.filter((s) => dayIn(s.data.at, zone) === day).map((s) => <AgendaRow key={s.id} slot={s} project={project(s.data.projectId)} account={account(s.data.accountId)} state={slotState(s, checkins)} zone={zone} selected={selected === s.id} onArticleSelect={onArticleSelect} />)}</ol>
                      </li>
                    ))}
                  </ol>
                ) : <p className="sc-calm">Nothing goes out {w === week ? 'the rest of this week' : 'this week'}.</p>}
              </section>
            );
          })}

          {before.length > 0 && (
            <section className="sc-sec" aria-label="Went out earlier">
              <h2>Went out earlier<span>newest first</span></h2>
              <ol className="ag">
                {earlier.map((s) => (
                  <li key={s.id} className="ag-day past">
                    <div className="ag-d"><b>{weekdayIn(s.data.postedAt ?? s.data.at, zone)}</b><small>{dateIn(s.data.postedAt ?? s.data.at, zone)}</small></div>
                    <ol><AgendaRow slot={s} project={project(s.data.projectId)} account={account(s.data.accountId)} state={slotState(s, checkins)} zone={zone} selected={selected === s.id} onArticleSelect={onArticleSelect} /></ol>
                  </li>
                ))}
              </ol>
              {before.length > 4 && <div className="sc-more"><button type="button" className="btn sm" onClick={() => setMore(!more)}>{more ? 'Show fewer' : `Show all ${before.length}`}</button></div>}
            </section>
          )}
        </>
      )}
    </div>
  );
}

const hasWork = (id: string, slots: Slot[], projects: Doc<'project'>[]) => slots.some((s) => s.data.accountId === id) || projects.some((p) => p.data.stage === 'done' && p.data.accountId === id);

/** Posts this week against the plan, as dots. */
function Pips({ have, want }: { have: number; want: number }) {
  const shown = Math.min(Math.max(have, want), 14);
  return (
    <span className="pips" aria-label={`${have} of ${want} planned`} title={`${have} of ${want} planned`}>
      {Array.from({ length: shown }, (_, i) => <i key={i} className={i < have ? (i < want ? 'on' : 'over') : ''} />)}
      <small>{have} of {want}</small>
    </span>
  );
}

function AgendaRow({ slot, project, account, state, zone, selected, onArticleSelect }: { slot: Slot; project: Doc<'project'> | undefined; account: Account | undefined; state: ReturnType<typeof slotState>; zone: string; selected: boolean; onArticleSelect?: OpenArticle }) {
  const posted = slot.data.status === 'posted';
  const about = [PLATFORM_LABEL[slot.data.platform], project ? FORMAT_LABEL[project.data.format] : '', account?.data.name].filter(Boolean).join(' · ');
  const moved = useMoved(slot);
  const timed = posted ? '' : slot.data.previous ? 'moved by an agent' : moved ? `moved by ${moved.by === 'you' ? 'you' : 'an agent'}` : slot.data.by === 'agent' ? 'time by an agent' : '';
  const was = slot.data.previous?.at ?? moved?.from;
  return (
    <li>
      <button type="button" className={`ag-r${selected ? ' sel' : ''}${posted ? ' out' : ''}`} aria-current={selected || undefined} {...needsYou(state.tone === 'you', state.label)}
        onClick={(e) => openSlot(slot.id, selected, e.currentTarget, project?.data.format === 'blog_post' ? onArticleSelect : undefined)}>
        <span className="ag-tm">{timeIn(posted ? slot.data.postedAt ?? slot.data.at : slot.data.at, zone)}</span>
        <span className="fi"><Icon svg={formatIcon(project?.data.format ?? 'image_post')} /></span>
        <span className="ag-t"><b>{project?.data.title ?? 'A removed piece'}</b><small>{about}{timed ? <em title={was ? `Was ${fullIn(was, zone)}` : undefined}>{timed.endsWith('agent') && <Icon svg={IC.spark} />}{timed}</em> : null}</small></span>
        {state.tone === 'you' ? <NeedsYou>{state.label}</NeedsYou> : <span className={`mk ${state.tone}`}><i aria-hidden="true" />{state.label}</span>}
      </button>
    </li>
  );
}

/** One thing that waits on the person, said plainly, with the buttons that settle it. */
function NeedRow({ need: n, account, zone, selected, listens, onArticleSelect }: { need: Need; account: Account | undefined; zone: string; selected: boolean; listens: boolean; onArticleSelect?: OpenArticle }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [sending, setSending] = useState(false);
  const ws = (n.kind === 'time' ? n.project : n.slot).workspaceId!;
  const title = n.project?.data.title ?? 'A removed piece';
  const open = (source: HTMLButtonElement) => {
    if (n.kind === 'time') return go('project', n.project.id);
    openSlot(n.slot.id, selected, source, n.project?.data.format === 'blog_post' ? onArticleSelect : undefined);
  };
  const run = (name: string, input: Record<string, unknown>, then?: () => void) => {
    setSending(true);
    op(name, input, ws).then(then).catch(failed).finally(() => setSending(false));
  };

  let line = '';
  let why = '';
  let acts: ReactNode = null;
  if (n.kind === 'late') {
    line = `Was due ${fullIn(n.slot.data.at, zone)}. Did it go out?`;
    acts = <>
      <button type="button" className="btn sm" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} aria-haspopup="dialog" aria-expanded={Boolean(anchor)}>Move it</button>
      <button type="button" className="btn sm pri" disabled={sending} onClick={() => run('slot_posted', { id: n.slot.id }, () => { go('schedule', n.slot.id); toast('Marked posted. Add the link beside it.', { label: 'Undo', run: () => void op('slot_posted', { id: n.slot.id, undo: true }, ws).catch(failed) }); })}>Mark posted</button>
    </>;
  } else if (n.kind === 'yes') {
    const was = n.slot.data.previous;
    line = was ? `An agent suggests ${fullIn(n.slot.data.at, zone)} instead of ${fullIn(was.at, zone)}.` : `An agent suggests ${fullIn(n.slot.data.at, zone)}.`;
    why = n.slot.data.reason;
    acts = <>
      {was
        ? <button type="button" className="btn sm" disabled={sending} onClick={() => run('slot_save', { id: n.slot.id, revert: true })}>Keep {dayIn(was.at, zone) === dayIn(n.slot.data.at, zone) ? '' : `${weekdayIn(was.at, zone)} `}{timeIn(was.at, zone)}</button>
        : <button type="button" className="btn sm" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} aria-haspopup="dialog" aria-expanded={Boolean(anchor)}>Change</button>}
      <button type="button" className="btn sm pri" disabled={sending} onClick={() => run('slot_save', { id: n.slot.id, approve: true }, () => toast('Approved'))}>Approve</button>
    </>;
  } else if (n.kind === 'check') {
    const reading = n.checkin.data.status === 'review';
    line = reading ? (n.checkin.data.metrics.length ? 'Numbers read from your screenshot. Check them before agents learn from them.' : 'Nothing could be read from the screenshot.') : `Posted ${fullIn(n.slot.data.postedAt ?? n.slot.data.at, zone)}. How did it do? ${listens ? 'Paste or drop' : 'Add or drop'} a screenshot of its insights.`;
    acts = reading
      ? <button type="button" className="btn sm pri" onClick={() => go('schedule', n.slot.id)}>Check the numbers</button>
      : <Screenshot checkin={n.checkin} slot={n.slot} project={n.project} listens={listens} />;
  } else {
    line = 'Approved. It has no time yet.';
    acts = <button type="button" className="btn sm pri" onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} aria-haspopup="dialog" aria-expanded={Boolean(anchor)}>Schedule</button>;
  }
  const format = n.project?.data.format ?? 'image_post';
  const label = n.kind === 'late' ? 'Time passed' : n.kind === 'yes' ? 'Needs your yes' : n.kind === 'check' ? (n.checkin.data.status === 'review' ? 'Numbers to check' : 'Check-in due') : 'No time yet';

  return (
    <li className={`need${selected ? ' sel' : ''}`} data-kind={n.kind} {...needsYou(true, label)}>
      <span className="fi"><Icon svg={formatIcon(format)} /></span>
      <div className="need-t">
        <button type="button" aria-current={selected || undefined} onClick={(e) => open(e.currentTarget)}>{title}</button>
        <small><NeedsYou>{label}</NeedsYou>{account ? <span>{account.data.name}</span> : null}</small>
        <p>{line}</p>
        {why && <p className="need-why">{why}</p>}
      </div>
      <div className="need-a">{acts}</div>
      {anchor && n.kind === 'time' && (
        <TimePop anchor={anchor} title="When should it go out?" sub={title} zone={zone} saveLabel="Schedule" onClose={() => setAnchor(null)}
          onSave={(at) => op<{ id: string }>('slot_save', { projectId: n.project.id, at }, ws).then((s) => { toast('Scheduled'); go('schedule', s.id); })}
          agent={{ project: n.project, place: 'schedule' }} />
      )}
      {anchor && (n.kind === 'late' || n.kind === 'yes') && (
        <TimePop anchor={anchor} title={n.kind === 'late' ? 'Move it to' : 'Pick another time'} sub={title} zone={zone} at={n.kind === 'yes' ? n.slot.data.at : undefined} saveLabel="Move" onClose={() => setAnchor(null)}
          onSave={(at) => op('slot_save', { id: n.slot.id, at }, ws).then(() => toast('Moved'))} />
      )}
    </li>
  );
}

/** Adding the insights screenshot from the row: chosen, pasted anywhere on the page, or dropped on the row. */
function Screenshot({ checkin, slot, project, listens }: { checkin: Doc<'checkin'>; slot: Slot; project: Doc<'project'> | undefined; listens: boolean }) {
  const { take, sending } = useScreenshot(checkin, project);
  const file = useRef<HTMLInputElement>(null);
  const add = (given: File | undefined) => { if (given) void take(given).then(() => go('schedule', slot.id)); };
  usePastedPicture(listens, add);
  const [over, setOver] = useState(false);
  const drop = {
    onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files[0]); },
  };
  return (
    <span className={`need-shot${over ? ' over' : ''}`} {...drop}>
      <button type="button" className="btn sm pri" disabled={sending} onClick={() => file.current?.click()}>{sending ? 'Adding it…' : 'Add a screenshot'}</button>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} />
    </span>
  );
}

/** How often each account posts, and whether an agent's time counts at once or waits for a yes. Opens from the header. */
function Plan({ anchor, onClose, workspace, accounts, plans, only }: { anchor: HTMLElement; onClose: () => void; workspace: Doc<'workspace'>; accounts: Account[]; plans: Doc<'plan'>[]; only: Account | undefined }) {
  const task = useTask(workspace.id, 'schedule');
  const label = 'Plan how often each account posts';
  const asks = workspace.data.scheduling === 'ask';
  const setMode = (scheduling: 'agent' | 'ask') => void op('workspace_update', { id: workspace.id, patch: { scheduling } }, workspace.id).catch(failed);
  const lines = accounts.flatMap((a) => a.data.platforms.map((p) => ({ account: a, platform: p.platform, plan: plans.find((x) => x.data.accountId === a.id && x.data.platform === p.platform) })));
  // The reason an agent gave stays, marked as no longer being the whole story.
  const yours = 'Count set by you.';
  const why = (before: string | undefined) => [yours, (before ?? '').replace(yours, '').trim()].filter(Boolean).join(' ').slice(0, 900);
  const set = (line: (typeof lines)[number], perWeek: number) => void op('plan_save', { accountId: line.account.id, platform: line.platform, perWeek, times: line.plan?.data.times ?? [], reason: why(line.plan?.data.reason) }, workspace.id).catch(failed);
  return (
    <Pop anchor={anchor} title="Posting plan" sub={only ? `For ${only.data.name}` : 'How often each account posts'} onClose={onClose} width={440} align="start">
      <div className="pl" tabIndex={-1} data-first>
        {lines.length > 0 && (
          <ul>
            {lines.map((line) => {
              const n = line.plan?.data.perWeek;
              const name = `${line.account.data.name} on ${PLATFORM_LABEL[line.platform]}`;
              return (
                <li key={`${line.account.id}-${line.platform}`}>
                  <div>
                    <b>{line.account.data.name}<em>{PLATFORM_LABEL[line.platform]}</em></b>
                    {line.plan?.data.times.length ? <small className="m">{line.plan.data.times.map((t) => `${WEEKDAYS[t.day]} ${clockWords(t.time)}`).join(' · ')}</small> : null}
                    <small>{line.plan?.data.reason || 'Not planned yet.'}</small>
                  </div>
                  <span className="stp" role="group" aria-label={`Posts a week, ${name}`}>
                    <button type="button" onClick={() => set(line, Math.max(0, (n ?? 1) - 1))} disabled={n === 0} aria-label={`Fewer posts for ${name}`}>−</button>
                    <b>{n ?? '–'}</b>
                    <button type="button" onClick={() => set(line, Math.min(70, (n ?? 0) + 1))} aria-label={`More posts for ${name}`}>+</button>
                    <small>a week</small>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <div className="pl-mode">
          <div><b>Times an agent picks</b><small>{asks ? 'Wait for your yes before they count.' : 'Count straight away. You can still move them.'}</small></div>
          <div className="seg" role="radiogroup" aria-label="Times an agent picks">
            <button type="button" role="radio" aria-checked={!asks} onClick={() => setMode('agent')}>Count at once</button>
            <button type="button" role="radio" aria-checked={asks} onClick={() => setMode('ask')}>Ask me first</button>
          </div>
        </div>
        {lines.length > 0 && (
          <div className="fly-a">
            <button type="button" className="btn sm" disabled={!task.ready || task.busy} onClick={() => void task.run(label, `${label} for ${workspace.data.name}. Read schedule_get, strategy_get, the accounts and any confirmed check-ins. For each account and platform, save with plan_save how many posts a week it can keep up and which days and times, with a reason that says what it rests on: something you read, our own numbers, or a rule of thumb. Then say in two sentences what you are least sure of.`)}>
              <Icon svg={IC.spark} />{task.doing(label) ? 'Planning' : 'Have an agent plan it'}
            </button>
          </div>
        )}
      </div>
    </Pop>
  );
}
