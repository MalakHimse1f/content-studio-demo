// A research run: the person starts it, an agent reads what is working and pitches ideas from it.
// The run is a record of that one request, so the studio can show what it read and what came out.
import { z } from 'zod';

import { format, id, trend, type Data, type Doc } from '@studio/shared/domain';
import { playbooksFor, typeName } from '@studio/shared/playbooks';
import { asksFor, MOST_OF_A_TYPE, POST_TYPES, TEXT_STUDY, typeOf, typesAsk, typesFor, typesInWords, wantsText, type Ask } from '@studio/shared/posts';
import { now, StoreError, type Writer } from '../store/store.ts';
import { citable } from './evidence.ts';
import { humanized } from './humanized.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';

const provider = z.enum(['claude', 'codex', 'antigravity']);
const maybeWorkspace = { workspaceId: id.optional().describe('Defaults to the workspace the person is in.') };

const brief = (doc: Doc) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });

/** The research an agent is doing right now on this thread, if that is what it was asked for. */
export const runningRun = (ctx: OpContext, workspaceId: string) =>
  ctx.threadId ? ctx.store.list('run', workspaceId).find((r) => r.workspaceId === workspaceId && r.data.threadId === ctx.threadId && r.data.status === 'running') ?? null : null;

/** Closes the run that was asked with this message, however its turn ended. */
export function endRun(w: Writer, workspaceId: string | null, messageId: string, status: 'done' | 'failed' | 'stopped', summary = ''): void {
  if (!workspaceId) return;
  const run = w.list('run', workspaceId).find((r) => r.data.messageId === messageId && r.data.status === 'running');
  if (run) w.update('run', run.id, { status, finishedAt: now(), summary: summary.slice(0, 2000) });
}

const EACH = 'For each idea write several openings, drop any that another business could post just as well, keep the strongest as the hook and two or three others in altHooks. Save each with concept_save, citing what it borrows and carrying the trendId of the pattern it uses and the pillar it serves. Put anything only the person can answer in that idea’s questions.';
const STUDY = 'Read the best with capture_url, look at their frames and comments, and save a breakdown of each with capture_analyze. Where several share a shape, save it as a format with recipe_save. Whenever two or more posts show the same thing working, save the pattern with trend_save as soon as you see it, before you pitch.';

/** How a run ends: the card shows the first sentence and opens the rest in sections, so it is written for the person, short. */
export const REPORT = [
  'Finish with a short report for the person, in plain words and these sections, each under its own "## " heading, with short bullet points:',
  '## What happened: start with one sentence saying how many ideas of each type concept_save accepted (never count a refused one), and if any type came back short or empty, why. Name any link or image you could not read.',
  '## What I found and why it wasn’t enough: only when a type came back short or empty: the accounts and posts you read and why none was good enough to pitch from.',
  '## Sources: the accounts you read, and the ones you added to their list.',
  '## What would help next time: only when something came back short: what they could give or change.',
].join('\n');

export type Steer = { prompt: string; links: string[]; images: number };
/** Who the brand already watches, and who the person removed. */
export type Sources = { listed: Array<{ kind: 'competitor' | 'creator'; name: string }>; dropped: string[] };

/** Research finds its own sources: the list the person keeps is a start, never the limit. */
export function sourcesAsk(sources: Sources, onlyText: boolean): string {
  const named = (kind: 'competitor' | 'creator') => sources.listed.filter((p) => p.kind === kind).map((p) => p.name);
  const [competitors, creators] = [named('competitor'), named('creator')];
  const have = sources.listed.length
    ? `Their list has ${competitors.length ? `competitors ${competitors.join(', ')}` : 'no competitors'} and ${creators.length ? `creators ${creators.join(', ')}` : 'no creators'}: read their recent posts.`
    : 'They have saved no competitors or creators yet.';
  const who = onlyText ? 'the direct competitors and the people who post text in this niche (founders, experts and creators on LinkedIn or X)' : 'the direct competitors and the creators and influencers its audience follows';
  return [
    `${have} ${sources.listed.length >= 3 ? `Also look beyond the list for ${who}.` : `Find ${who} yourself, at least three in all.`} Read their recent posts, and save each account you learned from with peer_save (kind, name, platform, handle, and fit: why you picked it, in one line).`,
    sources.dropped.length ? `They removed ${sources.dropped.join(', ')}: never read, cite or add them again.` : '',
  ].filter(Boolean).join(' ');
}

const wantedOf = (asks: Ask[]) => asks.map((a) => `${a.count} ${typesInWords([a.type])}${a.note ? ` (they want: “${a.note}”)` : ''}`).join('; ');

