// The right pane of a piece is its Details: the step picked in the view tabs, or the piece itself. It never holds the
// conversation: comments, what the agent says back, round summaries and outcome notes are in the Agent popover
// (agent/FeedbackRail.tsx). Asking for a step again is a comment, written in the popover.
import { useState, useSyncExternalStore, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { Given, openRun, RunStep } from '../pages/Run.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { InChat } from '../agent/InChat.tsx';
import { KindMark } from '../workflows/Flow.tsx';
import { KINDS } from '../workflows/layout.ts';
import { stateOf, type Screen } from '../workflows/live.ts';
import { counted, LOOK_WORD, setSide, useMaking, useSide, viewNow, type Making, type View } from './steps.ts';
import { PieceDetail } from './PieceDetail.tsx';
import { Details } from '../ui/Details.tsx';

type Comment = Doc<'comment'>;

/** Saves a comment. It waits with the others: nothing starts until Act is pressed. */
export function saveComment(workspaceId: string, input: { projectId: string; commentId?: string; anchor?: Comment['data']['anchor']; about?: string; text: string; view?: View; stepId?: string }) {
  return op<{ id: string; waiting: number; said: string }>('comment_save', { ...input, view: input.view ?? (input.commentId || input.stepId ? undefined : viewNow(input.projectId)) }, workspaceId);
}

export function SideTabs({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const making = useMaking(workspace, projectId);
  const side = useSide(projectId);
  const open = making.dots.find((d) => d.step.id === side.stepId) ?? making.current ?? making.dots[0];
  return (
    <div className="bw ptabs">
      <div className="seg" role="tablist" aria-label="Details of">
        <button type="button" role="tab" aria-selected={side.tab === 'piece'} className={side.tab === 'piece' ? 'on' : ''} onClick={() => setSide(projectId, { tab: 'piece' })}>Piece</button>
        <button type="button" role="tab" aria-selected={side.tab === 'step'} className={side.tab === 'step' ? 'on' : ''} disabled={!open} onClick={() => setSide(projectId, { tab: 'step', stepId: open?.step.id ?? '' })}>Step{open ? ` ${open.n}` : ''}</button>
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
  if (side.tab === 'step') return <Details kind={kind} title={project.data.title} tabs={tabs}><SideBody workspace={workspace} projectId={project.id} /></Details>;
  return <Details kind={kind} title={project.data.title} about={about} tabs={tabs}><PieceDetail project={project} /></Details>;
}

export function SideBody({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const making = useMaking(workspace, projectId);
  const side = useSide(projectId);
  if (!making.project) return null;
  return <div className="bw side-in"><StepTab workspace={workspace} making={making} stepId={side.stepId} /></div>;
}

// ---- Step

function StepTab({ workspace, making, stepId }: { workspace: Doc<'workspace'>; making: Making; stepId: string }) {
  const project = making.project!;
  const dot = making.dots.find((d) => d.step.id === stepId) ?? making.current ?? making.dots[0];
  const [busy, setBusy] = useState(false);
  if (!dot) return <p className="mono">This piece follows no workflow yet.</p>;
  const { step, n } = dot;
  const { run, key, waiting } = making;
  const state = stateOf(run?.data, step.id);
  const word = dot.status === 'failed' ? 'Failed' : LOOK_WORD[dot.look];
  const screen = (to: Screen) => making.openView(to === 'board' ? 'board' : to === 'final' ? 'final' : to === 'recording' ? 'edit' : 'drafts');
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
      {canRedo && <div className="addrow"><button type="button" className="lk" onClick={() => askAgain({ projectId: project.id, stepId: step.id, title: step.title })}>Ask for this step again</button><span className="mono">written in the Agent chat</span></div>}
    </div>
  );
}

// ---- Asking for a step again: a comment, written in the Agent popover, that waits with the others until Act.

type Again = { projectId: string; stepId: string; title: string };
let again: Again | null = null;
const againers = new Set<() => void>();
const useAgain = () => useSyncExternalStore((l) => (againers.add(l), () => void againers.delete(l)), () => again);
const setAgain = (next: Again | null) => { again = next; for (const l of againers) l(); };
export function askAgain(what: Again) {
  setAgain(what);
  requestAnimationFrame(() => dispatchEvent(new Event('studio:open-chat')));
}

/** The card in the popover for asking a step again. Mounted once with the piece. */
export function AgainInChat({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const what = useAgain();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  if (!what || what.projectId !== projectId) return null;
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    saveComment(workspace.id, { projectId, stepId: what.stepId, about: `the step “${what.title}”`, text: text.trim() })
      .then(() => { setText(''); setAgain(null); toast('Saved. Nothing runs until you press Act.'); }).catch(failed).finally(() => setBusy(false));
  };
  return (
    <InChat id={`again:${projectId}:${what.stepId}`} title={`Ask for “${what.title}” again`}>
      <form className="cmt-edit redo" onSubmit={save}>
        <textarea className="nin" rows={3} value={text} maxLength={2000} autoFocus onChange={(e) => setText(e.target.value)} placeholder="What should be different this time?" aria-label="What should be different this time" />
        <div className="w-row"><button className="btn sm pri" disabled={busy || !text.trim()}>Save as a comment</button><button type="button" className="lk" onClick={() => setAgain(null)}>Cancel</button><span className="mono">Waits with the others until Act.</span></div>
      </form>
    </InChat>
  );
}
