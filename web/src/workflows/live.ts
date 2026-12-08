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
export type Answer = { words: boolean; screen: Screen | null };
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
  // What only the person knows can be said in a few words here as well as on the board.
  return { words: !found || found.screen === 'board', screen: found?.screen ?? null };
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
};

export function nodeLook(step: Step, state: State, activity: Activity | null = null): NodeLook {
  const status = state.status;
  const result = state.result;
  let line = '';
  if (status === 'done') {
    if (step.kind === 'check' && result?.verdict === 'pass') line = `Passed. ${result.reason ?? ''}`.trim();
    else line = firstLine(result?.text ?? '') || (result?.made.length ? `Made ${result.made.length} ${result.made.length === 1 ? 'thing' : 'things'}` : 'Done');
  } else if (status === 'running') {
    line = activity?.label || (step.kind === 'studio' ? 'The studio is on it' : step.kind === 'workflow' ? 'Waiting for the runs it started' : 'Starting');
  } else if (status === 'waiting') {
    line = firstLine(step.ask?.asks ?? step.says, 120);
  } else if (status === 'failed') {
    line = state.error || 'It failed.';
  } else if (status === 'todo' && step.kind === 'check' && result?.verdict === 'back') {
    line = `Sent back: ${result.reason ?? ''}`.trim();
  }
  return { status, word: STATUS_WORD[status], line: short(line, 220), activity: status === 'running' ? activity : null, answer: status === 'waiting' ? answerOf(step) : null, kept: Boolean(state.kept) };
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
    case 'playbook': return { what, title: named, opens: { page: 'how', id: str('key') } };
    case 'strategy': case 'proposal': case 'account': return { what, title: named || what, opens: { page: 'brand', id: '' } };
    case 'workflowRun': return { what, title: named, opens: { page: 'run', id: made.id } };
    default: return { what, title: named || what, opens: null };
  }
}
