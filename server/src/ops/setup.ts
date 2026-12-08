// Setting up a brand. Setup is the workflow "Set up a brand": these ops start it, take what the person adds while it
// runs and hand each thing to the step that can use it, and record the one keep-or-drop pass over what was found.
// Setup never starts over: what is added after its step is done is read on its own.
import { z } from 'zod';

import { id, workspace, type Data, type Doc } from '@studio/shared/domain';
import { now, StoreError, type Store } from '../store/store.ts';
import type { Runner } from '../workflows/runner.ts';
import { defineOp, type Op, type OpContext } from './registry.ts';

type Run = Doc<'workflowRun'>;
const SYSTEM = { type: 'system' as const };
const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(120).optional(), effort: z.string().max(40).optional() };
export const SETUP_KEYS = ['set-up-brand', 'fill-missing'] as const;
const KINDS = ['competitor', 'creator', 'post', 'file', 'note'] as const;
type Kind = (typeof KINDS)[number];
/** The step that can use each kind of thing, and where the step reads it from. A note is read by every step. */
const STEP_OF: Record<Kind, string> = { competitor: 'competitors', creator: 'creators', post: 'sources', file: 'site', note: '' };
const INPUT_OF: Record<Kind, string> = { competitor: 'addedCompetitors', creator: 'addedCreators', post: 'addedSources', file: 'addedFiles', note: '' };
const WHAT: Record<Kind, string> = { competitor: 'a competitor', creator: 'a creator I like', post: 'a post I like', file: 'a file', note: 'a note' };

/** One thing the person added while setup ran, and where it went. */
export type Added = { kind: Kind; label: string; docId?: string; stepId: string; how: 'waits' | 'handed' | 'own' | 'kept'; at: string; runId?: string };

const setupRun = (ctx: OpContext, runId: string): Run => {
  const run = ctx.store.get('workflowRun', runId);
  if (!(SETUP_KEYS as readonly string[]).includes(run.data.workflowKey)) throw new StoreError('invalid', 'That run is not a setup run.');
  return run;
};
const statusOf = (run: Run, stepId: string) => run.data.states[stepId]?.status ?? 'todo';
const addedOf = (run: Run): Added[] => (Array.isArray(run.data.inputs.added) ? run.data.inputs.added as Added[] : []);

