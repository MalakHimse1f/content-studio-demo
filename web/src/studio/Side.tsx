// The right pane of a piece. Feedback: every comment on the piece, across all four views, each saved and waiting until
// Act is pressed, then closed with what happened. Step: one step of how the piece is made, with what it read from
// Brand, the playbooks it followed, who ran it and what it made.
import { useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { Given, openRun, RunStep } from '../pages/Run.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { KindMark } from '../workflows/Flow.tsx';
import { KINDS } from '../workflows/layout.ts';
import { stateOf, type Screen } from '../workflows/live.ts';
import { feedbackAnchor } from './feedbackAnchor.ts';
import { goTo } from './piece.ts';
import { counted, LOOK_WORD, setSide, useMaking, useSide, VIEW_NAME, viewNow, type Making, type Round, type View } from './steps.ts';
import { preview } from './versions.ts';
import { PieceDetail } from './PieceDetail.tsx';
import { Details } from '../ui/Details.tsx';

type Comment = Doc<'comment'>;

/** The comment saved last on each piece, with what the studio said back: shown until the next thing happens. */
const justSaved = new Map<string, { id: string; said: string }>();

/** Saves a comment. It waits with the others: nothing starts until Act is pressed. */
export function saveComment(workspaceId: string, input: { projectId: string; commentId?: string; anchor?: Comment['data']['anchor']; about?: string; text: string; view?: View; stepId?: string }) {
  return op<{ id: string; waiting: number; said: string }>('comment_save', { ...input, view: input.view ?? (input.commentId || input.stepId ? undefined : viewNow(input.projectId)) }, workspaceId).then((saved) => {
    justSaved.set(input.projectId, { id: saved.id, said: saved.said });
    return saved;
  });
}

export function SideTabs({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const making = useMaking(workspace, projectId);
  const side = useSide(projectId);
  const open = making.dots.find((d) => d.step.id === side.stepId) ?? making.current ?? making.dots[0];
  return (
    <div className="bw ptabs">
      <div className="seg" role="tablist" aria-label="About this piece">
        <button type="button" role="tab" aria-selected={side.tab === 'feedback'} className={side.tab === 'feedback' ? 'on' : ''} onClick={() => setSide(projectId, { tab: 'feedback' })}>Feedback{making.waiting.length > 0 && <em>{making.waiting.length}</em>}</button>
        <button type="button" role="tab" aria-selected={side.tab === 'step'} className={side.tab === 'step' ? 'on' : ''} disabled={!open} onClick={() => setSide(projectId, { tab: 'step', stepId: open?.step.id ?? '' })}>Step{open ? ` ${open.n}` : ''}</button>
        <button type="button" role="tab" aria-selected={side.tab === 'piece'} className={side.tab === 'piece' ? 'on' : ''} onClick={() => setSide(projectId, { tab: 'piece' })}>Piece</button>
      </div>
    </div>
  );
}

/**
 * The right pane of a piece, drawn in the shared Details shell. Area C owns what goes in it. The rule it must reach:
 * details of what is selected only (a step, a card, the piece), with comments and the agent's words in the popover.
 */
export function PieceDetails({ workspace, project, kind, about }: { workspace: Doc<'workspace'>; project: Doc<'project'>; kind: string; about: string }) {
  const side = useSide(project.id);
  const tabs = <SideTabs workspace={workspace} projectId={project.id} />;
  if (side.tab !== 'piece') return <Details kind={kind} title={project.data.title} tabs={tabs}><SideBody workspace={workspace} projectId={project.id} /></Details>;
  return <Details kind={kind} title={project.data.title} about={about} tabs={tabs}><PieceDetail project={project} /></Details>;
}

export function SideBody({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const making = useMaking(workspace, projectId);
  const side = useSide(projectId);
  if (!making.project) return null;
  return <div className="bw side-in">{side.tab === 'step' ? <StepTab workspace={workspace} making={making} stepId={side.stepId} /> : <FeedbackTab workspace={workspace} making={making} />}</div>;
}

// ---- Feedback

const lastWords = (c: Comment) => c.data.messages.findLast((m) => m.by === 'user')?.text ?? '';
const whereOf = (c: Comment) => [c.data.view ? VIEW_NAME[c.data.view] : '', c.data.about ? `on ${c.data.about}` : '', `You, ${ago(c.createdAt)}`].filter(Boolean).join(' · ');

function Card({ workspace, making, comment, fresh }: { workspace: Doc<'workspace'>; making: Making; comment: Comment; fresh?: string }) {
  const media = useStudio((s) => s.media);
  const [editing, setEditing] = useState<string | null>(null);
  const { state, outcome, outcomeNote } = comment.data;
  const projectId = making.project!.id;
  const show = () => {
    const anchor = feedbackAnchor(making.piece, comment, making.versions, media, comment.data.about);
    preview(projectId, null);
    goTo(projectId, anchor.ws, { comment: { ...anchor.place, id: comment.id, restore: () => {} }, versionId: anchor.versionId });
  };
  const change = (e: FormEvent) => {
    e.preventDefault();
    if (!editing?.trim()) return;
    saveComment(workspace.id, { projectId, commentId: comment.id, text: editing.trim() }).then(() => setEditing(null)).catch(failed);
  };
  const tag = state === 'pending' ? <span className={`tag${fresh ? ' ink' : ''}`}>{fresh ? 'Saved' : 'Saved, waiting'}</span>
    : state === 'acting' ? <span className="tag warn">Being acted on</span>
    : outcome === 'done' ? <span className="tag ink"><Icon svg={IC.ok} />Done</span>
    : outcome === 'no-change' ? <span className="tag"><Icon svg={IC.x} />No change</span>
    : <span className="tag">{comment.data.resolved ? 'Resolved' : 'Answered'}</span>;
  const reply = state ? outcomeNote : comment.data.messages.findLast((m) => m.by === 'agent')?.text ?? '';
  return (
    <div className={`cmt${fresh ? ' fresh' : ''}${state === 'acting' ? ' acting' : ''}`} data-comment={comment.id}>
      <small>{whereOf(comment)}</small>
      {editing === null ? lastWords(comment) : (
        <form className="cmt-edit" onSubmit={change}>
          <textarea className="nin" rows={3} value={editing} maxLength={2000} autoFocus onChange={(e) => setEditing(e.target.value)} aria-label="Your comment" />
          <div className="w-row"><button className="btn sm pri" disabled={!editing.trim()}>Save</button><button type="button" className="lk" onClick={() => setEditing(null)}>Cancel</button></div>
        </form>
      )}
      {editing === null && (
        <div className="w-row">
          {tag}<span className="grow" />
          {comment.data.anchor.kind !== 'project' && <button type="button" className="lk" onClick={show}>Show</button>}
          {state === 'pending' && <>
            <button type="button" className="lk" onClick={() => setEditing(lastWords(comment))}>Edit</button>
            <button type="button" className="lk" onClick={() => void op('comment_remove', { commentId: comment.id }, workspace.id).then(() => toast('Deleted.')).catch(failed)}>Delete</button>
          </>}
        </div>
      )}
      {reply && <em>{reply}</em>}
      {fresh && <div className="ack"><KindMark kind="agent" /><span>{fresh}</span></div>}
    </div>
  );
}

const STEP_WORD = { todo: 'Waiting its turn', running: 'Running again now', done: 'Done again', failed: 'Did not finish' } as const;

function RoundSteps({ round }: { round: Round }) {
  if (!round.steps.length) return <p className="mono">{round.planned ? 'No step needed doing again.' : 'The agent is reading them all and choosing the steps to do again.'}</p>;
  return <ul className="made">{round.steps.map((s) => <li key={s.stepId}><KindMark kind="agent" />{s.title || s.stepId}<span className="mono" style={{ marginLeft: 'auto' }}>{STEP_WORD[s.status]}</span></li>)}</ul>;
}

function FeedbackTab({ workspace, making }: { workspace: Doc<'workspace'>; making: Making }) {
  const project = making.project!;
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const { waiting, acting, round, viewing } = making;
  const comments = making.piece.comments;
  const rounds = [...project.data.rounds].reverse();
  const last = rounds.find((r) => r.status !== 'acting');
  const said = justSaved.get(project.id);
  const fresh = said && waiting.some((c) => c.id === said.id) ? said : undefined;
  const open = [...acting, ...waiting].reverse();
  const closed = (r: Round) => comments.filter((c) => c.data.round === r.n && c.data.state === 'done');
  const old = comments.filter((c) => !c.data.state).reverse();
  const n = waiting.length;
  const unsent = making.piece.unsent;
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() || saving) return;
    setSaving(true);
    saveComment(workspace.id, { projectId: project.id, view: viewing, about: `the ${VIEW_NAME[viewing]} view`, text: text.trim() }).then(() => setText('')).catch(failed).finally(() => setSaving(false));
  };
  // The newest finished round shows on top until something new is saved.
  const showLast = !open.length && last;
  return (
    <>
      {round ? <div className="fbsum"><b>Working on {acting.length ? `${counted(acting.length, 'comment')} together` : 'your board changes'}.</b> {round.steps.length ? `The agent read them all, then chose to do ${round.steps.map((s) => s.title || s.stepId).join(' and ')} again, once each.` : 'The agent is reading them all first.'} A comment you save now waits for the next round.</div>
        : n ? <div className="fbsum"><b>{counted(n, 'comment')} saved.</b> Nothing has started. Add more, on any view. When all your feedback is in, press <b>Act on {counted(n, 'comment')}</b> at the top right.</div>
        : unsent ? <div className="fbsum"><b>{counted(unsent, 'change')} on the board.</b> Nothing has started. They go to the agent with your comments when you press <b>Act</b> at the top right.</div>
        : showLast ? <div className="fbsum"><b>{last.status === 'stopped' ? 'Stopped' : 'Finished'}, {ago(last.endedAt || last.startedAt)}.</b> {last.summary || (last.status === 'stopped' ? 'Nothing more was changed. The comments are saved again.' : 'Each comment says what happened.')}</div>
        : <div className="fbsum">No comments waiting. Save one below, or click anything on a view.</div>}
      <form className="anyb" onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder={`Comment on ${VIEW_NAME[viewing]}`} aria-label={`Comment on ${VIEW_NAME[viewing]}`} />
        <button className="btn sm" disabled={!text.trim() || saving}>Save</button>
      </form>
      {round && <><h5>This round</h5><RoundSteps round={round} /></>}
      <h5>{showLast ? 'This round' : 'Your comments'}<span className="mono">all views</span></h5>
      {open.map((c) => <Card key={c.id} workspace={workspace} making={making} comment={c} fresh={fresh?.id === c.id ? fresh.said : undefined} />)}
      {showLast && closed(last).map((c) => <Card key={c.id} workspace={workspace} making={making} comment={c} />)}
      {!open.length && !(showLast && closed(last).length) && <p className="mono">None yet.</p>}
      {rounds.filter((r) => r.status !== 'acting' && !(showLast && r === last)).some((r) => closed(r).length) && <h5>Earlier rounds</h5>}
      {rounds.filter((r) => r.status !== 'acting' && !(showLast && r === last)).map((r) => closed(r).length > 0 && (
        <div key={r.n} className="round">
          <p className="mono">Round {r.n} · {ago(r.endedAt || r.startedAt)}{r.summary ? ` · ${r.summary}` : ''}</p>
          {closed(r).map((c) => <Card key={c.id} workspace={workspace} making={making} comment={c} />)}
        </div>
      ))}
      {old.length > 0 && <><h5>Before comments waited</h5>{old.map((c) => <Card key={c.id} workspace={workspace} making={making} comment={c} />)}</>}
    </>
  );
}

// ---- Step

function StepTab({ workspace, making, stepId }: { workspace: Doc<'workspace'>; making: Making; stepId: string }) {
  const project = making.project!;
  const dot = making.dots.find((d) => d.step.id === stepId) ?? making.current ?? making.dots[0];
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!dot) return <p className="mono">This piece follows no workflow yet.</p>;
  const { step, n } = dot;
  const { run, key, waiting } = making;
  const state = stateOf(run?.data, step.id);
  const word = dot.status === 'failed' ? 'Failed' : LOOK_WORD[dot.look];
  const screen = (to: Screen) => making.openView(to === 'board' ? 'board' : to === 'final' ? 'final' : to === 'recording' ? 'edit' : 'drafts');
  const again = (e: FormEvent) => {
    e.preventDefault();
    if (!asking?.trim()) return;
    setBusy(true);
    saveComment(workspace.id, { projectId: project.id, stepId: step.id, about: `the step “${step.title}”`, text: asking.trim() })
      .then(() => { setAsking(null); setSide(project.id, { tab: 'feedback' }); }).catch(failed).finally(() => setBusy(false));
  };
  const after = making.dots.slice(n, n + 2);
  const canRedo = (step.kind === 'agent' || step.kind === 'check') && dot.look === 'done';
  return (
    <div className="step-tab" key={step.id}>
      <div className="stepk"><KindMark kind={step.kind} />Step {n} of {making.dots.length} · {KINDS[step.kind].name}<span className={`tag${dot.look === 'wait' ? ' ink' : ''}`}>{word}</span></div>
      {run ? <RunStep workspace={workspace} run={run} stepId={step.id} onScreen={screen} /> : (
        <>
          <h3 className="t">{step.title}</h3>
          <p className="ran">{dot.look === 'done' ? 'Done before this piece followed a run, so what it read was not recorded.' : step.kind === 'you' ? 'Waits for you when the steps before it are done.' : 'Runs after the steps before it.'}</p>
          <p className="kr-t">{step.says}</p>
          <Given workspace={workspace} step={step} state={state} />
        </>
      )}
      {dot.look === 'wait' && step.kind === 'you' && waiting.length > 0 && <p className="ran">{counted(waiting.length, 'comment')} saved and not acted on yet. Have the agent act on them first, or answer this step as it is.</p>}
      {dot.look !== 'done' && after.length > 0 && <><h5>Comes next</h5><ul className="made">{after.map((d) => <li key={d.step.id}><KindMark kind={d.step.kind} />{d.step.title}</li>)}</ul></>}
      <h5>Instructions</h5>
      <p className="mono">From {run?.data.title ?? making.workflow?.title ?? 'the workflow'}{run ? ', as it stood when the run started.' : '.'}</p>
      <div className="addrow">
        {run && <button type="button" className="lk" onClick={() => openRun(run.id, step.id)}>Open in the run</button>}
        <button type="button" className="lk" onClick={() => go('workflow', key)}>See the workflow</button>
        {run && dot.status === 'todo' && <button type="button" className="lk" disabled={busy} onClick={() => { setBusy(true); void op('step_skip', { runId: run.id, stepId: step.id }, workspace.id).then(() => toast(`Skipped “${step.title}” for this piece.`)).catch(failed).finally(() => setBusy(false)); }}>Skip this step</button>}
      </div>
      {canRedo && (asking === null
        ? <div className="addrow"><button type="button" className="lk" onClick={() => setAsking('')}>Ask for this step again</button><span className="mono">adds it to Feedback</span></div>
        : (
          <form className="cmt-edit redo" onSubmit={again}>
            <textarea className="nin" rows={3} value={asking} maxLength={2000} autoFocus onChange={(e) => setAsking(e.target.value)} placeholder="What should be different this time?" aria-label="What should be different this time" />
            <div className="w-row"><button className="btn sm pri" disabled={busy || !asking.trim()}>Save to Feedback</button><button type="button" className="lk" onClick={() => setAsking(null)}>Cancel</button><span className="mono">Nothing runs until you press Act.</span></div>
          </form>
        ))}
    </div>
  );
}
