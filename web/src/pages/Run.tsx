// A run, live: the workflow's canvas with each step showing where it is, and beside it the Details of the run as a
// whole or of the step that is open, with what it said, what it made, and the controls to run it again, skip it or
// keep its result. The way on is at the right of the top bar; what a You step asks is in the Agent popover.
import { StepSkills } from '../workflows/SkillChips.tsx';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import type { Doc, Step } from '@studio/shared/domain';
import { InChat } from '../agent/InChat.tsx';
import { Markdown } from '../agent/Markdown.tsx';
import { WaitsInChat } from '../brand/Waits.tsx';
import { LiveStatus } from '../agent/Activity.tsx';
import { op } from '../lib/api.ts';
import { ago, span } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { readsOf } from '@studio/shared/knowledge';
import { partsNotice } from '@studio/shared/modes';
import { playbooksOf, workflowsFor } from '@studio/shared/workflows';
import { effortName, modelName } from '../lib/agents.ts';
import { useDoc, useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { goTo } from '../studio/piece.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { HeadNext, HeadSteps } from '../ui/NextStep.tsx';
import { runNext } from '../workflows/runNext.ts';
import { Flow, KindMark, type Live } from '../workflows/Flow.tsx';
import { Chips } from '../workflows/Know.tsx';
import { KINDS } from '../workflows/layout.ts';
import { activityFor, answerOf, childrenOf, deepWords, loopTry, madeLink, nodeLook, progressOf, RUN_WORD, stateOf, waitingIn, type Child, type Opens, type Screen } from '../workflows/live.ts';

type Run = Doc<'workflowRun'>;

/** A step to open when the run page next shows this run: the strip in a piece asks for one. */
export const wantedStep = new Map<string, string>();

export const openRun = (runId: string, stepId?: string) => {
  if (stepId) wantedStep.set(runId, stepId);
  go('run', runId);
};

/** Opens what a step made, or where a piece's step is answered. */
export function reach(to: Opens) {
  if ('page' in to) return go(to.page, to.id);
  goTo(to.projectId, to.ws, { ...(to.versionId ? { versionId: to.versionId } : {}), ...(to.cards ? { cards: to.cards } : {}) });
  go('project', to.projectId);
}

const LIVE = new Set(['running', 'waiting']);

export function RunPage({ workspace, runId }: { workspace: Doc<'workspace'>; runId: string }) {
  const run = useDoc('workflowRun', runId);
  if (!run || run.workspaceId !== workspace.id) {
    return <div className="doc-in"><div className="kn-none"><h3>This run is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows')}>Back to Workflows</button></div></div>;
  }
  return <Open key={run.id} workspace={workspace} run={run} />;
}

function Open({ workspace, run }: { workspace: Doc<'workspace'>; run: Run }) {
  const activities = useStudio((s) => s.activity);
  const docs = useStudio((s) => s.docs);
  const provider = useStudio((s) => s.providers.find((p) => p.id === run.data.provider));
  const workflows = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  // A run of a mode: its breakdown, and what the studio has to say about how much of what was shown was read.
  const breakdown = useDocs('breakdown', workspace.id).find((b) => b.data.runId === run.id);
  const notice = partsNotice(breakdown?.data.parts ?? null);
  const [selected, setSelected] = useState(() => {
    const wanted = wantedStep.get(run.id);
    wantedStep.delete(run.id);
    // A run waiting on the person opens on what it waits for.
    return wanted ?? (run.data.status === 'waiting' && run.data.at ? run.data.at : '');
  });
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLElement>(null);
  const { steps } = run.data;
  const find = (id: string) => docs.get(id);
  const project = run.data.target.projectId ? find(run.data.target.projectId) as Doc<'project'> | undefined : undefined;
  const agent = provider?.label ?? 'The agent';
  const live = LIVE.has(run.data.status);
  const looks = Object.fromEntries(steps.map((s) => {
    const state = stateOf(run.data, s.id);
    return [s.id, nodeLook(s, state, activityFor(activities.values(), state.messageId), s.kind === 'workflow' ? childrenOf(state, find) : [])];
  }));
  const open = steps.find((s) => s.id === selected);
  useEffect(() => { heading.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }); }, [selected]);

  /** The things the run made of one kind, the newest last. */
  const madeOf = (kind: string) => steps.flatMap((s) => stateOf(run.data, s.id).result?.made ?? []).filter((m) => m.kind === kind && docs.has(m.id)).map((m) => m.id);
  const screen = (to: Screen) => {
    if (to === 'deck') return go('deck');
    if (!project) return;
    const drafts = madeOf('draft');
    const draft = drafts[drafts.length - 1];
    if (to === 'board') return reach({ projectId: project.id, ws: 'board' });
    if (to === 'final') return reach({ projectId: project.id, ws: 'final' });
    reach(draft ? { projectId: project.id, ws: draft } : { projectId: project.id, ws: 'board' });
  };
  const flowLive: Live = {
    looks, agent, loopLabel: (loop) => loopTry(loop, run.data),
    onAnswer: (stepId, to) => (to ? screen(to) : setSelected(stepId)),
  };

  const act = (name: string, input: Record<string, unknown>, done: string) => {
    setBusy(true);
    op(name, input, workspace.id).then(() => toast(done)).catch(failed).finally(() => setBusy(false));
  };
  const stop = () => act('run_stop', { id: run.id }, 'Stopped. Nothing more starts.');

  const { over, all } = progressOf(run.data);
  const at = open ? steps.indexOf(open) + 1 : 0;
  const target = project ? project.data.title : workspace.data.name;
  const parent = run.data.parent ? find(run.data.parent.runId) as Run | undefined : undefined;
  // A run it started that waits on the person: the one to open.
  const waiting = waitingIn(run, find);
  const child = waiting && waiting.id !== run.id ? waiting : null;
  const youStep = run.data.status === 'waiting' ? steps.find((s) => s.id === run.data.at && s.kind === 'you') : undefined;
  const next = runNext(run.data, { child: child ? { title: child.data.title } : null, piece: Boolean(project) });
  const go1 = () => {
    const d = next.does;
    if (d.to === 'screen') screen(d.screen);
    else if (d.to === 'done' && youStep) act('step_answer', { runId: run.id, stepId: youStep.id, answer: d.said }, 'Answered. The run goes on.');
    else if (d.to === 'child' && child) go('run', child.id);
    else if (d.to === 'retry') act('step_run', { runId: run.id, stepId: d.stepId }, 'Running it again.');
    else if (d.to === 'piece' && project) go('project', project.id);
    else if (d.to === 'again') act('step_run_from', { runId: run.id, stepId: steps[0]!.id }, 'Running again from the start. Kept results stay.');
  };
  const nowAt = steps.find((s) => s.id === run.data.at) ?? steps.find((s) => LIVE.has(stateOf(run.data, s.id).status)) ?? steps.find((s) => stateOf(run.data, s.id).status === 'todo') ?? steps[steps.length - 1];

  return (
    <div className="wf-page run-page">
      {nowAt && <HeadSteps steps={steps.map((s) => ({ key: s.id, label: s.title }))} at={nowAt.id} waiting={run.data.status === 'waiting' ? 'Your turn' : undefined} />}
      <HeadNext label={next.label} onClick={go1} missing={next.missing} working={busy ? 'Saving' : next.working}
        also={live ? <button type="button" className="btn sm run-stop" disabled={busy} onClick={stop} title="Stop the run" aria-label="Stop the run"><Icon svg={IC.x} /><span className="run-stop-t">Stop the run</span></button> : undefined} />
      {youStep && <YouAsk run={run} step={youStep} onScreen={screen} />}
      <div className="wf-stage">
        <Flow id={`run:${run.id}`} workspace={workspace} items={steps.map((step) => ({ step, mark: 'same' }))} selected={selected} editable={false} onSelect={setSelected}
          titleOf={(key) => workflows.find((w) => w.key === key)?.title ?? null} live={flowLive} />
      </div>
      <aside className="wf-side" aria-label="Details" ref={heading}>
        <div className="kr-h">
          <span>{open ? `Step ${at} of ${all} · ${KINDS[open.kind].name}` : `Run · ${RUN_WORD[run.data.status]}`}</span>
          {open && <button type="button" className="icon-btn" onClick={() => setSelected('')} aria-label="Back to the run"><Icon svg={IC.x} /></button>}
        </div>
        {breakdown && (
          <div className="bw run-bd">
            {notice && <div className="fbsum warn" role="alert"><b>{notice.title}.</b> {notice.text} Attach the {breakdown.data.parts!.unit}s on the breakdown to have all of them studied.</div>}
            <button type="button" className="btn sm" onClick={() => go('breakdown', breakdown.id)}>Open the breakdown<Icon svg={IC.ar} /></button>
          </div>
        )}
        <div className="kr-b" key={open ? `step:${open.id}` : 'whole'}>
          {open ? <StepSide workspace={workspace} run={run} step={open} agent={agent} activity={looks[open.id]!.activity} kids={looks[open.id]!.children} busy={busy} setBusy={setBusy} find={find} onScreen={screen} askedElsewhere />
            : (
              <>
                <h2 tabIndex={-1} className="wf-h2">{run.data.title}</h2>
                <p className={`run-now s-${run.data.status}`}>{run.data.status === 'running' && <i aria-hidden="true" />}{deepWords(run, find)}</p>
                {child && <p><button type="button" className="lk" onClick={() => go('run', child.id)}>“{child.data.title}” waits for you</button></p>}
                <p className="kr-say">{over} of {all} steps done · started {ago(run.createdAt)}{provider ? ` · ${provider.label}` : ''}</p>
                <h5>{project ? 'The piece' : 'For'}</h5>
                {project ? <p><button type="button" className="lk" onClick={() => go('project', project.id)}>{target}</button></p> : <p>{target}</p>}
                {parent && <><h5>Started by</h5><p><button type="button" className="lk" onClick={() => go('run', parent.id)}>{parent.data.title}</button></p></>}
                <h5>The workflow</h5>
                <p><button type="button" className="lk" onClick={() => go('workflow', run.data.workflowKey)}>{run.data.title}</button><span className="run-copy"> The run follows the steps as they were when it started.</span></p>
                <p className="kr-say">Open a step to see what it did and what it made.</p>
              </>
            )}
        </div>
        <div className="kr-f">
          {open ? <StepControls run={run} step={open} busy={busy} act={act} />
            : !live && project && <button type="button" className="btn sm" disabled={busy} onClick={() => act('step_run_from', { runId: run.id, stepId: steps[0]!.id }, 'Running again from the start. Kept results stay.')}>Run it again</button>}
        </div>
      </aside>
    </div>
  );
}

