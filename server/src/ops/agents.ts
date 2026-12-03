// Talking to agents (the person only), connecting outside ones, and asking before money is spent.
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { estimate, id } from '@studio/shared/domain';
import { StoreError } from '../store/store.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';

const provider = z.enum(['claude', 'codex', 'antigravity']);
const BRIDGE = fileURLToPath(new URL('../mcp/bridge.ts', import.meta.url));
const quote = (value: string) => (/[\s"']/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value);

function monthSpend(ctx: OpContext<any>, workspaceId: string, unit: string): number {
  const month = new Date().toISOString().slice(0, 7);
  return ctx.store.list('estimate', workspaceId)
    .filter((e) => e.workspaceId === workspaceId && e.data.unit === unit && e.createdAt.startsWith(month))
    .reduce((sum, e) => sum + (e.data.status === 'finished' ? e.data.spent : e.data.status === 'approved' ? Math.max(e.data.spent, e.data.ceiling ?? 0) : 0), 0);
}

export const agentOps: Op[] = [
  defineOp({
    name: 'conversation_send', title: 'Send a message', personOnly: true,
    description: 'Sends a message to an agent in the conversation for one place in the app.',
    input: z.object({ threadId: id.optional(), workspaceId: id.nullable().optional(), place: z.string().min(1).max(120).default('backlog'), text: z.string().max(20000).default(''), attachments: z.array(id).max(12).default([]), provider: provider.optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() }),
    run: (ctx, input) => ctx.agents.send({ ...input, workspaceId: input.workspaceId === undefined ? ctx.workspaceId : input.workspaceId }),
  }),
  defineOp({
    name: 'conversation_stop', title: 'Stop the agent', personOnly: true, description: 'Stops the turn in progress.',
    input: z.object({ threadId: id }),
    run: (ctx, input) => ctx.agents.stop(input.threadId),
  }),
  defineOp({
    name: 'conversation_answer', title: 'Answer a permission question', personOnly: true, description: 'Allows or refuses what an agent asked to do.',
    input: z.object({ askId: z.string().max(120), allow: z.boolean() }),
    run: (ctx, input) => (ctx.agents.answer(input.askId, input.allow), { answered: true }),
  }),
  defineOp({
    name: 'agents_refresh', title: 'Check agents again', personOnly: true, description: 'Looks again for installed, signed-in agents.',
    input: z.object({ provider: provider.optional() }),
    run: async (ctx, input) => (await ctx.agents.probe(input.provider), ctx.agents.providers()),
  }),
  defineOp({
    name: 'agents_prefs', title: 'Set agent preferences', personOnly: true, description: 'The default agent, its model and effort, and which of its own connectors it may use here.',
    input: z.object({ provider: provider.optional(), choice: z.record(provider, z.object({ model: z.string().max(80), effort: z.string().max(30) })).optional(), connector: z.object({ provider, name: z.string().max(120), on: z.boolean() }).optional() }),
    run: (ctx, input) => (ctx.agents.setPrefs(input), ctx.agents.prefs()),
  }),
  defineOp({
    name: 'agents_connect_info', title: 'Show how to connect an agent', personOnly: true, readOnly: true,
    description: 'The command or settings that connect an agent running outside the app.',
    input: z.object({}),
    run: (ctx) => {
      const env: Record<string, string> = { STUDIO_HOME: ctx.config.home, STUDIO_PORT: String(ctx.config.port) };
      const flags = (name: string) => Object.entries({ ...env, STUDIO_AGENT_NAME: name }).map(([k, v]) => `${k}=${v}`);
      const command = [process.execPath, BRIDGE];
      return {
        claude: ['claude', 'mcp', 'add', 'content-studio', '--scope', 'user', ...flags('Claude Code').flatMap((f) => ['-e', quote(f)]), '--', ...command.map(quote)].join(' '),
        codex: ['codex', 'mcp', 'add', 'content-studio', ...flags('Codex').flatMap((f) => ['--env', quote(f)]), '--', ...command.map(quote)].join(' '),
        antigravity: JSON.stringify({ mcpServers: { 'content-studio': { command: command[0], args: [command[1]], env: { ...env, STUDIO_AGENT_NAME: 'Antigravity' } } } }, null, 2),
      };
    },
  }),

  defineOp({
    name: 'estimate_propose', title: 'Ask to spend', agentOnly: true,
    description: 'Before any paid generation (images, video, voice, music through a tool that charges credits or money), show the user what you plan to make and what it costs. List every call you expect, how many retries you want in reserve, the hard ceiling, and `tool`, the name of the tool server that will charge. Use real prices from that tool\'s own quote; use null where you cannot get one. Then end your turn: you get a message when they answer.',
    input: z.object({
      workspaceId: id.optional(), projectId: id.optional(), title: z.string().min(3).max(200), items: estimate.shape.items, unit: z.string().max(30).optional(),
      retries: z.number().int().min(0).max(20).optional(), ceiling: z.number().min(0).nullable().optional(), tool: z.string().min(1).max(120),
    }),
    run: (ctx, input) => {
      const priced = input.items.every((i) => i.unitCost !== null);
      const total = priced ? input.items.reduce((sum, i) => sum + i.count * i.unitCost!, 0) : null;
      const dearest = priced ? Math.max(...input.items.map((i) => i.unitCost!)) : 0;
      const ceiling = input.ceiling ?? (total === null ? null : total + (input.retries ?? 0) * dearest);
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const doc = ctx.store.write(ctx.actor, `Asked to spend on ${input.title}`, (w) =>
        w.create('estimate', { ...input, projectId: input.projectId ?? null, threadId: ctx.threadId, ceiling, status: 'waiting', spent: 0, calls: 0 }, { workspaceId }));
      if (ctx.threadId) ctx.agents.attach(ctx.threadId, `estimate:${doc.id}`, { type: 'estimate', estimateId: doc.id });
      return { estimateId: doc.id, total, ceiling, status: 'waiting', next: 'The user can see it now. End your turn; you will get a message when they answer. Do not call the paid tool before then.' };
    },
  }),
  defineOp({
    name: 'estimate_decide', title: 'Approve or decline spending', personOnly: true,
    description: 'The user approves or declines a proposed spend.',
    input: z.object({ estimateId: id, approve: z.boolean() }),
    run: (ctx, input) => {
      const current = ctx.store.get('estimate', input.estimateId);
      if (current.data.status !== 'waiting') throw new StoreError('conflict', 'That estimate has already been answered.');
      const workspace = ctx.store.get('workspace', current.workspaceId!);
      const { monthlyLimit, unit } = workspace.data.budget;
      if (input.approve && monthlyLimit > 0 && unit === current.data.unit) {
        const used = monthSpend(ctx, workspace.id, unit);
        if (used + (current.data.ceiling ?? 0) > monthlyLimit) throw new StoreError('invalid', `This would pass this month's limit of ${monthlyLimit} ${unit} (${used} already committed). Raise the limit or ask for a smaller plan.`);
      }
      const doc = ctx.store.write(ctx.actor, input.approve ? 'Approved spending' : 'Declined spending', (w) => w.update('estimate', current.id, { status: input.approve ? 'approved' : 'declined' }));
      const threadId = current.data.threadId;
      if (threadId && ctx.store.find('thread', threadId)) {
        const thread = ctx.store.get('thread', threadId);
        const text = input.approve
          ? `Approved: "${current.data.title}" (estimate ${current.id}). Go ahead, stay within it, and report what it actually cost with estimate_report.`
          : `Declined: "${current.data.title}". Don't spend on it. Tell me briefly what you could do instead.`;
        ctx.agents.send({ threadId, workspaceId: thread.workspaceId, place: thread.data.place, text, attachments: [] });
      }
      return doc.data;
    },
  }),
  defineOp({
    name: 'estimate_report', title: 'Report what was spent', agentOnly: true,
    description: 'After paid generation, record the total actually charged so far against the approved estimate. Set finished when nothing more will be made under it.',
    input: z.object({ estimateId: id, spent: z.number().min(0), finished: z.boolean().optional() }),
    run: (ctx, input) => {
      const current = ctx.store.get('estimate', input.estimateId);
      if (current.data.status !== 'approved') throw new StoreError('conflict', `That estimate is ${current.data.status}.`);
      if (input.spent < current.data.spent) throw new StoreError('invalid', `Report the running total; ${current.data.spent} was already recorded.`);
      return ctx.store.write(ctx.actor, 'Recorded spending', (w) => w.update('estimate', current.id, { spent: input.spent, ...(input.finished ? { status: 'finished' as const } : {}) }).data);
    },
  }),
];
