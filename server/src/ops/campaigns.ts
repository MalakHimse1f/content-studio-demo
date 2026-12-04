// Campaigns: the person says what they know, an agent plans the thread and the pieces from research,
// and every piece is an ordinary idea that is kept or turned down, then made like any other.
import { z } from 'zod';

import { held, piecesOf, resultsOf, unreplaced } from '@studio/shared/campaign';
import { campaign, day, format, id, platform, type Doc } from '@studio/shared/domain';
import { FORMAT_LABEL } from '@studio/shared/labels';
import { now, StoreError, type Writer } from '../store/store.ts';
import { citable } from './evidence.ts';
import { humanized } from './humanized.ts';
import { fields, saveIdea } from './ideas.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';

const maybeWorkspace = { workspaceId: id.optional().describe('Defaults to the workspace the person is in.') };
const brief = (doc: Doc) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });
const LONGEST = 120;

const span = (from: string, to: string) => {
  if (to < from) throw new StoreError('invalid', 'The campaign has to end on or after the day it starts.');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= LONGEST) throw new StoreError('invalid', `Keep a campaign under ${LONGEST} days. A longer stretch is the strategy's job.`);
};

const at = (d: string) => Date.parse(`${d}T12:00:00Z`);
/** Ties an idea, and anything being made from it, to a campaign, or unties it. */
function tie(w: Writer, ws: string, conceptId: string, campaignId: string | null) {
  w.update('concept', conceptId, { campaignId });
  for (const project of w.list('project', ws).filter((p) => p.data.conceptId === conceptId)) w.update('project', project.id, { campaignId });
}

/** New dates for the campaign carry along the pieces that have no fixed day: they move with the start and stay inside. */
function moved(ctx: OpContext, current: Doc<'campaign'>, from: string, to: string) {
  const shift = at(from) - at(current.data.from);
  const fixed = new Set(piecesOf(current, docsOf(ctx, current.workspaceId!)).filter(held).map((p) => p.conceptId));
  return current.data.pieces.map((p) => {
    if (fixed.has(p.conceptId)) return p;
    const next = new Date(at(p.day) + shift).toISOString().slice(0, 10);
    return { ...p, day: next < from ? from : next > to ? to : next };
  });
}

const docsOf = (ctx: OpContext, ws: string) => ({
  concepts: ctx.store.list('concept', ws).filter((c) => c.workspaceId === ws),
  projects: ctx.store.list('project', ws).filter((p) => p.workspaceId === ws),
  slots: ctx.store.list('slot', ws).filter((s) => s.workspaceId === ws),
  checkins: ctx.store.list('checkin', ws).filter((c) => c.workspaceId === ws),
});

function overview(ctx: OpContext, doc: Doc<'campaign'>) {
  const ws = doc.workspaceId!;
  const pieces = piecesOf(doc, docsOf(ctx, ws));
  const accounts = ctx.store.list('account', ws).filter((a) => a.workspaceId === ws);
  return {
    ...brief(doc),
    accounts: doc.data.accountIds.map((a) => ({ id: a, name: accounts.find((x) => x.id === a)?.data.name ?? 'removed' })),
    pieces: pieces.map((p) => ({
      conceptId: p.conceptId, day: p.day, role: p.role, why: p.why, replaces: p.replaces, paid: p.paid, where: p.label,
      title: p.concept?.data.title ?? '', platform: p.concept?.data.platform, format: p.concept?.data.format, accountId: p.concept?.data.accountId ?? null,
      hook: p.concept?.data.hook ?? '', status: p.concept?.data.status ?? 'removed',
      ...(p.concept?.data.status === 'rejected' ? { turnedDownBecause: p.concept.data.rejectReason || 'no reason given' } : {}),
      projectId: p.project?.id ?? null, stage: p.project?.data.stage ?? null,
      slot: p.slot ? { id: p.slot.id, at: p.slot.data.at, status: p.slot.data.status, postUrl: p.slot.data.postUrl } : null,
      numbers: p.checkins.filter((c) => c.data.status === 'done').map((c) => ({ dueAt: c.data.dueAt, metrics: c.data.metrics, lessons: c.data.lessons })),
    })),
    stillToReplace: unreplaced(pieces).map((p) => p.conceptId),
    results: resultsOf(pieces),
  };
}

