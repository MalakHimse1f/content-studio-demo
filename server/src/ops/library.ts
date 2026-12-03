// The Library: sheets that keep people, products and places the same from one image to the next.
import { z } from 'zod';

import { id, libraryItem, type Data, type Doc } from '@studio/shared/domain';
import { missingViews, pictureFor, SHEETS, sheetOf } from '@studio/shared/sheets';
import { now, StoreError } from '../store/store.ts';
import { defineOp, patchOf, workspaceOf, type Op, type OpContext } from './registry.ts';
import { suggest } from './suggest.ts';

const fields = patchOf(libraryItem.omit({ media: true, check: true, threadId: true, threadAt: true }));
const WORDS = ['name', 'description', 'promptText', 'specs', 'labelText'] as const;

const readWeb = (ctx: OpContext) => ctx.actor.type !== 'user' && !ctx.approved && ctx.agents.hasReadWeb(ctx);
const from = (ctx: OpContext) => (ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {});

const view = (ctx: OpContext, doc: Doc<'libraryItem'>) => ({
  id: doc.id, rev: doc.rev, ...doc.data,
  media: doc.data.media.map((m) => ({ ...m, path: ctx.media.find(m.media) ? ctx.media.file(m.media) : null })),
  missingViews: missingViews(doc.data),
  ...(doc.data.check ? { warning: 'Written after reading the web and not yet checked by the person. Don’t treat its details as fact.' } : {}),
});

export const libraryOps: Op[] = [
  defineOp({
    name: 'library_list', title: 'Look in the Library', readOnly: true,
    description: 'The sheets in this workspace: characters, products, places, the brand kit and references, with the views each still lacks. Check it before making any picture or video: whatever has a sheet must be made from it.',
    input: z.object({ workspaceId: id.optional() }),
    run: (ctx, input) => ctx.store.list('libraryItem', workspaceOf(ctx, input.workspaceId)).map((d) => ({
      id: d.id, kind: d.data.kind, name: d.data.name, pictures: d.data.media.length, missingViews: missingViews(d.data), promptText: d.data.promptText, checked: !d.data.check,
    })),
  }),
  defineOp({
    name: 'library_get', title: 'Open a sheet', readOnly: true,
    description: 'One sheet in full, with each picture’s file path so you can use it as a reference, and media_view to look at it.',
    input: z.object({ id }),
    run: (ctx, input) => view(ctx, ctx.store.get('libraryItem', input.id)),
  }),
  defineOp({
    name: 'library_save', title: 'Add or change a sheet',
    description: `Create a sheet (pass kind and name) or change one (pass id; only what you pass changes). Kinds: ${SHEETS.map((s) => `${s.kind} (views: ${s.views.join(', ') || 'any'})`).join('; ')}. \`promptText\` is the 30–60 words every prompt repeats for this thing, naming only what is visible and fixed. \`specs\` are facts like dimensions or colours with their hex codes; \`labelText\` is a label exactly as printed. Never invent a fact: leave it out and ask. Set isAi true for a person who was made with AI. Add pictures with library_picture.`,
    input: z.object({ workspaceId: id.optional(), id: id.optional(), item: fields }),
    run: (ctx, input) => {
      const current = input.id ? ctx.store.get('libraryItem', input.id) : null;
      const given = input.item as Partial<Data<'libraryItem'>>;
      if (!current && (!given.kind || !given.name?.trim())) throw new StoreError('invalid', 'A new sheet needs a kind and a name.');
      const parsed = libraryItem.safeParse({ ...current?.data, ...given, ...from(ctx) });
      if (!parsed.success) throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `item.${i.path.join('.')}: ${i.message}`).join('; '));
      const next = parsed.data;
      // What an agent wrote down after reading strangers' pages is marked until the person has looked.
      const wrote = WORDS.some((k) => given[k] !== undefined && JSON.stringify(next[k]) !== JSON.stringify(current?.data[k] ?? (k === 'specs' ? [] : '')));
      if (readWeb(ctx) && wrote) next.check = true;
      const workspaceId = current?.workspaceId ?? workspaceOf(ctx, input.workspaceId);
      return ctx.store.write(ctx.actor, current ? `Changed the ${next.name} sheet` : `Added a ${sheetOf(next.kind).one} sheet`, (w) =>
        view(ctx, current ? w.update('libraryItem', current.id, next) : w.create('libraryItem', next, { workspaceId })));
    },
  }),
  defineOp({
    name: 'library_picture', title: 'Put a picture on a sheet',
    description: 'Puts a picture (a media id from media_import or an attachment) on a sheet as one of its views, replacing what was there under that name. Leave `view` out for an extra reference. Look at it against the other views first (media_view); don’t add one that looks like a different person or object. `remove` takes a picture off.',
    input: z.object({ id, media: id, view: z.string().max(80).optional(), remove: z.boolean().optional() }),
    run: (ctx, input) => {
      const current = ctx.store.get('libraryItem', input.id);
      if (input.remove && readWeb(ctx)) return suggest(ctx, { name: 'library_picture', title: 'Take a picture off a sheet' }, input);
      if (!input.remove && !ctx.media.get(input.media).mime.startsWith('image/')) throw new StoreError('invalid', 'Sheets hold pictures. Take a still from a video first.');
      const name = input.view?.trim() ?? '';
      const slot = sheetOf(current.data.kind).views.find((v) => v.toLowerCase() === name.toLowerCase()) ?? name;
      const others = current.data.media.filter((m) => m.media !== input.media && !(slot && !input.remove && m.view.toLowerCase() === slot.toLowerCase()));
      const media = input.remove ? others : [...others, { media: input.media, view: slot }];
      if (media.length > 40) throw new StoreError('invalid', 'A sheet holds at most 40 pictures. Take some off first.');
      return ctx.store.write(ctx.actor, input.remove ? `Took a picture off ${current.data.name}` : `Added a picture to ${current.data.name}`, (w) =>
        view(ctx, w.update('libraryItem', current.id, { media, ...from(ctx), ...(readWeb(ctx) && !input.remove && !pictureFor(current.data, slot) ? { check: true } : {}) })));
    },
  }),
  defineOp({
    name: 'library_checked', title: 'Confirm a sheet is right', personOnly: true,
    description: 'The person has looked over a sheet filled in after reading the web.',
    input: z.object({ id, rev: z.number().int() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Checked a sheet', (w) => {
      if (w.get('libraryItem', input.id).rev !== input.rev) throw new StoreError('conflict', 'This sheet changed while you were reading it. Read it again.');
      w.update('libraryItem', input.id, { check: false });
      return { checked: input.id };
    }),
  }),
  defineOp({
    name: 'library_remove', title: 'Remove a sheet', guarded: true, description: 'Removes a sheet from the Library.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed a sheet', (w) => (w.get('libraryItem', input.id), w.remove(input.id), { removed: input.id })),
  }),
];
