// The strategy agents work inside, and the others in the field worth watching.
// An agent drafts and proposes. Only the person locks a strategy or changes a locked one.
import { z } from 'zod';

import { originFor } from './origin.ts';

import { id, peer, strategy, type Data, type Doc } from '@studio/shared/domain';
import { TOOL_NAMES } from '@studio/shared/labels';
import { sameSource, wasRead } from '@studio/shared/research';
import { draftStrategy, lockedStrategy, openProposal, planProblem, planText, type Plan } from '@studio/shared/strategy';
import { now, StoreError } from '../store/store.ts';
import { citable } from './evidence.ts';
import { humanized } from './humanized.ts';
import { bare, defineOp, patchOf, workspaceOf, type Op, type OpContext } from './registry.ts';
import { suggest } from './suggest.ts';

const maybeWorkspace = { workspaceId: id.optional().describe('Defaults to the workspace the person is in.') };
const brief = (doc: Doc) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });
const readWeb = (ctx: OpContext) => ctx.actor.type !== 'user' && ctx.agents.hasReadWeb(ctx);
const from = (ctx: OpContext) => (ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {});
const DAY = 86_400_000;
/** How often research may put a change in front of the person without being asked. */
const UNASKED_DAYS = 30;

// The person reads these on a card, so what shows is held short and the evidence sits behind it.
const line = (max: number) => z.string().max(max).default('');
const pillar = strategy.shape.pillars.element.extend({
  name: z.string().max(60),
  note: line(140).describe('What goes in this theme, in one short line. No numbers or sources here.'),
  why: line(500).describe('The evidence for this theme and its share, in a sentence or two of plain words.'),
});
const slot = strategy.shape.cadence.unwrap().element.extend({ reason: line(300).describe('Why this many, in a sentence or two.') });
const role = strategy.shape.roles.unwrap().element.extend({ text: z.string().max(200) });

const plan = z.object({
  goal: z.string().max(220).describe('One sentence: what posting is for. A number only if the person gave it or you read it.'),
  pillars: z.array(pillar).describe('Up to six themes with the share of posts each gets; shares add to 100.'),
  cadence: z.array(slot).optional().describe('Per account and platform: posts a week, formats, and the reason.'),
  roles: z.array(role).optional().describe('What each account is for.'),
});

const watched = peer.omit({ threadId: true, threadAt: true }).extend({
  audienceFrom: line(100).describe('Where and when you saw the follower count, in words for the person, such as "their YouTube page, Dec 3". Never a tool name.'),
  summary: line(240).describe('Their strategy in one line.'),
  worksForThem: z.array(z.string().max(140)).max(4).default([]).describe('Up to four short findings, strongest first.'),
  style: line(240),
  fit: line(240),
});

const whole = (given: z.infer<typeof plan>): Plan => ({ goal: given.goal, pillars: given.pillars, cadence: given.cadence ?? [], roles: given.roles ?? [] });

const inWorkspace = <K extends 'strategy' | 'proposal' | 'account' | 'peer'>(ctx: OpContext, kind: K, ws: string) =>
  ctx.store.list(kind, ws).filter((d) => d.workspaceId === ws);

function check(ctx: OpContext, ws: string, next: Plan) {
  const problem = planProblem(next, new Set(inWorkspace(ctx, 'account', ws).map((a) => a.id)));
  if (problem) throw new StoreError('invalid', problem);
}

const namesIn = (ctx: OpContext, ws: string) => {
  const accounts = new Map(inWorkspace(ctx, 'account', ws).map((a) => [a.id, a.data.name]));
  return (accountId: string) => accounts.get(accountId) ?? 'A removed account';
};

const waitingIdeas = (ctx: OpContext, ws: string) => ctx.store.list('concept', ws).filter((c) => c.workspaceId === ws && c.data.status === 'new').length;

