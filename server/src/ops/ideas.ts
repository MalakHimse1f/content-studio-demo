// Ideas: proposed from real sources, never twice, and decided by the person with their reasons kept.
import { z } from 'zod';

import { concept, id, type Doc } from '@studio/shared/domain';
import { tooClose } from '@studio/shared/similar';
import { now, StoreError, type Writer } from '../store/store.ts';
import { defineOp, patchOf, workspaceOf, type Op, type OpContext } from './registry.ts';

const maybeWorkspace = { workspaceId: id.optional().describe('Defaults to the workspace the person is in.') };

const fields = patchOf(concept.omit({ status: true, rejectReason: true, decidedAt: true, runId: true, score: true, scoreNotes: true }));

/** Everything already pitched or being made in a workspace. */
const catalog = (ctx: OpContext, workspaceId: string) => [
  ...ctx.store.list('concept', workspaceId).filter((c) => c.workspaceId === workspaceId).map((c) => ({ id: c.id, title: c.data.title, hook: c.data.hook, angle: c.data.angle, status: c.data.status, reason: c.data.rejectReason })),
  ...ctx.store.list('project', workspaceId).filter((p) => p.workspaceId === workspaceId && !p.data.conceptId).map((p) => ({ id: p.id, title: p.data.title, hook: '', angle: '', status: p.data.stage as string, reason: '' })),
];

function checkSources(ctx: OpContext, workspaceId: string, idea: Doc<'concept'>['data']) {
  for (const used of idea.inspiredBy) {
    const source = ctx.store.get('capture', used.captureId);
    if (source.workspaceId !== workspaceId) throw new StoreError('invalid', `${used.captureId} belongs to another workspace.`);
    if (source.data.status === 'blocked' || source.data.status === 'reading') throw new StoreError('invalid', `Nothing has been read from ${used.captureId}, so it can't be what this borrows from.`);
  }
  if (idea.strength === 'strong' && new Set(idea.inspiredBy.map((i) => i.captureId)).size < 2) {
    throw new StoreError('invalid', 'Call an idea strong only when at least two real sources you read show the same thing working. Otherwise use "promising" or "thin".');
  }
}

const projectFor = (w: Writer, workspaceId: string, conceptId: string) => w.list('project', workspaceId).find((p) => p.data.conceptId === conceptId);

export const ideaOps: Op[] = [
  defineOp({
    name: 'concepts_list', title: 'Read every idea', readOnly: true,
    description: 'Everything already pitched or made in this workspace, including ideas the user turned down and why. Read it before proposing anything: never pitch these again, and learn from the reasons.',
    input: z.object(maybeWorkspace),
    run: (ctx, input) => catalog(ctx, workspaceOf(ctx, input.workspaceId)),
  }),
  defineOp({
    name: 'concept_save', title: 'Save an idea',
    description: 'Put an idea on the backlog, or revise one (pass id; only what you pass changes). It needs a specific title, the angle, the hook in the words or picture that open it, and a sketch of how it unfolds. `inspiredBy` cites sources you read with capture_url and what exactly you borrow from each. Say in `originality` what makes it theirs. `whyNow` and `risks` are short and honest. If it resembles something already pitched, say in `distinctFrom` how it differs, or pitch something else.',
    input: z.object({ ...maybeWorkspace, id: id.optional(), idea: fields }),
    run: (ctx, input) => {
      if (input.id) {
        const current = ctx.store.get('concept', input.id);
        const next = concept.parse({ ...current.data, ...input.idea });
        checkSources(ctx, current.workspaceId!, next);
        return ctx.store.write(ctx.actor, 'Revised an idea', (w) => {
          const doc = w.update('concept', current.id, next);
          const project = projectFor(w, current.workspaceId!, current.id);
          if (project) w.update('project', project.id, { title: next.title, platform: next.platform, format: next.format });
          return { id: doc.id, ...doc.data };
        });
      }
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const parsed = concept.safeParse(input.idea);
      if (!parsed.success) throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `idea.${i.path.join('.')}: ${i.message}`).join('; '));
      const idea = parsed.data;
      if (idea.title.trim().length < 3 || idea.hook.trim().length < 3) throw new StoreError('invalid', 'An idea needs a title and a hook.');
      checkSources(ctx, workspaceId, idea);
      const close = catalog(ctx, workspaceId).filter((other) => tooClose(idea, other));
      if (close.length && !idea.distinctFrom.trim()) {
        const list = close.slice(0, 4).map((c) => `“${c.title}” (${c.status === 'rejected' ? `turned down${c.reason ? `: ${c.reason}` : ''}` : c.status})`).join('; ');
        throw new StoreError('conflict', `This is too close to what has already been pitched: ${list}. Pitch something else, or say in distinctFrom what makes this a different piece.`);
      }
      return ctx.store.write(ctx.actor, `Pitched “${idea.title}”`, (w) => {
        const doc = w.create('concept', idea, { workspaceId });
        return { id: doc.id, ...doc.data };
      });
    },
  }),
  defineOp({
    name: 'concept_decide', title: 'Keep or turn down an idea',
    description: 'Records the user’s decision on an idea. Only use it when they told you their decision. When turning one down, keep their reason in their own words: every agent learns from it.',
    input: z.object({ id, decision: z.enum(['keep', 'reject', 'reopen']), reason: z.string().max(600).optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, input.decision === 'keep' ? 'Kept an idea' : input.decision === 'reject' ? 'Turned down an idea' : 'Reopened an idea', (w) => {
      const current = w.get('concept', input.id);
      const workspaceId = current.workspaceId!;
      const status = input.decision === 'keep' ? 'accepted' : input.decision === 'reject' ? 'rejected' : 'new';
      const doc = w.update('concept', current.id, { status, rejectReason: status === 'rejected' ? (input.reason?.trim() ?? current.data.rejectReason) : '', decidedAt: status === 'new' ? null : now() });
      const project = projectFor(w, workspaceId, current.id);
      if (status === 'accepted' && !project) {
        const { title, accountId, platform, format } = current.data;
        w.create('project', { conceptId: current.id, title, accountId, platform, format }, { workspaceId });
      }
      // A piece nobody has started on goes with the idea; one already being made stays.
      if (status !== 'accepted' && project?.data.stage === 'todo') w.remove(project.id);
      return { id: doc.id, ...doc.data };
    }),
  }),
  defineOp({
    name: 'concept_remove', title: 'Remove an idea', description: 'Deletes an idea saved by mistake. To turn one down, use concept_decide so the reason is kept.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed an idea', (w) => (w.get('concept', input.id), w.remove(input.id), { removed: input.id })),
  }),
];
