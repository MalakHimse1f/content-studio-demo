// Workflows: how every piece and every piece of research gets made, as steps the person can see. The studio ships
// its own, read-only; a person or an agent clones one to make a version. A person changes their own; an agent's
// change waits as a proposal until the person accepts or turns it down.
import { z } from 'zod';

import { format, id, platform, SHELVES, step, workflowInput, workflowKey, type Data, type Doc, type Step } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { fitsPiece, isBuiltinWorkflow, proposalDiff, stepsRev, workflowProblems, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
import { now, StoreError } from '../store/store.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';

const steps = z.array(step).min(1).max(40);
const fits = z.object({ formats: z.array(format).max(20).optional(), platforms: z.array(platform).max(10).optional() });

const inForce = (ctx: OpContext, workspaceId: string | null) => workflowsFor(ctx.store.list('workflow', workspaceId), workspaceId);

function found(ctx: OpContext, workspaceId: string | null, key: string): WorkflowInForce {
  const workflow = inForce(ctx, workspaceId).find((w) => w.key === key);
  if (!workflow) throw new StoreError('not_found', `There is no workflow called ${key} here. See workflows_list.`);
  return workflow;
}

/** One of this brand's own workflows, which can be changed. */
function own(ctx: OpContext, workspaceId: string, key: string) {
  if (isBuiltinWorkflow(key)) throw new StoreError('invalid', `${key} is built in, so it stays as it is. Make a version of it with workflow_clone.`);
  const workflow = found(ctx, workspaceId, key);
  return workflow.doc!;
}

function checked(ctx: OpContext, workspaceId: string, key: string, list: Step[]): Step[] {
  const known = { workflows: inForce(ctx, workspaceId).map((w) => w.key).concat(key), playbooks: playbooksFor(ctx.store.list('playbook', workspaceId), workspaceId).map((p) => p.key), self: key };
  const problems = workflowProblems(list, known);
  if (problems.length) throw new StoreError('invalid', problems.slice(0, 6).join(' '));
  return list;
}

const listed = (w: WorkflowInForce, all: WorkflowInForce[]) => {
  const source = w.from ? all.find((s) => s.key === w.from!.key) : undefined;
  return {
    key: w.key, title: w.title, purpose: w.purpose, shelf: w.shelf, steps: w.steps.length, builtIn: w.shipped,
    from: w.from ? { key: w.from.key, title: source?.title ?? w.from.key } : null,
    updatesAvailable: Boolean(w.from && source && source.rev !== w.from.rev),
    proposal: Boolean(w.proposal), id: w.doc?.id ?? null, rev: w.rev,
  };
};

/** A new key for a version, close to the one it came from. */
function freeKey(taken: string[], base: string): string {
  const stem = base.replace(/-mine(-\d+)?$/, '').slice(0, 50);
  for (let n = 1; ; n++) {
    const key = n === 1 ? `${stem}-mine` : `${stem}-mine-${n}`;
    if (!taken.includes(key)) return key;
  }
}

export const workflowOps: Op[] = [
  defineOp({
    name: 'workflows_list', title: 'List the workflows', readOnly: true,
    description: 'How every piece and every piece of research gets made here, as workflows on two shelves, research and making: the studio\'s own (built in, read-only) and this brand\'s versions. Pass `shelf` for one shelf. Read one with workflow_get.',
    input: z.object({ workspaceId: id.optional(), shelf: z.enum(SHELVES).optional() }),
    run: (ctx, input) => {
      const all = inForce(ctx, input.workspaceId ?? ctx.workspaceId);
      return all.filter((w) => !input.shelf || w.shelf === input.shelf).map((w) => listed(w, all));
    },
  }),
  defineOp({
    name: 'workflow_get', title: 'Read a workflow', readOnly: true,
    description: 'One workflow in full: its steps in order (agent, studio, you, check, workflow), what each says and does, and any proposal waiting for the person, with the steps it adds, changes and removes.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey }),
    run: (ctx, input) => {
      const all = inForce(ctx, input.workspaceId ?? ctx.workspaceId);
      const w = found(ctx, input.workspaceId ?? ctx.workspaceId, input.key);
      const { doc: _doc, ...data } = w;
      return { ...data, ...listed(w, all), steps: w.steps, proposal: w.proposal ? { ...w.proposal, ...proposalDiff(w.steps, w.proposal.steps) } : null };
    },
  }),
  defineOp({
    name: 'workflow_save', title: 'Save a workflow', personOnly: true,
    description: 'Creates one of this brand\'s own workflows, or changes one. Built-in workflows stay as they are: make a version with workflow_clone first. A new workflow needs a title, a purpose, a shelf and its steps.',
    input: z.object({
      workspaceId: id.optional(), key: workflowKey, title: z.string().min(2).max(160).optional(), purpose: z.string().max(400).optional(),
      shelf: z.enum(SHELVES).optional(), fits: fits.optional(), inputs: z.array(workflowInput).max(12).optional(), steps: steps.optional(),
      changeNote: z.string().max(600).default(''), rev: z.number().int().optional().describe('The revision you changed, so a newer one is never overwritten.'),
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      if (isBuiltinWorkflow(input.key)) throw new StoreError('invalid', `${input.key} is built in, so it stays as it is. Make a version of it with workflow_clone.`);
      const doc = inForce(ctx, workspaceId).find((w) => w.key === input.key)?.doc ?? null;
      if (doc && input.rev !== undefined && input.rev !== doc.rev) throw new StoreError('conflict', 'This workflow changed in the meantime. Read it again.');
      if (!doc && !(input.title && input.purpose !== undefined && input.shelf && input.steps)) throw new StoreError('invalid', 'A new workflow needs a title, a purpose, a shelf and its steps.');
      const list = checked(ctx, workspaceId, input.key, input.steps ?? doc!.data.steps);
      const next: Data<'workflow'> = {
        key: input.key, title: input.title ?? doc!.data.title, purpose: input.purpose ?? doc!.data.purpose, shelf: input.shelf ?? doc!.data.shelf,
        fits: input.fits ?? doc?.data.fits ?? {}, inputs: input.inputs ?? doc?.data.inputs ?? [], steps: list,
        from: doc?.data.from ?? null, shipped: false, proposal: doc?.data.proposal ?? null, changeNote: input.changeNote,
      };
      return ctx.store.write(ctx.actor, `${doc ? 'Changed' : 'Made'} the workflow “${next.title}”`, (w) => {
        const saved = doc ? w.update('workflow', doc.id, next) : w.create('workflow', next, { workspaceId });
        return { id: saved.id, rev: saved.rev, key: next.key, steps: next.steps.length };
      });
    },
  }),
  defineOp({
    name: 'workflow_clone', title: 'Make a version of a workflow',
    description: 'Copies a workflow, built in or this brand\'s own, into a new one of this brand\'s that can be changed. It remembers what it came from, so the person sees when that one changes. Pass `newKey` and `title` to name it; by default it is the same name with "mine".',
    input: z.object({ workspaceId: id.optional(), key: workflowKey, newKey: workflowKey.optional(), title: z.string().min(2).max(160).optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const source = found(ctx, workspaceId, input.key);
      const taken = inForce(ctx, workspaceId).map((w) => w.key);
      if (input.newKey && taken.includes(input.newKey)) throw new StoreError('conflict', `There is already a workflow called ${input.newKey}. Pick another key.`);
      const key = input.newKey ?? freeKey(taken, source.key);
      const title = input.title ?? `${source.title} (my version)`;
      const data: Data<'workflow'> = {
        key, title, purpose: source.purpose, shelf: source.shelf, fits: source.fits, inputs: source.inputs, steps: source.steps,
        from: { key: source.key, rev: source.rev }, shipped: false, proposal: null, changeNote: `Made from “${source.title}”`,
      };
      return ctx.store.write(ctx.actor, `Made a version of “${source.title}”`, (w) => {
        const saved = w.create('workflow', data, { workspaceId });
        return { id: saved.id, rev: saved.rev, key, title, from: data.from };
      });
    },
  }),
  defineOp({
    name: 'workflow_remove', title: 'Remove a workflow', guarded: true,
    description: 'Removes one of this brand\'s own workflows. Built-in workflows stay.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const doc = own(ctx, workspaceId, input.key);
      const users = inForce(ctx, workspaceId).filter((w) => w.key !== input.key && w.steps.some((s) => s.kind === 'workflow' && s.workflow === input.key));
      if (users.length) throw new StoreError('invalid', `${users.map((w) => `“${w.title}”`).join(' and ')} runs it as a step. Take that step out first.`);
      return ctx.store.write(ctx.actor, `Removed the workflow “${doc.data.title}”`, (w) => {
        w.remove(doc.id);
        return { removed: input.key };
      });
    },
  }),
  defineOp({
    name: 'workflow_propose', title: 'Propose a change to a workflow', agentOnly: true,
    description: 'Proposes a whole new list of steps for one of this brand\'s own workflows, with the reason in the person\'s terms. Nothing changes until they accept it: they see it as steps added, changed and removed. A built-in workflow can\'t be changed: make a version with workflow_clone, then propose on that. Read it with workflow_get first and keep every step that still holds, with its id.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey, steps, reason: z.string().min(3).max(600) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const doc = own(ctx, workspaceId, input.key);
      const list = checked(ctx, workspaceId, input.key, input.steps);
      const diff = proposalDiff(doc.data.steps, list);
      if (!diff.added.length && !diff.changed.length && !diff.removed.length && JSON.stringify(doc.data.steps.map((s) => s.id)) === JSON.stringify(list.map((s) => s.id))) {
        throw new StoreError('invalid', 'Those are the steps it has now. Nothing would change.');
      }
      const by = ctx.actor.type === 'agent' ? ctx.actor.provider : '';
      const proposal = { steps: list, reason: input.reason, by, at: now(), rev: stepsRev(doc.data.steps), threadId: ctx.threadId };
      return ctx.store.write(ctx.actor, `Proposed a change to “${doc.data.title}”`, (w) => {
        w.update('workflow', doc.id, { proposal });
        return { proposed: true, ...diff, next: 'The person sees it on the workflow and accepts or turns it down. Say in one line what you proposed.' };
      });
    },
  }),
  defineOp({
    name: 'workflow_decide', title: 'Accept or turn down a proposed change', personOnly: true,
    description: 'The person\'s answer to an agent\'s proposed change to a workflow: accept puts its steps in place, turn down drops it.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey, accept: z.boolean() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const doc = own(ctx, workspaceId, input.key);
      const proposal = doc.data.proposal;
      if (!proposal) throw new StoreError('not_found', 'There is no proposed change waiting on this workflow.');
      if (!input.accept) {
        return ctx.store.write(ctx.actor, `Turned down a change to “${doc.data.title}”`, (w) => (w.update('workflow', doc.id, { proposal: null }), { accepted: false }));
      }
      if (stepsRev(doc.data.steps) !== proposal.rev) throw new StoreError('conflict', 'The workflow changed after this was proposed. Turn it down and ask again.');
      const list = checked(ctx, workspaceId, input.key, proposal.steps);
      return ctx.store.write(ctx.actor, `Accepted a change to “${doc.data.title}”`, (w) => {
        const saved = w.update('workflow', doc.id, { steps: list, proposal: null, changeNote: proposal.reason });
        return { accepted: true, rev: saved.rev, steps: list.length };
      });
    },
  }),
];