/** What the step was given: the brand knowledge it read, the playbooks it followed, and who ran it. A chip turns amber when what it read has changed since. */
export function Given({ workspace, step, state }: { workspace: Doc<'workspace'>; step: Step; state: ReturnType<typeof stateOf> }) {
  const providers = useStudio((s) => s.providers);
  const reads = state.read?.map((r) => r.key) ?? readsOf(step);
  const books = state.followed?.map((f) => f.key) ?? playbooksOf(step);
  const used = state.used;
  const ran = state.status !== 'todo' && Boolean(state.read);
  if (!reads.length && !books.length && !used && !state.skills?.length && !step.skills?.length) return null;
  const who = used ? providers.find((p) => p.id === used.provider) : undefined;
  return (
    <div className="run-given">
      {reads.length > 0 && <><h5>{ran ? 'What it read' : 'Reads from Brand'}</h5><div className="kcs"><Chips workspace={workspace} brand={reads} read={state.read} /></div></>}
      {books.length > 0 && <><h5>{ran ? 'Playbooks it followed' : 'Follows these playbooks'}</h5><div className="kcs"><Chips workspace={workspace} books={books} followed={state.followed} /></div></>}
      <StepSkills step={step} editable={false} state={state.skills ? state : undefined} />
      {used && <><h5>Ran on</h5><p className="kr-say">{[who?.label ?? used.provider, used.model && modelName(who, used.model), used.effort && effortName(used.effort)].filter(Boolean).join(' · ')}{step.model ? ' (set on this step)' : ''}</p></>}
    </div>
  );
}