/** The piece's idea fits the campaign it is planned for. A day it already had is kept, even if the dates have since moved. */
function checkFit(c: Doc<'campaign'>['data'], when: string, idea: { platform?: string; accountId?: string | null; format?: string }, had?: string) {
  if (idea.format && c.postTypes.length && !c.postTypes.includes(idea.format as never)) throw new StoreError('invalid', `This campaign is planned in ${c.postTypes.map((t) => FORMAT_LABEL[t].toLowerCase()).join(', ')} only. Plan the piece as one of those, or ask the person to add ${FORMAT_LABEL[idea.format as never] ?? idea.format}.`);
  if (when !== had && (when < c.from || when > c.to)) throw new StoreError('invalid', `${when} is outside the campaign, which runs ${c.from} to ${c.to}.`);
  if (idea.platform && c.platforms.length && !c.platforms.includes(idea.platform as never)) throw new StoreError('invalid', `This campaign posts on ${c.platforms.join(', ')}. Plan the piece for one of those, or ask the person to add ${idea.platform}.`);
  if (idea.accountId && c.accountIds.length && !c.accountIds.includes(idea.accountId)) throw new StoreError('invalid', 'That account isn’t one this campaign posts from.');
}

const entry = z.object({
  day: day.describe('The day it goes out, YYYY-MM-DD, inside the campaign.'),
  role: z.string().max(40).optional().describe('Its part in the campaign in two or three words: Tease, Launch, Proof, Last call.'),
  why: z.string().max(400).optional().describe('Why it is there, in one sentence.'),
  replaces: id.nullable().optional().describe('A turned-down piece of this campaign that this one is planned in place of.'),
  paid: z.boolean().optional().describe('It runs as a paid ad rather than an organic post.'),
});

const placePiece = (w: Writer, campaignId: string, conceptId: string, given: z.infer<typeof entry>, joined = false) => {
  const c = w.get('campaign', campaignId);
  const before = c.data.pieces.find((p) => p.conceptId === conceptId);
  const next = { conceptId, day: given.day, role: given.role ?? before?.role ?? '', why: given.why ?? before?.why ?? '', replaces: given.replaces === undefined ? before?.replaces ?? null : given.replaces, paid: given.paid ?? before?.paid ?? false, joined: before?.joined ?? joined };
  const pieces = before ? c.data.pieces.map((p) => (p.conceptId === conceptId ? next : p)) : [...c.data.pieces, next];
  w.update('campaign', c.id, { pieces });
};

