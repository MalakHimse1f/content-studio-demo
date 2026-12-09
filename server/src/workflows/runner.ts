// The studio runs every workflow itself: it holds the run and moves it one step at a time. Each agent step is one
// focused agent turn in the target's place; a studio step is one of the studio's own actions; a You step waits for
// the person; a check must end with a verdict; a workflow step runs other workflows and waits for them.
import type { Doc, Kind, Step, WorkflowRun } from '@studio/shared/domain';
import { given, type FillContext } from '@studio/shared/fill';
import { knowledge, readsOf } from '@studio/shared/knowledge';
import { playbooksFor, versionOf } from '@studio/shared/playbooks';
import type { Actor } from '@studio/shared/protocol';
import { GENERAL_WORKFLOWS, makesWholePiece, sameMaking as sameRun } from '@studio/shared/formats';
import { checkerOf, playbooksOf, skillsOf, stepMessage, workflowsFor } from '@studio/shared/workflows';
import type { TurnEnd } from '../agents/manager.ts';
import type { Called, OpContext, Registry, Services } from '../ops/registry.ts';
import { lookBegun, lookWords } from '../ops/review.ts';
import { StoreError, type Store, type Writer } from '../store/store.ts';
import { brandContext, ideasContext, pieceContext } from './context.ts';

type Run = Doc<'workflowRun'>;
type Data = WorkflowRun;
type State = Data['states'][string];
type Target = Data['target'];
type Made = { kind: string; id: string };
export type Choice = { provider?: 'claude' | 'codex' | 'antigravity'; model?: string; effort?: string };
export type Sent = { threadId: string; messageId: string };
type Outcome = { how: 'done' | 'failed' | 'stopped'; text?: string; error?: string };

const SYSTEM: Actor = { type: 'system' };
const LIVE: ReadonlySet<string> = new Set(['running', 'waiting']);
const OVER: ReadonlySet<string> = new Set(['done', 'skipped']);
export const RESTARTED = 'The studio restarted during this step';
export const NO_VERDICT = 'The check gave no verdict';
const STOPPED = 'This step was stopped before it finished.';

/** What an agent's turn makes that a step keeps: the things a person would look for afterwards. */
const MADE_KINDS: ReadonlySet<Kind> = new Set<Kind>([
  'boardItem', 'draft', 'version', 'concept', 'peer', 'note', 'trend', 'capture', 'libraryItem', 'account', 'strategy', 'proposal', 'recipe', 'playbook', 'startPhoto',
]);
/** The ids an answering action names, and what each is. */
const NAMED: Record<string, string> = { draftId: 'draft', versionId: 'version', shotId: 'shot', takeId: 'recordingTake', peerId: 'peer', accountId: 'account', sourceId: 'capture' };
/** The ids a studio action can be handed from the run. */
const FILLED = ['projectId', 'draftId', 'versionId', 'shotId', 'workspaceId'] as const;
/** Entry points that move the piece's run themselves. */
const DRIVES: ReadonlySet<string> = new Set(['board_build', 'drafts_make', 'media_make', 'review_start', 'research_start', 'breakdown_approve', 'workflow_save', 'workflow_remove']);

const stateOf = (run: Run | Data, stepId: string): State => ('data' in run ? run.data : run).states[stepId] ?? { status: 'todo', tries: 0 };
const isFresh = (step: Step) => step.kind === 'check' && playbooksOf(step).includes('fresh-eyes');
const short = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/** Whether a run is moving this piece now, so its steps, not the old writes, say what stage it is at. */
export function driven(reads: Pick<Writer, 'list'> | Store, project: Doc<'project'>): boolean {
  const runId = project.data.runId;
  if (!runId) return false;
  const run = reads.list('workflowRun', project.workspaceId).find((r) => r.id === runId);
  return Boolean(run && LIVE.has(run.data.status));
}

/**
 * The format a piece is made in, which is also the key of its workflow. There is no default by kind of post: a piece
 * gets its format where it is created, and one that has none cannot be made until the person picks it.
 */
export const makingKeyOf = (project: Doc<'project'>): string => {
  if (!project.data.workflowKey) throw new StoreError('invalid', `“${project.data.title}” has no format, so there are no steps to make it with. Pick its format in Studio first.`);
  return project.data.workflowKey;
};

/**
 * Whether a run is still how this piece is being made. A run started before formats arrived, on a general workflow or
 * on the brand's version of one, stays the piece's run: nothing in progress changes.
 */
export const sameMaking = (runKey: string, project: Doc<'project'>): boolean => sameRun(runKey, project.data);