/** What a research run asks of its agent. */
export function research(name: string, asks: Ask[], steer: Steer, sources: Sources = { listed: [], dropped: [] }): string {
  const types = asks.map((a) => a.type);
  const read = 'First read the strategy (strategy_get), the team notes, concepts_list (including why ideas were turned down, and never pitch what a reason ruled out), peer_list, captures_list and any formats already learned (read kind recipe).';
  const onlyText = types.length === 1 && types[0] === 'text_post';
  const steering = [
    steer.prompt ? `They said: “${steer.prompt}”. Let it steer what you look for.` : '',
    steer.links.length ? `They pointed at ${steer.links.join(', ')}. Read each with capture_url first; where an idea draws on one, cite it in inspiredBy.` : '',
    steer.images ? `They attached ${steer.images === 1 ? 'an image' : `${steer.images} images`} of what they like. Look at ${steer.images === 1 ? 'it' : 'them'}.` : '',
  ].filter(Boolean);
  const like = steering.length ? ` Make ideas like what they pointed to, in ${name}’s own way, never a copy of it.` : '';
  const where = onlyText ? 'Then find the text posts working right now for people like the ones who post here.' : 'Then find what is working right now in this niche, for each type asked for: scan at least three accounts, including a direct competitor, for posts far above their usual.';
  const find = sourcesAsk(sources, onlyText);
  return [
    `Find new ideas for ${name}: ${wantedOf(asks)}.`,
    typesAsk(types),
    `${read}${steering.length ? ` ${steering.join(' ')}${like}` : ''}`,
    find,
    `${where} ${onlyText ? '' : STUDY}${wantsText(types) ? ` ${TEXT_STUDY}` : ''}`.trim(),
    `Make the content and formats you see working your own: each idea is ${name}’s original version of real posts you read, in their format (a motion graphic, a UGC style, a talking head, a viral trend, whatever it is), and names that format in seenFormat. Where a playbook covers that kind of content (playbooks_list), follow it as well.`,
    'Every idea cites at least one real post you read in inspiredBy, and how that post did against its account’s usual (account_scan). Never save an idea of a type you found no real example for.',
    `${EACH} Every idea must serve a pillar, account and format the locked strategy allows, if one is locked.`,
    'When concept_save refuses an idea, it was not saved: read why, then pitch a different one (another post or angle) until you have the number asked for or no real example is left.',
    REPORT,
  ].filter(Boolean).join('\n');
}

/** How a run that makes one piece ends: what was made, and how far it looked and why. */
export const MADE_REPORT = [
  'Finish with a short report for the person, in plain words and these sections, each under its own "## " heading, with short bullet points:',
  '## What I made: start with one sentence naming the piece and the style it follows. If nothing was saved, say why.',
  '## How much I researched: whether their brief was detailed or short, and so what you read and what you left alone.',
  '## Sources: the accounts and posts you read, if any.',
  '## What only you can fill in: each [bracketed gap] left in the draft, if any.',
].join('\n');

export type Made = { key: string; title: string; type: string };

/**
 * What a run that makes one piece in a style asks of its agent. How much to research is the agent's call,
 * from how much the person said: a full brief is followed, a short ask is researched.
 */
export function making(name: string, style: Made, steer: Steer, sources: Sources = { listed: [], dropped: [] }): string {
  const said = steer.prompt
    ? `They said: “${steer.prompt}”.`
    : 'They gave no brief beyond the style.';
  const pointed = [
    steer.links.length ? `They pointed at ${steer.links.join(', ')}. Read each with capture_url first and cite in inspiredBy what you borrow.` : '',
    steer.images ? `They attached ${steer.images === 1 ? 'an image' : `${steer.images} images`}. Look at ${steer.images === 1 ? 'it' : 'them'}.` : '',
  ].filter(Boolean).join(' ');
  return [
    `Make one piece for ${name} in the style “${style.title}” (a style of ${style.type}). Read the style first with playbook_get ${style.key}, and follow it in everything you make. ${said}${pointed ? ` ${pointed}` : ''}`,
    'Always read strategy_get and the team notes first, so the piece is on strategy and in their voice.',
    'Then judge how much their words already decide, and research to fit:',
    '- A detailed brief (the subject, the points, an outline, a script or the shape): follow it as written, in its order and with their points, never swapped for your own. Research only what it leaves open, such as a fact to check, the account it goes on, or one real example of the format.',
    `- A short ask (little more than the style, a deadline or a topic in a few words): research before you choose what to make. First what ${name} should say now: concepts_list (what is waiting, what is being made, and what was turned down and why), schedule_get, and the strategy's pillars. Then what is working in this format right now: ${sourcesAsk(sources, false)} ${STUDY} Choose the one piece ${name} should post now from what you read.`,
    '- In between: research what their words leave open, and no more.',
    'If an idea already waiting on the backlog (not turned down) is the right piece, make that one: revise it with concept_save and its id, and it becomes the piece. Otherwise save a new one once with concept_save: the format the style makes (blog_post, text_post, carousel, image_post, short_video and so on), the platform and account it goes on, the pillar it serves, and in inspiredBy each real post you read and borrow from (cite nothing you did not read). It goes straight onto their backlog as a piece, and concept_save says what to do next: write its draft, following the style. Do that before you finish.',
    MADE_REPORT,
  ].join('\n');
}