type SideProps = {
  workspace: Doc<'workspace'>; run: Run; step: Step; agent: string; activity: ReturnType<typeof nodeLook>['activity']; kids: Child[]; busy: boolean; setBusy: (busy: boolean) => void;
  find: (id: string) => Doc | undefined; onScreen: (to: Screen) => void;
  /** The page asks the step's question in the Agent popover itself (the run page does), so this only says it waits. */
  askedElsewhere?: boolean;
};

/** One step of a run, shown outside the run page: the Studio's step panel. It works out who ran it and what it started. */
export function RunStep({ workspace, run, stepId, onScreen }: { workspace: Doc<'workspace'>; run: Run; stepId: string; onScreen: (to: Screen) => void }) {
  const activities = useStudio((s) => s.activity);
  const docs = useStudio((s) => s.docs);
  const provider = useStudio((s) => s.providers.find((p) => p.id === run.data.provider));
  const [busy, setBusy] = useState(false);
  const step = run.data.steps.find((s) => s.id === stepId);
  if (!step) return null;
  const find = (id: string) => docs.get(id);
  const state = stateOf(run.data, step.id);
  return <StepSide workspace={workspace} run={run} step={step} agent={provider?.label ?? 'The agent'} activity={activityFor(activities.values(), state.messageId)}
    kids={step.kind === 'workflow' ? childrenOf(state, find) : []} busy={busy} setBusy={setBusy} find={find} onScreen={onScreen} />;
}

