// When finished pieces go out, what to do once they have, and what came of it. Posting itself stays with
// the person: the studio never posts anywhere.
import { z } from 'zod';

import { checkin, id, plan, platform, slot, type Data, type Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { StoreError, type Writer } from '../store/store.ts';
import { humanized } from './humanized.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';

const brief = (doc: Doc) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });
const isAgent = (ctx: OpContext) => ctx.actor.type !== 'user';
const HOUR = 3_600_000;
/** Two posts under one name closer than this crowd each other out. */
export const APART_HOURS = 20;

const zoneOf = (ctx: OpContext, workspaceId: string) => ctx.store.get('workspace', workspaceId).data.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
const local = (at: string, timeZone: string) => {
  try {
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(at));
  } catch {
    return at;
  }
};

function moment(given: string): string {
  const at = new Date(given);
  if (Number.isNaN(at.getTime()) || !/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(given)) throw new StoreError('invalid', 'Give the time as a full date and time with its offset, for example 2026-03-07T09:30:00-05:00.');
  if (!/(Z|[+-]\d{2}:?\d{2})$/.test(given)) throw new StoreError('invalid', 'Say which offset that time is in, for example 2026-03-07T09:30:00-05:00.');
  return at.toISOString();
}

const step = z.object({
  id: z.string().max(80).optional(),
  offsetHours: z.number().min(0).max(2000).describe('Hours after it goes live.'),
  action: z.string().min(1).max(400),
  reason: z.string().max(600).default('').describe('Why then, from research if you have it.'),
  checkin: z.boolean().default(false).describe('True when this is the moment to paste an analytics screenshot.'),
});

const STARTING = [
  { offsetHours: 0.5, action: 'Reply to the first comments', reason: 'A starting point until research says otherwise.', checkin: false },
  { offsetHours: 72, action: 'Check in: paste a screenshot of the post’s insights', reason: 'A starting point until research says otherwise.', checkin: true },
];

const stepId = () => `st_${Math.random().toString(36).slice(2, 10)}`;
const withIds = (steps: Array<z.infer<typeof step>>, before: Data<'slot'>['after']) => steps.map((s) => {
  const was = before.find((b) => b.id === s.id);
  return { ...s, id: was?.id ?? stepId(), done: was?.done ?? false };
});

const open = (s: Doc<'slot'>) => s.data.status === 'proposed' || s.data.status === 'scheduled';
const titleOf = (ctx: OpContext, projectId: string) => ctx.store.find('project', projectId)?.data.title ?? 'A removed piece';

/** Keeps a posted slot’s check-ins in step with its plan: one for each step that asks, due when it says. */
function plantCheckins(w: Writer, s: Doc<'slot'>) {
  const have = w.list('checkin', s.workspaceId).filter((c) => c.data.slotId === s.id);
  const steps = s.data.postedAt ? s.data.after.filter((a) => a.checkin) : [];
  const dueAt = (hours: number) => new Date(Date.parse(s.data.postedAt!) + hours * HOUR).toISOString();
  for (const c of have) {
    const step = steps.find((a) => a.id === c.data.stepId);
    // Nobody has started it, and nothing asks for it any more.
    if (c.data.status === 'waiting' && !c.data.screenshot && (!step || step.done)) w.remove(c.id);
    else if (step && c.data.status !== 'done' && c.data.dueAt !== dueAt(step.offsetHours)) w.update('checkin', c.id, { dueAt: dueAt(step.offsetHours) });
  }
  for (const step of steps) {
    if (!step.done && !have.some((c) => c.data.stepId === step.id)) w.create('checkin', { slotId: s.id, stepId: step.id, dueAt: dueAt(step.offsetHours) }, { workspaceId: s.workspaceId });
  }
}

