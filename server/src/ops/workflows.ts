// Workflows: how every piece and every piece of research gets made, as steps the person can see. The studio ships
// its own, read-only; a person or an agent clones one to make a version. A person changes their own; an agent's
// change waits as a proposal until the person accepts or turns it down.
import { z } from 'zod';

import { format, id, platform, SHELVES, step, workflowInput, workflowKey, type Data, type Step } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { isBuiltinWorkflow, proposalDiff, stepsRev, workflowProblems, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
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