/** One step of the run: where it is, what it said and made, and what went wrong. */
function StepSide({ workspace, run, step, agent, activity, kids, busy, setBusy, find, onScreen, askedElsewhere }: SideProps) {
  const state = stateOf(run.data, step.id);
  const look = nodeLook(step, state, activity, kids);
  const result = state.result;
  const took = state.startedAt && state.endedAt ? span(state.endedAt - state.startedAt) : '';
  const made = (result?.made ?? []).filter((m) => m.kind !== 'workflowRun' || !kids.length).map((m) => ({ m, link: madeLink(m, find) }));
  return (
    <>
      <h2 tabIndex={-1} className="wf-h2">{step.title}</h2>
      <p className={`run-now s-${look.status}`}>{look.status === 'running' && <i aria-hidden="true" />}{look.word}{look.kept ? ', result kept' : ''}{took ? ` · took ${took}` : state.startedAt && look.status === 'running' ? ` · since ${ago(state.startedAt)}` : ''}{state.tries > 0 && step.kind === 'check' ? ` · sent back ${state.tries} ${state.tries === 1 ? 'time' : 'times'}` : ''}</p>
      <p className="kr-t">{step.says}</p>
      <p className="kr-say wf-means"><KindMark kind={step.kind} />{KINDS[step.kind].means}</p>
      <Given workspace={workspace} step={step} state={state} />
      {look.status === 'running' && (
        <div className="run-live">{activity ? <LiveStatus activity={activity} agent={agent} /> : <div className="live-line working" role="status"><i aria-hidden="true" /><span>{look.line}</span></div>}</div>
      )}
      {look.status === 'waiting' && <>
        {/* What the step asks is in the Agent popover. Here, only that it waits on the person. */}
        {!askedElsewhere && <YouAsk run={run} step={step} onScreen={onScreen} busy={busy} setBusy={setBusy} />}
        <WaitsInChat><b>Your turn</b>: {step.ask?.asks ?? step.says}</WaitsInChat>
      </>}
      {kids.length > 0 && (
        <>
          <h5>{kids.length === 1 ? 'The run it started' : `The ${kids.length} runs it started`}</h5>
          <div className="run-made">
            {kids.map((kid) => (
              <button type="button" key={kid.id} className={`made run-kid s-${kid.status}`} onClick={() => go('run', kid.id)}><span><small>{kid.words}</small><b>{kid.title}</b></span><em>Open</em></button>
            ))}
          </div>
        </>
      )}
      {state.error && <><h5>Why it failed</h5><p className="wf-why">{state.error}</p></>}
      {result?.verdict && (
        <><h5>The check said</h5><p className="run-verdict"><b>{result.verdict === 'pass' ? 'It passes.' : 'Sent back.'}</b> {result.reason}</p></>
      )}
      {result?.text && <><h5>What it said</h5><div className="run-said"><Markdown text={result.text} /></div></>}
      {made.length > 0 && (
        <>
          <h5>What it made</h5>
          <div className="run-made">
            {made.map(({ m, link }) => link.opens
              ? <button type="button" key={`${m.kind}:${m.id}`} className="made" onClick={() => reach(link.opens!)}><span><small>{link.what}</small><b>{link.title}</b></span><em>Open</em></button>
              : <div key={`${m.kind}:${m.id}`} className="made"><span><small>{link.what}</small><b>{link.title}</b></span></div>)}
          </div>
        </>
      )}
      {look.status === 'done' && !result?.text && !made.length && !result?.verdict && <p className="kr-say">It finished without a word.</p>}
      {look.status === 'todo' && <p className="kr-say">It hasn’t run yet.</p>}
    </>
  );
}

