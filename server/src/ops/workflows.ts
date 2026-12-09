// Workflows: how everything gets made, as steps the person can see and change. The studio ships defaults, which
// are never written to. Changing one makes this brand's own version under the same key, with every save kept as a
// version; resetting writes the default back as a new one. An agent's change waits as a proposal until the person
// accepts or turns it down.
import { copyFormat, findFormat } from './contentFormats.ts';
import { carryRecord, passLook } from './modes.ts';
import { z } from 'zod';
import { slotsIn } from '@studio/shared/roles';

import { FORMAT_KINDS, format, id, platform, SHELVES, step, workflowInput, workflowKey, workflowRole, type Data, type Doc, type Step } from '@studio/shared/domain';
import { GENERAL_WORKFLOWS, isShippedFormat, POSTS_OF } from '@studio/shared/formats';
import { isShippedMode } from '@studio/shared/modes';
import { playbooksFor } from '@studio/shared/playbooks';
import { builtinWorkflow, changedSteps, isBuiltinWorkflow, onShelves, proposalDiff, stepsRev, workflowProblems, workflowReads, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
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

/**
 * A workflow's roles, checked: unique keys, and every {role.<key>} a step calls is one of them. A workflow names
 * roles, never assets, so an agent's steps may not carry the id or the name of a thing in Brand.
 */
function rolesChecked(ctx: OpContext, workspaceId: string, roles: Data<'workflow'>['roles'], steps: Data<'workflow'>['steps'], strict: boolean): Data<'workflow'>['roles'] {
  const keys = roles.map((r) => r.key);
  const twice = keys.find((k, i) => keys.indexOf(k) !== i);
  if (twice) throw new StoreError('invalid', `Two roles are called ${twice}. Give each role its own key.`);
  const words = steps.map((s) => `${s.instructions ?? ''}\n${s.ask?.asks ?? ''}`).join('\n');
  const stray = slotsIn(words).find((k) => !keys.includes(k));
  if (stray) throw new StoreError('invalid', `A step calls the role {role.${stray}}, which is not one of this workflow's roles (${keys.join(', ') || 'it has none'}). Add the role, or take it out of the step.`);
  if (strict) {
    const assets = ctx.store.list('libraryItem', workspaceId).filter((a) => a.workspaceId === workspaceId);
    const named = assets.find((a) => words.includes(a.id) || (a.data.name.trim().length >= 6 && words.toLowerCase().includes(a.data.name.trim().toLowerCase())));
    if (named) throw new StoreError('invalid', `A step names “${named.data.name}”, a particular asset in Brand. A workflow names roles, never assets: add a role for it (for example a presenter, a product, a setting) and call it as {role.<key>}. Which asset fills it is picked when a piece is made.`);
  }
  return roles;
}

/** The doc a brand keeps for a workflow: its version of a default, a workflow of its own, or a draft not saved yet. */
export const docOf = (ctx: OpContext, workspaceId: string, key: string): Doc<'workflow'> | null =>
  ctx.store.list('workflow', workspaceId).find((d) => d.workspaceId === workspaceId && d.data.key === key) ?? null;

/** A brand's version of a workflow as it starts: the same as what is in force, remembering the default it came from. */
export const versionOf = (flow: WorkflowInForce): Data<'workflow'> => ({
  key: flow.key, title: flow.title, purpose: flow.purpose, shelf: flow.shelf, fits: flow.fits, inputs: flow.inputs, roles: flow.roles ?? [], steps: flow.steps,
  from: flow.builtIn ? { key: flow.key, rev: flow.doc?.data.from?.rev ?? flow.defaultRev } : flow.from, shipped: false, proposal: null, changeNote: '', draft: false, learned: [],
});

export function checked(ctx: OpContext, workspaceId: string, key: string, list: Step[]): Step[] {
  const known = { workflows: inForce(ctx, workspaceId).map((w) => w.key).concat(key), playbooks: playbooksFor(ctx.store.list('playbook', workspaceId), workspaceId).map((p) => p.key), self: key,
    skills: ctx.store.list('skill', null).filter((s) => s.data.state !== 'read').map((s) => s.data.key) };
  const problems = workflowProblems(list, known);
  if (problems.length) throw new StoreError('invalid', problems.slice(0, 6).join(' '));
  return list;
}

/** The modes the studio ships are the same for everyone and are never changed: a person works on a copy. */
function notShipped(key: string): void {
  if (isShippedMode(key)) throw new StoreError('invalid', 'The studio ships this mode and it stays as it is. Make a copy of it (mode_new) and change the copy.');
  if (isShippedFormat(key)) throw new StoreError('invalid', 'The studio ships this format and it stays as it is. Make a copy of it (format_copy) and change the copy: the copy keeps its own versions.');
  if (GENERAL_WORKFLOWS.includes(key)) throw new StoreError('invalid', 'No piece is put on this workflow any more: its steps live on in the formats. Make a copy of the format you want to change (format_copy).');
}

const listed = (w: WorkflowInForce, all: WorkflowInForce[]) => {
  const source = w.from && w.from.key !== w.key ? all.find((s) => s.key === w.from!.key) : undefined;
  return {
    key: w.key, title: w.title, purpose: w.purpose, shelf: w.shelf, steps: w.steps.length,
    version: w.yours ? `yours v${w.doc!.rev}` : 'default', builtIn: w.builtIn, yours: w.yours, defaultUpdated: w.defaultUpdated,
    from: source ? { key: source.key, title: source.title } : null,
    updatesAvailable: w.defaultUpdated || Boolean(source && source.rev !== w.from!.rev),
    reads: workflowReads(w), proposal: Boolean(w.proposal), id: w.doc?.id ?? null, rev: w.rev,
  };
};

/** A new key for a copy, close to the one it came from. */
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
    description: 'How everything gets made here, as workflows on four shelves: setup, making, research and upkeep. Each is the studio\'s default or this brand\'s own version of it (`version`), and says which brand knowledge it reads. Pass `shelf` for one shelf. Read one with workflow_get.',
    input: z.object({ workspaceId: id.optional(), shelf: z.enum(SHELVES).optional() }),
    run: (ctx, input) => {
      const all = inForce(ctx, input.workspaceId ?? ctx.workspaceId);
      // Modes are how a new workflow is made: they are listed when asked for, and stay off the four shelves.
      return all.filter((w) => (input.shelf ? w.shelf === input.shelf : onShelves(w))).map((w) => listed(w, all));
    },
  }),
  defineOp({
    name: 'workflow_get', title: 'Read a workflow', readOnly: true,
    description: 'One workflow in full: its steps in order (agent, studio, you, check, workflow), what each says, reads from Brand, follows and adds to, and any proposal waiting for the person, with the steps it adds, changes and removes.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey }),
    run: (ctx, input) => {
      const all = inForce(ctx, input.workspaceId ?? ctx.workspaceId);
      const w = found(ctx, input.workspaceId ?? ctx.workspaceId, input.key);
      const { doc: _doc, ...data } = w;
      return { ...data, ...listed(w, all), steps: w.steps, changedFromDefault: w.yours && w.builtIn ? changedSteps(w) : [], proposal: w.proposal ? { ...w.proposal, ...proposalDiff(w.steps, w.proposal.steps) } : null };
    },
  }),
  defineOp({
    name: 'workflow_save', title: 'Save a workflow', personOnly: true,
    description: 'Changes a workflow for this brand, or makes a new one. Changing one of the studio\'s defaults keeps the default and makes this brand\'s own version of it, which is then in force. Every save is a new version, and any earlier one can be restored. A new workflow needs a title, a purpose, a shelf and its steps.',
    input: z.object({
      workspaceId: id.optional(), key: workflowKey, title: z.string().min(2).max(160).optional(), purpose: z.string().max(400).optional(),
      shelf: z.enum(SHELVES).optional(), fits: fits.optional(), inputs: z.array(workflowInput).max(12).optional(), steps: steps.optional(),
      roles: z.array(workflowRole).max(12).optional().describe('The roles it needs filled from Brand: named slots, never particular assets.'),
      changeNote: z.string().max(600).default(''), rev: z.number().int().optional().describe('The revision you changed, so a newer one is never overwritten.'),
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      notShipped(input.key);
      const doc = docOf(ctx, workspaceId, input.key);
      const flow = inForce(ctx, workspaceId).find((w) => w.key === input.key);
      if (doc && input.rev !== undefined && input.rev !== doc.rev) throw new StoreError('conflict', 'This workflow changed in the meantime. Read it again.');
      if (!doc && !flow && !(input.title && input.purpose !== undefined && input.shelf && input.steps)) throw new StoreError('invalid', 'A new workflow needs a title, a purpose, a shelf and its steps.');
      // A way of making a whole piece is a format, and a format is never typed in: a study saves it, both halves together.
      if (!doc && !flow && input.shelf === 'making' && !(input.inputs ?? []).some((i) => i.required)) throw new StoreError('invalid', 'A new way of making a whole piece is a format, and a format is saved by a study, with what makes it work. Start one with Study a format on the Workflows page, or make a copy of a format to change.');
      const standing: Data<'workflow'> | null = doc?.data ?? (flow ? versionOf(flow) : null);
      const list = checked(ctx, workspaceId, input.key, input.steps ?? standing!.steps);
      const builtIn = isBuiltinWorkflow(input.key);
      const next: Data<'workflow'> = {
        key: input.key, title: input.title ?? standing!.title, purpose: input.purpose ?? standing!.purpose,
        // A brand's version of a default stays on the default's shelf and fits what it fits.
        shelf: builtIn ? flow!.shelf : input.shelf ?? standing!.shelf, fits: builtIn ? flow!.fits : input.fits ?? standing?.fits ?? {},
        inputs: input.inputs ?? standing?.inputs ?? [], roles: rolesChecked(ctx, workspaceId, input.roles ?? standing?.roles ?? [], list, false), steps: list,
        from: standing?.from ?? null, shipped: false, proposal: doc?.data.proposal ?? null, changeNote: input.changeNote || (doc?.data.draft ? 'Made from a prompt' : ''), draft: false, learned: doc?.data.learned ?? [],
      };
      return ctx.store.write(ctx.actor, `${doc || flow ? 'Changed' : 'Made'} the workflow “${next.title}”`, (w) => {
        const saved = doc ? w.update('workflow', doc.id, next) : w.create('workflow', next, { workspaceId });
        return { id: saved.id, rev: saved.rev, key: next.key, steps: next.steps.length, version: `yours v${saved.rev}` };
      });
    },
  }),
  defineOp({
    name: 'workflow_reset', title: 'Reset to the default', personOnly: true,
    description: 'Puts the studio\'s default back in force for this brand: the whole workflow, or one step of it (`stepId`). It is written as a new version, so the brand\'s earlier versions stay in the history and can be restored.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey, stepId: z.string().regex(/^[a-z0-9-]{1,40}$/).optional(), rev: z.number().int().optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      if (!isBuiltinWorkflow(input.key)) throw new StoreError('invalid', 'This workflow was made here, so there is no default to go back to. Restore an earlier version from its history instead.');
      const shipped = builtinWorkflow(input.key);
      const doc = docOf(ctx, workspaceId, input.key);
      if (!doc) throw new StoreError('invalid', 'It is the default already.');
      if (input.rev !== undefined && input.rev !== doc.rev) throw new StoreError('conflict', 'This workflow changed in the meantime. Read it again.');
      const rev = stepsRev(shipped.steps);
      if (input.stepId) {
        const was = shipped.steps.find((s) => s.id === input.stepId);
        if (!was) throw new StoreError('invalid', 'The default has no step like this one. Remove the step instead.');
        if (!doc.data.steps.some((s) => s.id === input.stepId)) throw new StoreError('not_found', 'This workflow has no such step.');
        const list = checked(ctx, workspaceId, input.key, doc.data.steps.map((s) => (s.id === input.stepId ? was : s)));
        return ctx.store.write(ctx.actor, `Reset the step “${was.title}” of “${doc.data.title}” to the default`, (w) => {
          const saved = w.update('workflow', doc.id, { steps: list, changeNote: `Reset the step “${was.title}” to the default` });
          return { reset: input.key, stepId: input.stepId, rev: saved.rev };
        });
      }
      return ctx.store.write(ctx.actor, `Reset “${shipped.title}” to the default`, (w) => {
        const saved = w.update('workflow', doc.id, { title: shipped.title, purpose: shipped.purpose, inputs: shipped.inputs, steps: shipped.steps, from: { key: shipped.key, rev }, proposal: null, changeNote: 'Reset to the default' });
        return { reset: input.key, rev: saved.rev };
      });
    },
  }),
  defineOp({
    name: 'workflow_keep', title: 'Keep this version', personOnly: true,
    description: 'When the studio ships a newer default than the one this brand\'s version was made from: keeps the brand\'s version in force and stops flagging it. The newer default can still be taken later with workflow_reset.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const doc = docOf(ctx, workspaceId, input.key);
      if (!doc || !isBuiltinWorkflow(input.key)) throw new StoreError('invalid', 'There is no default to compare this one with.');
      const rev = stepsRev(builtinWorkflow(input.key).steps);
      return ctx.store.write(ctx.actor, `Kept this brand’s version of “${doc.data.title}”`, (w) => {
        const saved = w.update('workflow', doc.id, { from: { key: input.key, rev }, changeNote: 'Kept this version after the default changed' });
        return { kept: input.key, rev: saved.rev };
      });
    },
  }),
  defineOp({
    name: 'workflow_copy', title: 'Copy a workflow to another brand', personOnly: true,
    description: 'Gives another brand its own copy of this workflow as it stands here. The two are changed apart from then on, each with its own history.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey, toWorkspaceId: id }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      if (input.toWorkspaceId === workspaceId) throw new StoreError('invalid', 'Pick another brand to copy it to.');
      if (isShippedMode(input.key)) throw new StoreError('invalid', 'Every brand has the modes the studio ships already. Make a copy of it here, then copy that across.');
      if (isShippedFormat(input.key) || GENERAL_WORKFLOWS.includes(input.key)) throw new StoreError('invalid', 'Every brand has the formats the studio ships already. Make a copy of it here (format_copy), then copy that across.');
      const to = ctx.store.get('workspace', input.toWorkspaceId);
      const flow = found(ctx, workspaceId, input.key);
      const list = checked(ctx, to.id, input.key, flow.steps);
      const theirs = docOf(ctx, to.id, input.key);
      const data: Data<'workflow'> = { ...versionOf(flow), steps: list, changeNote: `Copied from ${ctx.store.get('workspace', workspaceId).data.name}` };
      const copied = ctx.store.write(ctx.actor, `Copied the workflow “${flow.title}” to ${to.data.name}`, (w) => {
        const saved = theirs ? w.update('workflow', theirs.id, data) : w.create('workflow', data, { workspaceId: to.id });
        // A format goes across as a pair. The posts it was studied from belong to the brand that read them, so the
        // copy says where it came from and rests on none until that brand studies its own.
        const half = findFormat(ctx.store, workspaceId, flow.key);
        if (half && !w.list('contentFormat', to.id).some((d) => d.workspaceId === to.id && d.data.key === flow.key)) {
          const from = ctx.store.get('workspace', workspaceId).data.name;
          w.create('contentFormat', {
            key: flow.key, name: half.name, kind: half.kind, works: half.works, why: half.why, worked: '', shape: half.shape, counts: half.counts, origin: 'described', captureIds: [], contrastIds: [],
            breakdownId: null, from: null, active: true, note: `Copied from ${from}${half.captureIds.length ? `, where it was studied from ${half.captureIds.length} ${half.captureIds.length === 1 ? 'post' : 'posts'}` : ''}`,
          }, { workspaceId: to.id });
        }
        return { id: saved.id, rev: saved.rev, key: flow.key, to: to.data.name, saved };
      });
      const { saved, ...result } = copied;
      // The record of how it was made goes with it.
      if (flow.doc) carryRecord(ctx.store, flow.doc.id, saved, `Copied from ${ctx.store.get('workspace', workspaceId).data.name}`);
      return result;
    },
  }),
  defineOp({
    name: 'workflow_clone', title: 'Make a copy of a workflow',
    description: 'Copies a workflow into a new one of this brand\'s, under a new key, to make something different from it. To change a workflow itself, save it or propose a change: there is no need to copy it first. Pass `newKey` and `title` to name the copy.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey, newKey: workflowKey.optional(), title: z.string().min(2).max(160).optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const source = found(ctx, workspaceId, input.key);
      // A format is copied as a pair: its workflow and what makes it work, together.
      const asFormat = findFormat(ctx.store, workspaceId, input.key);
      if (asFormat) {
        const copy = copyFormat(ctx, workspaceId, asFormat, { name: input.title });
        return { id: copy.id, key: copy.key, title: input.title ?? `${asFormat.name} (copy)`, from: { key: source.key, rev: source.rev }, format: true };
      }
      if (GENERAL_WORKFLOWS.includes(input.key)) throw new StoreError('invalid', 'No piece is put on this workflow any more. Make a copy of a format instead (format_copy).');
      const taken = inForce(ctx, workspaceId).map((w) => w.key).concat(ctx.store.list('workflow', workspaceId).map((d) => d.data.key));
      if (input.newKey && taken.includes(input.newKey)) throw new StoreError('conflict', `There is already a workflow called ${input.newKey}. Pick another key.`);
      const key = input.newKey ?? freeKey(taken, source.key);
      const title = input.title ?? `${source.title} (copy)`;
      const data: Data<'workflow'> = {
        key, title, purpose: source.purpose, shelf: source.shelf, fits: source.fits, inputs: source.inputs, roles: source.roles ?? [], steps: source.steps,
        from: { key: source.key, rev: source.rev }, shipped: false, proposal: null, changeNote: `Made from “${source.title}”`, draft: false, learned: [],
      };
      const saved = ctx.store.write(ctx.actor, `Made a copy of “${source.title}”`, (w) => w.create('workflow', data, { workspaceId }));
      if (source.doc) carryRecord(ctx.store, source.doc.id, saved, `Copied from “${source.title}”`);
      return { id: saved.id, rev: saved.rev, key, title, from: data.from };
    },
  }),
  defineOp({
    name: 'workflow_draft', title: 'Show a draft of a new workflow',
    description: 'Saves a new workflow as a draft the person looks at: its steps, and `learned`, what was taken from what they said and showed, one short line each. A draft is never in force and never run. They save it, change it first or throw it away. Saving again under the same key replaces the draft. Pass `from` when it started from another workflow, so each step shows as the same, changed or new.',
    input: z.object({
      workspaceId: id.optional(), key: workflowKey, title: z.string().min(2).max(160), purpose: z.string().min(3).max(400), shelf: z.enum(SHELVES),
      fits: fits.optional(), inputs: z.array(workflowInput).max(12).optional(), steps,
      roles: z.array(workflowRole).max(12).default([]).describe('The roles the workflow needs filled from Brand, as slots: `key`, `name`, `kind` (the Brand asset kind it takes: character, product, environment, voice, style, brand_kit, reference), `for` (what it is for), `required` and `count`. Steps call a role as {role.<key>} and {roles} lists them all with what fills each for the piece. Never a particular asset: which one fills a role is picked when a piece is made.'),
      learned: z.array(z.string().min(2).max(400)).max(12).default([]), from: workflowKey.optional(),
      format: z.object({
        name: z.string().max(160).default(''), kind: z.enum(FORMAT_KINDS).optional(), works: z.string().max(800).default(''), why: z.string().max(1500).default(''),
        shape: z.array(z.object({ when: z.string().max(60).default(''), what: z.string().min(1).max(400) })).max(14).default([]),
      }).optional().describe('For a making workflow: the other half of the format. What it is called, the kind of post it makes, what makes it work, why, and how it unfolds.'),
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      if (isBuiltinWorkflow(input.key)) throw new StoreError('invalid', `The studio ships a workflow called ${input.key}. Give the draft a key of its own.`);
      const doc = docOf(ctx, workspaceId, input.key);
      if (doc && !doc.data.draft) throw new StoreError('invalid', `There is already a workflow called ${input.key}. Give the draft a key of its own, or propose a change to that one with workflow_propose.`);
      const source = input.from ? found(ctx, workspaceId, input.from) : null;
      const list = checked(ctx, workspaceId, input.key, input.steps);
      const inputs = input.inputs ?? source?.inputs ?? [];
      const whole = input.shelf === 'making' && !inputs.some((i) => i.required);
      // Bug 4: a workflow that makes a whole piece says the kind of post it fits. One that says nothing used to fit everything.
      const fitted = input.fits?.formats?.length ? input.fits : input.format?.kind ? { ...input.fits, formats: [...POSTS_OF[input.format.kind]] } : source?.fits.formats?.length ? source.fits : input.fits ?? {};
      if (whole && ctx.actor.type !== 'user' && !fitted.formats?.length) throw new StoreError('invalid', 'Say what kind of post this makes: pass `format` with its `kind` (short_video, long_video, image, carousel, text_post or article), its `name`, `works`, `why` and `shape`. A format is saved as a pair: the steps, and what makes it work.');
      if (whole && ctx.actor.type !== 'user' && !input.format?.works.trim()) throw new StoreError('invalid', 'A format is a pair. Pass `format` with `works`: what makes it work, in a sentence or two, from the items marked format on the canvas.');
      const next: Data<'workflow'> = {
        key: input.key, title: input.title, purpose: input.purpose, shelf: input.shelf, fits: fitted, inputs: inputs, roles: rolesChecked(ctx, workspaceId, input.roles.length ? input.roles : source?.roles ?? [], list, ctx.actor.type !== 'user'), steps: list,
        from: source ? { key: source.key, rev: source.rev } : null, shipped: false, proposal: null, changeNote: 'Drafted from a prompt', draft: true, learned: input.learned,
      };
      return ctx.store.write(ctx.actor, `Drafted the workflow “${next.title}”`, (w) => {
        const saved = doc ? w.update('workflow', doc.id, next) : w.create('workflow', next, { workspaceId });
        const diff = source ? proposalDiff(source.steps, list) : null;
        return { id: saved.id, key: next.key, draft: true, steps: list.length, ...(diff ? { added: diff.added, changed: diff.changed, removed: diff.removed } : {}), next: 'The person sees the draft on its breakdown and saves it, changes it or throws it away. Nothing is in force until they save.' };
      });
    },
  }),
  defineOp({
    name: 'workflow_remove', title: 'Remove a workflow', guarded: true,
    description: 'Removes a workflow this brand made itself. One the studio ships is never removed: workflow_reset puts its default back.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      if (isBuiltinWorkflow(input.key)) throw new StoreError('invalid', `The studio ships ${input.key}, so it stays. Reset it to the default with workflow_reset to drop this brand's changes.`);
      const doc = docOf(ctx, workspaceId, input.key);
      if (!doc) throw new StoreError('not_found', `There is no workflow called ${input.key} here. See workflows_list.`);
      const users = inForce(ctx, workspaceId).filter((w) => w.key !== input.key && w.steps.some((s) => s.kind === 'workflow' && s.workflow === input.key));
      if (users.length) throw new StoreError('invalid', `${users.map((w) => `“${w.title}”`).join(' and ')} runs it as a step. Take that step out first.`);
      const pieces = ctx.store.list('project', workspaceId).filter((p) => p.workspaceId === workspaceId && p.data.workflowKey === input.key && p.data.stage !== 'done');
      if (pieces.length && !doc.data.draft) throw new StoreError('invalid', `${pieces.length === 1 ? `“${pieces[0]!.data.title}” is` : `${pieces.length} pieces are`} made in this format. Change ${pieces.length === 1 ? 'its' : 'their'} format first, or switch this format off instead: it is kept, and no new idea is matched to it.`);
      return ctx.store.write(ctx.actor, `Removed the workflow “${doc.data.title}”`, (w) => {
        // A format is a pair: what makes it work goes with its workflow. Ideas in it have no format settled again.
        for (const half of w.list('contentFormat', workspaceId).filter((d) => d.workspaceId === workspaceId && d.data.key === input.key)) w.remove(half.id);
        if (!doc.data.draft) for (const idea of w.list('concept', workspaceId).filter((c) => c.workspaceId === workspaceId && c.data.formatKey === input.key && c.data.status !== 'rejected')) w.update('concept', idea.id, { formatKey: null, formatWhy: '', formatBy: '' });
        w.remove(doc.id);
        return { removed: input.key };
      });
    },
  }),
  defineOp({
    name: 'workflow_propose', title: 'Propose a change to a workflow', agentOnly: true,
    description: 'Proposes a whole new list of steps for a workflow, with the reason in the person\'s terms. Nothing changes until they accept it: they see it as steps added, changed and removed. It works on the studio\'s defaults too: accepting makes this brand\'s own version and the default is kept. Read it with workflow_get first and keep every step you are not changing exactly as it is. A step says what it reads from Brand in `reads` (or as {brand.voice} in its words), the playbooks it follows in `playbooks`, and what it adds in `writes`.',
    input: z.object({ workspaceId: id.optional(), key: workflowKey, steps, reason: z.string().min(3).max(600) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      notShipped(input.key);
      const flow = found(ctx, workspaceId, input.key);
      const doc = flow.doc;
      const list = checked(ctx, workspaceId, input.key, input.steps);
      const diff = proposalDiff(flow.steps, list);
      if (!diff.added.length && !diff.changed.length && !diff.removed.length && JSON.stringify(flow.steps.map((s) => s.id)) === JSON.stringify(list.map((s) => s.id))) {
        throw new StoreError('invalid', 'Those are the steps it has now. Nothing would change.');
      }
      const by = ctx.actor.type === 'agent' ? ctx.actor.provider : '';
      const proposal = { steps: list, reason: input.reason, by, at: now(), rev: stepsRev(flow.steps), threadId: ctx.threadId };
      return ctx.store.write(ctx.actor, `Proposed a change to “${flow.title}”`, (w) => {
        // A default has no doc until something is said about it: the proposal waits on one that is still the default.
        if (doc) w.update('workflow', doc.id, { proposal });
        else w.create('workflow', { ...versionOf(flow), proposal, changeNote: 'The default, with a change proposed' }, { workspaceId });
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
      const doc = docOf(ctx, workspaceId, input.key);
      const proposal = doc?.data.proposal;
      if (!doc || !proposal) throw new StoreError('not_found', 'There is no proposed change waiting on this workflow.');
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
    name: 'piece_restart', title: 'Follow the workflow as it is now', personOnly: true,
    description: 'A run follows its steps as they were when it started. This lets a piece whose run has stopped follow its workflow as it is now: the next step starts a new run. The old run and what it made are kept.',
    input: z.object({ projectId: id }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      if (ctx.workspaceId && project.workspaceId !== ctx.workspaceId) throw new StoreError('invalid', 'That piece belongs to another brand.');
      const running = ctx.runner.runOf(project);
      if (!running) return { projectId: project.id, was: null };
      if (running.data.status === 'running' || running.data.status === 'waiting') throw new StoreError('conflict', `“${project.data.title}” is going through “${running.data.title}” now. Stop it first.`);
      ctx.store.write(ctx.actor, `“${project.data.title}” follows its workflow as it is now`, (w) => w.update('project', project.id, { runId: null }));
      return { projectId: project.id, was: running.id };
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
    name: 'piece_step', title: 'Run a step of a piece', personOnly: true,
    description: 'Runs one step of how a piece is made, starting its run when it has none. The steps after it stay as they are.',
    input: z.object({ projectId: id, stepId: z.string().min(1).max(60), label: z.string().max(200).optional(), ...choice }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      if (ctx.workspaceId && project.workspaceId !== ctx.workspaceId) throw new StoreError('invalid', 'That piece belongs to another brand.');
      const ran = ctx.runner.pieceStep(project, input.stepId, { choice: { provider: input.provider, model: input.model, effort: input.effort }, label: input.label });
      if (!ran.ran) throw new StoreError('not_found', `There is no step called ${input.stepId} in how this piece is made.`);
      return { ...runBrief(ran.run), ...(ran.sent ?? {}) };
    },
  }),
  defineOp({
    name: 'step_skip', title: 'Skip a step', personOnly: true,
    description: 'Leaves a step out of this run and goes on with the next.',
    input: stepIn,
    run: (ctx, input) => { const run = runIn(ctx, input.runId); passLook(ctx, run.id, input.stepId); return runBrief(ctx.runner.skip(run.id, input.stepId)); },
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
    run: (ctx, input) => { const run = runIn(ctx, input.runId); passLook(ctx, run.id, input.stepId); return runBrief(ctx.runner.answer(run.id, input.stepId, { text: input.answer.trim() || 'Done.' })); },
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