export const brandOps: Op[] = [
  defineOp({
    name: 'strategy_get', title: 'Read the strategy', readOnly: true,
    description: 'The locked strategy content should serve, a draft waiting to be locked, any change waiting for the person, and earlier versions. Read it before pitching ideas or planning posts.',
    input: z.object(maybeWorkspace),
    run: (ctx, input) => {
      const ws = workspaceOf(ctx, input.workspaceId);
      const all = inWorkspace(ctx, 'strategy', ws);
      const current = lockedStrategy(all);
      const draft = draftStrategy(all);
      const proposal = openProposal(inWorkspace(ctx, 'proposal', ws));
      // Nobody has approved these yet, so what came off the web is still just from the web.
      if (draft?.data.fromWeb || proposal?.data.fromWeb) ctx.agents.sawWeb(ctx);
      return {
        current: current ? brief(current) : null,
        draft: draft ? { ...brief(draft), warning: 'Not locked yet: the person has not agreed to this.' } : null,
        waiting: proposal ? { ...brief(proposal), warning: 'Proposed, not applied. Follow the current version.' } : null,
        earlier: all.filter((d) => d.data.locked && d.id !== current?.id).sort((a, b) => b.data.version - a.data.version)
          .map((d) => ({ id: d.id, version: d.data.version, changeNote: d.data.changeNote, lockedAt: d.data.lockedAt })),
      };
    },
  }),
  defineOp({
    name: 'strategy_draft', title: 'Draft the first strategy',
    description: 'Writes or rewrites strategy v1 for the person to read and lock. Pass the whole plan each time. Base it on the accounts, the team notes and what you actually read; keep each pillar note short and put its evidence in `why`; give each cadence line its reason. Once a strategy is locked, use strategy_propose instead.',
    input: z.object({ ...maybeWorkspace, ...plan.shape }),
    run: (ctx, input) => {
      const ws = workspaceOf(ctx, input.workspaceId);
      const all = inWorkspace(ctx, 'strategy', ws);
      const locked = lockedStrategy(all);
      if (locked) throw new StoreError('conflict', `The strategy is locked at v${locked.data.version}. Only the person changes it: use strategy_propose.`);
      const next = whole(input);
      check(ctx, ws, next);
      const draft = draftStrategy(all);
      humanized(ctx, ws, next, draft?.data);
      const data = { ...next, version: 1, locked: false, fromWeb: Boolean(draft?.data.fromWeb) || readWeb(ctx), ...from(ctx) };
      return ctx.store.write(ctx.actor, draft ? 'Rewrote the draft strategy' : 'Drafted a strategy', (w) =>
        brief(draft ? w.update('strategy', draft.id, data) : w.create('strategy', { ...data, origin: originFor(ctx) }, { workspaceId: ws })));
    },
  }),
  defineOp({
    name: 'strategy_lock', title: 'Lock the strategy', personOnly: true,
    description: 'The person has read the draft and agrees to it.',
    input: z.object({ id, rev: z.number().int() }),
    run: (ctx, input) => {
      const draft = ctx.store.get('strategy', input.id);
      const ws = draft.workspaceId!;
      if (lockedStrategy(inWorkspace(ctx, 'strategy', ws))) throw new StoreError('conflict', 'A strategy is already locked here.');
      if (draft.rev !== input.rev) throw new StoreError('conflict', 'The draft changed while you were reading it. Read it again.');
      check(ctx, ws, draft.data);
      return ctx.store.write(ctx.actor, 'Locked strategy v1', (w) =>
        brief(w.update('strategy', draft.id, { locked: true, lockedAt: now(), askedBy: 'you', changeNote: 'First strategy', fromWeb: false })));
    },
  }),
  defineOp({
    name: 'strategy_propose', title: 'Propose a strategy change',
    description: `Puts a change to the locked strategy in front of the person, who applies or discards it. \`next\` is the whole strategy as it would read; \`changes\` says each difference in plain words with the reason from what you read (cite captureIds) and, only if you can support it, the expected effect. Make the smallest change that does what was asked. A new proposal replaces one still waiting. Set unasked true when the person didn't ask for a change: that is allowed once every ${UNASKED_DAYS} days, for strong evidence only.`,
    input: z.object({
      ...maybeWorkspace,
      summary: z.string().min(5).max(600).describe('One sentence: what the new version changes.'),
      changes: z.array(z.object({
        kind: z.enum(['add', 'remove', 'rewrite']),
        what: z.string().min(3).max(600),
        reason: z.string().min(10).max(900),
        effect: z.string().max(600).optional(),
        captureIds: z.array(id).max(8).optional(),
      })).min(1).max(8),
      next: plan,
      unasked: z.boolean().optional(),
    }),
    run: (ctx, input) => {
      const ws = workspaceOf(ctx, input.workspaceId);
      const current = lockedStrategy(inWorkspace(ctx, 'strategy', ws));
      if (!current) throw new StoreError('invalid', 'Nothing is locked yet. Write the first version with strategy_draft.');
      const next = whole(input.next);
      check(ctx, ws, next);
      const names = namesIn(ctx, ws);
      if (planText(next, names) === planText(current.data, names)) throw new StoreError('invalid', 'That reads the same as the locked strategy. Say what would be different in `next`.');
      for (const change of input.changes) for (const used of change.captureIds ?? []) citable(ctx, ws, used);
      humanized(ctx, ws, [input.summary, input.changes.map((c) => [c.what, c.reason, c.effect]), next], current.data);
      const proposals = inWorkspace(ctx, 'proposal', ws);
      const open = openProposal(proposals);
      // A change is asked for on the Brand page. One that turns up while doing something else is the agent's own idea, whatever it says.
      const thread = ctx.threadId ? ctx.store.find('thread', ctx.threadId) : null;
      const unasked = Boolean(input.unasked) || Boolean(thread && !thread.data.place.startsWith('brand'));
      if (!thread && !unasked && open?.data.origin === 'asked' && readWeb(ctx)) throw new StoreError('conflict', 'A change the person asked for is already waiting. Leave it with them.');
      if (unasked) {
        if (open) throw new StoreError('conflict', 'A change is already waiting for the person. Leave it with them.');
        const recent = proposals.find((p) => p.data.origin === 'research' && Date.now() - Date.parse(p.createdAt) < UNASKED_DAYS * DAY);
        if (recent) throw new StoreError('conflict', `Research already suggested a change in the last ${UNASKED_DAYS} days. Save what you found as a note instead.`);
      }
      return ctx.store.write(ctx.actor, 'Proposed a strategy change', (w) => {
        if (open) w.update('proposal', open.id, { status: 'discarded' });
        return brief(w.create('proposal', {
          summary: input.summary, changes: input.changes, next: { ...next, version: current.data.version + 1 }, base: current.data.version,
          origin: unasked ? 'research' : 'asked', fromWeb: readWeb(ctx), ...from(ctx),
        }, { workspaceId: ws }));
      });
    },
  }),
  defineOp({
    name: 'proposal_decide', title: 'Apply or discard a strategy change', personOnly: true,
    description: 'The person’s answer to a proposed change. Applying locks it as the next version.',
    input: z.object({ id, rev: z.number().int(), apply: z.boolean() }),
    run: (ctx, input) => {
      const asked = ctx.store.get('proposal', input.id);
      const ws = asked.workspaceId!;
      if (asked.data.status !== 'open') throw new StoreError('conflict', 'That has already been answered.');
      if (asked.rev !== input.rev) throw new StoreError('conflict', 'This proposal changed while you were reading it. Read it again.');
      if (!input.apply) return ctx.store.write(ctx.actor, 'Discarded a strategy change', (w) => brief(w.update('proposal', asked.id, { status: 'discarded' })));
      const current = lockedStrategy(inWorkspace(ctx, 'strategy', ws));
      if (current?.data.version !== asked.data.base) throw new StoreError('conflict', 'The strategy has moved on since this was proposed. Discard it and ask again.');
      check(ctx, ws, asked.data.next);
      const version = asked.data.base + 1;
      const waiting = waitingIdeas(ctx, ws);
      return ctx.store.write(ctx.actor, `Applied strategy v${version}`, (w) => {
        const { goal, pillars, cadence, roles } = asked.data.next;
        w.create('strategy', { goal, pillars, cadence, roles, version, locked: true, lockedAt: now(), askedBy: asked.data.origin === 'research' ? 'research' : 'you', changeNote: asked.data.summary }, { workspaceId: ws });
        w.update('proposal', asked.id, { status: 'applied', appliedVersion: version });
        return { version, ideasWaiting: waiting };
      });
    },
  }),

  defineOp({
    name: 'peer_list', title: 'List competitors and creators', readOnly: true, web: true,
    description: 'Who is being watched in this field, what was read about them, and which creators the person picked as inspiration (inUse: borrow structure and pacing, never footage or words).',
    input: z.object({ ...maybeWorkspace, kind: peer.shape.kind.optional() }),
    run: (ctx, input) => inWorkspace(ctx, 'peer', workspaceOf(ctx, input.workspaceId)).filter((p) => (!input.kind || p.data.kind === input.kind) && (p.data.active || ctx.actor.type === 'user')).map(brief),
  }),
  defineOp({
    name: 'peer_save', title: 'Add or change a competitor or creator',
    description: 'Create (pass kind and name) or change (pass id; only what you pass changes). Record only what you read: `captureIds` are posts you read from them; `perWeek` needs `basis` (what you counted, for example "18 posts, Sep to Nov"); `audience` needs `audienceFrom`. For competitors: summary (their strategy in a line), worksForThem, and fit (how they compete with this brand). For creators: style, and fit (why their audience overlaps). A new one you add always says in fit why you picked it. One the person removed can\'t be added again.',
    input: z.object({ ...maybeWorkspace, id: id.optional(), peer: patchOf(watched) }),
    run: (ctx, input) => {
      const current = input.id ? ctx.store.get('peer', input.id) : null;
      const given = input.peer as Partial<Data<'peer'>>;
      if (!current && (!given.kind || !given.name?.trim())) throw new StoreError('invalid', 'A new one needs a kind (competitor or creator) and a name.');
      const ws = current?.workspaceId ?? workspaceOf(ctx, input.workspaceId);
      const agent = ctx.actor.type !== 'user';
      const parsed = peer.safeParse({ ...current?.data, ...given, ...from(ctx) });
      if (!parsed.success) throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `peer.${i.path.join('.')}: ${i.message}`).join('; '));
      const next = parsed.data;
      if (next.inUse && next.kind !== 'creator') throw new StoreError('invalid', 'Only a creator can be used as inspiration.');
      const told = (p?: Partial<Data<'peer'>>) => [p?.summary, p?.worksForThem, p?.style, p?.fit];
      humanized(ctx, ws, told(next), told(current?.data));
      if (agent && TOOL_NAMES.test(`${given.audienceFrom ?? ''} ${given.basis ?? ''}`)) throw new StoreError('invalid', 'Say where a number comes from in words the person knows, such as "their YouTube page, Dec 3", not a tool name.');
      for (const [value, why, name] of [['audience', 'audienceFrom', 'follower count'], ['perWeek', 'basis', 'posting rate']] as const) {
        if (next[value] === null || next[value] === current?.data[value]) continue;
        // A number the person types is theirs; one an agent writes says where it came from.
        if (!given[why]?.trim()) {
          if (agent) throw new StoreError('invalid', `Say where the ${name} comes from in peer.${why}.`);
          next[why] = 'you';
        }
      }
      const known = new Set(current?.data.captureIds);
      for (const used of next.captureIds.filter((c) => !known.has(c))) {
        const source = ctx.store.get('capture', used);
        if (source.workspaceId !== ws || !wasRead(source.data)) throw new StoreError('invalid', `${used} is not a post that was read in this workspace.`);
      }
      // Research finds sources on its own, so each says why it was picked; one the person removed stays out.
      if (agent && !current && !next.fit.trim()) throw new StoreError('invalid', `Say in peer.fit why you picked ${next.name}: for a creator, why their audience overlaps; for a competitor, how it competes.`);
      const workspace = ctx.store.get('workspace', ws);
      const dropped = workspace.data.droppedPeers.find((d) => sameSource(d, next));
      if (dropped && agent) throw new StoreError('invalid', `They removed ${dropped.name} from the list. Don't add, read or cite it again; find another.`);
      const same = (a: string) => a.trim().replace(/^@/, '').toLowerCase();
      const twin = inWorkspace(ctx, 'peer', ws).find((p) => p.id !== current?.id && p.data.kind === next.kind
        && (same(p.data.name) === same(next.name) || (next.handle && same(p.data.handle) === same(next.handle) && p.data.platform === next.platform)));
      if (twin) throw new StoreError('conflict', `${twin.data.name} is already listed (id ${twin.id}). Change that one.`);
      // Picking who to borrow from steers what gets made, so a stranger's page can't do it.
      if (!ctx.approved && readWeb(ctx) && next.inUse !== Boolean(current?.data.inUse)) return suggest(ctx, { name: 'peer_save', title: 'Use a creator as inspiration' }, input);
      return ctx.store.write(ctx.actor, current ? `Updated ${next.name}` : `Added ${next.name}`, (w) => {
        // Added back by the person: no longer kept out.
        if (dropped) w.update('workspace', ws, { droppedPeers: workspace.data.droppedPeers.filter((d) => d !== dropped) });
        return brief(current ? w.update('peer', current.id, next) : w.create('peer', { ...next, origin: originFor(ctx, { url: next.url }) }, { workspaceId: ws }));
      });
    },
  }),
  defineOp({
    name: 'peer_remove', title: 'Stop watching', guarded: true, description: 'Removes a competitor or creator from the list. Research never adds, reads or cites it again.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed from the watch list', (w) => {
      const gone = w.get('peer', input.id);
      const ws = w.get('workspace', gone.workspaceId!);
      const { name, handle, platform } = gone.data;
      w.update('workspace', ws.id, { droppedPeers: [...ws.data.droppedPeers.filter((d) => !sameSource(d, gone.data)), { name, handle, platform }].slice(-200) });
      w.remove(input.id);
      return { removed: input.id };
    }),
  }),
];
