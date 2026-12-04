// One campaign: what ties it together, its pieces in the order they go out, where each one is,
// what waits on the person, and how it did. Planning and changes are asked for in the pane beside it.
import { useEffect, useMemo, useRef, useState } from 'react';

import { piecesOf, planTask, resultsOf, unreplaced, type Piece } from '@studio/shared/campaign';
import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { Dots, LiveStatus } from '../agent/Activity.tsx';
import { decideIdea } from '../idea/Decide.tsx';
import { figures } from '../idea/figures.ts';
import { Questions } from '../idea/Questions.tsx';
import { Reason } from '../idea/Reason.tsx';
import { Strip } from '../idea/Sketch.tsx';
import { useTask, useThread } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { compact } from '../lib/format.ts';
import { useTick } from '../lib/now.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { watch } from '../research/watching.ts';
import { TimePop } from '../schedule/TimePop.tsx';
import { dateIn, dayIn, timeIn, weekdayIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { Menu } from '../ui/Menu.tsx';
import { Pop } from '../ui/Pop.tsx';
import { BriefForm } from './BriefForm.tsx';

const noon = (day: string) => `${day}T12:00:00Z`;
const short = (day: string) => `${weekdayIn(noon(day), 'UTC')} ${dateIn(noon(day), 'UTC')}`;
const range = (from: string, to: string) => `${dateIn(noon(from), 'UTC')} – ${dateIn(noon(to), 'UTC')}`;
const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(noon(from)); d.toISOString().slice(0, 10) <= to && out.length < 130; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};

/** How a piece's place is marked, the same way the backlog marks it. */
const toneOf = (p: Piece) => (p.needs ? 'you' : p.stand === 'turned' || p.stand === 'gone' ? 'away' : p.stand === 'making' ? 'going' : 'set');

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
  useTick();
  const c = campaign.data;
  const zone = zoneOf(workspace);
  const pieces = useMemo(() => piecesOf(campaign, { concepts, projects, slots, checkins }), [campaign, concepts, projects, slots, checkins]);
  const live = pieces.filter((p) => p.stand !== 'turned' && p.stand !== 'gone');
  const results = resultsOf(pieces);
  const waiting = pieces.filter((p) => p.needs);
  const turned = unreplaced(pieces);
  const sources = c.captureIds.map((id) => docs.get(id) as Doc<'capture'> | undefined).filter((s): s is Doc<'capture'> => Boolean(s));
  const agent = providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent';
  const planning = Boolean(activity);
  const today = dayIn(Date.now(), zone);
  const plan = () => task.run(planTask(campaign, workspace.data.name).label, planTask(campaign, workspace.data.name).text);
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
        <div className="pg-h"><div><h1>Change the brief</h1><p className="doc-l">The plan stays as it is. Ask for changes beside it.</p></div></div>
        <BriefForm workspace={workspace} current={c} saveLabel="Save" onCancel={() => setEditing(false)}
          onSave={(brief) => op('campaign_save', { id: campaign.id, ...brief }, ws).then(() => { setEditing(false); toast('Saved'); }).catch(failed)} />
      </div>
    );
  }

  return (
    <div className="doc-in cp">
      <div className="pg-h">
        <div className="cp-head">
          <span className="cp-eye">Campaign · {range(c.from, c.to)}{where ? ` · ${where}` : ''}</span>
          <h1>{c.name}</h1>
          <p className="doc-l">{c.goal}</p>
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
          <button type="button" className="btn sm pri" onClick={() => go('agents')}>Connect</button>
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
          <Timeline from={c.from} to={c.to} today={today} pieces={live} onPick={jump} />
        </section>
      )}

      <section className="sc-sec cp-sec">
        <h2>The plan<span>{live.length ? `${live.length} ${live.length === 1 ? 'piece' : 'pieces'}` : ''}</span>{waiting.length > 0 && <em title="Waiting on you">{waiting.length}</em>}</h2>
        {pieces.length === 0 && !planning && task.ready && (
          <div className="bl-note lead">
            <span><b>Nothing planned yet.</b> The agent reads what works for this audience, then lays out the pieces.</span>
            <button type="button" className="btn sm pri" onClick={plan}>Plan it</button>
          </div>
        )}
        {(pieces.length > 0 || planning) && (
          <ol className="need-l cp-l" ref={list}>
            {pieces.map((p) => <PieceRow key={p.conceptId} piece={p} zone={zone} workspace={workspace} accounts={accounts} />)}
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
              <span><b>{results.above}</b>above usual</span>
              <span><b>{results.within}</b>as usual</span>
              <span><b>{results.below}</b>below usual</span>
            </div>
          ) : <p className="sc-calm">Numbers show here once a check-in is confirmed on the schedule.</p>}
        </section>
      )}
      {doomed && <Delete campaign={campaign} onClose={() => setDoomed(false)} />}
    </div>
  );
}

