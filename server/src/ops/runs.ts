// A research run: the person starts it, an agent reads what is working and pitches ideas from it.
// The run is a record of that one request, so the studio can show what it read and what came out.
import { z } from 'zod';

import { id, trend, type Doc } from '@studio/shared/domain';
import { now, StoreError, type Writer } from '../store/store.ts';
import { citable } from './evidence.ts';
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

function research(name: string, prompt: string): string {
  const read = 'First read the strategy (strategy_get), the team notes, concepts_list (including why ideas were turned down), peer_list, captures_list and any formats already learned (read kind recipe).';
  if (prompt) {
    return `Find content ideas for ${name} about this: ${prompt}\n${read} Use what has already been read where it covers this, and read more posts where it doesn’t. ${STUDY} Pitch three to five ideas that answer the request. ${EACH} ${REPORT}`;
  }
  return `Run today’s research for ${name} and pitch six ideas worth making. ${read} Then find what is working right now for businesses and creators like this: scan at least three accounts, including a direct competitor, for posts far above their usual. ${STUDY} ${EACH} Every idea must serve a pillar, account and format the locked strategy allows, if one is locked. ${REPORT}`;
}

export const runOps: Op[] = [
  defineOp({
    name: 'research_start', title: 'Start research', personOnly: true,
    description: 'Has an agent read what is working and pitch ideas. With `prompt`, ideas about that; without, today’s research.',
    input: z.object({ workspaceId: id.optional(), prompt: z.string().max(600).default(''), trigger: z.enum(['button', 'ask', 'setup']).default('button'), provider: provider.optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      if (ctx.store.list('run', workspaceId).some((r) => r.workspaceId === workspaceId && r.data.status === 'running')) throw new StoreError('conflict', 'Research is already running here.');
      const prompt = input.prompt.trim();
      const { name } = ctx.store.get('workspace', workspaceId).data;
      const sent = ctx.agents.send({
        workspaceId, place: 'backlog', attachments: [], text: research(name, prompt), label: prompt ? `Ideas about: ${prompt}`.slice(0, 200) : 'Today’s research',
        provider: input.provider, model: input.model, effort: input.effort,
      });
      return ctx.store.write(ctx.actor, 'Started research', (w) => brief(w.create('run', {
        trigger: input.trigger, prompt, status: 'running', threadId: sent.threadId, messageId: sent.messageId, startedAt: now(),
      }, { workspaceId })));
    },
  }),
  defineOp({
    name: 'trend_save', title: 'Note a pattern that is working',
    description: 'While researching, save each pattern as you find it: a short name, one line on what you saw, and the captureIds of at least two posts you read that show it. `direction` is "rising" or "falling" only when the dates and numbers you read show that; otherwise "steady". Pass the returned id as trendId on the ideas that use it.',
    input: z.object({ ...maybeWorkspace, name: z.string().min(3).max(44), direction: trend.shape.direction, note: z.string().min(10).max(200), captureIds: z.array(id).min(2).max(8) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const captureIds = [...new Set(input.captureIds)];
      if (captureIds.length < 2) throw new StoreError('invalid', 'A pattern needs at least two different posts.');
      for (const used of captureIds) citable(ctx, workspaceId, used);
      const runId = runningRun(ctx, workspaceId)?.id ?? null;
      const data = { runId, name: input.name.trim(), direction: input.direction, note: input.note, captureIds };
      const twin = ctx.store.list('trend', workspaceId).find((t) => t.workspaceId === workspaceId && t.data.runId === runId && t.data.name.toLowerCase() === data.name.toLowerCase());
      return ctx.store.write(ctx.actor, `Spotted “${data.name}”`, (w) => brief(twin ? w.update('trend', twin.id, data) : w.create('trend', data, { workspaceId })));
    },
  }),
];
