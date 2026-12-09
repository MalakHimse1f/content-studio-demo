// A run as the person sees it, live: what each step shows on its node, how a step waiting on them is answered, the
// run's status in words, the strip of steps in a piece, and where each thing a step made opens. Pure, so it can be
// tested without a page.
import type { Doc, Step, WorkflowRun } from '@studio/shared/domain';
import type { Activity } from '@studio/shared/protocol';
import type { Loop } from './layout.ts';

export type StepStatus = 'todo' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped';
export type RunStatus = WorkflowRun['status'];
type State = WorkflowRun['states'][string];
type RunLike = Pick<WorkflowRun, 'steps' | 'states' | 'status' | 'at'>;

export const STATUS_WORD: Record<StepStatus, string> = { todo: 'To do', running: 'Running', waiting: 'Waiting for you', done: 'Done', failed: 'Failed', skipped: 'Skipped' };
export const RUN_WORD: Record<RunStatus, string> = { running: 'Running', waiting: 'Waiting for you', done: 'Done', failed: 'Failed', stopped: 'Stopped' };

const TODO: State = { status: 'todo', tries: 0 };
export const stateOf = (run: Pick<WorkflowRun, 'states'> | null | undefined, stepId: string): State => run?.states[stepId] ?? TODO;
const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
/** The first line of what a step said, plain. */
export const firstLine = (text: string, max = 140) => short((text.replace(/[#*_`>]/g, '').split(/\n+/).map((l) => l.trim()).find(Boolean) ?? '').replace(/:$/, '.'), max);

/** Where a step waiting on the person is answered: the screen that answers it, and whether a few words do too. */
export type Screen = 'deck' | 'board' | 'draft' | 'final' | 'recording';
export type Answer = { words: boolean; screen: Screen | null; done?: string };
const SCREENS: Array<{ ops: string[]; screen: Screen }> = [
  { ops: ['concept_decide'], screen: 'deck' },
  { ops: ['version_final'], screen: 'final' },
  { ops: ['recording_add', 'recording_use', 'screen_set'], screen: 'recording' },
  { ops: ['review_start', 'media_make'], screen: 'draft' },
  { ops: ['board_send'], screen: 'board' },
];

/** A You step a plain answer satisfies is answered in words; one an existing screen answers opens that screen. */
export function answerOf(step: Pick<Step, 'kind' | 'ask'>): Answer | null {
  if (step.kind !== 'you') return null;
  const by = step.ask?.answeredBy ?? [];
  const found = SCREENS.find((s) => s.ops.some((op) => by.includes(op)));
  // What only the person knows can be said in a few words here as well as on the board. Ideas left for later need
  // not hold the run up: the person can go on with the ones kept.
  return { words: !found || found.screen === 'board', screen: found?.screen ?? null, ...(found?.screen === 'deck' ? { done: 'Go on with the ones I kept' } : {}) };
}

/** The agent's live activity for a step's turn: the same line the agent panel shows. */
export function activityFor(activities: Iterable<Activity>, messageId: string | undefined): Activity | null {
  if (!messageId) return null;
  for (const a of activities) if (a.requestId === messageId) return a;
  return null;
}

/** What one node shows for where its step is in the run. */
export type NodeLook = {
  status: StepStatus; word: string;
  /** One line under what the step does: its result, the reason it failed, what it waits for. */
  line: string;
  /** Running: what the agent is doing this second. */
  activity: Activity | null;
  /** Waiting: how it is answered. */
  answer: Answer | null;
  kept: boolean;
  /** A Workflow step: the runs it started, each with how it stands. */
  children: Child[];
  /** What the step read from Brand as it started, the playbooks it followed, and who ran it. */
  read?: State['read'];
  followed?: State['followed'];
  used?: State['used'];
  /** The skills it named, and whether its agent read each: the studio's own record. */
  skills?: State['skills'];
};

export function nodeLook(step: Step, state: State, activity: Activity | null = null, children: Child[] = []): NodeLook {
  const status = state.status;
  const result = state.result;
  let line = '';
  if (status === 'done') {
    if (step.kind === 'check' && result?.verdict === 'pass') line = `Passed. ${result.reason ?? ''}`.trim();
    else line = firstLine(result?.text ?? '') || (result?.made.length ? `Made ${result.made.length} ${result.made.length === 1 ? 'thing' : 'things'}` : 'Done');
  } else if (status === 'running') {
    // One run started is listed under the step with where it is, so the line only says the step waits on it.
    line = activity?.label || (step.kind === 'studio' ? 'The studio is on it' : step.kind === 'workflow' ? (children.length > 1 ? rollup(children) : 'Waiting for the run it started') : 'Starting');
  } else if (status === 'waiting') {
    line = firstLine(step.ask?.asks ?? step.says, 120);
  } else if (status === 'failed') {
    line = state.error || 'It failed.';
    if (step.kind === 'workflow' && children.length > 1) line = `${line}. ${rollup(children)}`;
  } else if (status === 'todo' && step.kind === 'check' && result?.verdict === 'back') {
    line = `Sent back: ${result.reason ?? ''}`.trim();
  }
  return {
    status, word: STATUS_WORD[status], line: short(line, 220), activity: status === 'running' ? activity : null, answer: status === 'waiting' ? answerOf(step) : null, kept: Boolean(state.kept),
    children: step.kind === 'workflow' ? children : [],
    ...(state.read ? { read: state.read } : {}), ...(state.followed ? { followed: state.followed } : {}), ...(state.used ? { used: state.used } : {}), ...(state.skills ? { skills: state.skills } : {}),
  };
}

// ---- Runs started by a Workflow step -------------------------------------------------------------------------

type RunDoc = Pick<Doc<'workflowRun'>, 'id' | 'data'>;
type Find = (id: string) => Doc | undefined;

/** A run a Workflow step started, as the step shows it: what it makes, and how it stands, counting the runs it started. */
export type Child = { id: string; title: string; status: RunStatus; words: string };

const runIn = (find: Find, id: string): RunDoc | undefined => {
  const doc = find(id);
  return doc?.kind === 'workflowRun' ? doc as Doc<'workflowRun'> : undefined;
};

/** The runs one step started. */
const kidsOf = (state: State, find: Find): RunDoc[] => (state.result?.made ?? []).flatMap((m) => {
  const run = m.kind === 'workflowRun' ? runIn(find, m.id) : undefined;
  return run ? [run] : [];
});

/** The run, or one it started still going, that waits on the person: the one to open. */
export function waitingIn(run: RunDoc, find: Find, seen = new Set<string>()): RunDoc | null {
  if (seen.has(run.id)) return null;
  seen.add(run.id);
  if (run.data.status === 'waiting') return run;
  if (run.data.status !== 'running') return null;
  for (const step of run.data.steps) {
    const state = stateOf(run.data, step.id);
    if (step.kind !== 'workflow' || state.status !== 'running') continue;
    for (const kid of kidsOf(state, find)) {
      const found = waitingIn(kid, find, seen);
      if (found) return found;
    }
  }
  return null;
}

/** How a run stands, counting the runs it started: running, but waiting for you when one of them waits on you. */
export function deepStatus(run: RunDoc, find: Find): RunStatus {
  return run.data.status === 'running' && waitingIn(run, find) ? 'waiting' : run.data.status;
}

/** The run's status in a few words, saying what a run it started waits on you for. */
export function deepWords(run: RunDoc, find: Find): string {
  const waiting = run.data.status === 'running' ? waitingIn(run, find) : null;
  return waiting ? runWords(waiting.data) : runWords(run.data);
}

export function childrenOf(state: State, find: Find): Child[] {
  return kidsOf(state, find).map((run) => {
    const piece = run.data.target.projectId ? find(run.data.target.projectId) : undefined;
    const named = piece && typeof (piece.data as { title?: unknown }).title === 'string' ? (piece.data as { title: string }).title : '';
    return { id: run.id, title: named ? `${run.data.title}: ${short(named, 70)}` : run.data.title, status: deepStatus(run, find), words: deepWords(run, find) };
  });
}

const ORDER: RunStatus[] = ['waiting', 'running', 'failed', 'stopped', 'done'];
const ROLLED: Record<RunStatus, string> = { waiting: 'waiting for you', running: 'running', failed: 'failed', stopped: 'stopped', done: 'done' };

/** The runs a step started, summed up: "1 waiting for you, 1 running". One run says where it is. */
export function rollup(children: Child[]): string {
  if (!children.length) return '';
  if (children.length === 1) return children[0]!.words;
  return ORDER.flatMap((status) => {
    const n = children.filter((c) => c.status === status).length;
    return n ? [`${n} ${ROLLED[status]}`] : [];
  }).join(', ');
}

/** A check's loop during a run: which try it is on, counted the way the runner counts. Null before the loop starts. */
export function loopTry(loop: Pick<Loop, 'check' | 'from' | 'to'>, run: RunLike): string | null {
  const check = run.steps[loop.to];
  if (!check) return null;
  const started = run.steps.slice(loop.from, loop.to + 1).some((s) => stateOf(run, s.id).status !== 'todo') || stateOf(run, check.id).tries > 0;
  if (!started) return null;
  const most = (check.tries ?? 1) + 1;
  return `try ${Math.min(stateOf(run, check.id).tries + 1, most)} of ${most}`;
}

const titleAt = (run: RunLike) => run.steps.find((s) => s.id === run.at)?.title ?? '';

/** The run's status in a few words, for the header. */
export function runWords(run: RunLike): string {
  const at = titleAt(run);
  if (run.status === 'running') return at ? `Running: ${at}` : 'Running';
  if (run.status === 'waiting') return at ? `Waiting for you: ${at}` : 'Waiting for you';
  if (run.status === 'failed') return at ? `Failed at ${at}` : 'Failed';
  return RUN_WORD[run.status];
}

/** How far along it is: steps done or skipped, of all of them. */
export function progressOf(run: RunLike): { over: number; all: number } {
  return { over: run.steps.filter((s) => ['done', 'skipped'].includes(stateOf(run, s.id).status)).length, all: run.steps.length };
}

/** The strip along the top of a piece: one item per step, and the line that sums it up. No run: every step to do. */
export type Strip = { items: Array<{ id: string; n: number; title: string; status: StepStatus }>; summary: string; live: boolean };
export function stripOf(steps: Step[], run: RunLike | null): Strip {
  const items = steps.map((s, i) => ({ id: s.id, n: i + 1, title: s.title, status: run ? stateOf(run, s.id).status : 'todo' as StepStatus }));
  if (!run) return { items, summary: `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}, not started`, live: false };
  const at = run.steps.findIndex((s) => s.id === run.at);
  const live = run.status === 'running' || run.status === 'waiting';
  const { over, all } = progressOf(run);
  // The step itself is named on the strip, so the line only says where it is.
  const summary = live && at >= 0 ? (run.status === 'waiting' ? `Step ${at + 1} of ${all}, waiting for you` : `Step ${at + 1} of ${all}`)
    : run.status === 'done' ? `Done, ${all} of ${all}`
    : run.status === 'failed' ? `Failed at ${titleAt(run) || 'a step'}`
    : `Stopped, ${over} of ${all} done`;
  return { items, summary, live };
}

/** Where a thing a step made opens: a page, or a part of a piece's canvas. */
export type Opens = { page: string; id: string } | { projectId: string; ws: string; versionId?: string; cards?: string[] };
export type MadeLink = { what: string; title: string; opens: Opens | null };

const WHAT: Record<string, string> = {
  boardItem: 'Card', draft: 'Draft', version: 'Version', concept: 'Idea', note: 'Note', capture: 'Source', recipe: 'Format', libraryItem: 'Sheet',
  playbook: 'Style', strategy: 'Strategy', proposal: 'Strategy change', account: 'Account', workflowRun: 'Run', recordingTake: 'Recording', trend: 'Trend',
  startPhoto: 'Photo', shot: 'Shot',
};

/** A thing a step made, named and with the screen it opens on. `find` reads a doc by id; one that is gone has no link. */
export function madeLink(made: { kind: string; id: string }, find: (id: string) => Doc | undefined): MadeLink {
  const doc = find(made.id);
  const data = (doc?.data ?? {}) as Record<string, unknown>;
  const str = (key: string) => (typeof data[key] === 'string' ? data[key] as string : '');
  const named = short(str('title') || str('name') || str('summary') || str('goal') || str('text') || str('idea'), 90);
  if (made.kind === 'peer') return { what: str('kind') === 'creator' ? 'Creator' : 'Competitor', title: named || 'A profile', opens: doc ? { page: 'brand', id: made.id } : null };
  const what = WHAT[made.kind] ?? 'Made';
  if (!doc) return { what, title: 'No longer here', opens: null };
  switch (made.kind) {
    case 'boardItem': return { what, title: named || 'A card on the board', opens: { projectId: str('projectId'), ws: str('space') || 'board', cards: [made.id] } };
    case 'draft': return { what, title: `Draft ${str('label')}${str('note') ? `: ${short(str('note'), 60)}` : ''}`, opens: { projectId: str('projectId'), ws: made.id } };
    case 'version': return { what, title: `Version ${str('label')}`, opens: str('draftId') ? { projectId: str('projectId'), ws: str('draftId'), versionId: made.id } : null };
    case 'recordingTake': return { what, title: named || 'A take', opens: null };
    case 'concept': return { what, title: named, opens: { page: 'backlog', id: made.id } };
    case 'note': return { what, title: named || 'A note', opens: { page: 'knowledge', id: made.id } };
    case 'capture': case 'recipe': return { what, title: named || 'A source', opens: { page: 'research', id: made.id } };
    case 'libraryItem': return { what, title: named, opens: { page: 'library', id: made.id } };
    case 'playbook': return { what, title: named, opens: { page: 'playbook', id: str('key') } };
    case 'strategy': case 'proposal': case 'account': return { what, title: named || what, opens: { page: 'brand', id: '' } };
    case 'workflowRun': return { what, title: named, opens: { page: 'run', id: made.id } };
    default: return { what, title: named || what, opens: null };
  }
}