function Timeline({ from, to, today, pieces, onPick }: { from: string; to: string; today: string; pieces: Piece[]; onPick: (id: string) => void }) {
  const all = days(from, to);
  return (
    <div className="cp-tl" role="list" aria-label="When each piece goes out">
      {all.map((d) => {
        const here = pieces.filter((p) => p.day === d);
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

function PieceRow({ piece: p, zone, workspace, accounts }: { piece: Piece; zone: string; workspace: Doc<'workspace'>; accounts: Doc<'account'>[] }) {
  const [open, setOpen] = useState(false);
  const [pop, setPop] = useState<{ kind: 'turn' | 'time'; anchor: HTMLElement } | null>(null);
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
  if (p.slot && (p.stand === 'scheduled' || p.stand === 'yes' || p.stand === 'late')) line = `${weekdayIn(p.slot.data.at, zone)}, ${dateIn(p.slot.data.at, zone)} · ${timeIn(p.slot.data.at, zone)}${p.slot.data.at.slice(0, 10) !== p.day && dayIn(p.slot.data.at, zone) !== p.day ? ` (planned for ${short(p.day)})` : ''}`;
  const numbers = p.checkins.filter((c) => c.data.status === 'done').flatMap((c) => c.data.metrics).slice(0, 4);

  return (
    <li className={`need cp-p${p.stand === 'turned' ? ' away' : ''}${open ? ' open' : ''}`} data-id={p.conceptId}>
      <div className="cp-when"><small>{weekdayIn(noon(p.day), 'UTC')}</small><b>{Number(p.day.slice(8))}</b><small>{dateIn(noon(p.day), 'UTC').split(' ')[0]}</small></div>
      <div className="need-t">
        <button type="button" onClick={openIt} aria-expanded={p.project && p.stand !== 'decide' && p.stand !== 'turned' ? undefined : open}>{title}</button>
        <small>
          <span className={`mk ${toneOf(p)}`}><i aria-hidden="true" />{p.label}</span>
          {p.role && <span className="cp-role">{p.role}</span>}
          {idea && <span className="cp-kind"><Icon svg={formatIcon(idea.data.format)} />{PLATFORM_LABEL[idea.data.platform]} {FORMAT_LABEL[idea.data.format].toLowerCase()}</span>}
          {account && <span>{account}</span>}
        </small>
        {idea?.data.hook && p.stand !== 'turned' && <p className="cp-hook">“{idea.data.hook}”</p>}
        {p.why && p.stand !== 'turned' && <p className="need-why">{p.why}</p>}
        {line && <p className={p.stand === 'turned' ? 'cp-why-not' : ''}>{line}</p>}
        {numbers.length > 0 && (
          <p className="cp-nums">{numbers.map((m) => <span key={m.name} data-v={m.verdict}><b>{m.value}</b>{m.name.toLowerCase()}</span>)}</p>
        )}
        {open && idea && (
          <div className="cp-more">
            <p>{idea.data.angle}</p>
            <Strip sketch={idea.data.sketch} />
            {idea.data.questions.length > 0 && p.stand === 'decide' && <Questions key={idea.data.questions.join('|')} idea={idea} place={`campaign:${idea.data.campaignId}`} />}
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
      <div className="need-a">
        {acts.map((a) => <button type="button" key={a.label} className={`btn sm${a.pri ? ' pri' : ''}`} disabled={sending} aria-haspopup={a.popup ? 'dialog' : undefined} onClick={(e) => a.run(e.currentTarget)}>{a.label}</button>)}
      </div>
      {pop?.kind === 'turn' && idea && (
        <Pop anchor={pop.anchor} title="Why not this one?" sub={title} onClose={() => setPop(null)} width={400}>
          <Reason onCancel={() => setPop(null)} onSave={(why) => { setPop(null); setSending(true); decideIdea(idea, 'reject', why).catch(failed).finally(() => setSending(false)); }} />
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
