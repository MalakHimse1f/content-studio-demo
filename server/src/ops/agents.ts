// Asking agents for things (the person only), connecting outside ones, and asking before money is spent.
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

import { estimate, id } from '@studio/shared/domain';
import { cutState } from '@studio/shared/media';
import { monthCommitted, worstCase } from '@studio/shared/spending';
import { seeingForAgent, seeingSchema, seenThings, type Seeing } from '@studio/shared/seeing';
import { bareName } from '../agents/paid.ts';
import { StoreError } from '../store/store.ts';
import { humanized } from './humanized.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';
import { makingRules } from '../workflows/context.ts';

const provider = z.enum(['claude', 'codex', 'antigravity']);
const BRIDGE = fileURLToPath(new URL('../mcp/bridge.ts', import.meta.url));
const quote = (value: string) => (/[\s"']/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value);

const onScreen = z.object({ versionId: id, shotId: z.string().max(80).default(''), t: z.number().min(0).max(3600).default(0) });
const FILM = { none: 'it has not been joined yet', current: 'its joined video is up to date', behind: 'it has changed since it was joined', whole: 'the finished video in place did not come from joining these shots' };

/** An edit on screen, put into words for the agent. */
function editOnScreen(ctx: OpContext, at: z.infer<typeof onScreen>) {
  const version = ctx.store.get('version', at.versionId);
  const draft = version.data.draftId ? ctx.store.find('draft', version.data.draftId) : null;
  if (!draft?.data.video) return '';
  const shots = draft.data.video?.shots ?? [];
  const i = shots.findIndex((s) => s.id === at.shotId);
  const picked = shots[i] ? `Shot ${i + 1} of ${shots.length}${shots[i].part ? ` (“${shots[i].part}”)` : ''}, place ${shots[i].id}, is picked: “this”, “it” and “here” mean that shot.` : 'No single shot is picked, so they mean the video as a whole.';
  return `They said this with the edit of version ${version.data.label} (${version.id}, draft ${draft.id}) on screen; ${FILM[cutState(draft.data, version.data)]}. ${picked} The playhead is at ${at.t}s. video_edit changes how the shots are joined and video_join joins them. If a picture or clip has to change, open a new version (version_start with draftId ${draft.id}, from ${version.id} and remake naming that place), make only that, and finish with version_finish.\n${makingRules(ctx, version.workspaceId)}`;
}

/** The page and what is open or selected on it, named from the store, for the agent. */
function onPage(ctx: OpContext, workspaceId: string | null, seeing: Seeing) {
  const brand = workspaceId ? ctx.store.find('workspace', workspaceId) : null;
  const things = seenThings(seeing, (i) => ctx.store.any(i), workspaceId);
  return seeingForAgent(seeing, things, brand ? { id: brand.id, name: brand.data.name } : null);
}

export const agentOps: Op[] = [
  defineOp({
    name: 'agent_ask', title: 'Ask an agent', personOnly: true,
    description: 'Asks an agent for something about the thing on screen (`place`). `label` is what the person is shown when a button, not their own words, made the request. `seeing` is the page, step and what is open or selected there, by id.',
    input: z.object({ workspaceId: id.nullable().optional(), place: z.string().min(1).max(120).default('backlog'), text: z.string().max(20000).default(''), label: z.string().max(200).optional(), attachments: z.array(id).max(12).default([]), provider: provider.optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional(), looking: onScreen.optional(), seeing: seeingSchema.optional() }),
    run: (ctx, { looking, seeing, ...input }) => {
      const workspaceId = input.workspaceId === undefined ? ctx.workspaceId : input.workspaceId;
      const said = [seeing ? onPage(ctx, workspaceId, seeing) : '', looking ? editOnScreen(ctx, looking) : ''].filter(Boolean).join('\n');
      // Answering in the conversation is what the agent's questions on a breakdown were waiting for.
      if (input.place.startsWith('breakdown:')) {
        const session = ctx.store.find('breakdown', input.place.slice('breakdown:'.length));
        if (session?.data.asking) ctx.store.write(ctx.actor, 'Answered in the conversation', (w) => w.update('breakdown', session.id, { asking: 0 }));
      }
      return ctx.agents.send({ ...input, workspaceId, looking: said.slice(0, 8000) });
    },
  }),
  defineOp({
    name: 'agent_stop', title: 'Stop the agent', personOnly: true, description: 'Stops the work in progress.',
    input: z.object({ threadId: id }),
    run: (ctx, input) => ctx.agents.stop(input.threadId),
  }),
  defineOp({
    name: 'agent_clear', title: 'Fold finished work away', personOnly: true, description: 'The person has seen the work about a thing; it folds into the history there.',
    input: z.object({ threadId: id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Marked as seen', (w) => (w.update('thread', input.threadId, { clearedAt: new Date().toISOString() }), { cleared: true })),
  }),
  defineOp({
    name: 'agent_answer', title: 'Answer a permission question', personOnly: true, description: 'Allows or refuses what an agent asked to do.',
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
    description: 'Before any paid generation (images, video, voice, music through a tool that charges credits or money), show the user what you plan to make and what it costs. `tool` is the name of the tool server that will charge and `uses` the exact tool names you will call on it. List every call you expect (one thing per call; batch tools cannot be used) and how many retries you want in reserve. Every item needs a price per call: use the service’s own quote, or, if it gives none, the most one call could cost and set `quoted` to false. The studio cannot tell which call is which, so the most it can spend is every call at the dearest price: put things with very different prices in separate estimates. Then end your turn: you get a message when they answer.',
    input: z.object({
      workspaceId: id.optional(), projectId: id.optional(), title: z.string().min(3).max(200),
      items: z.array(z.object({ label: z.string().max(200), count: z.number().int().min(1).max(500), unitCost: z.number().min(0) })).min(1).max(30),
      unit: z.string().min(1).max(30).optional(), quoted: z.boolean().optional(),
      retries: z.number().int().min(0).max(20).optional(), tool: z.string().min(1).max(120), uses: z.array(z.string().min(1).max(120)).min(1).max(8),
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const { budget } = ctx.store.get('workspace', workspaceId).data;
      const unit = input.unit ?? budget.unit;
      if (budget.monthlyLimit > 0 && unit.toLowerCase() !== budget.unit.toLowerCase()) throw new StoreError('invalid', `This workspace has a monthly limit counted in ${budget.unit}. Price the estimate in ${budget.unit}.`);
      const { total, ceiling } = worstCase(input.items, input.retries ?? 0);
      humanized(ctx, workspaceId, [input.title, input.items.map((i) => i.label)]);
      // Agents often write a tool as their harness names it; the paid call is matched on the plain names.
      const named = { tool: input.tool.replace(/^mcp__/, '').replace(/__.*$/, ''), uses: input.uses.map(bareName) };
      // Asked while making a version: that version is what waits for the answer.
      const waiting = ctx.threadId ? ctx.store.list('version', workspaceId).find((v) => v.data.making && v.data.threadId === ctx.threadId) : undefined;
      const doc = ctx.store.write(ctx.actor, `Asked to spend on ${input.title}`, (w) =>
        w.create('estimate', { ...input, ...named, unit, projectId: input.projectId ?? waiting?.data.projectId ?? null, versionId: waiting?.id ?? null, threadId: ctx.threadId, ceiling, status: 'waiting', spent: 0, calls: 0 }, { workspaceId }));
      if (ctx.threadId) ctx.agents.attach(ctx.threadId, `estimate:${doc.id}`, { type: 'estimate', estimateId: doc.id });
      const next = ctx.threadId
        ? 'The user can see it now. End your turn; you will get a message when they answer. Do not call the paid tool before then.'
        : `The user can see it in the studio. Do not call the paid tool until read {"id": "${doc.id}"} shows status "approved".`;
      return { estimateId: doc.id, expected: total, mostItCanSpend: ceiling, unit, status: 'waiting', next };
    },
  }),
  defineOp({
    name: 'estimate_decide', title: 'Approve or decline spending', personOnly: true,
    description: 'The user approves or declines a proposed spend.',
    input: z.object({ estimateId: id, approve: z.boolean() }),
    run: (ctx, input) => {
      const current = ctx.store.get('estimate', input.estimateId);
      const { title, ceiling, unit, status } = current.data;
      if (status !== 'waiting') throw new StoreError('conflict', 'That estimate has already been answered.');
      if (input.approve) {
        if (ceiling === null) throw new StoreError('invalid', 'There is no most-it-can-spend on this one. Ask for it to be priced first.');
        const { budget } = ctx.store.get('workspace', current.workspaceId!).data;
        if (budget.monthlyLimit > 0) {
          if (unit.toLowerCase() !== budget.unit.toLowerCase()) throw new StoreError('invalid', `The monthly limit is counted in ${budget.unit}, so this can't be checked against it. Ask for it priced in ${budget.unit}.`);
          const used = monthCommitted(ctx.store.list('estimate', current.workspaceId), current.workspaceId!, unit);
          if (used + ceiling > budget.monthlyLimit) throw new StoreError('invalid', `This would pass this month's limit of ${budget.monthlyLimit} ${budget.unit} (${used} already committed). Raise the limit on Brand or ask for a smaller plan.`);
        }
      }
      const doc = ctx.store.write(ctx.actor, input.approve ? 'Approved spending' : 'Declined spending', (w) => w.update('estimate', current.id, { status: input.approve ? 'approved' : 'declined', decidedAt: new Date().toISOString() }));
      const threadId = current.data.threadId;
      if (threadId && ctx.store.find('thread', threadId)) {
        const thread = ctx.store.get('thread', threadId);
        const text = input.approve
          ? `Approved: "${title}" (estimate ${current.id}, at most ${ceiling} ${unit}). Go ahead, stay within it, and report what it actually cost with estimate_report.`
          : `Declined: "${title}" (estimate ${current.id}). Don't spend on it. Tell me briefly what you could do instead.`;
        const shown = input.approve ? `You approved up to ${ceiling!.toLocaleString('en-US')} ${unit} for “${title}”.` : `You declined spending on “${title}”.`;
        const sent = ctx.agents.send({ threadId, workspaceId: thread.workspaceId, place: thread.data.place, text, label: shown, decision: true, attachments: [] });
        const waiting = current.data.versionId;
        if (input.approve && waiting && ctx.store.find('version', waiting)) ctx.store.write(ctx.actor, 'Carrying on with the version', (w) => w.update('version', waiting, { making: true, messageId: sent.messageId }));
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
