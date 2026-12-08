// A research run: the person starts it, an agent reads what is working and pitches ideas from it.
// The run is a record of that one request, so the studio can show what it read and what came out.
import { z } from 'zod';

import { format, id, trend, type Data, type Doc } from '@studio/shared/domain';
import { asksFor, MOST_OF_A_TYPE, POST_TYPES, typeOf, typesAsk, typesFor, typesInWords, wantsText, type Ask } from '@studio/shared/posts';
import { now, StoreError, type Writer } from '../store/store.ts';
import { citable } from './evidence.ts';
import { humanized } from './humanized.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';
import { builtinStep } from '../workflows/context.ts';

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

export type Steer = { prompt: string; links: string[]; images: number };
/** Who the brand already watches, and who the person removed. */
export type Sources = { listed: Array<{ kind: 'competitor' | 'creator'; name: string }>; dropped: string[] };

const wantedOf = (asks: Ask[]) => asks.map((a) => `${a.count} ${typesInWords([a.type])}${a.note ? ` (they want: “${a.note}”)` : ''}`).join('; ');

/** What the Generate ideas step is filled with for one request. */
export function researchContext(name: string, asks: Ask[], steer: Steer, sources: Sources = { listed: [], dropped: [] }) {
  const types = asks.map((a) => a.type);
  const named = (kind: 'competitor' | 'creator') => sources.listed.filter((p) => p.kind === kind).map((p) => p.name);
  return {
    brand: name, wanted: wantedOf(asks), types: typesAsk(types),
    prompt: steer.prompt, links: steer.links, images: steer.images, oneImage: steer.images === 1, steered: Boolean(steer.prompt || steer.links.length || steer.images),
    listed: sources.listed.length, listedMany: sources.listed.length >= 3, competitors: named('competitor'), creators: named('creator'), dropped: sources.dropped,
    onlyText: types.length === 1 && types[0] === 'text_post', wantsText: wantsText(types),
  };
}

/** What a research run asks of its agent: the Generate ideas step, filled. */
export const research = (name: string, asks: Ask[], steer: Steer, sources?: Sources): string => builtinStep('generate-ideas', 'ideas', researchContext(name, asks, steer, sources));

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
      // A run of Generate ideas: its first step is this request, its last waits for the person to keep ideas.
      const context = researchContext(workspace.data.name, asks, { prompt, links, images: input.images.length }, {
        listed: ctx.store.list('peer', workspaceId).filter((p) => p.workspaceId === workspaceId).map((p) => ({ kind: p.data.kind, name: p.data.name })),
        dropped: workspace.data.droppedPeers.map((d) => d.name),
      });
      const label = prompt ? `Ideas: ${prompt}`.slice(0, 200) : `Ideas: ${typesInWords(asks.map((a) => a.type))}`.slice(0, 200);
      const choice = { provider: input.provider, model: input.model, effort: input.effort };
      const started = ctx.runner.start('generate-ideas', { workspaceId }, { ...context, asks, attachments: input.images }, choice, { place: 'backlog', label, strict: true });
      const sent = started.sent ?? ctx.agents.send({
        workspaceId, place: 'backlog', attachments: input.images, text: builtinStep('generate-ideas', 'ideas', context), label, ...choice,
      });
      return ctx.store.write(ctx.actor, 'Started research', (w) => brief(w.create('run', {
        trigger: person ? input.trigger : 'agent', prompt, formats: asks.map((a) => a.type), asks, links, images: input.images, status: 'running', threadId: sent.threadId, messageId: sent.messageId, startedAt: now(),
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
