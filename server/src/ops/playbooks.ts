// Playbooks: how each kind of thing gets made. Changed by asking, with every version kept.
// What a playbook can never do is enforced elsewhere in code: spending approval and the person's OK.
import { z } from 'zod';

import { id, type Data, type Doc } from '@studio/shared/domain';
import { BUILTIN, playbooksFor, versionOf } from '@studio/shared/playbooks';
import { now, StoreError } from '../store/store.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';
import { suggest } from './suggest.ts';

const key = z.string().regex(/^[a-z0-9-]{2,60}$/);
const scope = z.enum(['everyone', 'workspace']);

const inForce = (ctx: OpContext, workspaceId: string | null) => playbooksFor(ctx.store.list('playbook', workspaceId), workspaceId);
const stored = (ctx: OpContext, name: string, where: Data<'playbook'>['scope'], workspaceId: string | null): Doc<'playbook'> | null =>
  ctx.store.list('playbook', workspaceId).find((d) => d.data.key === name && d.data.scope === where && (where === 'everyone' || d.workspaceId === workspaceId)) ?? null;

const readWeb = (ctx: OpContext) => ctx.actor.type !== 'user' && !ctx.approved && ctx.agents.hasReadWeb(ctx);

function edited(body: string, edits: Array<{ find: string; replace: string }>): string {
  let text = body;
  for (const edit of edits) {
    if (!edit.find) {
      text = `${text.trimEnd()}\n\n${edit.replace.trim()}`;
      continue;
    }
    const at = text.indexOf(edit.find);
    if (at < 0 || text.indexOf(edit.find, at + 1) >= 0) throw new StoreError('invalid', `“${edit.find.slice(0, 60)}” must appear exactly once. Read the playbook again with playbook_get.`);
    text = text.slice(0, at) + edit.replace + text.slice(at + edit.find.length);
  }
  return text;
}