export const setupOps: Op[] = [
  defineOp({
    name: 'setup_start', title: 'Start setup', personOnly: true,
    description: 'Starts setting up a brand: a new one from a name and a website, or one already here (workspaceId). Setup is the workflow "Set up a brand", run one step at a time. `key` "fill-missing" runs the same steps only where Brand is empty or stale.',
    input: z.object({
      workspaceId: id.optional(), name: z.string().min(1).max(120).optional(), kind: workspace.shape.kind.optional(), website: z.string().max(300).optional(),
      about: z.string().max(4000).optional(), timezone: z.string().max(60).optional(), key: z.enum(SETUP_KEYS).default('set-up-brand'), ...choice,
    }),
    run: (ctx, input) => {
      let brand = input.workspaceId ? ctx.store.get('workspace', input.workspaceId) : null;
      if (!brand && !input.name?.trim()) throw new StoreError('invalid', 'A new brand needs a name.');
      if (brand) {
        const going = ctx.store.list('workflowRun', brand.id).find((r) => (SETUP_KEYS as readonly string[]).includes(r.data.workflowKey) && (r.data.status === 'running' || r.data.status === 'waiting'));
        if (going) return { workspaceId: brand.id, runId: going.id, already: true };
        const patch: Partial<Data<'workspace'>> = { ...(input.website !== undefined ? { website: input.website.trim() } : {}), ...(input.key === 'set-up-brand' ? { setupStep: 'researching' as const } : {}) };
        if (Object.keys(patch).length) brand = ctx.store.write(ctx.actor, `Started setup for ${brand.data.name}`, (w) => w.update('workspace', brand!.id, patch));
      } else {
        brand = ctx.store.write(ctx.actor, `Created ${input.name!.trim()}`, (w) => w.create('workspace', {
          name: input.name!.trim(), ...(input.kind ? { kind: input.kind } : {}), website: input.website?.trim() ?? '', about: input.about?.trim() ?? '',
          ...(input.timezone ? { timezone: input.timezone } : {}), setupStep: 'researching',
        }, { workspaceId: null }));
      }
      const site = brand.data.website.trim();
      const { run } = ctx.runner.start(input.key, { workspaceId: brand.id }, { site, brand: brand.data.name }, { provider: input.provider, model: input.model, effort: input.effort }, { place: 'setup', hold: true });
      ctx.runner.advance(run.id);
      // The form is the first step: giving the name and the website answers it.
      if (statusOf(ctx.runner.get(run.id), 'basics') === 'waiting') ctx.runner.answer(run.id, 'basics', { text: site ? `${brand.data.name}, ${site}.` : `${brand.data.name}. No website yet.` });
      return { workspaceId: brand.id, runId: run.id };
    },
  }),
  defineOp({
    name: 'setup_add', title: 'Add what you know to setup', personOnly: true,
    description: 'Hands something the person added during setup (already saved to Brand: `docId`) to the step that can use it. A step that has not run starts from it. A step running now is told about it. A step already done is not run again: the thing is read on its own.',
    input: z.object({ runId: id, kind: z.enum(KINDS), label: z.string().min(1).max(300), docId: id.optional() }),
    run: (ctx, input) => {
      const run = setupRun(ctx, input.runId);
      const stepId = STEP_OF[input.kind];
      const step = run.data.steps.find((s) => s.id === stepId);
      const status = step ? statusOf(run, stepId) : 'none';
      const n = step ? run.data.steps.indexOf(step) + 1 : 0;
      const named = input.docId ? `${input.label} (${input.docId})` : input.label;
      const using = { provider: run.data.provider, model: run.data.model, effort: run.data.effort };
      let how: Added['how'] = 'kept';
      let own: string | undefined;
      let said = 'Saved to Brand. Every step still to run reads it.';
      if (step && (status === 'todo' || status === 'waiting')) {
        how = 'waits';
        said = `Waiting for step ${n}. “${step.title}” will start from it.`;
      } else if (step && status === 'running') {
        how = 'handed';
        ctx.agents.send({
          workspaceId: run.workspaceId, place: run.data.place ?? 'setup', attachments: [], label: `Added ${input.label}`, ...using,
          text: `I just added ${WHAT[input.kind]} myself: ${named}. Take it into the step you are on, “${step.title}”. It comes before anything you find yourself and counts toward the target. Check and read it the way that step says, and fill in what you learn on the one I added.`,
        });
        said = `Handed to step ${n}, which is running now.`;
      } else if (step) {
        how = 'own';
        // The step is over: read this one thing by itself, with the workflow that reads one of its kind.
        if (input.docId && (input.kind === 'competitor' || input.kind === 'creator')) {
          own = ctx.runner.start('read-peer', { workspaceId: run.workspaceId!, peerId: input.docId }, { peer: input.label, peerId: input.docId }, using, { place: 'setup' }).run.id;
        } else if (input.docId && input.kind === 'post') {
          own = ctx.runner.start('break-down', { workspaceId: run.workspaceId! }, { source: input.docId, sourceId: input.docId }, using, { place: 'setup' }).run.id;
        }
        said = `Step ${n} is done, so this is read on its own. What is found lands in the review.`;
      }
      const added: Added = { kind: input.kind, label: input.label, ...(input.docId ? { docId: input.docId } : {}), stepId, how, at: now(), ...(own ? { runId: own } : {}) };
      ctx.runner.give(run.id, `Added ${input.label} to setup`, (inputs) => {
        const list = [...(Array.isArray(inputs.added) ? inputs.added as Added[] : []), added].slice(-100);
        const key = INPUT_OF[input.kind];
        // The words a step not yet run reads: everything of its kind added before it started.
        const waiting = key && how === 'waits' ? [inputs[key], named].filter(Boolean).join('; ') : inputs[key];
        return { ...inputs, added: list, ...(key && waiting ? { [key]: waiting } : {}) };
      });
      return { ...added, said };
    },
  }),
  defineOp({
    name: 'setup_decide', title: 'Keep or drop something setup found', personOnly: true,
    description: 'Records the person\'s keep or drop on one thing setup found, in the review step. The thing itself is kept, turned off or removed by its own op.',
    input: z.object({ runId: id, docId: id, keep: z.boolean(), label: z.string().max(300).optional() }),
    run: (ctx, input) => {
      const run = setupRun(ctx, input.runId);
      ctx.runner.give(run.id, input.keep ? 'Kept something setup found' : 'Dropped something setup found', (inputs) => ({
        ...inputs, reviewed: { ...(inputs.reviewed as Record<string, string> | undefined), [input.docId]: input.keep ? 'kept' : 'dropped' },
        // What a dropped thing was called, so the review can still say what was dropped once it is gone.
        ...(input.label && !input.keep ? { droppedNames: { ...(inputs.droppedNames as Record<string, string> | undefined), [input.docId]: input.label } } : {}),
      }));
      return { docId: input.docId, keep: input.keep };
    },
  }),
  defineOp({
    name: 'setup_reviewed', title: 'Finish looking over what was found', personOnly: true,
    description: 'The person has looked over what setup found. Anything not dropped is kept, and setup goes on with the strategy.',
    input: z.object({ runId: id }),
    run: (ctx, input) => {
      const run = setupRun(ctx, input.runId);
      if (statusOf(run, 'review') !== 'waiting') throw new StoreError('conflict', 'The review is not waiting for you.');
      const reviewed = Object.values((run.data.inputs.reviewed ?? {}) as Record<string, string>);
      const dropped = reviewed.filter((r) => r === 'dropped').length;
      const next = ctx.runner.answer(run.id, 'review', { text: dropped ? `Looked it over. Dropped ${dropped}, kept the rest.` : 'Looked it over. Kept everything.' });
      return { runId: next.id, status: next.data.status, dropped };
    },
  }),
];

/**
 * Marks a brand ready when its setup run is done. The brand is written only at the start and the end of setup:
 * a change an agent asked for after reading the web is held against the brand as it was when asked, so touching the
 * brand in between would make the person's OK fail. Where setup stands in between is read from the run.
 */
export function attachSetup(deps: { store: Store; runner: Runner }): () => void {
  const { store, runner } = deps;
  return runner.onSettled((run) => {
    if (run.data.workflowKey !== 'set-up-brand' || !run.workspaceId) return;
    const brand = store.find('workspace', run.workspaceId);
    if (!brand) return;
    if (run.data.status === 'done' && brand.data.setupStep !== 'ready') store.write(SYSTEM, 'Setup is done', (w) => w.update('workspace', brand.id, { setupStep: 'ready' }));
  });
}