// ---- Runs ---------------------------------------------------------------------------------------------------------

const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() };

const runBrief = (run: Doc<'workflowRun'>) => {
  const { steps, states, ...rest } = run.data;
  const at = run.data.at ? steps.find((s) => s.id === run.data.at) : undefined;
  return { id: run.id, rev: run.rev, ...rest, steps: steps.length, done: steps.filter((s) => states[s.id]?.status === 'done').length, atTitle: at?.title ?? null, createdAt: run.createdAt, updatedAt: run.updatedAt };
};

/** A run of this brand's. */
function runIn(ctx: OpContext, runId: string): Doc<'workflowRun'> {
  const run = ctx.store.get('workflowRun', runId);
  if (ctx.workspaceId && run.workspaceId !== ctx.workspaceId) throw new StoreError('invalid', 'That run belongs to another brand.');
  return run;
}

const stepIn = z.object({ runId: id, stepId: z.string().regex(/^[a-z0-9-]{1,40}$/) });

export const workflowRunOps: Op[] = [
  defineOp({
    name: 'run_start', title: 'Start a workflow', personOnly: true,
    description: 'Starts a workflow: a making workflow over a piece (projectId), or a research workflow over the brand. `inputs` are what the workflow asks for (see workflow_get). The studio then runs it one step at a time.',
    input: z.object({
      workspaceId: id.optional(), key: workflowKey, projectId: id.optional(), peerId: id.optional(), accountId: id.optional(),
      inputs: z.record(z.string(), z.unknown()).default({}),
      place: z.string().min(1).max(120).optional().describe('Where its agent turns happen when there is no piece: the page its button is on.'),
      attachments: z.array(id).max(8).default([]), label: z.string().max(200).optional(), ...choice,
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const project = input.projectId ? ctx.store.get('project', input.projectId) : null;
      if (project && project.workspaceId !== workspaceId) throw new StoreError('invalid', 'That piece belongs to another brand.');
      const running = project ? ctx.runner.runOf(project) : null;
      if (running && (running.data.status === 'running' || running.data.status === 'waiting')) throw new StoreError('conflict', `“${project!.data.title}” is already going through “${running.data.title}”. Stop it first, or run one of its steps.`);
      const peerId = input.peerId ?? (typeof input.inputs.peerId === 'string' ? input.inputs.peerId : undefined);
      const accountId = input.accountId ?? (typeof input.inputs.accountId === 'string' ? input.inputs.accountId : undefined);
      const target = { workspaceId, ...(project ? { projectId: project.id } : {}), ...(peerId ? { peerId } : {}), ...(accountId ? { accountId } : {}) };
      const inputs = input.attachments.length ? { ...input.inputs, attachments: input.attachments } : input.inputs;
      const { run, sent } = ctx.runner.start(input.key, target, inputs, { provider: input.provider, model: input.model, effort: input.effort }, { place: input.place, label: input.label, strict: true });
      return { ...runBrief(run), ...(sent ?? {}) };
    },
  }),
  defineOp({
    name: 'piece_workflow', title: 'Change how a piece gets made', personOnly: true,
    description: 'Changes the making workflow a piece follows, to one that fits its format and platform. Not while a run is making it: stop that first.',
    input: z.object({ projectId: id, key: workflowKey }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      if (ctx.workspaceId && project.workspaceId !== ctx.workspaceId) throw new StoreError('invalid', 'That piece belongs to another brand.');
      const workflow = found(ctx, project.workspaceId, input.key);
      if (!fitsPiece(workflow, project.data)) throw new StoreError('invalid', `“${workflow.title}” doesn’t make a piece like this one. Pick one that fits it.`);
      const running = ctx.runner.runOf(project);
      if (running && (running.data.status === 'running' || running.data.status === 'waiting') && running.data.workflowKey !== workflow.key) {
        throw new StoreError('conflict', `“${project.data.title}” is going through “${running.data.title}” now. Stop it first.`);
      }
      return ctx.store.write(ctx.actor, `“${project.data.title}” now follows “${workflow.title}”`, (w) => {
        w.update('project', project.id, { workflowKey: workflow.key });
        return { projectId: project.id, key: workflow.key, title: workflow.title };
      });
    },
  }),
  defineOp({
    name: 'run_get', title: 'Read a run', readOnly: true,
    description: 'One run of a workflow in full: each step with what it is doing now (to do, running, waiting for the person, done, failed or skipped), its tries, and its result: what it said, what it made, and a check\'s verdict.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const run = runIn(ctx, input.id);
      return { ...runBrief(run), steps: run.data.steps.map((s) => ({ ...s, state: run.data.states[s.id] ?? { status: 'todo', tries: 0 } })) };
    },
  }),
  defineOp({
    name: 'runs_list', title: 'List the runs', readOnly: true,
    description: 'The runs of workflows here, newest first. Pass `projectId` for one piece\'s runs, `status` for only those running, waiting, done, failed or stopped.',
    input: z.object({ workspaceId: id.optional(), projectId: id.optional(), status: z.enum(['running', 'waiting', 'done', 'failed', 'stopped']).optional(), limit: z.number().int().min(1).max(200).default(50) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      return ctx.store.list('workflowRun', workspaceId)
        .filter((r) => r.workspaceId === workspaceId && (!input.projectId || r.data.target.projectId === input.projectId) && (!input.status || r.data.status === input.status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, input.limit).map(runBrief);
    },
  }),
  defineOp({
    name: 'run_stop', title: 'Stop a run', personOnly: true,
    description: 'Stops a run: the agent working on its step stops, and nothing more starts.',
    input: z.object({ id }),
    run: (ctx, input) => runBrief(ctx.runner.stop(runIn(ctx, input.id).id)),
  }),
  defineOp({
    name: 'step_run', title: 'Run this step', personOnly: true,
    description: 'Runs one step of a run now, or again: try again after it failed, or do it once more. The steps after it stay as they are.',
    input: stepIn.extend({ label: z.string().max(200).optional() }),
    run: (ctx, input) => {
      const run = runIn(ctx, input.runId);
      const sent = ctx.runner.runStep(run.id, input.stepId, { label: input.label, strict: true });
      return { ...runBrief(ctx.runner.get(run.id)), ...(sent ?? {}) };
    },
  }),
  defineOp({
    name: 'step_run_from', title: 'Run from here', personOnly: true,
    description: 'Runs a run again from this step on. Steps whose result was kept stay as they are.',
    input: stepIn,
    run: (ctx, input) => runBrief(ctx.runner.runFrom(runIn(ctx, input.runId).id, input.stepId)),
  }),
  defineOp({
    name: 'step_skip', title: 'Skip a step', personOnly: true,
    description: 'Leaves a step out of this run and goes on with the next.',
    input: stepIn,
    run: (ctx, input) => runBrief(ctx.runner.skip(runIn(ctx, input.runId).id, input.stepId)),
  }),
  defineOp({
    name: 'step_keep', title: 'Keep this result', personOnly: true,
    description: 'Keeps a step\'s result, so running the workflow again, or from an earlier step, leaves it as it is. `keep` false lets it go.',
    input: stepIn.extend({ keep: z.boolean().default(true) }),
    run: (ctx, input) => runBrief(ctx.runner.keep(runIn(ctx, input.runId).id, input.stepId, input.keep)),
  }),
  defineOp({
    name: 'step_answer', title: 'Answer a step', personOnly: true,
    description: 'The person\'s answer to a step waiting for them. The run goes on with the next step.',
    input: stepIn.extend({ answer: z.string().max(4000).default('') }),
    run: (ctx, input) => runBrief(ctx.runner.answer(runIn(ctx, input.runId).id, input.stepId, { text: input.answer.trim() || 'Done.' })),
  }),
  defineOp({
    name: 'step_verdict', title: 'Give a check\'s verdict', agentOnly: true, looking: true,
    description: 'For an agent doing a check step of a workflow: pass when it is right, or back to send the run back to an earlier step to put it right, with the reason in one sentence the person can act on.',
    input: z.object({ verdict: z.enum(['pass', 'back']), reason: z.string().min(3).max(600) }),
    run: (ctx, input) => {
      // Only from the agent turn that belongs to the running check: the caller's own thread, on the turn it is on now.
      const own = ctx.actor.type === 'agent' && ctx.threadId && ctx.actor.threadId === ctx.threadId;
      const messageId = own ? ctx.agents.current(ctx.threadId!) : null;
      const found = own ? ctx.runner.verdict({ threadId: ctx.threadId, messageId }, input.verdict, input.reason) : null;
      if (!found) throw new StoreError('invalid', 'No check is waiting for a verdict here. Only a check step of a workflow gives one.');
      return { recorded: input.verdict, next: input.verdict === 'pass' ? 'Say in one short sentence that it passes.' : 'Say in one short sentence what has to change.' };
    },
  }),
];
