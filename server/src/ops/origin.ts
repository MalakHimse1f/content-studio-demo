// Where something an action saves came from: the person, or an agent and the workflow step it was working on.
import type { Origin } from '@studio/shared/domain';
import { now } from '../store/store.ts';
import type { OpContext } from './registry.ts';

/** The source to keep on a new piece of knowledge. `how` says how the person gave it, when they did. */
export function originFor(ctx: OpContext, given: { how?: Origin['how']; url?: string } = {}): Origin {
  const at = now();
  const url = given.url?.trim() ? { url: given.url.trim().slice(0, 1000) } : {};
  if (ctx.actor.type === 'user') return { by: 'you', how: given.how ?? (given.url?.trim() ? 'link' : 'typed'), ...url, at };
  if (ctx.actor.type !== 'agent') return { by: 'studio', how: 'workflow', ...url, at };
  const from = ctx.threadId ? ctx.runner.stepFor(ctx.threadId) : null;
  const web = ctx.agents.hasReadWeb(ctx);
  const model = [ctx.actor.provider, ctx.actor.model].filter(Boolean).join(' ');
  return {
    by: 'agent', how: given.how ?? (web ? 'website' : from ? 'workflow' : 'feedback'), model, ...url, at,
    ...(from ? { runId: from.run.id, stepId: from.step.id, workflow: from.run.data.title, step: from.step.title } : {}),
  };
}
