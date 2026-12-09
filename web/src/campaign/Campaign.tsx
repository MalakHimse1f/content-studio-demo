// One campaign: what ties it together, its pieces in the order they go out, where each one is,
// what waits on the person, and how it did. Planning and changes are asked for in the pane beside it.
import { useEffect, useMemo, useRef, useState } from 'react';

import { held, piecesOf, planTask, resultsOf, unreplaced, type Piece } from '@studio/shared/campaign';
import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { typesInWords } from '@studio/shared/posts';
import { Dots, LiveStatus } from '../agent/Activity.tsx';
import { decideIdea } from '../idea/Decide.tsx';
import { figures } from '../idea/figures.ts';
import { answerWords, Questions } from '../idea/Questions.tsx';
import { NeedsYou, needsYou } from '../ui/NeedsYou.tsx';
import { Reason } from '../idea/Reason.tsx';
import { Strip } from '../idea/Sketch.tsx';
import { useTask, useThread } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { compact } from '../lib/format.ts';
import { useTick } from '../lib/now.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { RecordSection } from '../records/Records.tsx';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { watch } from '../research/watching.ts';
import { TimePop } from '../schedule/TimePop.tsx';
import { dateIn, dayIn, timeIn, weekdayIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { Menu } from '../ui/Menu.tsx';
import { Pop } from '../ui/Pop.tsx';
import { AddIdea } from './AddIdea.tsx';
import { BriefForm } from './BriefForm.tsx';
import { days, noon, range, short, shownDay } from './dates.ts';

/** How a piece's place is marked, the same way the backlog marks it. */
const toneOf = (p: Piece) => (p.needs ? 'you' : p.stand === 'turned' || p.stand === 'gone' ? 'away' : p.stand === 'making' ? 'going' : 'set');

const posts = (n: number) => (n === 1 ? 'post' : 'posts');

/** The brief's own words, less the part the heading already says. */
function beyond(goal: string, name: string) {
  const g = goal.trim();
  if (!g.toLowerCase().startsWith(name.trim().toLowerCase())) return g;
  const rest = g.slice(name.trim().length);
  if (rest && !/^\s*[.:;,–—-]/.test(rest)) return g;
  const more = rest.replace(/^[\s.:;,–—-]+/, '');
  return more ? more[0]!.toUpperCase() + more.slice(1) : '';
}

/** The groups the at-a-glance bar counts. */
const GROUPS: Array<[string, (p: Piece) => boolean]> = [
  ['to decide', (p) => p.stand === 'decide'],
  ['being made', (p) => p.stand === 'making'],
  ['ready', (p) => p.stand === 'approved' || p.stand === 'yes' || p.stand === 'scheduled' || p.stand === 'late'],
  ['out', (p) => p.stand === 'posted' || p.stand === 'check'],
];

export function Campaign({ workspace, campaign }: { workspace: Doc<'workspace'>; campaign: Doc<'campaign'> }) {
  const ws = workspace.id;
  const place = `campaign:${campaign.id}`;
  const concepts = useDocs('concept', ws);
  const projects = useDocs('project', ws);
  const slots = useDocs('slot', ws);
  const checkins = useDocs('checkin', ws);
  const accounts = useDocs('account', ws);
  const docs = useStudio((s) => s.docs);
  const providers = useStudio((s) => s.providers);
  const thread = useThread(ws, place);
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const task = useTask(ws, place);
  const [editing, setEditing] = useState(false);
  const [doomed, setDoomed] = useState(false);
  const [adding, setAdding] = useState<HTMLElement | null>(null);
  const [keeping, setKeeping] = useState(false);
  useTick();
  const c = campaign.data;
  const zone = zoneOf(workspace);
  // In the order they really go out: a time on the schedule, or the day it went, comes before the day first planned.
  const pieces = useMemo(() => piecesOf(campaign, { concepts, projects, slots, checkins }).sort((a, b) => shownDay(a, zone).localeCompare(shownDay(b, zone))), [campaign, concepts, projects, slots, checkins, zone]);
  const live = pieces.filter((p) => p.stand !== 'turned' && p.stand !== 'gone');
  const results = resultsOf(pieces);
  const waiting = pieces.filter((p) => p.needs);
  const turned = unreplaced(pieces);
  const undecided = pieces.filter((p) => p.stand === 'decide' && p.concept);
  const posting = [...new Set(live.map((p) => p.concept?.data.accountId).filter(Boolean))] as string[];
  const only = posting.length === 1 ? accounts.find((a) => a.id === posting[0])?.data.name : undefined;
  const said = beyond(c.goal, c.name);
  const keepAll = async () => {
    setKeeping(true);
    const done: string[] = [];
    try {
      for (const p of undecided) {
        await op('concept_decide', { id: p.conceptId, decision: 'keep' }, ws);
        done.push(p.conceptId);
      }
    } catch (error) {
      failed(error);
    }
    setKeeping(false);
    if (done.length) toast(`Kept ${done.length}. They’re in Making.`, { label: 'Undo', run: () => void Promise.all(done.map((id) => op('concept_decide', { id, decision: 'reopen' }, ws))).catch(failed) });
  };
  const sources = c.captureIds.map((id) => docs.get(id) as Doc<'capture'> | undefined).filter((s): s is Doc<'capture'> => Boolean(s));
  const agent = providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent';
  const planning = Boolean(activity);
  const today = dayIn(Date.now(), zone);
  const plan = () => task.run(planTask(campaign, workspace.data.name));
  const where = c.platforms.map((p) => PLATFORM_LABEL[p]).join(', ');
  const list = useRef<HTMLOListElement>(null);
  const jump = (conceptId: string) => {
    const row = list.current?.querySelector<HTMLElement>(`[data-id="${conceptId}"]`);
    row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    row?.classList.add('flash');
    setTimeout(() => row?.classList.remove('flash'), 1200);
  };

  if (editing) {
    return (
      <div className="doc-in cp">
        <div className="pg-h"><div><h1>Change the brief</h1><p className="doc-l">Pieces without a time on the schedule move with the dates. Ask for anything else beside the plan.</p></div></div>
        <BriefForm workspace={workspace} current={c} saveLabel="Save" onCancel={() => setEditing(false)}
          onSave={(brief) => op('campaign_save', { id: campaign.id, ...brief }, ws).then(() => { setEditing(false); toast('Saved'); }).catch(failed)} />
      </div>
    );
  }

  return (
    <div className="doc-in cp">
      <div className="pg-h">
        <div className="cp-head">
          <span className="cp-eye">Campaign · {range(c.from, c.to)}{where ? ` · ${where}` : ''}{only ? ` · ${only}` : ''}{c.postTypes.length ? ` · ${typesInWords(c.postTypes).replace(/^./, (l) => l.toUpperCase())}` : ''}</span>
          <h1>{c.name}</h1>
          {said && <p className="doc-l">{said}</p>}
          {(c.audience || c.known) && <p className="cp-for">{c.audience && <span>For {c.audience.replace(/^for\s+/i, '').replace(/^\p{Lu}(?!\p{Lu})/u, (l) => l.toLowerCase())}</span>}{c.known && <span>{c.known}</span>}</p>}
        </div>
        <Menu about={c.name} items={[
          { label: 'Change the brief', icon: IC.pencil, run: () => setEditing(true) },
          c.status === 'archived'
            ? { label: 'Bring back', icon: IC.undo, run: () => void op('campaign_save', { id: campaign.id, status: 'active' }, ws).catch(failed) }
            : { label: 'Archive', icon: IC.lib, run: () => void op('campaign_save', { id: campaign.id, status: 'archived' }, ws).then(() => toast('Archived')).catch(failed) },
          { label: 'Delete campaign…', icon: IC.trash, run: () => setDoomed(true), apart: true },
        ]} />
      </div>

      {!task.ready && (
        <div className="bl-note lead">
          <span><b>Connect an agent to plan it.</b> Claude, ChatGPT or Gemini, on your own subscription.</span>
          <button type="button" className="btn sm pri" onClick={() => go('settings', 'agents')}>Connect</button>
        </div>
      )}

      {(c.thread || planning) && (
        <section className={`cp-thread${c.thread ? '' : ' wait'}`} aria-label="What ties it together">
          {c.thread ? <blockquote>{c.thread}</blockquote> : <div className="cp-ph"><i /><i /></div>}
          {c.why && <p>{c.why}</p>}
          {sources.length > 0 && (
            <div className="cp-src">
              <small>Rests on</small>
              {sources.slice(0, 6).map((s) => (
                <button type="button" key={s.id} title={nameOf(s)} onClick={(e) => watch(s.id, e.currentTarget, '', e.currentTarget.querySelector('.thumb'))} aria-haspopup="dialog"><Thumb source={s} /></button>
              ))}
              {sources.length > 6 && <em>+{sources.length - 6}</em>}
            </div>
          )}
        </section>
      )}

      {live.length > 0 && (
        <section className="cp-glance" aria-label="Where it stands">
          <div className="cp-bar" role="img" aria-label={GROUPS.map(([n, f]) => `${live.filter(f).length} ${n}`).join(', ')}>
            {GROUPS.map(([n, f]) => live.filter(f).length > 0 && <i key={n} data-g={n} style={{ flexGrow: live.filter(f).length }} />)}
          </div>
          <p>
            {GROUPS.map(([n, f]) => [n, live.filter(f).length] as const).filter(([, k]) => k > 0).map(([n, k]) => <span key={n} data-g={n}><i aria-hidden="true" />{k} {n}</span>)}
          </p>
          <Timeline from={c.from} to={c.to} today={today} zone={zone} pieces={live} onPick={jump} />
        </section>
      )}

      <section className="sc-sec cp-sec">
        <h2>The plan<span>{live.length ? `${live.length} ${live.length === 1 ? 'piece' : 'pieces'}` : ''}</span>{waiting.length > 0 && <em title="Waiting on you">{waiting.length}</em>}</h2>
        {!planning && (
          <div className="cp-tools">
            <button type="button" className="btn sm" aria-haspopup="dialog" onClick={(e) => setAdding(e.currentTarget)}>Add an idea you have</button>
            {undecided.length > 1 && <button type="button" className="btn sm" disabled={keeping} onClick={() => void keepAll()}>Keep all {undecided.length}</button>}
          </div>
        )}
        {adding && <AddIdea anchor={adding} workspace={workspace} campaign={campaign} pieces={pieces} onClose={() => setAdding(null)} />}
        {pieces.length === 0 && !planning && task.ready && (
          <div className="bl-note lead">
            <span><b>Nothing planned yet.</b> The agent reads what works for this audience, then lays out the pieces.</span>
            <button type="button" className="btn sm pri" onClick={plan}>Plan it</button>
          </div>
        )}
        {(pieces.length > 0 || planning) && (
          <ol className="need-l cp-l" ref={list}>
            {pieces.map((p) => <PieceRow key={p.conceptId} piece={p} all={pieces} campaign={campaign} zone={zone} workspace={workspace} accounts={posting.length > 1 ? accounts : []} onJump={jump} />)}
            {planning && (
              <li className="cp-next" aria-live="polite">
                {activity!.state === 'writing'
                  ? <div className="typing" role="status"><i className="av ai"><Icon svg={IC.ai} /></i><span className="bubble" aria-label={`${agent} is writing`}><Dots /></span></div>
                  : <LiveStatus activity={activity!} agent={agent} />}
              </li>
            )}
          </ol>
        )}
        {turned.length > 0 && !planning && (
          <p className="sc-calm">{turned.length === 1 ? 'One piece is turned down.' : `${turned.length} pieces are turned down.`} Ask beside the plan for {turned.length === 1 ? 'one' : 'others'} in {turned.length === 1 ? 'its' : 'their'} place.</p>
        )}
      </section>

      {results.posted > 0 && (
        <section className="sc-sec cp-sec">
          <h2>How it did<span>{results.posted} of {results.planned} out · {results.checked} checked in</span></h2>
          {results.checked ? (
            <div className="cp-res">
              <span><b>{results.above}</b>{posts(results.above)} above usual</span>
              <span><b>{results.within}</b>{posts(results.within)} as usual</span>
              <span><b>{results.below}</b>{posts(results.below)} below usual</span>
            </div>
          ) : <p className="sc-calm">Numbers show here once a check-in is confirmed on the schedule.</p>}
        </section>
      )}
      <div className="cp-record"><RecordSection campaign={campaign} /></div>
      {doomed && <Delete campaign={campaign} onClose={() => setDoomed(false)} />}
    </div>
  );
}

function Timeline({ from, to, today, zone, pieces, onPick }: { from: string; to: string; today: string; zone: string; pieces: Piece[]; onPick: (id: string) => void }) {
  // A piece that went out, or is timed, outside the campaign's days still has its place.
  const used = pieces.map((p) => shownDay(p, zone));
  const all = days([from, ...used].sort()[0]!, [to, ...used].sort().at(-1)!);
  return (
    <div className="cp-tl" role="list" aria-label="When each piece goes out">
      {all.map((d) => {
        const here = pieces.filter((p) => shownDay(p, zone) === d);
        return (
          <div key={d} role="listitem" className={`cp-d${d === today ? ' now' : ''}${d < today ? ' past' : ''}`}>
            <small>{weekdayIn(noon(d), 'UTC').slice(0, 2)}</small>
            <b>{Number(d.slice(8))}</b>
            <span>{here.map((p) => <button type="button" key={p.conceptId} className={`cp-dot ${toneOf(p)}`} title={p.concept?.data.title} aria-label={`${p.concept?.data.title ?? 'A piece'}, ${p.label}`} onClick={() => onPick(p.conceptId)}><Icon svg={formatIcon(p.concept?.data.format ?? 'image_post')} /></button>)}</span>
          </div>
        );
      })}
    </div>
  );
}

function PieceRow({ piece: p, all, campaign, zone, workspace, accounts, onJump }: {
  piece: Piece; all: Piece[]; campaign: Doc<'campaign'>; zone: string; workspace: Doc<'workspace'>; accounts: Doc<'account'>[]; onJump: (conceptId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pop, setPop] = useState<{ kind: 'turn' | 'time' | 'day'; anchor: HTMLElement } | null>(null);
  const corner = useRef<HTMLDivElement>(null);
  const [sending, setSending] = useState(false);
  const docs = useStudio((s) => s.docs);
  const ws = workspace.id;
  const idea = p.concept;
  const title = idea?.data.title ?? 'A removed idea';
  const account = idea?.data.accountId ? accounts.find((a) => a.id === idea.data.accountId)?.data.name : undefined;
  const decide = (decision: 'keep' | 'reopen', why?: string) => {
    if (!idea) return;
    setSending(true);
    decideIdea(idea, decision, why).catch(failed).finally(() => setSending(false));
  };
  const sources = idea?.data.inspiredBy.map((u) => ({ used: u, source: docs.get(u.captureId) as Doc<'capture'> | undefined })).filter((x) => x.source) ?? [];
  // A piece that is being made opens where it is made; one still an idea opens here.
  const openIt = () => (p.project && p.stand !== 'decide' && p.stand !== 'turned' ? go('project', p.project.id) : setOpen(!open));
  const toSchedule = () => go('schedule', p.slot?.id ?? '');

  let line = '';
  let acts: Array<{ label: string; pri?: boolean; run: (el: HTMLElement) => void; popup?: boolean }> = [];
  if (p.stand === 'decide') acts = [{ label: 'Not for us', run: (el) => setPop({ kind: 'turn', anchor: el }), popup: true }, { label: 'Keep', pri: true, run: () => decide('keep') }];
  else if (p.stand === 'turned') {
    line = idea?.data.rejectReason ? `Turned down: “${idea.data.rejectReason}”` : 'Turned down';
    acts = [{ label: 'Bring back', run: () => decide('reopen') }];
  } else if (p.stand === 'making') acts = [{ label: 'Open', run: openIt }];
  else if (p.stand === 'approved') acts = [{ label: 'Schedule', pri: true, run: (el) => setPop({ kind: 'time', anchor: el }), popup: true }];
  else if (p.stand === 'yes') acts = [{ label: 'Review the time', pri: true, run: toSchedule }];
  else if (p.stand === 'late') acts = [{ label: 'Mark it', pri: true, run: toSchedule }];
  else if (p.stand === 'check') acts = [{ label: p.label === 'Numbers to check' ? 'Check the numbers' : 'Add a screenshot', pri: true, run: toSchedule }];
  const when = shownDay(p, zone);
  if (p.slot && (held(p) || p.stand === 'yes')) {
    const moment = p.slot.data.postedAt ?? p.slot.data.at;
    const went = p.stand === 'posted' || p.stand === 'check';
    line = `${went ? 'Went out ' : ''}${weekdayIn(moment, zone)}, ${dateIn(moment, zone)} · ${timeIn(moment, zone)}${dayIn(moment, zone) !== p.day ? ` (planned for ${short(p.day)})` : ''}`;
  }
  const alive = (q: Piece) => q.stand !== 'turned' && q.stand !== 'gone';
  const stoodIn = p.stand === 'turned' ? all.find((q) => q.replaces === p.conceptId && alive(q)) : undefined;
  // Bringing back a piece that was replaced leaves two doing the same job; say so on the one planned in its place.
  const twin = p.replaces && alive(p) ? all.find((q) => q.conceptId === p.replaces && alive(q)) : undefined;
  const change = (patch: { day?: string; paid?: boolean }) => op('campaign_piece_save', { campaignId: campaign.id, conceptId: p.conceptId, day: p.day, ...patch }, ws);
  const more = [
    { label: p.paid ? 'Make it organic' : 'Mark as a paid ad', icon: IC.send, run: () => void change({ paid: !p.paid }).catch(failed) },
    ...(held(p) ? [] : [{ label: 'Change the day…', icon: IC.sch, run: () => setPop({ kind: 'day', anchor: corner.current! }) }]),
    ...(p.joined ? [{ label: 'Take out of the campaign', icon: IC.undo, apart: true, run: () => void op('campaign_piece_remove', { campaignId: campaign.id, conceptId: p.conceptId }, ws).then(() => toast('Taken out. The idea stays in the backlog.')).catch(failed) }] : []),
  ];
  const numbers = p.checkins.filter((c) => c.data.status === 'done').flatMap((c) => c.data.metrics).slice(0, 4);
  const asks = p.stand === 'decide' ? idea?.data.questions.length ?? 0 : 0;
  // What only the person can do about this piece, in their words. Yellow, with the hand.
  const you = asks ? answerWords(asks) : p.needs ? p.label : '';

  return (
    <li className={`need cp-p${p.stand === 'turned' ? ' away' : ''}${open ? ' open' : ''}`} data-id={p.conceptId} {...needsYou(Boolean(you), you)}>
      <div className="cp-when"><small>{weekdayIn(noon(when), 'UTC')}</small><b>{Number(when.slice(8))}</b><small>{dateIn(noon(when), 'UTC').split(' ')[0]}</small></div>
      <div className="need-t">
        <button type="button" onClick={openIt} aria-expanded={p.project && p.stand !== 'decide' && p.stand !== 'turned' ? undefined : open}>{title}</button>
        <small>
          {you ? <NeedsYou>{you}</NeedsYou> : <span className={`mk ${toneOf(p)}`}><i aria-hidden="true" />{p.label}</span>}
          {p.role && <span className="cp-role">{p.role}</span>}
          {p.paid && <i className="tag">Ad</i>}
          {idea && <span className="cp-kind"><Icon svg={formatIcon(idea.data.format)} />{PLATFORM_LABEL[idea.data.platform]} {FORMAT_LABEL[idea.data.format].toLowerCase()}</span>}
          {account && <span>{account}</span>}
        </small>
        {idea?.data.hook && p.stand !== 'turned' && <p className="cp-hook">“{idea.data.hook}”</p>}
        {p.why && p.stand !== 'turned' && <p className="need-why">{p.why}</p>}
        {line && <p className={p.stand === 'turned' ? 'cp-why-not' : ''}>{line}</p>}
        {stoodIn && <p>Replaced by <button type="button" className="lk" onClick={() => onJump(stoodIn.conceptId)}>{stoodIn.concept?.data.title}</button></p>}
        {twin && <p>Does the same job as <button type="button" className="lk" onClick={() => onJump(twin.conceptId)}>{twin.concept?.data.title}</button>, which is back in the plan. Keep one, or both.</p>}
        {!open && p.stand !== 'turned' && sources.length > 0 && (
          <div className="cp-src cp-refs">
            {sources.slice(0, 3).map(({ used, source }) => (
              <button type="button" key={used.captureId} title={used.borrow} aria-label={`Borrows from ${nameOf(source!)}`} aria-haspopup="dialog" onClick={(e) => watch(source!.id, e.currentTarget, used.borrow, e.currentTarget.querySelector('.thumb'))}><Thumb source={source!} /></button>
            ))}
            {sources.length > 3 && <em>+{sources.length - 3}</em>}
          </div>
        )}
        {numbers.length > 0 && (
          <p className="cp-nums">{numbers.map((m) => <span key={m.name} data-v={m.verdict}><b>{m.value}</b>{m.name.toLowerCase()}</span>)}</p>
        )}
        {open && idea && (
          <div className="cp-more">
            <p>{idea.data.angle}</p>
            <Strip sketch={idea.data.sketch} />
            {/* The agent's questions are asked in the Agent popover, while this piece is open. */}
            {asks > 0 && <Questions key={idea.data.questions.join('|')} idea={idea} place={`campaign:${idea.data.campaignId}`} />}
            {sources.length > 0 && (
              <ul className="borrowed cp-borrow">
                {sources.map(({ used, source }) => (
                  <li key={used.captureId}>
                    <button type="button" onClick={(e) => watch(source!.id, e.currentTarget, used.borrow, e.currentTarget.querySelector('.thumb'))} aria-haspopup="dialog">
                      <Thumb source={source!} />
                      <span><b>{nameOf(source!)}</b>{figures(source!.data, compact).slice(0, 1).map((f) => <small key={f}>{f}</small>)}<em>{used.borrow}</em></span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      <div className="need-a" ref={corner}>
        {p.stand !== 'gone' && <Menu about={title} items={more} />}
        {acts.map((a) => <button type="button" key={a.label} className={`btn sm${a.pri ? ' pri' : ''}`} disabled={sending} aria-haspopup={a.popup ? 'dialog' : undefined} onClick={(e) => a.run(e.currentTarget)}>{a.label}</button>)}
      </div>
      {pop?.kind === 'turn' && idea && (
        <Pop anchor={pop.anchor} title="Why not this one?" sub={title} onClose={() => setPop(null)} width={400}>
          <Reason onCancel={() => setPop(null)} onSave={(why) => { setPop(null); setSending(true); decideIdea(idea, 'reject', why).catch(failed).finally(() => setSending(false)); }} />
        </Pop>
      )}
      {pop?.kind === 'day' && (
        <Pop anchor={pop.anchor} title="Which day?" sub={title} onClose={() => setPop(null)} width={320}>
          <DayPick from={campaign.data.from} to={campaign.data.to} day={p.day} onCancel={() => setPop(null)} onSave={(day) => change({ day }).then(() => setPop(null)).catch(failed)} />
        </Pop>
      )}
      {pop?.kind === 'time' && p.project && (
        <TimePop anchor={pop.anchor} title="When should it go out?" sub={`${title} · planned for ${short(p.day)}`} zone={zone} at={`${p.day}T10:00:00`} saveLabel="Schedule" onClose={() => setPop(null)}
          onSave={(at) => op('slot_save', { projectId: p.project!.id, at }, ws).then(() => toast('Scheduled'))}
          agent={{ project: p.project, place: `project:${p.project.id}` }} />
      )}
    </li>
  );
}

function DayPick({ from, to, day, onSave, onCancel }: { from: string; to: string; day: string; onSave: (day: string) => Promise<unknown>; onCancel: () => void }) {
  const [value, setValue] = useState(day);
  return (
    <form className="cp-day" onSubmit={(e) => { e.preventDefault(); void onSave(value); }}>
      <input type="date" className="nin" value={value} min={from} max={to} required onChange={(e) => setValue(e.target.value)} aria-label="The day it goes out" />
      <div className="form-f cp-form-f"><button type="button" className="btn sm" onClick={onCancel}>Cancel</button><button className="btn sm pri" disabled={value === day}>Move</button></div>
    </form>
  );
}

function Delete({ campaign, onClose }: { campaign: Doc<'campaign'>; onClose: () => void }) {
  const kept = campaign.data.pieces.length;
  const [sending, setSending] = useState(false);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Delete this campaign?" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal-c">
        <header><h2>Delete this campaign?</h2></header>
        <p className="cp-del">{kept ? 'Pieces nobody has decided go with it. Ones you kept or turned down stay in the backlog as ordinary ideas.' : 'Nothing has been planned in it yet.'}</p>
        <div className="form-f cp-form-f">
          <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
          <button type="button" className="btn sm pri" disabled={sending} onClick={() => { setSending(true); op('campaign_remove', { id: campaign.id }, campaign.workspaceId).then(() => { onClose(); go('backlog'); toast('Campaign deleted'); }).catch(failed).finally(() => setSending(false)); }}>Delete</button>
        </div>
      </div>
    </div>
  );
}
