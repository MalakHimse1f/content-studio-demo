// A research run: the person starts it, an agent reads what is working and pitches ideas from it.
// The run is a record of that one request, so the studio can show what it read and what came out.
import { z } from 'zod';

import { format, id, trend, workflowKey, type Data, type Doc } from '@studio/shared/domain';
import { POSTS_OF } from '@studio/shared/formats';
import { asksFor, MOST_OF_A_TYPE, POST_TYPES, typeOf, typesFor, typesInWords, type Ask } from '@studio/shared/posts';
import { now, StoreError, type Writer } from '../store/store.ts';
import { citable } from './evidence.ts';
import { findFormat } from './contentFormats.ts';
import { humanized } from './humanized.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';
import { builtinStep, researchContext, sourcesOf, type Sources, type Steer } from '../workflows/context.ts';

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
  // Research is several steps now: a turn that ended well with more agent steps to come is not the end of it.
  // The runner moves the record on to the next turn, and closes it if that turn cannot start.
  if (status === 'done' && w.list('workflowRun', workspaceId).some((r) => {
    const at = r.data.steps.findIndex((s) => r.data.states[s.id]?.messageId === messageId);
    return at >= 0 && r.data.steps.slice(at + 1).some((s) => s.kind === 'agent' || s.kind === 'check');
  })) return;
  if (run) w.update('run', run.id, { status, finishedAt: now(), summary: summary.slice(0, 2000) });
}

export type { Steer, Sources } from '../workflows/context.ts';

/** What a research run asks of its agent: the three agent steps of Generate ideas, filled, one after the other. */
export const research = (name: string, asks: Ask[], steer: Steer, sources?: Sources): string =>
  ['who', 'working', 'ideas'].map((step) => builtinStep('generate-ideas', step, researchContext(name, asks, steer, sources))).join('\n\n');

/** The kinds asked for this time, or what the workspace asks for. */
export function typesAsked(ctx: OpContext, workspaceId: string) {
  return typesFor(ctx.store.get('workspace', workspaceId), ctx.store.list('account', workspaceId), ctx.store.list('strategy', workspaceId)).types;
}

type Format = Data<'concept'>['format'];
const ask = z.object({ type: z.enum(POST_TYPES as [Format, ...Format[]]), note: z.string().max(300).default(''), count: z.number().int().min(1).max(MOST_OF_A_TYPE).default(1) });

/** Why a run, or a run it started, failed. */
function failure(ctx: OpContext, runId: string): string {
  const run = ctx.store.find('workflowRun', runId);
  if (!run) return '';
  for (const step of run.data.steps) {
    const state = run.data.states[step.id];
    if (state?.status !== 'failed') continue;
    const kids = (state.result?.made ?? []).filter((m) => m.kind === 'workflowRun').map((m) => failure(ctx, m.id)).filter(Boolean);
    return kids[0] ?? state.error ?? '';
  }
  return '';
}

export const runOps: Op[] = [
  defineOp({
    name: 'research_start', title: 'Generate ideas',
    description: 'Has an agent find what is working in the brand’s niche and pitch ideas from real examples, in the types and numbers the person chose for this brand. Steer it with `prompt`, `links` and `images` (media ids) when the person asked for something in particular. Only the person chooses the types: leave `asks` out. With `chain`, it runs Idea to post instead: each idea the person keeps then goes straight into the making workflow that fits it.',
    input: z.object({
      workspaceId: id.optional(),
      asks: z.array(ask).min(1).max(POST_TYPES.length).optional().describe('Person only. The types wanted, each with how many ideas and what is wanted from it. Left out: what the brand chose.'),
      prompt: z.string().max(600).default(''),
      links: z.array(z.string().url().max(1000)).max(5).default([]),
      images: z.array(id).max(4).default([]),
      trigger: z.enum(['button', 'ask', 'setup']).default('button'), provider: provider.optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional(),
      chain: z.boolean().default(false).describe('Carry the ideas the person keeps straight into making (the workflow Idea to post).'),
      formatKey: workflowKey.optional().describe('Ideas in one format only: its key from formats_list. Every idea comes back in it, and `count` says how many.'),
      count: z.number().int().min(1).max(MOST_OF_A_TYPE).optional(),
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
      // Ideas from a chosen format: the kind of post is the format's, and every idea is pitched in it.
      const only = input.formatKey ? findFormat(ctx.store, workspaceId, input.formatKey) : null;
      if (input.formatKey && !only) throw new StoreError('not_found', `There is no format “${input.formatKey}” here. formats_list shows the ones this brand has.`);
      if (only && !only.active) throw new StoreError('invalid', `“${only.name}” is switched off. Switch it on to make ideas in it.`);
      if (only && !only.kind) throw new StoreError('invalid', `“${only.name}” has not said what kind of post it makes yet. Say that on its page first.`);
      const asks = only ? [{ type: typeOf(POSTS_OF[only.kind as keyof typeof POSTS_OF][0]!), note: '', count: input.count ?? 3 }] : given ?? asksFor(workspace, typesAsked(ctx, workspaceId));
      const prompt = input.prompt.trim();
      const links = [...new Set(input.links)];
      // A run of Generate ideas (or of Idea to post, which runs it first): its first step is this request, its last
      // waits for the person to keep ideas.
      const context = { ...researchContext(workspace.data.name, asks, { prompt, links, images: input.images.length }, sourcesOf(ctx, workspaceId)), formatKey: only?.key ?? '', formatName: only?.name ?? '' };
      const label = only ? `Ideas in ${only.name}`.slice(0, 200) : prompt ? `Ideas: ${prompt}`.slice(0, 200) : `Ideas: ${typesInWords(asks.map((a) => a.type))}`.slice(0, 200);
      const choice = { provider: input.provider, model: input.model, effort: input.effort };
      const started = ctx.runner.start(input.chain ? 'idea-to-post' : 'generate-ideas', { workspaceId }, { ...context, asks, attachments: input.images }, choice, { place: 'backlog', label, strict: true });
      const sent = started.sent;
      if (!sent) throw new StoreError('invalid', failure(ctx, started.run.id) || 'Research could not start.');
      const record = ctx.store.write(ctx.actor, 'Started research', (w) => brief(w.create('run', {
        trigger: person ? input.trigger : 'agent', prompt, formats: asks.map((a) => a.type), asks, links, images: input.images, status: 'running', threadId: sent.threadId, messageId: sent.messageId, startedAt: now(), formatKey: only?.key ?? null,
      }, { workspaceId })));
      return { ...record, runId: started.run.id };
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