/** How a turn ended, read from what it left in its thread, for a studio that closed in the meantime. */
function endFromThread(store: Store, messageId: string): Outcome | null {
  const message = store.find('message', messageId);
  if (!message) return { how: 'failed', error: RESTARTED };
  const thread = store.find('thread', message.data.threadId);
  const after = store.list('message', message.workspaceId)
    .filter((m) => m.data.threadId === message.data.threadId && m.id !== message.id && m.createdAt >= message.createdAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const next = after.findIndex((m) => m.data.role === 'user' && !m.data.queued);
  const replies = (next < 0 ? after : after.slice(0, next)).filter((m) => m.data.role === 'agent');
  // Still queued, or the thread was mid-turn on this very request: the turn is lost.
  if (message.data.queued || (next < 0 && (thread?.data.status === 'working' || thread?.data.status === 'waiting'))) return null;
  if (!replies.length && next < 0) return null;
  const parts = replies.flatMap((m) => m.data.parts);
  const error = parts.findLast((p) => p.type === 'error');
  if (error?.type === 'error') return { how: 'failed', error: error.text };
  const text = parts.findLast((p) => p.type === 'text');
  return { how: 'done', text: text?.type === 'text' ? text.text : '' };
}

/**
 * Before the agents tidy up after a restart: every step left running is settled. A turn that had already ended is
 * read from its reply; one that was lost fails. A studio job that finished counts; one that was cut off fails.
 */
export function reconcileRuns(store: Store): void {
  const runs = store.list('workflowRun').filter((r) => LIVE.has(r.data.status));
  if (!runs.length) return;
  store.write(SYSTEM, 'Picked up the workflows after a restart', (w) => {
    for (const run of runs) {
      w.update('workflowRun', run.id, (data) => {
        for (const step of data.steps) {
          const state = data.states[step.id];
          if (state?.status !== 'running') continue;
          let end: Outcome | null = null;
          if ((step.kind === 'agent' || step.kind === 'check') && state.messageId) end = endFromThread(store, state.messageId);
          if (step.kind === 'studio' && state.jobId) {
            const job = store.find('job', state.jobId);
            end = job?.data.status === 'done' ? { how: 'done', text: 'Done.' } : null;
          }
          if (step.kind === 'workflow') continue;
          if (!end) end = { how: 'failed', error: RESTARTED };
          settleState(data, step, state, end);
        }
        return data;
      });
    }
  });
}

/** Settles one step's state in place. Returns what the run should do next. */
function settleState(data: Data, step: Step, state: State, end: Outcome): 'advance' | 'stop' | 'fail' {
  state.endedAt = Date.now();
  // A step that runs on the person's comments is off the line: when it fails or is stopped, the run is still where it waited.
  const waited = step.on ? data.steps.find((s) => !s.on && data.states[s.id]?.status === 'waiting') : undefined;
  const fail = (error: string) => {
    state.status = 'failed';
    state.error = short(error || 'Something went wrong.', 600);
    data.status = waited ? 'waiting' : 'failed';
    data.at = waited?.id ?? step.id;
    return 'fail' as const;
  };
  if (end.how === 'failed') return fail(end.error ?? '');
  if (end.how === 'stopped') {
    state.status = 'failed';
    state.error = STOPPED;
    if (waited) data.status = 'waiting';
    else if (LIVE.has(data.status)) data.status = 'stopped';
    data.at = waited?.id ?? step.id;
    return 'stop';
  }
  const result = { text: '', made: [], ...state.result };
  result.text = short(end.text ?? result.text, 20000);
  if (step.kind === 'check') {
    if (!result.verdict) return fail(NO_VERDICT);
    if (result.verdict === 'back') {
      const reason = result.reason || 'It was sent back.';
      if (state.tries >= (step.tries ?? 1)) {
        state.result = result;
        return fail(reason);
      }
      // Back to the step it names, and every step after it, one more try.
      const from = data.steps.findIndex((s) => s.id === step.backTo);
      const to = data.steps.findIndex((s) => s.id === step.id);
      for (const s of data.steps.slice(Math.max(0, from), to)) {
        const was = stateOf(data, s.id);
        data.states[s.id] = { status: 'todo', tries: was.tries, ...(was.kept ? { kept: was.kept } : {}) };
      }
      data.states[step.id] = { status: 'todo', tries: state.tries + 1, result: { text: result.text, made: [], verdict: 'back', reason } };
      return 'advance';
    }
  }
  state.status = 'done';
  state.result = result;
  delete state.error;
  return 'advance';
}

export class Runner {
  #registry: Registry;
  #services: () => Services;
  #off: Array<() => void> = [];

  /** The comments a step is being done again for, by run and step, while that turn is asked. */
  #feedback = new Map<string, string>();
  /** Steps being done again for feedback, with the status the run had: when one settles the run goes back to it, and no later step starts. */
  #once = new Map<string, Pick<Data, 'status' | 'at'>>();
  #settled: Array<(run: Run, step: Step, how: Outcome['how']) => void> = [];

  /** Adds to what a run was started with: something the person gave after it began. Steps not yet run read it. */
  give(runId: string, summary: string, change: (inputs: Record<string, unknown>) => Record<string, unknown>): Run {
    return this.#change(runId, summary, (data) => { data.inputs = change({ ...data.inputs }); });
  }

  /** Hears when a step settles, however it ended. */
  onSettled(listener: (run: Run, step: Step, how: Outcome['how']) => void): () => void {
    this.#settled.push(listener);
    return () => { this.#settled = this.#settled.filter((l) => l !== listener); };
  }

  constructor(deps: { registry: Registry; services: () => Services }) {
    this.#registry = deps.registry;
    this.#services = deps.services;
  }

  get #store(): Store {
    return this.#services().store;
  }

  /** Starts listening: turns ending, jobs ending, things being made, and the person's answers. */
  attach(): void {
    const { agents, store } = this.#services();
    this.#off.push(agents.onTurnEnd((end) => this.#turnEnded(end)));
    this.#off.push(this.#registry.onCall((call) => this.#answered(call)));
    this.#off.push(store.onCommit(({ actor, changes }) => {
      for (const change of changes) {
        if (change.type === 'put' && change.doc.kind === 'job') this.#jobChanged(change.doc as Doc<'job'>);
      }
      if (actor.type === 'agent' && actor.threadId) this.#made(actor.threadId, changes.flatMap((c) => (c.type === 'put' && c.doc.rev === 1 && MADE_KINDS.has(c.doc.kind) ? [{ kind: c.doc.kind, id: c.doc.id }] : [])));
    }));
  }

  close(): void {
    for (const off of this.#off.splice(0)) off();
  }

  /** Once the studio listens: runs a restart left with nothing going on carry on. */
  resume(): void {
    for (const run of this.#store.list('workflowRun')) {
      if (run.data.status !== 'running') continue;
      const states = run.data.steps.map((s) => stateOf(run, s.id));
      const kids = run.data.steps.filter((s) => s.kind === 'workflow' && stateOf(run, s.id).status === 'running');
      for (const step of kids) this.#checkChildren(run.id, step.id);
      if (!states.some((s) => s.status === 'running')) this.#safely(() => this.advance(run.id));
    }
  }

  // Reading ----------------------------------------------------------------------------------

  get(runId: string): Run {
    return this.#store.get('workflowRun', runId);
  }

  #ctx(workspaceId: string | null, actor: Actor = SYSTEM): OpContext {
    return { ...this.#services(), actor, workspaceId, threadId: null };
  }

  #workflow(workspaceId: string, key: string) {
    const found = workflowsFor(this.#store.list('workflow', workspaceId), workspaceId).find((w) => w.key === key);
    if (!found) throw new StoreError('not_found', `There is no workflow called ${key} here. See workflows_list.`);
    return found;
  }

  /** The piece's run, if it has one. */
  runOf(project: Doc<'project'>): Run | null {
    return project.data.runId ? this.#store.find('workflowRun', project.data.runId) : null;
  }

  /** Everything the run's steps made, and what its child runs made. */
  #madeDeep(run: Run, seen = new Set<string>()): Made[] {
    if (seen.has(run.id)) return [];
    seen.add(run.id);
    return run.data.steps.flatMap((s) => (stateOf(run, s.id).result?.made ?? []).flatMap((m) => {
      if (m.kind !== 'workflowRun') return [m];
      const child = this.#store.find('workflowRun', m.id);
      return child ? [m, ...this.#madeDeep(child, seen)] : [m];
    }));
  }

  /** The piece, draft, version and shot the run is about now. */
  #ids(run: Run): Partial<Record<(typeof FILLED)[number], string>> {
    const { inputs, target } = run.data;
    const made = this.#madeDeep(run);
    const last = (kind: string) => made.findLast((m) => m.kind === kind)?.id;
    const pick = (key: string, kind: string) => (typeof inputs[key] === 'string' && inputs[key] ? inputs[key] as string : last(kind));
    const ids: Partial<Record<(typeof FILLED)[number], string>> = { workspaceId: target.workspaceId };
    if (target.projectId) ids.projectId = target.projectId;
    const draftId = pick('draftId', 'draft');
    const versionId = pick('versionId', 'version');
    const shotId = pick('shotId', 'shot');
    const version = versionId ? this.#store.find('version', versionId) : null;
    if (draftId && this.#store.find('draft', draftId)) ids.draftId = draftId;
    if (version) {
      ids.versionId = version.id;
      if (version.data.draftId && !ids.draftId) ids.draftId = version.data.draftId;
    }
    if (shotId) ids.shotId = shotId;
    return ids;
  }

  /** What a step's words are filled with: the piece or brand, then what the run was started with. */
  #context(run: Run, step: Step): FillContext {
    const { target, inputs } = run.data;
    const ctx = this.#ctx(target.workspaceId);
    const project = target.projectId ? this.#store.find('project', target.projectId) : null;
    // Generate ideas reads what the brand asks for, so it runs the same however it was started; what the run was started with wins.
    const base: FillContext = project ? pieceContext(ctx, project)
      : (step.instructions ?? '').includes('{wanted}') ? { ...brandContext(ctx, target.workspaceId), ...ideasContext(ctx, target.workspaceId) }
      : brandContext(ctx, target.workspaceId);
    const context: FillContext = { ...base, ...inputs };
    if (project) {
      const count = typeof inputs.count === 'number' && inputs.count > 0 ? inputs.count : project.data.format === 'text_post' ? 3 : 2;
      context.count = count;
      context.many = count !== 1;
      const ids = this.#ids(run);
      const draft = ids.draftId ? this.#store.find('draft', ids.draftId) : null;
      const version = ids.versionId ? this.#store.find('version', ids.versionId) : null;
      if (draft && (step.instructions ?? '').includes('{posted}')) Object.assign(context, lookWords(ctx, project, draft, version));
    }
    return context;
  }

  /** The words of one agent or check step, as the agent gets them. */
  #text(run: Run, step: Step): string {
    const steps = run.data.steps;
    const at = steps.findIndex((s) => s.id === step.id);
    const done = steps.slice(0, at).flatMap((s) => {
      const state = stateOf(run, s.id);
      const result = state.result;
      if (state.status !== 'done' || !result) return [];
      const words = short(result.text.trim().replace(/\s+/g, ' '), 600);
      const made = result.made.length ? ` It made: ${result.made.slice(0, 12).map((m) => `${m.kind} ${m.id}`).join(', ')}${result.made.length > 12 ? ', and more' : ''}.` : '';
      return words || made ? [`- ${s.title}: ${words}${made}`] : [];
    });
    const results = done.length ? `What the steps before this one did:\n${done.join('\n')}` : '';
    // A check that sent this step back says why, so the next try puts it right.
    const sentBack = steps.slice(at + 1).flatMap((s) => {
      const state = stateOf(run, s.id);
      const from = steps.findIndex((x) => x.id === s.backTo);
      return s.kind === 'check' && state.result?.verdict === 'back' && state.status === 'todo' && from >= 0 && from <= at
        ? [`“${s.title}” sent this back (try ${state.tries + 1} of ${(s.tries ?? 1) + 1}): ${state.result.reason ?? ''}`] : [];
    });
    const feedback = this.#feedback.get(`${run.id}:${step.id}`);
    const skillsOff = this.#store.list('skill', null).filter((d) => d.data.state !== 'added').map((d) => d.data.key);
    return stepMessage(run.data.title, steps, step, this.#context(run, step), { results, sentBack, skillsOff, ...(feedback ? { feedback } : {}) });
  }

  // Writing ----------------------------------------------------------------------------------

  #change(runId: string, summary: string, change: (data: Data) => void): Run {
    return this.#store.write(SYSTEM, summary, (w) => w.update('workflowRun', runId, (data) => (change(data), data)));
  }

  #setState(runId: string, stepId: string, summary: string, change: (state: State, data: Data) => void): Run {
    return this.#change(runId, summary, (data) => {
      const state = { ...stateOf(data, stepId) };
      change(state, data);
      data.states[stepId] = state;
    });
  }

  #safely<T>(work: () => T): T | null {
    try {
      return work();
    } catch (error) {
      console.error('[workflow]', error);
      return null;
    }
  }

  // Starting and moving ---------------------------------------------------------------------

  /**
   * Starts a workflow over a piece or the brand. A piece's run becomes the one it follows, keeping what an earlier
   * run of the same workflow kept. Unless told to wait, it moves straight on to the first step.
   */
  start(key: string, target: Target, inputs: Record<string, unknown> = {}, choice: Choice = {}, options: { place?: string; parent?: Data['parent']; label?: string; hold?: boolean; strict?: boolean } = {}): { run: Run; sent: Sent | null } {
    const workflow = this.#workflow(target.workspaceId, key);
    const project = target.projectId ? this.#store.get('project', target.projectId) : null;
    if (workflow.shelf === 'making' && !project) throw new StoreError('invalid', `${workflow.title} makes a piece: say which one (projectId).`);
    // The one rule: a piece is made on its format's workflow and no other. Parts of the making (mend a clip) run on a piece too.
    if (project && GENERAL_WORKFLOWS.includes(key)) throw new StoreError('invalid', `No piece is put on “${workflow.title}” any more. A piece is made on its format’s workflow: pick its format in Studio.`);
    if (project && makesWholePiece(workflow) && key !== makingKeyOf(project)) throw new StoreError('invalid', `“${project.data.title}” is made as “${project.data.workflowKey}”. To make it with “${workflow.title}”, change its format: the format and the workflow are never changed apart.`);
    const missing = workflow.inputs.filter((i) => i.required && !given(inputs[i.key]));
    if (missing.length) throw new StoreError('invalid', `${workflow.title} needs ${missing.map((i) => i.label.toLowerCase()).join(' and ')}.`);
    const earlier = project ? this.runOf(project) : null;
    const states: Data['states'] = {};
    for (const step of workflow.steps) {
      const before = earlier && (earlier.data.workflowKey === key || (project && sameMaking(earlier.data.workflowKey, project))) ? earlier.data.states[step.id] : undefined;
      const keep = before?.status === 'done' && (before.kept || step.keep);
      states[step.id] = keep ? { ...before, kept: true } : { status: 'todo', tries: 0 };
    }
    const data: Data = {
      workflowKey: workflow.key, title: workflow.title, steps: workflow.steps, target, inputs, status: 'running', at: null, states,
      ...(options.parent ? { parent: options.parent } : {}), ...(options.place ? { place: options.place } : {}),
      ...(choice.provider ? { provider: choice.provider } : {}), ...(choice.model ? { model: choice.model } : {}), ...(choice.effort ? { effort: choice.effort } : {}),
    };
    const run = this.#store.write(SYSTEM, `Started the workflow “${workflow.title}”`, (w) => {
      const doc = w.create('workflowRun', data, { workspaceId: target.workspaceId });
      if (project) w.update('project', project.id, { runId: doc.id });
      return doc;
    });
    if (options.hold) return { run, sent: null };
    const sent = this.advance(run.id, { label: options.label, strict: options.strict });
    return { run: this.get(run.id), sent };
  }

  /** Takes the next step still to do. Returns the agent turn it started, if it started one. */
  advance(runId: string, options: { label?: string; strict?: boolean } = {}): Sent | null {
    const run = this.get(runId);
    if (!LIVE.has(run.data.status)) return null;
    const states = run.data.steps.map((s) => stateOf(run, s.id));
    if (states.some((s) => s.status === 'running')) {
      if (run.data.status !== 'running') this.#change(runId, 'Running', (d) => { d.status = 'running'; });
      return null;
    }
    // A step that runs on the person's comments is not in the line.
    const next = run.data.steps.find((s) => !s.on && !OVER.has(stateOf(run, s.id).status));
    if (!next) {
      this.#finish(runId, 'done');
      return null;
    }
    const state = stateOf(run, next.id);
    if (state.status === 'failed') {
      this.#change(runId, 'A step failed', (d) => { d.status = 'failed'; d.at = next.id; });
      this.#ended(runId);
      return null;
    }
    if (state.status === 'waiting') {
      this.#change(runId, `Waiting for you: ${next.title}`, (d) => { d.status = 'waiting'; d.at = next.id; });
      return null;
    }
    return this.#begin(runId, next, options);
  }

  /** Starts one step. */
  #begin(runId: string, step: Step, options: { label?: string; strict?: boolean; retry?: boolean } = {}): Sent | null {
    this.#wake(runId);
    const run = this.get(runId);
    const { target } = run.data;
    const project = target.projectId ? this.#store.find('project', target.projectId) : null;
    const startedAt = Date.now();
    this.#store.write(SYSTEM, `Started “${step.title}”`, (w) => {
      w.update('workflowRun', runId, (d) => {
        const was = stateOf(d, step.id);
        d.states[step.id] = { status: step.kind === 'you' ? 'waiting' : 'running', tries: was.tries, startedAt, ...(was.kept ? { kept: was.kept } : {}) };
        d.status = step.kind === 'you' ? 'waiting' : 'running';
        d.at = step.id;
        return d;
      });
      if (project && step.stage && project.data.stage !== step.stage) w.update('project', project.id, { stage: step.stage });
    });
    if (step.kind === 'you') {
      if (step.ask?.answeredBy.includes('concept_decide') && !this.#waitingIdeas(this.get(runId))) this.#noIdeas(runId, step);
      return null;
    }
    if (step.kind === 'studio') {
      void this.#studio(runId, step).catch((error) => this.#safely(() => this.#settle(runId, step.id, { how: 'failed', error: (error as Error).message })));
      return null;
    }
    if (step.kind === 'workflow') return this.#children(runId, step, options);
    return this.#ask(runId, step, options);
  }

  /** One agent turn for an agent or check step. */
  #ask(runId: string, step: Step, options: { label?: string; strict?: boolean }): Sent | null {
    const research = this.#research(this.get(runId));
    try {
      const sent = this.#turn(this.get(runId), step, options.label);
      const record = this.#record(this.get(runId), step, sent.messageId);
      this.#setState(runId, step.id, 'Asked an agent', (state) => { state.messageId = sent.messageId; Object.assign(state, record); });
      if (research) this.#store.write(SYSTEM, 'Research moved on a step', (w) => w.update('run', research.id, { messageId: sent.messageId, threadId: sent.threadId }));
      return sent;
    } catch (error) {
      if (research) this.#store.write(SYSTEM, 'Research could not go on', (w) => w.update('run', research.id, { status: 'failed', finishedAt: new Date().toISOString(), summary: short((error as Error).message, 2000) }));
      this.#settle(runId, step.id, { how: 'failed', error: (error as Error).message });
      if (options.strict) throw error;
      return null;
    }
  }

  /**
   * What a step is given as it starts, kept on the run: each kind of brand knowledge it reads with the version of
   * every record in it, the playbooks it follows at the version in force, and who ran it. Studio shows these, and
   * compares the versions to say what has changed since.
   */
  #record(run: Run, step: Step, messageId: string): Pick<State, 'read' | 'followed' | 'used' | 'skills'> {
    const ws = run.data.target.workspaceId;
    const reads = { list: <K extends Kind>(kind: K, workspaceId: string) => (kind === 'workspace' ? [this.#store.get('workspace', workspaceId)] : this.#store.list(kind, workspaceId)) as Doc<K>[] };
    const read = readsOf(step).map((key) => ({ key, ids: knowledge(key)!.read(reads, ws).items.slice(0, 80).map((i) => ({ id: i.id, rev: i.rev })) }));
    const inForce = playbooksFor(this.#store.list('playbook', ws), ws);
    const followed = playbooksOf(step).flatMap((key) => { const book = inForce.find((b) => b.key === key); return book ? [{ key, version: versionOf(book) }] : []; });
    const use = this.#store.find('message', messageId)?.data.use;
    // Each skill it names, at the version in force. Whether its agent asks for it, the studio records as it happens.
    const kept = this.#store.list('skill', null);
    const skills = skillsOf(step).flatMap((key) => {
      const doc = kept.find((d) => d.data.key === key);
      return doc ? [{ key, rev: doc.rev, commit: doc.data.source?.commit ?? doc.data.fingerprint.slice(0, 12), state: doc.data.state === 'added' ? 'unread' as const : 'off' as const, files: [] }] : [];
    });
    return { read, followed, ...(skills.length ? { skills } : {}), ...(use?.provider ? { used: { provider: use.provider, model: use.model ?? '', effort: use.effort ?? '' } } : {}) };
  }

  /** A step's agent asked the studio for a skill it follows: the run says so, with the file. */
  skillRead(threadId: string, key: string, file: string): void {
    const found = this.stepFor(threadId);
    if (!found || !stateOf(found.run, found.step.id).skills?.some((s) => s.key === key)) return;
    this.#setState(found.run.id, found.step.id, 'A step read a skill', (state) => {
      state.skills = (state.skills ?? []).map((s) => (s.key === key ? { ...s, state: 'read' as const, readAt: s.readAt ?? Date.now(), files: [...new Set([...s.files, file])].slice(0, 80) } : s));
    });
  }

  /** The research record a run's earlier turn was following, still open: it follows the run's next turn. */
  #research(run: Run): Doc<'run'> | null {
    const turns = new Set(Object.values(run.data.states).flatMap((s) => (s.messageId ? [s.messageId] : [])));
    if (!turns.size) return null;
    return this.#store.list('run', run.data.target.workspaceId).find((r) => r.data.status === 'running' && r.data.messageId && turns.has(r.data.messageId)) ?? null;
  }

  /** Who runs a step: the model set on it, the agent the person chose for this brand's checks, or the run's own choice. */
  #who(run: Run, step: Step): Choice & { own: boolean } {
    const { agents } = this.#services();
    const mine = { provider: run.data.provider, model: run.data.model, effort: run.data.effort };
    if (step.model && step.model !== 'other-agent') return { provider: step.model.provider, model: step.model.model || undefined, effort: step.model.effort || undefined, own: true };
    if (step.model === 'other-agent') {
      // The maker is whoever ran the last step that is not itself such a check.
      const made = run.data.steps.filter((s) => s.model !== 'other-agent').map((s) => stateOf(run, s.id).used?.provider).findLast(Boolean) ?? mine.provider ?? agents.prefs().provider;
      // Who checks is the person's choice for the brand. Until they choose, or with one agent connected, the same
      // one looks, in a thread that has seen none of the making. Nothing goes to an agent they did not pick.
      const brand = run.data.target.workspaceId ? this.#store.find('workspace', run.data.target.workspaceId) : null;
      const other = checkerOf(brand?.data.checkBy, made ?? '', agents.ready());
      return other ? { provider: other as Choice['provider'], own: true } : { ...mine, own: false };
    }
    return { ...mine, own: false };
  }

  /** Sends a step's words to an agent in the target's place. A fresh look goes to one that has seen none of the making. */
  #turn(run: Run, step: Step, label?: string): Sent {
    const { target } = run.data;
    const { agents } = this.#services();
    const fresh = isFresh(step) && target.projectId;
    const text = this.#text(run, step);
    let look: { project: Doc<'project'>; draft: Doc<'draft'>; version: Doc<'version'> | null } | null = null;
    if (fresh) {
      const ids = this.#ids(run);
      const draft = ids.draftId ? this.#store.find('draft', ids.draftId) : null;
      if (!draft) throw new StoreError('invalid', 'Pick a draft for it to look at first.');
      look = { project: this.#store.get('project', target.projectId!), draft, version: ids.versionId ? this.#store.find('version', ids.versionId) : null };
    }
    const who = this.#who(run, step);
    const attachments = Array.isArray(run.data.inputs.attachments) ? (run.data.inputs.attachments as unknown[]).filter((a): a is string => typeof a === 'string') : [];
    const sent = agents.send({
      workspaceId: target.workspaceId, place: target.projectId ? `project:${target.projectId}` : run.data.place ?? 'backlog',
      text, label: short(label ?? (look ? `Look at ${look.version?.data.label ?? `draft ${look.draft.data.label}`} with fresh eyes` : step.title), 300),
      attachments, provider: who.provider, model: who.model, effort: who.effort, ...(who.own ? { ownChoice: true } : {}), ...(fresh ? { aside: true } : {}),
    });
    if (look) lookBegun(this.#ctx(target.workspaceId), look.project, look.draft, look.version, sent);
    return sent;
  }

  /** A studio step: one of the studio's own actions, as the studio. A job it starts ends the step when it ends. */
  async #studio(runId: string, step: Step): Promise<void> {
    const run = this.get(runId);
    const action = step.action;
    const op = action ? this.#registry.ops.get(action.op) : undefined;
    if (!action || !op) return this.#settle(runId, step.id, { how: 'failed', error: `There is no studio action called ${action?.op ?? 'that'}.` });
    const ids = this.#ids(run);
    const input: Record<string, unknown> = { ...action.settings };
    for (const key of FILLED) if (key in op.input.shape && input[key] === undefined && ids[key]) input[key] = ids[key];
    let jobId: string | null = null;
    try {
      const result = await this.#registry.call(action.op, input, this.#ctx(run.data.target.workspaceId));
      jobId = result && typeof result === 'object' && 'jobId' in result && typeof result.jobId === 'string' ? result.jobId : null;
    } catch (error) {
      // Already being made (the studio joins a video by itself once every shot is in): follow that one.
      const target = typeof input.versionId === 'string' ? input.versionId : null;
      const running = target && error instanceof StoreError && error.code === 'conflict'
        ? this.#store.list('job', run.data.target.workspaceId).find((j) => j.data.status === 'running' && j.data.targets[0] === target) : null;
      if (!running) return this.#settle(runId, step.id, { how: 'failed', error: (error as Error).message });
      jobId = running.id;
    }
    if (!jobId) return this.#settle(runId, step.id, { how: 'done', text: `${op.title}: done.` });
    if (stateOf(this.get(runId), step.id).status !== 'running') return;
    this.#setState(runId, step.id, 'Waiting for the studio', (state) => { state.jobId = jobId!; });
    const job = this.#store.find('job', jobId);
    if (job && job.data.status !== 'running') this.#jobChanged(job);
  }

  #jobChanged(job: Doc<'job'>): void {
    if (job.data.status === 'running') return;
    for (const run of this.#store.list('workflowRun', job.workspaceId)) {
      if (!LIVE.has(run.data.status)) continue;
      const step = run.data.steps.find((s) => stateOf(run, s.id).status === 'running' && stateOf(run, s.id).jobId === job.id);
      if (step) this.#settle(run.id, step.id, job.data.status === 'done' ? { how: 'done', text: `${job.data.label}: done.` } : { how: 'failed', error: job.data.error || 'It could not be made.' });
    }
  }

  /**
   * A workflow step: starts the runs it names and waits for them. Tried again after it failed, it picks its runs back
   * up instead: the ones done stay done, a failed or stopped one carries on from where it stopped, one going is waited on.
   */
  #children(runId: string, step: Step, options: { label?: string; retry?: boolean } = {}): Sent | null {
    const run = this.get(runId);
    const { target } = run.data;
    const parent = { runId, stepId: step.id };
    const before = options.retry ? this.#store.list('workflowRun', target.workspaceId).filter((r) => r.data.parent?.runId === runId && r.data.parent.stepId === step.id) : [];
    const started: Array<{ run: Run; fresh: boolean }> = [];
    const pickUp = (found: Run | undefined) => {
      if (!found) return false;
      started.push({ run: found, fresh: false });
      return true;
    };
    try {
      if (step.workflow === 'by-format') {
        const projects = target.projectId ? [this.#store.get('project', target.projectId)]
          : this.#madeDeep(run).filter((m) => m.kind === 'concept').flatMap((m) => {
            const concept = this.#store.find('concept', m.id);
            if (concept?.data.status !== 'accepted') return [];
            const piece = this.#store.list('project', target.workspaceId).find((p) => p.data.conceptId === concept.id);
            return piece ? [piece] : [];
          });
        for (const project of [...new Map(projects.map((p) => [p.id, p])).values()]) {
          const busy = this.runOf(project);
          if (pickUp(before.find((r) => r.id === busy?.id))) continue;
          if (busy && busy.id !== runId && LIVE.has(busy.data.status)) continue;
          started.push({ run: this.start(makingKeyOf(project), { workspaceId: target.workspaceId, projectId: project.id }, {}, this.#choiceOf(run), { parent, hold: true }).run, fresh: true });
        }
      } else if (step.workflow) {
        if (!pickUp(before.findLast((r) => r.data.workflowKey === step.workflow))) {
          started.push({ run: this.start(step.workflow, target, run.data.inputs, this.#choiceOf(run), { parent, place: run.data.place, hold: true }).run, fresh: true });
        }
      }
    } catch (error) {
      this.#settle(runId, step.id, { how: 'failed', error: (error as Error).message });
      return null;
    }
    // Kept ideas with no piece yet wait on a study, or on their format being found: they are said, never started anyway.
    const waiting = step.workflow === 'by-format' && !target.projectId ? this.#madeDeep(run).filter((m) => m.kind === 'concept').flatMap((m) => {
      const concept = this.#store.find('concept', m.id);
      return concept?.data.status === 'accepted' && !this.#store.list('project', target.workspaceId).some((p) => p.data.conceptId === concept.id) ? [concept.data.title] : [];
    }) : [];
    const waits = waiting.length ? ` ${waiting.length === 1 ? 'One kept idea waits' : `${waiting.length} kept ideas wait`} on a format being studied or found, and ${waiting.length === 1 ? 'was' : 'were'} not started: ${waiting.map((t) => `“${t}”`).join(', ')}.` : '';
    if (!started.length) {
      this.#settle(runId, step.id, { how: 'done', text: waiting.length ? `Nothing was started.${waits}` : 'There was nothing to make: no idea was kept.' });
      return null;
    }
    this.#setState(runId, step.id, 'Started runs', (state) => { state.result = { text: waits.trim(), made: started.map(({ run: r }) => ({ kind: 'workflowRun', id: r.id })) }; });
    let first: Sent | null = null;
    for (const child of started) {
      if (child.fresh) {
        first ??= this.#safely(() => this.advance(child.run.id, { label: options.label }));
        continue;
      }
      // Picked back up: one that stopped short carries on from the step it stopped at.
      const kid = this.get(child.run.id);
      const stuck = kid.data.status === 'failed' || kid.data.status === 'stopped' ? kid.data.steps.find((s) => !OVER.has(stateOf(kid, s.id).status)) : undefined;
      if (stuck) this.#safely(() => this.runFrom(kid.id, stuck.id));
    }
    this.#checkChildren(runId, step.id);
    return first;
  }

  /** A child run going again wakes the step of its parent that gave up on it, unless the person stopped the parent. */
  #wake(runId: string): void {
    const parent = this.get(runId).data.parent;
    const above = parent ? this.#store.find('workflowRun', parent.runId) : null;
    if (!parent || !above || above.data.status !== 'failed' || stateOf(above, parent.stepId).status !== 'failed') return;
    this.#change(above.id, 'A run it started is going again', (data) => {
      const state = stateOf(data, parent.stepId);
      const { error: _error, endedAt: _endedAt, ...rest } = state;
      data.states[parent.stepId] = { ...rest, status: 'running' };
      data.status = 'running';
      data.at = parent.stepId;
    });
    this.#wake(above.id);
  }

  #choiceOf(run: Run): Choice {
    return { provider: run.data.provider, model: run.data.model, effort: run.data.effort };
  }

  #checkChildren(runId: string, stepId: string): void {
    const run = this.get(runId);
    const state = stateOf(run, stepId);
    if (state.status !== 'running') return;
    const kids = (state.result?.made ?? []).filter((m) => m.kind === 'workflowRun').map((m) => this.#store.find('workflowRun', m.id));
    if (kids.some((k) => k && LIVE.has(k.data.status))) return;
    const missed = kids.filter((k) => !k || k.data.status !== 'done');
    if (!missed.length) return this.#settle(runId, stepId, { how: 'done', text: kids.length === 1 ? `“${kids[0]!.data.title}” is done.` : `${kids.length} runs are done.` });
    const why = missed.map((k) => (k ? `“${k.data.title}” ${k.data.status === 'stopped' ? 'was stopped' : 'failed'}` : 'A run went missing')).join('; ');
    this.#settle(runId, stepId, { how: 'failed', error: why });
  }

  #finish(runId: string, status: 'done'): void {
    this.#change(runId, 'Finished the workflow', (d) => { d.status = status; d.at = null; });
    this.#ended(runId);
  }

  /** A run has stopped moving: a parent waiting on it hears. */
  #ended(runId: string): void {
    const run = this.get(runId);
    if (run.data.parent && !LIVE.has(run.data.status)) this.#safely(() => this.#checkChildren(run.data.parent!.runId, run.data.parent!.stepId));
  }

  /** Settles a running step, then moves on if the run still can. */
  #settle(runId: string, stepId: string, end: Outcome): void {
    const run = this.get(runId);
    const step = run.data.steps.find((s) => s.id === stepId);
    if (!step || stateOf(run, stepId).status !== 'running') return;
    let next: ReturnType<typeof settleState> = 'advance';
    this.#change(runId, end.how === 'done' ? `Finished “${step.title}”` : `“${step.title}” ${end.how === 'stopped' ? 'was stopped' : 'failed'}`, (data) => {
      const state = { ...stateOf(data, stepId) };
      data.states[stepId] = state;
      next = settleState(data, step, state, end);
    });
    const was = this.#once.get(`${runId}:${stepId}`);
    this.#once.delete(`${runId}:${stepId}`);
    if (next === 'advance' && was !== undefined) this.#change(runId, 'Back to where it was', (data) => { data.status = was.status; data.at = was.at; });
    else if (next === 'advance') this.#safely(() => this.advance(runId));
    else this.#ended(runId);
    for (const listener of this.#settled) this.#safely(() => listener(this.get(runId), step, end.how));
  }

  // What happens elsewhere -------------------------------------------------------------------

  #turnEnded(end: TurnEnd): void {
    if (!end.workspaceId) return;
    for (const run of this.#store.list('workflowRun', end.workspaceId)) {
      const step = run.data.steps.find((s) => stateOf(run, s.id).messageId === end.messageId && stateOf(run, s.id).status === 'running');
      if (step) this.#settle(run.id, step.id, { how: end.how, text: end.text, error: end.error });
    }
  }

  /** The running step whose turn this is. */
  #runningFor(messageId: string | null): { run: Run; step: Step } | null {
    if (!messageId) return null;
    for (const run of this.#store.list('workflowRun')) {
      const step = run.data.steps.find((s) => stateOf(run, s.id).status === 'running' && stateOf(run, s.id).messageId === messageId);
      if (step) return { run, step };
    }
    return null;
  }

  /** The run and step an agent's thread is working on now, if it is working on one. */
  stepFor(threadId: string): { run: Run; step: Step } | null {
    return this.#runningFor(this.#services().agents.current(threadId));
  }

  /** Requests the studio sent as a named step of a workflow without a run of their own: a part of the making, such as mending one clip. */
  #stepTurns = new Map<string, { projectId: string; workflowKey: string; stepId: string }>();
  asStep(messageId: string, turn: { projectId: string; workflowKey: string; stepId: string }): void {
    this.#stepTurns.set(messageId, turn);
    if (this.#stepTurns.size > 2000) this.#stepTurns.delete(this.#stepTurns.keys().next().value!);
  }

  /**
   * The piece an agent's turn may write to: the one whose step this turn is. Null when the turn is not a step of any
   * workflow, which is what a chat is.
   */
  pieceOfTurn(threadId: string | null): { projectId: string; step: string } | null {
    if (!threadId) return null;
    const messageId = this.#services().agents.current(threadId);
    if (!messageId) return null;
    const found = this.#runningFor(messageId);
    if (found?.run.data.target.projectId) return { projectId: found.run.data.target.projectId, step: found.step.title };
    const turn = this.#stepTurns.get(messageId);
    return turn ? { projectId: turn.projectId, step: turn.stepId } : null;
  }

  /** Keeps what an agent's turn created on the step that turn is for. */
  #made(threadId: string, made: Made[]): void {
    if (!made.length) return;
    const found = this.#runningFor(this.#services().agents.current(threadId));
    if (found) this.#addMade(found.run.id, found.step.id, made);
  }

  #addMade(runId: string, stepId: string, made: Made[]): void {
    this.#setState(runId, stepId, 'Noted what a step made', (state) => {
      const result = { text: '', made: [] as Made[], ...state.result };
      const have = new Set(result.made.map((m) => `${m.kind}:${m.id}`));
      result.made = [...result.made, ...made.filter((m) => !have.has(`${m.kind}:${m.id}`))].slice(-200);
      state.result = result;
    });
  }

  /**
   * A check's verdict, from step_verdict or a fresh look's report. It is taken only from the turn that belongs to the
   * running check: the thread asking must be the one that turn is in, and that turn must be the one it is on now.
   * Null when no check is waiting on this turn.
   */
  verdict(turn: { threadId: string | null; messageId: string | null }, verdict: 'pass' | 'back', reason: string): { step: Step } | null {
    const { threadId, messageId } = turn;
    if (!threadId || !messageId) return null;
    if (this.#services().agents.current(threadId) !== messageId) return null;
    if (this.#store.find('message', messageId)?.data.threadId !== threadId) return null;
    const found = this.#runningFor(messageId);
    if (!found || !LIVE.has(found.run.data.status)) return null;
    if (found.step.kind !== 'check') throw new StoreError('invalid', `“${found.step.title}” is not a check, so it gives no verdict. Just do the step.`);
    this.#setState(found.run.id, found.step.id, 'A check gave its verdict', (state) => {
      state.result = { text: '', made: [], ...state.result, verdict, reason: short(reason.trim(), 600) };
    });
    return { step: found.step };
  }

  /** A person's action that a waiting step names answers it, so the old buttons keep moving the run. */
  #answered({ name, input, result, ctx }: Called): void {
    if (ctx.actor.type !== 'user' || DRIVES.has(name)) return;
    const projectId = this.#projectOf(input, result);
    const workspaceId = (projectId ? this.#store.find('project', projectId)?.workspaceId : null) ?? this.#workspaceOf(name, input) ?? ctx.workspaceId;
    if (!workspaceId) return;
    for (const run of this.#store.list('workflowRun', workspaceId)) {
      if (!LIVE.has(run.data.status)) continue;
      if (run.data.target.projectId ? run.data.target.projectId !== projectId : Boolean(projectId) && name !== 'concept_decide') continue;
      const step = run.data.steps.find((s) => s.kind === 'you' && stateOf(run, s.id).status === 'waiting' && s.ask?.answeredBy.includes(name));
      if (!step || !this.#ready(run, step, name)) continue;
      const title = this.#registry.ops.get(name)?.title ?? name;
      this.#safely(() => this.answer(run.id, step.id, { text: `${title}.`, made: this.#namedIn(name, input, result) }));
    }
  }

  #waitingIdeas(run: Run): boolean {
    return this.#madeDeep(run).some((m) => m.kind === 'concept' && this.#store.find('concept', m.id)?.data.status === 'new');
  }

  /** Asking someone to keep ideas when there are none would only show them older ones. */
  #noIdeas(runId: string, step: Step): void {
    this.#setState(runId, step.id, `Skipped “${step.title}”`, (state, data) => {
      state.status = 'skipped';
      state.endedAt = Date.now();
      state.result = { text: 'No ideas came out of this run, so there is nothing to keep.', made: [] };
      data.status = 'running';
    });
    this.#safely(() => this.advance(runId));
  }

  /** Keeping ideas is answered once none of the ideas the run pitched still waits. */
  #ready(run: Run, step: Step, name: string): boolean {
    if (name !== 'concept_decide') return true;
    const ideas = this.#madeDeep(run).filter((m) => m.kind === 'concept').map((m) => this.#store.find('concept', m.id));
    // A run that pitched nothing is not answered by deciding some other idea.
    return ideas.length > 0 && !ideas.some((c) => c?.data.status === 'new');
  }

  #projectOf(input: Record<string, unknown>, result: unknown): string | null {
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    if (str(input.projectId)) return input.projectId as string;
    const draft = str(input.draftId) && this.#store.find('draft', input.draftId as string);
    if (draft) return draft.data.projectId;
    const version = str(input.versionId) && this.#store.find('version', input.versionId as string);
    if (version) return version.data.projectId;
    const take = str(input.takeId) && this.#store.find('recordingTake', input.takeId as string);
    if (take) return this.#store.find('draft', take.data.draftId)?.data.projectId ?? null;
    const made = result && typeof result === 'object' && 'projectId' in result ? str((result as { projectId: unknown }).projectId) : null;
    return made;
  }

  #workspaceOf(name: string, input: Record<string, unknown>): string | null {
    if (name === 'concept_decide' && typeof input.id === 'string') return this.#store.find('concept', input.id)?.workspaceId ?? null;
    return typeof input.workspaceId === 'string' ? input.workspaceId : null;
  }

  #namedIn(name: string, input: Record<string, unknown>, result: unknown): Made[] {
    const made: Made[] = [];
    for (const [key, kind] of Object.entries(NAMED)) if (typeof input[key] === 'string' && input[key]) made.push({ kind, id: input[key] as string });
    if (name === 'concept_decide' && typeof input.id === 'string') made.push({ kind: 'concept', id: input.id });
    const id = result && typeof result === 'object' && 'id' in result ? (result as { id: unknown }).id : null;
    const kind = typeof id === 'string' ? this.#store.any(id)?.kind : undefined;
    if (typeof id === 'string' && kind && kind !== 'project' && !made.some((m) => m.id === id)) made.push({ kind, id });
    return made;
  }

  // What a person does ------------------------------------------------------------------------

  /** Answers a You step that is waiting. */
  answer(runId: string, stepId: string, answer: { text: string; made?: Made[] }): Run {
    const run = this.get(runId);
    const step = run.data.steps.find((s) => s.id === stepId);
    if (!step) throw new StoreError('not_found', `This run has no step called ${stepId}.`);
    if (!LIVE.has(run.data.status)) throw new StoreError('conflict', 'This run is not going. Run the step again to pick it up.');
    if (step.kind !== 'you' || stateOf(run, stepId).status !== 'waiting') throw new StoreError('conflict', `“${step.title}” is not waiting for an answer.`);
    this.#setState(runId, stepId, `Answered “${step.title}”`, (state, data) => {
      state.status = 'done';
      state.endedAt = Date.now();
      state.result = { text: short(answer.text, 20000), made: (answer.made ?? []).slice(0, 200) };
      data.status = 'running';
    });
    this.#safely(() => this.advance(runId));
    return this.get(runId);
  }

  /**
   * Runs one step now, whatever it was. An old entry point (`answering`) moves the run past the steps before it: those
   * it answers are answered, the rest skipped. Returns the agent turn it started.
   */
  runStep(runId: string, stepId: string, options: { label?: string; answering?: string; made?: Made[]; strict?: boolean } = {}): Sent | null {
    const run = this.get(runId);
    const at = run.data.steps.findIndex((s) => s.id === stepId);
    if (at < 0) throw new StoreError('not_found', `This run has no step called ${stepId}.`);
    const step = run.data.steps[at]!;
    if (stateOf(run, stepId).status === 'running') throw new StoreError('conflict', `“${step.title}” is running now.`);
    const title = options.answering ? this.#registry.ops.get(options.answering)?.title ?? options.answering : '';
    const retry = stateOf(run, stepId).status === 'failed';
    this.#change(runId, `Running “${step.title}”`, (data) => {
      if (options.answering) {
        for (const before of data.steps.slice(0, at)) {
          const state = stateOf(data, before.id);
          if (state.status !== 'todo' && state.status !== 'waiting' && state.status !== 'failed') continue;
          const answers = before.kind === 'you' && before.ask?.answeredBy.includes(options.answering);
          data.states[before.id] = answers
            ? { ...state, status: 'done', endedAt: Date.now(), result: { text: `${title}.`, made: options.made ?? [] } }
            : { ...state, status: 'skipped' };
        }
      }
      const was = stateOf(data, stepId);
      data.states[stepId] = { status: 'todo', tries: was.tries, ...(was.kept ? { kept: was.kept } : {}) };
      data.status = 'running';
    });
    return this.#begin(runId, step, { label: options.label, strict: options.strict, retry });
  }

  /**
   * What an old entry point does to a piece: runs one step of its run, starting a run when it has none. The answers
   * and settings it brings (`inputs`) are kept on the run for the steps after. Null `sent` when that step is not in
   * the piece's workflow, so the caller asks the old way.
   */
  pieceStep(project: Doc<'project'>, stepId: string, options: { inputs?: Record<string, unknown>; choice?: Choice; label?: string; answering?: string; made?: Made[] } = {}): { run: Run; sent: Sent | null; ran: boolean } {
    const choice = Object.fromEntries(Object.entries(options.choice ?? {}).filter(([, v]) => v)) as Choice;
    let run = this.runOf(project);
    // A piece told to follow another workflow starts a run of that one, once the old run has stopped moving.
    if (run && !sameMaking(run.data.workflowKey, project) && !LIVE.has(run.data.status)) run = null;
    if (!run) run = this.start(makingKeyOf(project), { workspaceId: project.workspaceId!, projectId: project.id }, options.inputs ?? {}, choice, { hold: true }).run;
    else if (options.inputs || Object.keys(choice).length) {
      run = this.#change(run.id, 'Kept what was asked', (data) => {
        data.inputs = { ...data.inputs, ...options.inputs };
        Object.assign(data, choice);
      });
    }
    const step = run.data.steps.find((s) => s.id === stepId);
    if (!step) return { run, sent: null, ran: false };
    // Asked again while it is running ("write another draft"): one more turn of the same step, which it does not wait on.
    if (stateOf(run, stepId).status === 'running' && (step.kind === 'agent' || step.kind === 'check')) return { run, sent: this.#turn(run, step, options.label), ran: true };
    const sent = this.runStep(run.id, stepId, { label: options.label, answering: options.answering, made: options.made, strict: true });
    return { run: this.get(run.id), sent, ran: true };
  }

  /**
   * Does one step of a piece again for the person's comments: the step's own words, then the comments it is for.
   * The piece stays at the stage it had. A piece with no run gets one, with the steps before this one passed over.
   */
  again(project: Doc<'project'>, stepId: string, feedback: string, options: { choice?: Choice; label?: string } = {}): { run: Run; sent: Sent | null } {
    const choice = Object.fromEntries(Object.entries(options.choice ?? {}).filter(([, v]) => v)) as Choice;
    let run = this.runOf(project);
    if (run && !sameMaking(run.data.workflowKey, project) && !LIVE.has(run.data.status)) run = null;
    const fresh = !run;
    if (!run) run = this.start(makingKeyOf(project), { workspaceId: project.workspaceId!, projectId: project.id }, {}, choice, { hold: true }).run;
    const at = run.data.steps.findIndex((s) => s.id === stepId);
    const step = run.data.steps[at];
    if (!step || (step.kind !== 'agent' && step.kind !== 'check')) throw new StoreError('invalid', `There is no agent step called ${stepId} in how this piece is made.`);
    if (stateOf(run, stepId).status === 'running') throw new StoreError('conflict', `“${step.title}” is running now.`);
    const stage = project.data.stage;
    this.#once.set(`${run.id}:${stepId}`, { status: run.data.status, at: run.data.at });
    this.#change(run.id, `Doing “${step.title}” again for feedback`, (data) => {
      if (fresh) for (const before of data.steps.slice(0, at)) data.states[before.id] = { ...stateOf(data, before.id), status: 'skipped' };
      if (Object.keys(choice).length) Object.assign(data, choice);
      const was = stateOf(data, stepId);
      data.states[stepId] = { status: 'todo', tries: was.tries, ...(was.kept ? { kept: was.kept } : {}) };
      data.status = 'running';
    });
    this.#feedback.set(`${run.id}:${stepId}`, feedback);
    try {
      const sent = this.#begin(run.id, step, { label: options.label, strict: true });
      // Acting on comments does not move the piece back a stage.
      if (this.#store.get('project', project.id).data.stage !== stage) this.#store.write(SYSTEM, 'Kept the stage', (w) => w.update('project', project.id, { stage }));
      return { run: this.get(run.id), sent };
    } finally {
      this.#feedback.delete(`${run.id}:${stepId}`);
    }
  }

  /**
   * Runs a step that is off the line (one that runs on the person's comments) once, now. The run stays where it
   * waited: when the step ends, however it ends, the person is still at the step they were at.
   */
  side(runId: string, stepId: string, options: { label?: string } = {}): Sent | null {
    const run = this.get(runId);
    const step = run.data.steps.find((s) => s.id === stepId);
    if (!step?.on || (step.kind !== 'agent' && step.kind !== 'check')) throw new StoreError('invalid', `There is no step called ${stepId} that runs on comments.`);
    if (!LIVE.has(run.data.status)) throw new StoreError('conflict', 'This run is not going.');
    if (run.data.steps.some((s) => stateOf(run, s.id).status === 'running')) throw new StoreError('conflict', 'A step is running now. Wait for it, or stop it first.');
    this.#change(runId, `Running “${step.title}”`, (data) => {
      data.states[stepId] = { status: 'todo', tries: stateOf(data, stepId).tries + 1 };
    });
    return this.#begin(runId, step, { label: options.label, strict: true });
  }

  /** Stops one running step, leaving the rest of the run as it is. */
  stopStep(runId: string, stepId: string): void {
    const run = this.get(runId);
    const state = stateOf(run, stepId);
    if (state.status !== 'running') return;
    const { agents } = this.#services();
    const thread = state.messageId ? this.#store.find('message', state.messageId)?.data.threadId : null;
    this.#settle(runId, stepId, { how: 'stopped' });
    if (thread && agents.current(thread) === state.messageId) void agents.stop(thread).catch(() => {});
  }

  /** Runs from this step on again. Steps whose result was kept stay as they are. */
  runFrom(runId: string, stepId: string): Run {
    const run = this.get(runId);
    const at = run.data.steps.findIndex((s) => s.id === stepId);
    if (at < 0) throw new StoreError('not_found', `This run has no step called ${stepId}.`);
    this.#change(runId, `Running again from “${run.data.steps[at]!.title}”`, (data) => {
      for (const step of data.steps.slice(at)) {
        const state = stateOf(data, step.id);
        if (state.kept && state.status === 'done') continue;
        data.states[step.id] = { status: 'todo', tries: 0 };
      }
      data.status = 'running';
      data.at = null;
    });
    this.advance(runId);
    return this.get(runId);
  }

  skip(runId: string, stepId: string): Run {
    const run = this.get(runId);
    const step = run.data.steps.find((s) => s.id === stepId);
    if (!step) throw new StoreError('not_found', `This run has no step called ${stepId}.`);
    if (stateOf(run, stepId).status === 'done') throw new StoreError('conflict', `“${step.title}” is done already.`);
    this.#setState(runId, stepId, `Skipped “${step.title}”`, (state, data) => {
      state.status = 'skipped';
      state.endedAt = Date.now();
      if (data.status === 'failed' || data.status === 'stopped') data.status = 'running';
    });
    this.#wake(runId);
    this.#safely(() => this.advance(runId));
    return this.get(runId);
  }

  keep(runId: string, stepId: string, keep: boolean): Run {
    const run = this.get(runId);
    const step = run.data.steps.find((s) => s.id === stepId);
    if (!step) throw new StoreError('not_found', `This run has no step called ${stepId}.`);
    if (keep && stateOf(run, stepId).status !== 'done') throw new StoreError('conflict', `“${step.title}” has no result to keep yet.`);
    return this.#setState(runId, stepId, keep ? `Kept the result of “${step.title}”` : `Let go of the result of “${step.title}”`, (state) => {
      if (keep) state.kept = true;
      else delete state.kept;
    });
  }

  /** Stops the run: the agent working on it stops, and nothing more starts. */
  stop(runId: string): Run {
    const run = this.get(runId);
    if (!LIVE.has(run.data.status)) throw new StoreError('conflict', 'This run is not going.');
    const { agents, making } = this.#services();
    const running = run.data.steps.filter((s) => stateOf(run, s.id).status === 'running');
    const stopped = this.#change(runId, `Stopped the workflow “${run.data.title}”`, (data) => {
      for (const step of running) data.states[step.id] = { ...stateOf(data, step.id), status: 'failed', error: STOPPED, endedAt: Date.now() };
      data.status = 'stopped';
    });
    for (const step of running) {
      const state = stateOf(run, step.id);
      const thread = state.messageId ? this.#store.find('message', state.messageId)?.data.threadId : null;
      if (thread && agents.current(thread) === state.messageId) void agents.stop(thread).catch(() => {});
      if (state.jobId) this.#safely(() => making.stop(state.jobId!));
      for (const kid of state.result?.made ?? []) {
        const child = kid.kind === 'workflowRun' ? this.#store.find('workflowRun', kid.id) : null;
        if (child && LIVE.has(child.data.status)) this.#safely(() => this.stop(child.id));
      }
    }
    this.#ended(runId);
    return stopped;
  }
}