/** How close an agent may put two posts of one account on one platform: closer only where the plan asks for it. */
function apartFor(ctx: OpContext, workspaceId: string, accountId: string | null, on: Data<'slot'>['platform']) {
  const weekly = ctx.store.list('plan', workspaceId).find((p) => p.workspaceId === workspaceId && p.data.accountId === accountId && p.data.platform === on)?.data.perWeek ?? 0;
  return weekly > 7 ? Math.max(1, Math.floor((168 / weekly) * 0.8)) : APART_HOURS;
}

/** A piece taken back from final no longer has anything waiting to go out. */
export function unschedule(w: Writer, project: Doc<'project'>) {
  for (const s of w.list('slot', project.workspaceId)) if (s.data.projectId === project.id && open(s)) w.remove(s.id);
}

/** A campaign piece goes out on the day its campaign planned, unless the person says otherwise. */
function plannedFor(ctx: OpContext, p: Doc<'project'>) {
  const c = p.data.campaignId ? ctx.store.find('campaign', p.data.campaignId) : null;
  const planned = c?.data.pieces.find((x) => x.conceptId === p.data.conceptId);
  return c && planned ? { campaign: { id: c.id, name: c.data.name, plannedDay: planned.day, role: planned.role } } : {};
}

export const scheduleOps: Op[] = [
  defineOp({
    name: 'schedule_get', title: 'Read the schedule', readOnly: true,
    description: 'The schedule of a workspace: each slot with its piece, account and local time; finished pieces that have no time yet; the posting plan; check-ins; and the workspace’s time zone and now.',
    input: z.object({ workspaceId: id.optional() }),
    run: (ctx, input) => {
      const ws = workspaceOf(ctx, input.workspaceId);
      const timeZone = zoneOf(ctx, ws);
      const slots = ctx.store.list('slot', ws).filter((s) => s.workspaceId === ws);
      const accounts = ctx.store.list('account', ws).filter((a) => a.workspaceId === ws);
      const projects = ctx.store.list('project', ws).filter((p) => p.workspaceId === ws);
      const name = (accountId: string | null) => accounts.find((a) => a.id === accountId)?.data.name ?? '';
      return {
        timeZone, now: new Date().toISOString(), nowLocal: local(new Date().toISOString(), timeZone),
        mode: ctx.store.get('workspace', ws).data.scheduling === 'ask' ? 'The person approves each time you pick.' : 'You schedule finished pieces.',
        slots: slots.sort((a, b) => a.data.at.localeCompare(b.data.at)).map((s) => ({ ...brief(s), local: local(s.data.at, timeZone), piece: titleOf(ctx, s.data.projectId), account: name(s.data.accountId) })),
        unscheduled: projects.filter((p) => p.data.stage === 'done' && !slots.some((s) => s.data.projectId === p.id && s.data.status !== 'skipped'))
          .map((p) => ({ projectId: p.id, piece: p.data.title, platform: p.data.platform, format: p.data.format, accountId: p.data.accountId, account: name(p.data.accountId), ...plannedFor(ctx, p) })),
        plan: ctx.store.list('plan', ws).filter((p) => p.workspaceId === ws).map((p) => ({ ...brief(p), account: name(p.data.accountId) })),
        checkins: ctx.store.list('checkin', ws).filter((c) => c.workspaceId === ws).map(brief),
      };
    },
  }),
  defineOp({
    name: 'slot_save', title: 'Schedule a piece',
    description: `Puts a finished piece on the schedule, or moves it (pass projectId, or the slot’s id). Read schedule_get, strategy_get and the posting plan first. Pick a time that suits the account and platform, keep posts of one account on one platform at least ${APART_HOURS} hours apart (closer only where the posting plan asks for more than one a day), pick within the next 14 days unless the person named a date, and give the reason in two short sentences at most (under 300 characters), naming what it rests on; if it is a rule of thumb, say so. The rest belongs in your reply. \`after\` is the plan once it is live: a few steps timed from then, each with why, marking with checkin when to paste an analytics screenshot. Leave \`after\` out to keep what is there.`,
    input: z.object({
      id: id.optional(), projectId: id.optional(),
      at: z.string().max(40).optional().describe('Date and time with offset, e.g. 2026-03-07T09:30:00-05:00.'),
      reason: z.string().max(300).optional(),
      after: z.array(step).max(12).optional(),
      approve: z.boolean().optional().describe('The person’s yes to a proposed time.'),
      revert: z.boolean().optional().describe('The person putting back the time an agent moved it from.'),
    }),
    run: (ctx, input) => {
      const named = input.id ? ctx.store.get('slot', input.id) : null;
      const projectId = named?.data.projectId ?? input.projectId;
      if (!projectId) throw new StoreError('invalid', 'Say which piece: pass projectId.');
      const project = ctx.store.get('project', projectId);
      const ws = project.workspaceId!;
      const current = named ?? ctx.store.list('slot', ws).find((s) => s.data.projectId === project.id && open(s)) ?? null;
      if (current?.data.status === 'posted' && (input.at || input.approve || input.revert)) throw new StoreError('conflict', 'That one has gone out. Its time stays as it was.');
      if (!current && !project.data.finalVersionId) throw new StoreError('invalid', 'A piece gets a time once its final is picked.');
      if (input.approve && isAgent(ctx)) throw new StoreError('invalid', 'Only the person approves a proposed time.');
      if (input.revert && isAgent(ctx)) throw new StoreError('invalid', 'Only the person puts a time back.');
      const back = input.revert ? current?.data.previous : null;
      if (input.revert && !back) throw new StoreError('conflict', 'There is no earlier time to go back to.');
      const at = back ? back.at : input.at ? moment(input.at) : current?.data.at;
      if (!at) throw new StoreError('invalid', 'Say when: pass at.');
      const moved = at !== current?.data.at;
      if (isAgent(ctx) && moved) {
        if (Date.parse(at) < Date.now()) throw new StoreError('invalid', 'That time has passed. schedule_get says what time it is.');
        if (!input.reason?.trim()) throw new StoreError('invalid', 'Say why that time: pass reason.');
        const apart = apartFor(ctx, ws, project.data.accountId, project.data.platform);
        const near = ctx.store.list('slot', ws).find((s) => s.id !== current?.id && s.data.status !== 'skipped'
          && s.data.accountId === project.data.accountId && s.data.platform === project.data.platform
          && Math.abs(Date.parse(s.data.at) - Date.parse(at)) < apart * HOUR);
        if (near) throw new StoreError('conflict', `“${titleOf(ctx, near.data.projectId)}” goes out under the same name on ${PLATFORM_LABEL[project.data.platform]} at ${local(near.data.at, zoneOf(ctx, ws))}. Keep them ${apart} hours apart.`);
      }
      const said = (steps?: Array<{ action: string; reason?: string }>) => (steps ?? []).map((a) => [a.action, a.reason]);
      humanized(ctx, ws, [input.reason, said(input.after)], [current?.data.reason, said(current?.data.after)]);
      const asks = ctx.store.get('workspace', ws).data.scheduling === 'ask';
      // A time the person set is theirs: an agent moving it only puts the new one to them.
      const theirs = current?.data.by === 'user' || current?.data.previous?.by === 'user';
      const status: Data<'slot'>['status'] = current?.data.status === 'posted' ? 'posted'
        : input.approve || (!isAgent(ctx) && moved) ? 'scheduled'
        : isAgent(ctx) && moved ? (asks || theirs ? 'proposed' : 'scheduled')
        : current?.data.status ?? 'scheduled';
      const was = current?.data;
      const previous = isAgent(ctx) && moved && was ? (was.status === 'proposed' && was.previous ? was.previous : { at: was.at, by: was.by, reason: was.reason })
        : moved || input.approve ? null : was?.previous ?? null;
      const next = slot.parse({
        ...current?.data,
        projectId: project.id, versionId: was?.status === 'posted' ? was.versionId : project.data.finalVersionId ?? was?.versionId ?? null,
        accountId: project.data.accountId, platform: project.data.platform,
        at, status, previous,
        by: back ? back.by : moved ? (isAgent(ctx) ? 'agent' : 'user') : current!.data.by,
        // A reason belongs to the time it was given for.
        reason: back ? back.reason : input.reason?.trim() ?? (moved ? '' : current!.data.reason),
        after: input.after ? withIds(input.after, current?.data.after ?? []) : current?.data.after ?? withIds(STARTING, []),
      });
      const when = local(at, zoneOf(ctx, ws));
      return ctx.store.write(ctx.actor, `${!current ? 'Scheduled' : moved ? 'Moved' : 'Changed the plan for'} “${project.data.title}”${moved ? ` to ${when}` : ''}`, (w) => {
        const doc = current ? w.update('slot', current.id, next) : w.create('slot', next, { workspaceId: ws });
        if (doc.data.status === 'posted' && input.after) plantCheckins(w, doc);
        return { ...brief(doc), local: when };
      });
    },
  }),
  defineOp({
    name: 'slot_remove', title: 'Take off the schedule', guarded: true,
    description: 'Unschedules a piece that has not gone out. It stays finished.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const current = ctx.store.get('slot', input.id);
      if (current.data.status === 'posted') throw new StoreError('conflict', 'That one has gone out. It stays on the schedule as a record.');
      return ctx.store.write(ctx.actor, `Unscheduled “${titleOf(ctx, current.data.projectId)}”`, (w) => (w.remove(current.id), { removed: current.id }));
    },
  }),
  defineOp({
    name: 'slot_posted', title: 'Mark as posted', asksPerson: true,
    description: 'Records that the person posted a piece, with when and the link if known. Pass the slot’s id, or the piece’s id if it never had a time. The studio posts nowhere, and only the person knows what went out: when you call it, they are asked to confirm. Its after-post plan and check-ins start from then. `undo` takes a mistaken mark back.',
    input: z.object({ id, at: z.string().max(40).optional(), url: z.string().max(1000).optional(), undo: z.boolean().optional(),
      versionId: id.optional().describe('The approved version visible in Final when marking it posted.'),
    }),
    run: (ctx, input) => {
      const piece = ctx.store.any(input.id)?.kind === 'project' ? ctx.store.get('project', input.id) : null;
      const found = piece ? ctx.store.list('slot', piece.workspaceId!).find((s) => s.data.projectId === piece.id && s.data.status !== 'skipped') : ctx.store.get('slot', input.id);
      // A piece reopened after it went out keeps its post, which can still be corrected.
      if (piece && !found && !piece.data.finalVersionId) throw new StoreError('invalid', 'A piece is marked posted once its final is approved.');
      const by = ctx.actor.type === 'user' ? 'user' as const : 'agent' as const;
      // Posted without ever having had a time: it gets one, the time it went out.
      const current = found ?? { id: '', workspaceId: piece!.workspaceId, data: slot.parse({ projectId: piece!.id, versionId: piece!.data.finalVersionId, accountId: piece!.data.accountId, platform: piece!.data.platform, at: input.at ? moment(input.at) : new Date().toISOString(), status: 'scheduled', by, after: withIds(STARTING, []) }) };
      const project = ctx.store.get('project', current.data.projectId);
      if (input.url && !/^https?:\/\//i.test(input.url)) throw new StoreError('invalid', 'The link to the post starts with http.');
      const was = current.data.status === 'posted';
      if (!was && input.versionId && input.versionId !== project.data.finalVersionId) {
        throw new StoreError('conflict', 'The approved version changed. Review it before marking this piece posted.');
      }
      if (input.undo && !was) throw new StoreError('conflict', 'That one isn’t marked posted.');
      if (input.undo && ctx.store.list('checkin', current.workspaceId!).some((c) => c.data.slotId === current.id && c.data.status === 'done')) {
        throw new StoreError('conflict', 'Its numbers are confirmed, so it stays marked posted. Change the time or the link instead.');
      }
      const postedAt = input.undo ? null : input.at ? moment(input.at) : current.data.postedAt ?? new Date().toISOString();
      if (postedAt && Date.parse(postedAt) > Date.now() + 5 * 60_000) throw new StoreError('invalid', 'That is still to come. Mark it once it is out.');
      const url = input.undo ? '' : input.url ?? current.data.postUrl;
      const versionId = (input.undo ? project.data.finalVersionId : was ? null : input.versionId) ?? current.data.versionId;
      return ctx.store.write(ctx.actor, `${input.undo ? 'Took back the posted mark on' : was ? 'Updated the post of' : 'Marked posted:'} “${project.data.title}”`, (w) => {
        const held = found ?? w.create('slot', current.data, { workspaceId: project.workspaceId });
        const doc = w.update('slot', held.id, { status: input.undo ? 'scheduled' : 'posted', postedAt, postUrl: url, previous: null,
          versionId, ...(input.undo ? { after: current.data.after.map((a) => ({ ...a, done: false })) } : {}) });
        if (input.undo) for (const c of w.list('checkin', current.workspaceId!).filter((c) => c.data.slotId === held.id)) w.remove(c.id);
        else plantCheckins(w, doc);
        const records = w.list('record', project.workspaceId).filter((r) => r.data.targetId === project.id);
        const mine = was ? records.find((r) => r.data.status === 'posted' && r.data.at === current.data.postedAt) : undefined;
        if (input.undo) {
          if (mine) w.remove(mine.id);
          w.update('project', project.id, { record: records.filter((r) => r.id !== mine?.id).at(-1)?.data.status ?? 'not_sent' });
        } else if (mine) {
          w.update('record', mine.id, { at: postedAt!, note: url });
        } else {
          w.update('project', project.id, { record: 'posted' });
          w.create('record', { targetKind: 'project', targetId: project.id, status: 'posted', channel: PLATFORM_LABEL[current.data.platform], note: url, by, at: postedAt! }, { workspaceId: project.workspaceId });
        }
        return brief(doc);
      });
    },
  }),
  defineOp({
    name: 'slot_step', title: 'Tick off an after-post step',
    description: 'Marks one step of a slot’s after-post plan done or not.',
    input: z.object({ slotId: id, stepId: z.string().max(80), done: z.boolean() }),
    run: (ctx, input) => {
      const current = ctx.store.get('slot', input.slotId);
      if (!current.data.after.some((a) => a.id === input.stepId)) throw new StoreError('not_found', 'That step is not in this plan.');
      return ctx.store.write(ctx.actor, input.done ? 'Ticked off a step' : 'Reopened a step', (w) => {
        const doc = w.update('slot', current.id, { after: current.data.after.map((a) => (a.id === input.stepId ? { ...a, done: input.done } : a)) });
        if (doc.data.status === 'posted') plantCheckins(w, doc);
        return brief(doc);
      });
    },
  }),
  defineOp({
    name: 'checkin_screenshot', title: 'Add an analytics screenshot',
    description: 'Puts a screenshot of a post’s insights on a check-in, ready to be read.',
    input: z.object({ id, media: id }),
    run: (ctx, input) => {
      const current = ctx.store.get('checkin', input.id);
      const file = ctx.media.get(input.media);
      if (!file.mime.startsWith('image/')) throw new StoreError('invalid', `${file.name} is not a picture.`);
      if (current.data.status === 'done') throw new StoreError('conflict', 'That check-in is finished.');
      return ctx.store.write(ctx.actor, 'Added an analytics screenshot', (w) => brief(w.update('checkin', current.id, { screenshot: file.id, status: 'reading', metrics: [], lessons: [] })));
    },
  }),
  defineOp({
    name: 'checkin_read', title: 'Report what a screenshot shows', agentOnly: true,
    description: 'What you read from a check-in’s screenshot (look with media_view). Record only numbers actually visible, exactly as shown. `expected` is what was predicted for it, if anything was; leave it empty and the verdict unknown otherwise. `lessons` are one to three things to do differently or keep, each one short sentence (under 200 characters) resting on a number here; none is better than a guess. The person checks it before it counts.',
    input: z.object({ id, metrics: z.array(checkin.shape.metrics.unwrap().element).max(24), lessons: z.array(z.string().min(1).max(600)).max(3).default([]) }),
    run: (ctx, input) => {
      const current = ctx.store.get('checkin', input.id);
      if (!current.data.screenshot) throw new StoreError('invalid', 'There is no screenshot on that check-in yet.');
      if (current.data.status === 'done') throw new StoreError('conflict', 'The person has confirmed that one.');
      return ctx.store.write(ctx.actor, 'Read an analytics screenshot', (w) => brief(w.update('checkin', current.id, { metrics: input.metrics, lessons: input.lessons, status: 'review' })));
    },
  }),
  defineOp({
    name: 'checkin_confirm', title: 'Confirm a check-in', personOnly: true,
    description: 'The person confirms the numbers, corrected if need be. The lessons become team notes every agent follows.',
    input: z.object({ id, metrics: checkin.shape.metrics.unwrap().optional(), lessons: z.array(z.string().min(1).max(600)).max(3).optional() }),
    run: (ctx, input) => {
      const current = ctx.store.get('checkin', input.id);
      if (current.data.status === 'done') throw new StoreError('conflict', 'That check-in is already confirmed.');
      const held = ctx.store.get('slot', current.data.slotId);
      const metrics = input.metrics ?? current.data.metrics;
      const lessons = input.lessons ?? current.data.lessons;
      if (!metrics.length) throw new StoreError('invalid', 'There are no numbers to confirm yet.');
      const project = ctx.store.get('project', held.data.projectId);
      return ctx.store.write(ctx.actor, `Confirmed a check-in on “${project.data.title}”`, (w) => {
        for (const text of lessons) {
          w.create('note', { scope: 'workspace', topic: 'other', text, source: `Check-in on “${project.data.title.slice(0, 120)}” (${FORMAT_LABEL[project.data.format].toLowerCase()}, ${PLATFORM_LABEL[project.data.platform]})` }, { workspaceId: project.workspaceId });
        }
        w.update('slot', held.id, { after: held.data.after.map((a) => (a.id === current.data.stepId ? { ...a, done: true } : a)) });
        return brief(w.update('checkin', current.id, { metrics, lessons, status: 'done' }));
      });
    },
  }),
  defineOp({
    name: 'plan_save', title: 'Set the posting plan', guarded: true,
    description: 'How often an account posts on a platform and at which times (day 0 is Sunday, time as 09:30), with the reason and what it rests on. One plan per account and platform.',
    input: z.object({ workspaceId: id.optional(), accountId: id, platform, perWeek: plan.shape.perWeek, times: z.array(z.object({ day: z.number().int().min(0).max(6), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) })).max(14).default([]), reason: z.string().max(900).default('') }),
    run: (ctx, input) => {
      const ws = workspaceOf(ctx, input.workspaceId);
      const who = ctx.store.get('account', input.accountId);
      if (who.workspaceId !== ws) throw new StoreError('invalid', 'That account belongs to another workspace.');
      if (isAgent(ctx) && !input.reason.trim()) throw new StoreError('invalid', 'Say why: pass reason.');
      const { workspaceId: _, ...data } = input;
      const current = ctx.store.list('plan', ws).find((p) => p.workspaceId === ws && p.data.accountId === who.id && p.data.platform === input.platform);
      return ctx.store.write(ctx.actor, `Set how often ${who.data.name} posts on ${PLATFORM_LABEL[input.platform]}`, (w) => brief(current ? w.update('plan', current.id, data) : w.create('plan', data, { workspaceId: ws })));
    },
  }),
];
