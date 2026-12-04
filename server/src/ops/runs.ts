// A research run: the person starts it, an agent reads what is working and pitches ideas from it.
// The run is a record of that one request, so the studio can show what it read and what came out.
import { z } from 'zod';

import { format, id, trend, type Doc } from '@studio/shared/domain';
import { TEXT_STUDY, typesAsk, typesFor, wantsText } from '@studio/shared/posts';
import { needsFirstIdea } from '@studio/shared/research';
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

const REPORT = 'Finish with two sentences on what you found, including anything you could not read.';
const EACH = 'For each idea write several openings, drop any that another business could post just as well, keep the strongest as the hook and two or three others in altHooks. Save each with concept_save, citing what it borrows and carrying the trendId of the pattern it uses and the pillar it serves. Put anything only the person can answer in that idea’s questions.';
const STUDY = 'Read the best with capture_url, look at their frames and comments, and save a breakdown of each with capture_analyze. Where several share a shape, save it as a format with recipe_save. Whenever two or more posts show the same thing working, save the pattern with trend_save as soon as you see it, before you pitch.';

function research(name: string, prompt: string, types: string[], firstIdea: boolean): string {
  const read = 'First read the strategy (strategy_get), the team notes, concepts_list (including why ideas were turned down), peer_list, captures_list and any formats already learned (read kind recipe).';
  const kinds = typesAsk(types as never);
  const text = wantsText(types as never) ? ` ${TEXT_STUDY}` : '';
  const onlyText = types.length === 1 && types[0] === 'text_post';
  if (firstIdea) {
    return [
      `Find one idea ${name} could make this week.`, kinds, read,
      'Start from the audience’s current question or an approach that is working for a comparable account. Read two or three promising examples with capture_url. Prefer a public source that opens directly. Use capture_analyze for a video you cite. Save one useful idea as soon as you have a source it draws on, then finish the run.',
      wantsText(types as never) ? "On LinkedIn, reactions are the measure for text posts. Compare with the writer's usual reactions when known. Never invent an experience, number, quote or opinion for a real person. Ask them or leave a [bracket]." : '',
      'Say what the reference shows and how the brand would make the idea its own. Claim a trend only when the observed dates and numbers support it. If one source is all you can verify, pitch it as a reference. If none opens, say what you tried and what link the person could add.',
      `Give the idea one strong opening and one alternate. Cite the source in inspiredBy with concept_save and include what only the person can answer. ${REPORT}`,
    ].filter(Boolean).join('\n');
  }
  if (prompt) {
    return `Find content ideas for ${name} about this: ${prompt}\n${kinds}\n${read} Use what has already been read where it covers this, and read more posts where it doesn’t. ${onlyText ? '' : STUDY}${text} Pitch three to five ideas that answer the request. ${EACH} ${REPORT}`;
  }
  const where = onlyText ? 'Then find the text posts working right now for people like the ones who post here.' : 'Then find what is working right now for businesses and creators like this: scan at least three accounts, including a direct competitor, for posts far above their usual.';
  return `Run today’s research for ${name} and pitch six ideas worth making.\n${kinds}\n${read} ${where} ${onlyText ? '' : STUDY}${text} ${EACH} Every idea must serve a pillar, account and format the locked strategy allows, if one is locked. ${REPORT}`;
}

/** The kinds asked for this time, or what the workspace asks for. Saying them remembers them. */
export function typesAsked(ctx: OpContext, workspaceId: string, given?: string[]) {
  if (given?.length) return [...new Set(given)];
  return typesFor(ctx.store.get('workspace', workspaceId), ctx.store.list('account', workspaceId), ctx.store.list('strategy', workspaceId)).types as string[];
}

export const runOps: Op[] = [
  defineOp({
    name: 'research_start', title: 'Start research', personOnly: true,
    description: 'Has an agent read what is working and pitch ideas. With `prompt`, ideas about that; without, today’s research.',
    input: z.object({ workspaceId: id.optional(), prompt: z.string().max(600).default(''), formats: z.array(format).max(12).optional().describe('The kinds of posts wanted. Left out: what the workspace asks for.'), trigger: z.enum(['button', 'ask', 'setup']).default('button'), provider: provider.optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const runs = ctx.store.list('run', workspaceId).filter((r) => r.workspaceId === workspaceId);
      if (runs.some((r) => r.data.status === 'running')) throw new StoreError('conflict', 'Research is already running here.');
      const prompt = input.prompt.trim();
      const firstIdea = !prompt && needsFirstIdea(runs, ctx.store.list('concept', workspaceId).filter((idea) => idea.workspaceId === workspaceId));
      const { name } = ctx.store.get('workspace', workspaceId).data;
      const formats = typesAsked(ctx, workspaceId, input.formats);
      if (input.formats?.length) ctx.store.write(ctx.actor, 'Chose the kinds of posts', (w) => w.update('workspace', workspaceId, { postTypes: formats as never }));
      const sent = ctx.agents.send({
        workspaceId, place: 'backlog', attachments: [], text: research(name, prompt, formats, firstIdea),
        label: firstIdea ? 'Find a first idea' : prompt ? `Ideas about: ${prompt}`.slice(0, 200) : 'Today’s research',
        provider: input.provider, model: input.model, effort: input.effort,
      });
      return ctx.store.write(ctx.actor, 'Started research', (w) => brief(w.create('run', {
        firstIdea, trigger: input.trigger, prompt, formats, status: 'running', threadId: sent.threadId, messageId: sent.messageId, startedAt: now(),
      }, { workspaceId })));
    },
  }),
  defineOp({
    name: 'post_types_set', title: 'Choose the kinds of posts', personOnly: true,
    description: 'Remembers which kinds of posts the person wants ideas for. An empty list goes back to what fits the accounts and strategy.',
    input: z.object({ workspaceId: id.optional(), formats: z.array(format).max(12) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      return ctx.store.write(ctx.actor, 'Chose the kinds of posts', (w) => brief(w.update('workspace', workspaceId, { postTypes: [...new Set(input.formats)] })));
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