/** The kinds asked for this time, or what the workspace asks for. */
export function typesAsked(ctx: OpContext, workspaceId: string) {
  return typesFor(ctx.store.get('workspace', workspaceId), ctx.store.list('account', workspaceId), ctx.store.list('strategy', workspaceId)).types;
}

type Format = Data<'concept'>['format'];
const ask = z.object({ type: z.enum(POST_TYPES as [Format, ...Format[]]), note: z.string().max(300).default(''), count: z.number().int().min(1).max(MOST_OF_A_TYPE).default(1) });

export const runOps: Op[] = [
  defineOp({
    name: 'research_start', title: 'Generate ideas',
    description: 'Has an agent find what is working in the brand’s niche and pitch ideas from real examples, in the types and numbers the person chose for this brand. Steer it with `prompt`, `links` and `images` (media ids) when the person asked for something in particular. Only the person chooses the types: leave `asks` out.',
    input: z.object({
      workspaceId: id.optional(),
      asks: z.array(ask).min(1).max(POST_TYPES.length).optional().describe('Person only. The types wanted, each with how many ideas and what is wanted from it. Left out: what the brand chose.'),
      prompt: z.string().max(600).default(''),
      links: z.array(z.string().url().max(1000)).max(5).default([]),
      images: z.array(id).max(4).default([]),
      trigger: z.enum(['button', 'ask', 'setup']).default('button'), provider: provider.optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional(),
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const workspace = ctx.store.get('workspace', workspaceId);
      const person = ctx.actor.type === 'user';
      if (!person && input.asks) throw new StoreError('invalid', `Only the person chooses which types ${workspace.data.name} wants (${typesInWords(typesAsked(ctx, workspaceId))}). Start it without asks and their choice is used.`);
      const runs = ctx.store.list('run', workspaceId).filter((r) => r.workspaceId === workspaceId);
      if (runs.some((r) => r.data.status === 'running')) throw new StoreError('conflict', 'Research is already running here.');
      const given = input.asks && [...new Map(input.asks.map((a) => [a.type, { ...a, note: a.note.trim() }])).values()];
      if (given) {
        const typeAsks = { ...workspace.data.typeAsks, ...Object.fromEntries(given.map((a) => [a.type, { note: a.note, count: a.count }])) };
        ctx.store.write(ctx.actor, 'Chose the kinds of posts', (w) => w.update('workspace', workspaceId, { postTypes: given.map((a) => a.type), typeAsks }));
      }
      const asks = given ?? asksFor(workspace, typesAsked(ctx, workspaceId));
      const prompt = input.prompt.trim();
      const links = [...new Set(input.links)];
      const sent = ctx.agents.send({
        workspaceId, place: 'backlog', attachments: input.images,
        text: research(workspace.data.name, asks, { prompt, links, images: input.images.length }, {
          listed: ctx.store.list('peer', workspaceId).filter((p) => p.workspaceId === workspaceId).map((p) => ({ kind: p.data.kind, name: p.data.name })),
          dropped: workspace.data.droppedPeers.map((d) => d.name),
        }),
        label: prompt ? `Ideas: ${prompt}`.slice(0, 200) : `Ideas: ${typesInWords(asks.map((a) => a.type))}`.slice(0, 200),
        provider: input.provider, model: input.model, effort: input.effort,
      });
      return ctx.store.write(ctx.actor, 'Started research', (w) => brief(w.create('run', {
        trigger: person ? input.trigger : 'agent', prompt, formats: asks.map((a) => a.type), asks, links, images: input.images, status: 'running', threadId: sent.threadId, messageId: sent.messageId, startedAt: now(),
      }, { workspaceId })));
    },
  }),
  defineOp({
    name: 'make_start', title: 'Make from a style',
    description: 'Has an agent make one piece in a style from How things get made (playbooks_list), from what the person wants: as much or as little as they say. It researches what their words leave open, more when they say little, then puts the piece on the backlog with a first draft. `style` is the style key; `prompt` is their brief in their words; `links` and `images` (media ids) are examples to read.',
    input: z.object({
      workspaceId: id.optional(),
      style: z.string().regex(/^[a-z0-9-]{2,60}$/),
      prompt: z.string().max(2000).default(''),
      links: z.array(z.string().url().max(1000)).max(5).default([]),
      images: z.array(id).max(4).default([]),
      provider: provider.optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional(),
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const workspace = ctx.store.get('workspace', workspaceId);
      const books = playbooksFor(ctx.store.list('playbook', workspaceId), workspaceId);
      const book = books.find((b) => b.key === input.style);
      if (!book) throw new StoreError('not_found', `There is no style called ${input.style} here. See playbooks_list.`);
      if (ctx.store.list('run', workspaceId).some((r) => r.workspaceId === workspaceId && r.data.status === 'running')) throw new StoreError('conflict', 'Research is already running here.');
      const prompt = input.prompt.trim();
      const links = [...new Set(input.links)];
      const style = { key: book.key, title: book.title };
      const sent = ctx.agents.send({
        workspaceId, place: 'backlog', attachments: input.images,
        text: making(workspace.data.name, { ...style, type: typeName(book.type, books).toLowerCase() }, { prompt, links, images: input.images.length }, {
          listed: ctx.store.list('peer', workspaceId).filter((p) => p.workspaceId === workspaceId).map((p) => ({ kind: p.data.kind, name: p.data.name })),
          dropped: workspace.data.droppedPeers.map((d) => d.name),
        }),
        label: `Make in “${book.title}”${prompt ? `: ${prompt}` : ''}`.slice(0, 200),
        provider: input.provider, model: input.model, effort: input.effort,
      });
      return ctx.store.write(ctx.actor, `Started making a piece in “${book.title}”`, (w) => brief(w.create('run', {
        trigger: ctx.actor.type === 'user' ? 'button' : 'agent', prompt, links, images: input.images, style, status: 'running', threadId: sent.threadId, messageId: sent.messageId, startedAt: now(),
      }, { workspaceId })));
    },
  }),
  defineOp({
    name: 'post_types_set', title: 'Choose the kinds of posts', personOnly: true,
    description: 'Remembers which kinds of posts the person wants ideas for. An empty list goes back to what fits the accounts and strategy.',
    input: z.object({ workspaceId: id.optional(), formats: z.array(format).max(12) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      return ctx.store.write(ctx.actor, 'Chose the kinds of posts', (w) => brief(w.update('workspace', workspaceId, { postTypes: [...new Set(input.formats.map(typeOf))] })));
    },
  }),
  defineOp({
    name: 'trend_save', title: 'Note a pattern that is working',
    description: 'While researching, save each pattern as you find it: a short name, one line on what you saw, and the captureIds of at least two posts you read that show it. `direction` is "rising" or "falling" only when the dates and numbers you read show that; otherwise "steady". Pass the returned id as trendId on the ideas that use it. To correct one saved before, pass its id.',
    input: z.object({ ...maybeWorkspace, id: id.optional().describe('A pattern saved before, to correct it.'), name: z.string().min(3).max(44), direction: trend.shape.direction, note: z.string().min(10).max(200), captureIds: z.array(id).min(2).max(8) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const captureIds = [...new Set(input.captureIds)];
      if (captureIds.length < 2) throw new StoreError('invalid', 'A pattern needs at least two different posts.');
      for (const used of captureIds) citable(ctx, workspaceId, used);
      const earlier = input.id ? ctx.store.get('trend', input.id) : null;
      if (earlier && earlier.workspaceId !== workspaceId) throw new StoreError('invalid', 'That pattern belongs to another client.');
      humanized(ctx, workspaceId, [input.name, input.note], earlier ? [earlier.data.name, earlier.data.note] : undefined, [input.name === earlier?.data.name ? '' : input.name]);
      const runId = earlier ? earlier.data.runId : runningRun(ctx, workspaceId)?.id ?? null;
      const data = { runId, name: input.name.trim(), direction: input.direction, note: input.note, captureIds };
      const twin = earlier ?? ctx.store.list('trend', workspaceId).find((t) => t.workspaceId === workspaceId && t.data.runId === runId && t.data.name.toLowerCase() === data.name.toLowerCase());
      return ctx.store.write(ctx.actor, earlier ? `Corrected “${data.name}”` : `Spotted “${data.name}”`, (w) => brief(twin ? w.update('trend', twin.id, data) : w.create('trend', data, { workspaceId })));
    },
  }),
];
