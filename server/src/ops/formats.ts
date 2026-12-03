// Formats: what several real examples share, written down so it can be made again.
import { z } from 'zod';

import { id, recipe } from '@studio/shared/domain';
import { now, StoreError } from '../store/store.ts';
import { citable, maker } from './evidence.ts';
import { defineOp, patchOf, workspaceOf, type Op } from './registry.ts';

const fields = patchOf(recipe.omit({ threadId: true, threadAt: true }));

export const formatOps: Op[] = [
  defineOp({
    name: 'recipe_save', title: 'Save a format',
    description: 'Write down a repeatable format so it can be made again, or revise one (pass id). It rests on at least three sources you broke down with capture_analyze, from at least two accounts: `captureIds`. `skeleton` is the order it runs in, with timing (`when` like "0–3 s" or "Slide 1"). `fixed` is what every example does; `variable` what changes. `rules` says how it is shot, captioned and sounds, only from what you could see or read. `contrast` says what the same accounts\u2019 ordinary posts do differently: read at least one ordinary post (account_scan shows which are usual) before claiming something is why it works.',
    input: z.object({ workspaceId: id.optional().describe('Defaults to the workspace the person is in.'), id: id.optional(), format: fields }),
    run: (ctx, input) => {
      const current = input.id ? ctx.store.get('recipe', input.id) : null;
      const workspaceId = current?.workspaceId ?? workspaceOf(ctx, input.workspaceId);
      const parsed = recipe.safeParse({ ...current?.data, ...input.format, ...(ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {}) });
      if (!parsed.success) throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `format.${i.path.join('.')}: ${i.message}`).join('; '));
      const next = parsed.data;
      next.captureIds = [...new Set(next.captureIds)];
      const known = new Set(current?.data.captureIds);
      const sources = next.captureIds.flatMap((c) => (known.has(c) ? (ctx.store.find('capture', c) ?? []) : citable(ctx, workspaceId, c)));
      if (input.format.captureIds) {
        const studied = sources.filter((s) => s.data.analysis);
        if (next.captureIds.length < 3 || studied.length < 3) throw new StoreError('invalid', 'A format needs at least three sources, each broken down with capture_analyze.');
        if (new Set(studied.map(maker)).size < 2) throw new StoreError('invalid', 'These all come from one account, so this may be their habit. Add an example from another account.');
      }
      if (next.name.trim().length < 3 || next.contrast.trim().length < 20) throw new StoreError('invalid', 'A format needs a name, and `contrast` saying concretely what ordinary posts do differently.');
      return ctx.store.write(ctx.actor, current ? 'Revised a format' : `Learned the format “${next.name}”`, (w) => {
        const doc = current ? w.update('recipe', current.id, next) : w.create('recipe', next, { workspaceId });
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
