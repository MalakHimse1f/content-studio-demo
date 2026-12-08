// Formats: what several real examples share, written down so it can be made again.
import { z } from 'zod';

import { id, recipe } from '@studio/shared/domain';
import { formatGap, timesUsual } from '@studio/shared/research';
import { now, StoreError } from '../store/store.ts';
import { citable, PROOF } from './evidence.ts';
import { humanized } from './humanized.ts';
import { originFor } from './origin.ts';
import { defineOp, patchOf, workspaceOf, type Op } from './registry.ts';

const fields = patchOf(recipe.omit({ threadId: true, threadAt: true, origin: true }));

export const formatOps: Op[] = [
  defineOp({
    name: 'recipe_save', title: 'Save a format',
    description: 'Write down a repeatable format so it can be made again, or revise one (pass id). It rests on at least three posts that worked, broken down with capture_analyze, from at least two accounts (`captureIds`), and at least one ordinary post read to compare against (`contrastIds`). `skeleton` is the order it runs in, with timing (`when` like "0–3 s" or "Slide 1"). `fixed` is what every example does; `variable` what changes. `rules` says how it is shot, captioned and sounds, only from what you could see or read. `contrast` says what the ordinary posts in `contrastIds` do differently (account_scan shows which are usual).',
    input: z.object({ workspaceId: id.optional().describe('Defaults to the workspace the person is in.'), id: id.optional(), format: fields }),
    run: (ctx, input) => {
      const current = input.id ? ctx.store.get('recipe', input.id) : null;
      const workspaceId = current?.workspaceId ?? workspaceOf(ctx, input.workspaceId);
      // A format is a pair with its workflow now, and only a study saves one. Formats learned before stay, and can still be revised.
      if (!current) throw new StoreError('invalid', 'A format is no longer written down here: a format is saved by a study, with its workflow. When you find a shape that keeps working and is none of the formats in formats_list, note it as a format to study (study_save) with the posts that show it. The person studies it when they want to make it.');
      const parsed = recipe.safeParse({ ...current?.data, ...input.format, ...(ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {}) });
      if (!parsed.success) throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `format.${i.path.join('.')}: ${i.message}`).join('; '));
      const next = parsed.data;
      next.captureIds = [...new Set(next.captureIds)];
      next.contrastIds = [...new Set(next.contrastIds)];
      if (next.contrastIds.some((c) => next.captureIds.includes(c))) throw new StoreError('invalid', 'A post is either an example in `captureIds` or an ordinary one in `contrastIds`, not both.');
      const known = new Set([...(current?.data.captureIds ?? []), ...(current?.data.contrastIds ?? [])]);
      for (const c of [...next.captureIds, ...next.contrastIds]) if (!known.has(c)) citable(ctx, workspaceId, c);
      if (!current || input.format.captureIds || input.format.contrastIds) {
        const times = (c: string) => { const found = ctx.store.find('capture', c); return found ? timesUsual(found.data) : null; };
        const weak = next.captureIds.find((c) => (times(c) ?? Infinity) < 1);
        if (weak) throw new StoreError('invalid', `${weak} did worse than usual for its account, so it isn't an example. List it in contrastIds.`);
        const hit = next.contrastIds.find((c) => (times(c) ?? 0) >= PROOF);
        if (hit) throw new StoreError('invalid', `${hit} did far better than usual, so it isn't an ordinary post to compare against.`);
        const gap = formatGap(next, (c) => ctx.store.find('capture', c)?.data);
        if (gap) throw new StoreError('invalid', `Not a format yet: it ${gap}.`);
      }
      if (next.name.trim().length < 3 || next.contrast.trim().length < 20) throw new StoreError('invalid', 'A format needs a name, and `contrast` saying concretely what ordinary posts do differently.');
      const told = (f?: typeof next) => [f?.name, f?.summary, f?.skeleton.map((s) => s.what), f?.fixed, f?.variable, f?.rules, f?.whyItWorks, f?.contrast, f?.avoid, f?.needs];
      humanized(ctx, workspaceId, told(next), told(current?.data));
      return ctx.store.write(ctx.actor, current ? 'Revised a format' : `Learned the format “${next.name}”`, (w) => {
        const doc = current ? w.update('recipe', current.id, next) : w.create('recipe', { ...next, origin: originFor(ctx) }, { workspaceId });
        return { id: doc.id, ...doc.data };
      });
    },
  }),
  defineOp({
    name: 'recipe_remove', title: 'Remove a format', guarded: true, description: 'Removes a format from the research library.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed a format', (w) => (w.get('recipe', input.id), w.remove(input.id), { removed: input.id })),
  }),
];