/** What a You step asks the person, in the Agent popover: go to where it is answered, go on, or say it in words. */
function YouAsk({ run, step, onScreen, busy: shared, setBusy: share }: { run: Run; step: Step; onScreen: (to: Screen) => void; busy?: boolean; setBusy?: (busy: boolean) => void }) {
  const answer = answerOf(step);
  const [words, setWords] = useState('');
  const [mine, setMine] = useState(false);
  const busy = shared ?? mine;
  const setBusy = share ?? setMine;
  const answerWith = (text: string) => {
    setBusy(true);
    op('step_answer', { runId: run.id, stepId: step.id, answer: text }, run.workspaceId).then(() => { setWords(''); toast('Answered. The run goes on.'); }).catch(failed).finally(() => setBusy(false));
  };
  const say = (e: FormEvent) => {
    e.preventDefault();
    answerWith(words.trim());
  };
  return (
    <InChat id={`run-ask:${run.id}:${step.id}`} waiting={`Your turn: ${step.title}`} open title={`“${run.data.title}” asks`}>
      <section className="run-ask" aria-label="Waiting for you">
        <p>{step.ask?.asks ?? step.says}</p>
        {answer?.screen && <button type="button" className="btn sm pri" onClick={() => onScreen(answer.screen!)}>{step.title}<Icon svg={IC.ar} /></button>}
        {answer?.done && <p className="run-done"><button type="button" className="btn sm" disabled={busy} onClick={() => answerWith(`${answer.done}.`)}>{answer.done}</button><span className="kr-say">The rest stay on the Backlog for later.</span></p>}
        {answer?.words && (
          <form className="run-say" onSubmit={say}>
            <textarea className="nin" rows={3} value={words} maxLength={4000} onChange={(e) => setWords(e.target.value)} aria-label="Your answer"
              placeholder={answer.screen ? 'Or say it here, in a few words' : 'Your answer'} />
            <button className={`btn sm${answer.screen ? '' : ' pri'}`} disabled={busy || !words.trim()}>{answer.screen ? 'Go on with this' : 'Answer'}</button>
          </form>
        )}
      </section>
    </InChat>
  );
}

/** What the person can do with a step: run it, run from it, try again, skip it, keep its result, stop the run. */
/** Stopping the whole run is not here: it sits beside the way on, in the top bar. */
function StepControls({ run, step, busy, act }: { run: Run; step: Step; busy: boolean; act: (name: string, input: Record<string, unknown>, done: string) => void }) {
  const state = stateOf(run.data, step.id);
  const ids = { runId: run.id, stepId: step.id };
  const runIt = (label: string) => <button type="button" className="btn sm" disabled={busy} onClick={() => act('step_run', ids, `Running “${step.title}”.`)}>{label}</button>;
  const fromHere = <button type="button" className="btn sm" disabled={busy} onClick={() => act('step_run_from', ids, `Running again from “${step.title}”. Kept results stay.`)}>Run from here</button>;
  const skip = <button type="button" className="btn sm" disabled={busy} onClick={() => act('step_skip', ids, `Skipped “${step.title}”.`)}>Skip</button>;
  if (state.status === 'running') return null;
  if (state.status === 'waiting') return <>{skip}</>;
  if (state.status === 'failed') return <>{runIt('Try again')}{fromHere}{skip}</>;
  if (state.status === 'done') {
    return (
      <>
        {runIt('Run this step')}{fromHere}
        <button type="button" className="btn sm" disabled={busy} onClick={() => act('step_keep', { ...ids, keep: !state.kept }, state.kept ? 'Let go. Running it again makes it again.' : 'Kept. Running it again leaves this as it is.')}>
          {state.kept ? 'Let this result go' : 'Keep this result'}
        </button>
      </>
    );
  }
  return <>{step.kind !== 'you' && runIt('Run this step')}{fromHere}{state.status === 'todo' && skip}</>;
}
