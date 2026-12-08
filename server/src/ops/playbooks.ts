// How things get made: a library of styles, several of a type. The studio ships one style of each type;
// people craft more with their agent, for every brand or for one. Changed by asking, every version kept.
// What a style can never do is enforced elsewhere in code: spending approval and the person's OK.
import { z } from 'zod';

import { id, type Data, type Doc } from '@studio/shared/domain';
import { isShipped, playbooksFor, stylesByType, typeName, versionOf, type Playbook, lockedWhy } from '@studio/shared/playbooks';
import { newId, now, StoreError } from '../store/store.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';
import { suggest } from './suggest.ts';

const key = z.string().regex(/^[a-z0-9-]{2,60}$/);
const scope = z.enum(['everyone', 'workspace']);

const inForce = (ctx: OpContext, workspaceId: string | null) => playbooksFor(ctx.store.list('playbook', workspaceId), workspaceId);
const stored = (ctx: OpContext, name: string, where: Data<'playbook'>['scope'], workspaceId: string | null): Doc<'playbook'> | null =>
  ctx.store.list('playbook', workspaceId).find((d) => d.data.key === name && d.data.scope === where && (where === 'everyone' || d.workspaceId === workspaceId)) ?? null;

const listed = (p: Playbook) => ({
  key: p.key, title: p.title, covers: p.purpose, shipped: p.shipped, forBrands: p.brandOnly ? 'this brand only' : 'every brand',
  version: p.from === 'studio' ? 'as shipped' : `changed for ${p.from === 'everyone' ? 'every brand' : 'this brand'}`, lastChange: p.doc?.data.changeNote ?? '',
});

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
    name: 'playbooks_list', title: 'List the styles', readOnly: true,
    description: 'How things get made here: a library of styles, grouped by type (a demo to camera, photographs that look real, captions...). The studio ships one style of each type; the person may have crafted more. Pass `type` for the styles of one type. Before making something, read the style you use with playbook_get. When a type has several styles, use the one that clearly fits the piece and say which; when more than one fits, ask the person with playbook_ask.',
    input: z.object({ workspaceId: id.optional(), type: key.optional() }),
    run: (ctx, input) => stylesByType(inForce(ctx, input.workspaceId ?? ctx.workspaceId))
      .filter((t) => !input.type || t.type === input.type)
      .map((t) => ({ type: t.type, name: t.name, styles: t.styles.map(listed) })),
  }),
  defineOp({
    name: 'playbook_get', title: 'Read a style', readOnly: true,
    description: 'One style as it stands here, by its key. Before changing one for every brand, read it with scope "everyone": a brand may have its own version.',
    input: z.object({ workspaceId: id.optional(), key, scope: scope.optional() }),
    run: (ctx, input) => {
      const found = inForce(ctx, input.scope === 'everyone' ? null : input.workspaceId ?? ctx.workspaceId).find((p) => p.key === input.key);
      if (!found) throw new StoreError('not_found', `There is no style called ${input.key}. See playbooks_list.`);
      return { key: found.key, type: found.type, typeName: typeName(found.type, inForce(ctx, input.workspaceId ?? ctx.workspaceId)), title: found.title, covers: found.purpose, from: found.from, shipped: found.shipped, brandOnly: found.brandOnly, id: found.doc?.id ?? null, version: versionOf(found), body: found.body };
    },
  }),
  defineOp({
    name: 'playbook_save', title: 'Save a style',
    description: 'Craft a new style, or change one. To change how something gets made ("make our videos get this light"): read it with playbook_get, then pass `edits` (exact text to find, and its replacement; an empty find adds to the end) or a whole new `body`, and the `version` you read. A change is for this brand only; pass `scope` "everyone" only when the person says it is for every brand. To craft a new style from what the person describes, shows or links: pass a new `key`, the `type` it is a style of (from playbooks_list; a new type is fine), a `title` that says how it differs, a `purpose` and a `body`. A new style is for every brand; pass `scope` "workspace" when the person says it is for this brand only. Keep what still holds; write so another agent could follow it without the picture or post that prompted it. `changeNote` says what changed and why, in the person’s terms.',
    input: z.object({
      workspaceId: id.optional(), key, scope: scope.optional(), body: z.string().min(40).max(60000).optional(),
      type: key.optional().describe('For a new style: the type it is a style of, such as camera-demo.'),
      edits: z.array(z.object({ find: z.string().max(8000), replace: z.string().max(8000) })).min(1).max(20).optional(),
      title: z.string().min(3).max(160).optional(), purpose: z.string().max(400).optional(),
      changeNote: z.string().min(3).max(600), version: z.string().max(80).optional().describe('The version from playbook_get that you changed, so a newer one is never overwritten.'),
    }),
    run: (ctx, input) => {
      const workspaceId = input.workspaceId ?? ctx.workspaceId;
      if (lockedWhy(input.key)) throw new StoreError('invalid', lockedWhy(input.key));
      const base = inForce(ctx, workspaceId).find((p) => p.key === input.key);
      // A new style is shared by every brand unless the person says it is this one's alone.
      const where = input.scope ?? (base ? 'workspace' : 'everyone');
      if (where === 'workspace' && !workspaceId) throw new StoreError('invalid', 'Say which brand this is for (workspaceId), or pass scope "everyone" if the person means all of them.');
      if (where === 'workspace') workspaceOf(ctx, workspaceId);
      // A change for everyone starts from what everyone follows, not from one brand's version.
      const standing = where === 'workspace' ? base : inForce(ctx, null).find((p) => p.key === input.key);
      const doc = stored(ctx, input.key, where, workspaceId);
      if (input.version !== undefined && input.version !== versionOf(standing)) throw new StoreError('conflict', 'This style changed in the meantime. Read it again.');
      if (!standing && !(input.title && input.purpose && input.body)) throw new StoreError('invalid', 'A new style needs a title, a purpose and a body.');
      if (input.type && isShipped(input.key) && input.type !== input.key) throw new StoreError('invalid', `${input.key} is the studio's own style of its type. Craft a new style with a new key instead.`);
      if (input.type && standing && input.type !== standing.type) throw new StoreError('invalid', `${input.key} is a style of ${standing.type}. Craft a new style with a new key for another type.`);
      if ((input.body === undefined) === (input.edits === undefined)) throw new StoreError('invalid', 'Pass either edits or a whole body.');
      const body = input.body ?? edited(standing!.body, input.edits!);
      if (body.length > 30000) throw new StoreError('invalid', 'The style would be too long. Tighten it.');
      if (ctx.actor.type !== 'user' && standing && body.length < standing.body.length * 0.6) throw new StoreError('invalid', 'That would drop much of the style. Use edits, and keep what still holds.');
      if (standing && body === standing.body && !doc?.data.off) throw new StoreError('invalid', 'Nothing would change.');
      const type = isShipped(input.key) ? '' : input.type ?? base?.type ?? standing?.type ?? doc?.data.type ?? '';
      if (readWeb(ctx)) {
        return suggest(ctx, { name: 'playbook_save', title: 'Save a style' }, { key: input.key, scope: where, version: versionOf(standing), body, changeNote: input.changeNote, title: input.title ?? standing?.title, purpose: input.purpose ?? standing?.purpose, workspaceId: workspaceId ?? undefined, ...(type ? { type } : {}), ...(doc ? { id: doc.id } : {}) });
      }
      const next = {
        key: input.key, type: type === input.key ? '' : type, scope: where, title: input.title ?? standing!.title, purpose: input.purpose ?? standing!.purpose, body, changeNote: input.changeNote,
        before: standing?.body ?? '', off: false, threadId: ctx.threadId, threadAt: ctx.threadId ? now() : '',
      };
      return ctx.store.write(ctx.actor, `${standing ? 'Changed' : 'Crafted'} the style “${next.title}”`, (w) => {
        const saved = doc ? w.update('playbook', doc.id, next) : w.create('playbook', next, { workspaceId: where === 'everyone' ? null : workspaceId });
        return { id: saved.id, rev: saved.rev, key: next.key, type: type || next.key, scope: where, changeNote: next.changeNote };
      });
    },
  }),
  defineOp({
    name: 'playbook_reset', title: 'Go back to an earlier style', guarded: true,
    description: 'Drops this brand’s (or every brand’s) changes to a style, so what lies underneath applies again: the studio’s own for a shipped style. Its versions are kept. To return to one earlier version instead, save its text with playbook_save. A style crafted here has nothing underneath: remove it with playbook_remove.',
    input: z.object({ id, rev: z.number().int().optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Dropped changes to a style', (w) => {
      const doc = w.get('playbook', input.id);
      if (input.rev !== undefined && input.rev !== doc.rev) throw new StoreError('conflict', 'This style changed in the meantime. Look again.');
      const under = isShipped(doc.data.key) || (doc.data.scope === 'workspace' && ctx.store.list('playbook', null).some((d) => d.data.key === doc.data.key && d.data.scope === 'everyone' && !d.data.off));
      if (!under) throw new StoreError('invalid', `“${doc.data.title}” was crafted here, so there is nothing to go back to. Remove it with playbook_remove.`);
      w.update('playbook', doc.id, { off: true, changeNote: 'Dropped the changes', before: doc.data.body, threadId: ctx.threadId, threadAt: ctx.threadId ? now() : '' });
      return { reset: doc.data.key, shipped: isShipped(doc.data.key) };
    }),
  }),
  defineOp({
    name: 'playbook_copy', title: 'Copy a playbook to another brand', personOnly: true,
    description: 'Gives another brand its own copy of a playbook as it stands here. The two are changed apart from then on, each with its own history.',
    input: z.object({ workspaceId: id.optional(), key, toWorkspaceId: id }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      if (lockedWhy(input.key)) throw new StoreError('invalid', lockedWhy(input.key));
      if (input.toWorkspaceId === workspaceId) throw new StoreError('invalid', 'Pick another brand to copy it to.');
      const to = ctx.store.get('workspace', input.toWorkspaceId);
      const book = inForce(ctx, workspaceId).find((b) => b.key === input.key);
      if (!book) throw new StoreError('not_found', `There is no playbook called ${input.key} here. See playbooks_list.`);
      const theirs = stored(ctx, input.key, 'workspace', to.id);
      const standing = inForce(ctx, to.id).find((b) => b.key === input.key);
      const next = {
        key: book.key, type: book.type === book.key ? '' : book.type, scope: 'workspace' as const, title: book.title, purpose: book.purpose, body: book.body,
        changeNote: `Copied from ${ctx.store.get('workspace', workspaceId).data.name}`, before: standing?.body ?? '', off: false, threadId: null, threadAt: '',
      };
      return ctx.store.write(ctx.actor, `Copied the playbook “${book.title}” to ${to.data.name}`, (w) => {
        const saved = theirs ? w.update('playbook', theirs.id, next) : w.create('playbook', next, { workspaceId: to.id });
        return { id: saved.id, rev: saved.rev, key: book.key, to: to.data.name };
      });
    },
  }),
  defineOp({
    name: 'playbook_remove', title: 'Remove a style', guarded: true,
    description: 'Removes a crafted style, wherever this brand has it: a style shared by every brand goes for all of them. Its versions are kept and it can be brought back. The studio’s own styles are never removed; reset them with playbook_reset.',
    input: z.object({ workspaceId: id.optional(), key }),
    run: (ctx, input) => {
      if (isShipped(input.key)) throw new StoreError('invalid', 'The studio ships this style, so it stays. Reset it with playbook_reset to drop the changes.');
      const workspaceId = input.workspaceId ?? ctx.workspaceId;
      const docs = ctx.store.list('playbook', workspaceId).filter((d) => d.data.key === input.key && !d.data.off && (d.data.scope === 'everyone' || d.workspaceId === workspaceId));
      if (!docs.length) throw new StoreError('not_found', `There is no style called ${input.key} here. See playbooks_list.`);
      return ctx.store.write(ctx.actor, `Removed the style “${docs[0]!.data.title}”`, (w) => {
        for (const d of docs) w.update('playbook', d.id, { off: true, changeNote: 'Removed', before: d.data.body, threadId: ctx.threadId, threadAt: ctx.threadId ? now() : '' });
        return { removed: input.key };
      });
    },
  }),
  defineOp({
    name: 'playbook_ask', title: 'Ask which style to use', agentOnly: true, readOnly: true,
    description: 'When more than one style of a type fits what you are about to make, ask the person which to use. They see each style with your one-line reason and pick one. End your turn after asking; their pick comes back as your next message. Only for styles that genuinely both fit: when one clearly fits, use it and say which.',
    input: z.object({
      workspaceId: id.optional(), type: key, question: z.string().min(3).max(300).optional(),
      options: z.array(z.object({ key, why: z.string().max(300).describe('Why it fits this piece, in a few words.') })).min(2).max(6),
    }),
    run: (ctx, input) => {
      if (!ctx.threadId || !ctx.agents.current(ctx.threadId)) throw new StoreError('invalid', 'You are not working inside the app, so there is nowhere to show the question. Ask the person in your reply which style to use.');
      const books = inForce(ctx, input.workspaceId ?? ctx.workspaceId);
      const options = input.options.map((o) => {
        const found = books.find((b) => b.key === o.key);
        if (!found || found.type !== input.type) throw new StoreError('invalid', `${o.key} is not a style of ${input.type} here. See playbooks_list type ${input.type}.`);
        return { key: found.key, title: found.title, why: o.why };
      });
      if (new Set(options.map((o) => o.key)).size !== options.length) throw new StoreError('invalid', 'Name each style once.');
      const askId = newId('ask');
      ctx.agents.attach(ctx.threadId, `choice:${askId}`, { type: 'choice', askId, title: input.question ?? `Which style of ${typeName(input.type, books).toLowerCase()} should I use?`, options, picked: '' });
      return { asked: true, next: 'End your turn now with one short line saying you asked which style to use. Their pick arrives as your next message.' };
    },
  }),
  defineOp({
    name: 'playbook_pick', title: 'Choose a style', personOnly: true,
    description: 'The person’s answer to an agent asking which style to use.',
    input: z.object({ messageId: id, askId: z.string().max(120), key }),
    run: (ctx, input) => {
      const message = ctx.store.get('message', input.messageId);
      const at = message.data.parts.findIndex((p) => p.type === 'choice' && p.askId === input.askId);
      const part = message.data.parts[at];
      if (part?.type !== 'choice') throw new StoreError('not_found', 'That question is no longer open.');
      if (part.picked) throw new StoreError('conflict', 'That question has already been answered.');
      const option = part.options.find((o) => o.key === input.key);
      if (!option) throw new StoreError('invalid', 'That style was not one of the choices.');
      const answered = { ...part, picked: option.key };
      if (!ctx.agents.amend(message.data.threadId, message.id, `choice:${part.askId}`, answered)) {
        ctx.store.write(ctx.actor, 'Chose a style', (w) => w.update('message', message.id, { parts: message.data.parts.map((p, i) => (i === at ? answered : p)) }));
      }
      const thread = ctx.store.get('thread', message.data.threadId);
      ctx.agents.send({
        threadId: thread.id, workspaceId: thread.workspaceId, place: thread.data.place, decision: true, attachments: [],
        text: `Use the style “${option.title}” (playbook_get ${option.key}) and carry on.`, label: `You chose “${option.title}”.`,
      });
      return { picked: option.key };
    },
  }),
];