export const campaignOps: Op[] = [
  defineOp({
    name: 'campaigns_list', title: 'Read the campaigns', readOnly: true,
    description: 'Every campaign in this workspace: what it is for, when it runs and how many of its pieces stand where.',
    input: z.object(maybeWorkspace),
    run: (ctx, input) => {
      const ws = workspaceOf(ctx, input.workspaceId);
      const docs = docsOf(ctx, ws);
      return ctx.store.list('campaign', ws).filter((c) => c.workspaceId === ws).map((c) => {
        const pieces = piecesOf(c, docs);
        return { id: c.id, name: c.data.name, goal: c.data.goal, from: c.data.from, to: c.data.to, status: c.data.status, thread: c.data.thread, pieces: pieces.length, waitingOnPerson: pieces.filter((p) => p.needs).length, results: resultsOf(pieces) };
      });
    },
  }),
  defineOp({
    name: 'campaign_get', title: 'Open a campaign', readOnly: true,
    description: 'One campaign in full: what it is for and who for, when it runs, where it posts, what the person already knows, the thread and why, and each piece in order with its day, role, idea, where it stands (decided, being made, scheduled, posted), why any was turned down, and the numbers confirmed at its check-ins.',
    input: z.object({ id }),
    run: (ctx, input) => overview(ctx, ctx.store.get('campaign', input.id)),
  }),
  defineOp({
    name: 'campaign_save', title: 'Start or change a campaign',
    description: 'Starts a campaign from what the person knows, or changes one (pass id; only what you pass changes): `name`, what it is for (`goal`), who it is for (`audience`), the days it runs (`from`, `to`, YYYY-MM-DD), the `platforms` it posts on, the `accountIds` it posts from, the kinds of posts (`postTypes`), and anything else they know in `known`. `status` archived puts it away. New days move the pieces that aren’t scheduled yet along with the start. Plan it with campaign_frame and campaign_piece_save.',
    input: z.object({
      ...maybeWorkspace, id: id.optional(),
      name: z.string().min(1).max(120).optional(), goal: z.string().max(600).optional(), audience: z.string().max(600).optional(),
      from: day.optional(), to: day.optional(), platforms: z.array(platform).max(8).optional(), accountIds: z.array(id).max(12).optional(),
      postTypes: z.array(format).max(12).optional().describe('The kinds of posts it is planned in. Empty: what the workspace asks for.'),
      known: z.string().max(2000).optional(), status: campaign.shape.status.unwrap().optional(),
    }),
    run: (ctx, { id: given, workspaceId, ...patch }) => {
      const from = ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {};
      if (given) {
        const current = ctx.store.get('campaign', given);
        const next = { ...current.data, ...patch };
        span(next.from, next.to);
        humanized(ctx, current.workspaceId!, [patch.name, patch.goal, patch.audience], [current.data.name, current.data.goal, current.data.audience], [patch.name]);
        for (const a of patch.accountIds ?? []) if (ctx.store.get('account', a).workspaceId !== current.workspaceId) throw new StoreError('invalid', 'That account belongs to another workspace.');
        const pieces = next.from !== current.data.from || next.to !== current.data.to ? { pieces: moved(ctx, current, next.from, next.to) } : {};
        ctx.store.write(ctx.actor, `Changed the campaign “${next.name}”`, (w) => w.update('campaign', current.id, { ...patch, ...pieces, ...from }));
        return overview(ctx, ctx.store.get('campaign', current.id));
      }
      const ws = workspaceOf(ctx, workspaceId);
      if (!patch.name?.trim() || !patch.goal?.trim() || !patch.from || !patch.to) throw new StoreError('invalid', 'A new campaign needs a name, what it is for (goal), and the days it runs (from, to).');
      span(patch.from, patch.to);
      for (const a of patch.accountIds ?? []) if (ctx.store.get('account', a).workspaceId !== ws) throw new StoreError('invalid', 'That account belongs to another workspace.');
      humanized(ctx, ws, [patch.name, patch.goal, patch.audience], undefined, [patch.name]);
      const made = ctx.store.write(ctx.actor, `Started the campaign “${patch.name}”`, (w) => w.create('campaign', { ...patch, ...from }, { workspaceId: ws }));
      return overview(ctx, ctx.store.get('campaign', made.id));
    },
  }),
  defineOp({
    name: 'campaign_frame', title: 'Set what ties a campaign together',
    description: 'Saves the campaign’s `thread` (one line a viewer would recognise in every piece, under 200 characters), `why` the plan is shaped as it is (two or three sentences resting on what was read; name no tool), and the `captureIds` of the sources it rests on. Do it before planning pieces, and again when the plan changes shape.',
    input: z.object({ id, thread: z.string().min(8).max(200).optional(), why: z.string().max(1200).optional(), captureIds: z.array(id).max(20).optional() }),
    run: (ctx, input) => {
      const current = ctx.store.get('campaign', input.id);
      for (const c of input.captureIds ?? []) citable(ctx, current.workspaceId!, c);
      humanized(ctx, current.workspaceId!, [input.thread, input.why], [current.data.thread, current.data.why]);
      const from = ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {};
      const patch = { ...(input.thread === undefined ? {} : { thread: input.thread }), ...(input.why === undefined ? {} : { why: input.why }), ...(input.captureIds ? { captureIds: [...new Set(input.captureIds)] } : {}) };
      ctx.store.write(ctx.actor, 'Set the campaign’s thread', (w) => w.update('campaign', current.id, { ...patch, ...from }));
      return overview(ctx, ctx.store.get('campaign', current.id));
    },
  }),
  defineOp({
    name: 'campaign_piece_save', title: 'Plan a piece of a campaign',
    description: 'Adds one piece to a campaign’s plan, or changes one (pass conceptId; only what you pass changes). The piece is an idea, so `idea` needs everything concept_save asks for, on one of the campaign’s platforms; nothing already pitched or made may be repeated. Give its `day`, its `role` and `why` it is there. To plan one in place of a piece the person turned down, set `replaces` to that piece’s conceptId. Passing the conceptId of an idea that isn’t in any campaign brings it into this plan as it is. Mark `paid` for a piece that runs as an ad. The person keeps or turns pieces down; never decide one unless they told you to (concept_decide).',
    input: z.object({ campaignId: id, conceptId: id.optional(), idea: fields.optional(), ...entry.shape }),
    run: (ctx, input) => {
      const c = ctx.store.get('campaign', input.campaignId);
      const ws = c.workspaceId!;
      const idea = (input.idea ?? {}) as Record<string, unknown>;
      const planned = c.data.pieces.find((p) => p.conceptId === input.conceptId);
      humanized(ctx, ws, [input.role, input.why], [planned?.role, planned?.why]);
      if (input.replaces) {
        const old = c.data.pieces.find((p) => p.conceptId === input.replaces);
        if (!old) throw new StoreError('invalid', `${input.replaces} isn’t a piece of this campaign.`);
        if (ctx.store.find('concept', input.replaces)?.data.status !== 'rejected') throw new StoreError('invalid', 'Only a piece the person turned down can be replaced.');
      }
      if (input.conceptId) {
        const current = ctx.store.get('concept', input.conceptId);
        const before = c.data.pieces.find((p) => p.conceptId === current.id);
        if (current.workspaceId !== ws) throw new StoreError('invalid', 'That idea belongs to another workspace.');
        if (current.data.campaignId && current.data.campaignId !== c.id) throw new StoreError('invalid', 'That idea is part of another campaign.');
        // Only a change to the idea, or an idea joining, has to match where the campaign posts; a mark or a move only has to stay in its days.
        const changes = !before || input.idea;
        // An idea the person brings in joins as it is, whatever its kind.
        checkFit(c.data, input.day, changes ? { platform: (idea.platform as string) ?? current.data.platform, accountId: idea.accountId === undefined ? current.data.accountId : idea.accountId as string | null, ...(input.idea && ctx.actor.type !== 'user' ? { format: (idea.format as string) ?? current.data.format } : {}) } : {}, before?.day);
        if (!before && !current.data.campaignId) {
          if (current.data.status === 'rejected') throw new StoreError('invalid', 'The person turned that idea down.');
          if (input.idea) throw new StoreError('invalid', 'Bring the idea into the plan first, then change it.');
          ctx.store.write(ctx.actor, 'Added an idea to a campaign', (w) => {
            tie(w, ws, current.id, c.id);
            placePiece(w, c.id, current.id, input, true);
          });
          return overview(ctx, ctx.store.get('campaign', c.id));
        }
        if (!input.idea) {
          ctx.store.write(ctx.actor, 'Moved a campaign piece', (w) => placePiece(w, c.id, current.id, input));
          return overview(ctx, ctx.store.get('campaign', c.id));
        }
        saveIdea(ctx, { id: current.id, idea }, {}, (w) => placePiece(w, c.id, current.id, input));
        return overview(ctx, ctx.store.get('campaign', c.id));
      }
      if (!input.idea) throw new StoreError('invalid', 'A new piece needs its idea.');
      checkFit(c.data, input.day, { platform: idea.platform as string, accountId: idea.accountId as string | null | undefined, format: idea.format as string });
      const saved = saveIdea(ctx, { workspaceId: ws, idea }, { campaignId: c.id }, (w, doc) => placePiece(w, c.id, doc.id, input));
      return { saved: saved.id, campaign: overview(ctx, ctx.store.get('campaign', c.id)) };
    },
  }),
  defineOp({
    name: 'campaign_piece_remove', title: 'Take a piece out of a campaign’s plan',
    description: 'Removes a piece nobody has decided yet from the plan, when the plan changes. A piece the person kept or turned down stays: its reason teaches every agent. An idea that was brought into the plan can always be taken out again; it stays as an ordinary idea.',
    input: z.object({ campaignId: id, conceptId: id }),
    run: (ctx, input) => {
      const c = ctx.store.get('campaign', input.campaignId);
      const piece = c.data.pieces.find((p) => p.conceptId === input.conceptId);
      if (!piece) throw new StoreError('not_found', 'That piece isn’t in this campaign.');
      const idea = ctx.store.find('concept', input.conceptId);
      if (idea && !piece.joined && idea.data.status !== 'new') throw new StoreError('invalid', idea.data.status === 'accepted' ? 'The person kept that piece. Ask them before taking it out.' : 'The person turned that piece down; it stays so its reason is kept.');
      ctx.store.write(ctx.actor, 'Took a piece out of the plan', (w) => {
        if (idea && piece.joined) tie(w, c.workspaceId!, idea.id, null);
        else if (idea) w.remove(idea.id);
        w.update('campaign', c.id, (d) => ({ ...d, pieces: d.pieces.filter((p) => p.conceptId !== input.conceptId) }));
      });
      return overview(ctx, ctx.store.get('campaign', c.id));
    },
  }),
  defineOp({
    name: 'campaign_remove', title: 'Remove a campaign', guarded: true,
    description: 'Deletes a campaign started by mistake, with the pieces nobody decided. Pieces kept or turned down stay as ordinary ideas. To put a finished one away, archive it with campaign_save.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed a campaign', (w) => {
      const c = w.get('campaign', input.id);
      const ideas = w.list('concept', c.workspaceId!);
      for (const p of c.data.pieces) {
        const idea = ideas.find((i) => i.id === p.conceptId);
        if (!idea) continue;
        if (idea.data.status === 'new' && !p.joined) w.remove(idea.id);
        else w.update('concept', idea.id, { campaignId: null });
      }
      for (const project of w.list('project', c.workspaceId!).filter((p) => p.data.campaignId === c.id)) w.update('project', project.id, { campaignId: null });
      w.remove(c.id);
      return { removed: c.id };
    }),
  }),
];