export const playbookOps: Op[] = [
  defineOp({
    name: 'playbooks_list', title: 'List the playbooks', readOnly: true,
    description: 'How each kind of thing gets made here. Read the ones that cover what you are about to make.',
    input: z.object({ workspaceId: id.optional() }),
    run: (ctx, input) => inForce(ctx, input.workspaceId ?? ctx.workspaceId).map((p) => ({ key: p.key, title: p.title, covers: p.purpose, version: p.from === 'studio' ? 'as shipped' : `changed for ${p.from}`, lastChange: p.doc?.data.changeNote ?? '' })),
  }),
  defineOp({
    name: 'playbook_get', title: 'Read a playbook', readOnly: true,
    description: 'One playbook as it stands here. Before changing one for every client, read it with scope "everyone": a client may have its own version.',
    input: z.object({ workspaceId: id.optional(), key, scope: scope.optional() }),
    run: (ctx, input) => {
      const found = inForce(ctx, input.scope === 'everyone' ? null : input.workspaceId ?? ctx.workspaceId).find((p) => p.key === input.key);
      if (!found) throw new StoreError('not_found', `There is no playbook called ${input.key}. See playbooks_list.`);
      return { key: found.key, title: found.title, covers: found.purpose, from: found.from, id: found.doc?.id ?? null, version: versionOf(found), body: found.body };
    },
  }),
  defineOp({
    name: 'playbook_save', title: 'Change a playbook',
    description: 'Change how something gets made, when the person asks for that ("make our videos get this light"). Read it with playbook_get, then pass `edits` (exact text to find, and its replacement; an empty find adds to the end) or a whole new `body`. Keep what still holds; write the rule so another agent could follow it without the picture or post that prompted it. `changeNote` says what changed and why, in the person’s terms. The change is for this client only; pass `scope` "everyone" only when the person says it is for all of them. Pass the `version` you read. A new key makes a new playbook and needs title and purpose.',
    input: z.object({
      workspaceId: id.optional(), key, scope: scope.optional(), body: z.string().min(40).max(30000).optional(),
      edits: z.array(z.object({ find: z.string().max(8000), replace: z.string().max(8000) })).min(1).max(20).optional(),
      title: z.string().min(3).max(160).optional(), purpose: z.string().max(400).optional(),
      changeNote: z.string().min(3).max(600), version: z.string().max(80).optional().describe('The version from playbook_get that you changed, so a newer one is never overwritten.'),
    }),
    run: (ctx, input) => {
      const workspaceId = input.workspaceId ?? ctx.workspaceId;
      const base = inForce(ctx, workspaceId).find((p) => p.key === input.key);
      if (!input.scope && !workspaceId) throw new StoreError('invalid', 'Say which client this is for (workspaceId), or pass scope "everyone" if the person means all of them.');
      const where = input.scope ?? 'workspace';
      if (where === 'workspace') workspaceOf(ctx, workspaceId);
      // A change for everyone starts from what everyone follows, not from one client's version.
      const standing = where === 'workspace' ? base : inForce(ctx, null).find((p) => p.key === input.key);
      const doc = stored(ctx, input.key, where, workspaceId);
      if (input.version !== undefined && input.version !== versionOf(standing)) throw new StoreError('conflict', 'This playbook changed in the meantime. Read it again.');
      if (!standing && !(input.title && input.purpose && input.body)) throw new StoreError('invalid', 'A new playbook needs a title, a purpose and a body.');
      if ((input.body === undefined) === (input.edits === undefined)) throw new StoreError('invalid', 'Pass either edits or a whole body.');
      const body = input.body ?? edited(standing!.body, input.edits!);
      if (body.length > 30000) throw new StoreError('invalid', 'The playbook would be too long. Tighten it.');
      if (ctx.actor.type !== 'user' && standing && body.length < standing.body.length * 0.6) throw new StoreError('invalid', 'That would drop much of the playbook. Use edits, and keep what still holds.');
      if (standing && body === standing.body && !doc?.data.off) throw new StoreError('invalid', 'Nothing would change.');
      if (readWeb(ctx)) {
        return suggest(ctx, { name: 'playbook_save', title: 'Change a playbook' }, { key: input.key, scope: where, version: versionOf(standing), body, changeNote: input.changeNote, title: input.title ?? standing?.title, purpose: input.purpose ?? standing?.purpose, workspaceId: workspaceId ?? undefined, ...(doc ? { id: doc.id } : {}) });
      }
      const next = {
        key: input.key, scope: where, title: input.title ?? standing!.title, purpose: input.purpose ?? standing!.purpose, body, changeNote: input.changeNote,
        before: standing?.body ?? '', off: false, threadId: ctx.threadId, threadAt: ctx.threadId ? now() : '',
      };
      return ctx.store.write(ctx.actor, `Changed the playbook “${next.title}”`, (w) => {
        const saved = doc ? w.update('playbook', doc.id, next) : w.create('playbook', next, { workspaceId: where === 'everyone' ? null : workspaceId });
        return { id: saved.id, rev: saved.rev, key: next.key, scope: where, changeNote: next.changeNote };
      });
    },
  }),
  defineOp({
    name: 'playbook_reset', title: 'Go back to an earlier playbook', guarded: true,
    description: 'Drops this workspace’s (or everyone’s) changes to a playbook, so what lies underneath applies again. Its versions are kept. To return to one earlier version instead, save its text with playbook_save.',
    input: z.object({ id, rev: z.number().int().optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Dropped changes to a playbook', (w) => {
      const doc = w.get('playbook', input.id);
      if (input.rev !== undefined && input.rev !== doc.rev) throw new StoreError('conflict', 'This playbook changed in the meantime. Look again.');
      w.update('playbook', doc.id, { off: true, changeNote: 'Dropped the changes', before: doc.data.body, threadId: ctx.threadId, threadAt: ctx.threadId ? now() : '' });
      return { reset: doc.data.key, shipped: BUILTIN.some((b) => b.key === doc.data.key) };
    }),
  }),
];
