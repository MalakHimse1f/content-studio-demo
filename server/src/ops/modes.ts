// Making a new workflow with a mode. A mode is a workflow on the shelf `modes`: it studies what the person gives,
// lays what it learned out on a canvas (the breakdown), takes their comments, and drafts only when they ask. The
// breakdown is one record per go. Comments follow the rule the rest of the studio has: they are saved and wait,
// one press of Act hands all of them to the mode's own step for comments, and every one is closed with what happened.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import { BASES, id, workflowKey, type Breakdown, type BreakdownItem, type Doc } from '@studio/shared/domain';
import { KNOWLEDGE, knowledge } from '@studio/shared/knowledge';
import { blankMode, isShippedMode, lookStep, modeMissing, reviseStep } from '@studio/shared/modes';
import { timesUsual } from '@studio/shared/research';
import { modesFor, workflowsFor } from '@studio/shared/workflows';
import { frameAt } from '../research/video.ts';
import { now, StoreError, type Store } from '../store/store.ts';
import type { Runner } from '../workflows/runner.ts';
import { defineOp, workspaceOf, type Op, type OpContext, type Registry } from './registry.ts';

type Session = Doc<'breakdown'>;
const SYSTEM = { type: 'system' as const };
const LINKS = /https?:\/\/[^\s<>"')\]]+/g;
const slug = z.string().regex(/^[a-z0-9-]{1,40}$/);
const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() };
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const words = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function sessionOf(ctx: OpContext, breakdownId: string): Session {
  const found = ctx.store.get('breakdown', breakdownId);
  if (ctx.workspaceId && found.workspaceId !== ctx.workspaceId) throw new StoreError('invalid', 'That breakdown belongs to another brand.');
  return found;
}

/** The breakdown an agent means: the one it names, or the one the step it is running now belongs to. */
function mine(ctx: OpContext, breakdownId?: string): Session {
  if (breakdownId) return sessionOf(ctx, breakdownId);
  const at = ctx.threadId ? ctx.runner.stepFor(ctx.threadId) : null;
  const found = at ? ctx.store.list('breakdown', at.run.workspaceId).find((b) => b.data.runId === at.run.id) : null;
  if (!found) throw new StoreError('invalid', 'Say which breakdown: pass breakdownId.');
  return found;
}

const change = (store: Store, breakdownId: string, summary: string, work: (data: Breakdown) => void, actor: OpContext['actor'] = SYSTEM) =>
  store.write(actor, summary, (w) => w.update('breakdown', breakdownId, (data) => (work(data), data)));

/** A key for the draft, from what was asked for, taken by no workflow here. */
function draftKeyFor(ctx: OpContext, workspaceId: string, from: string): string {
  const taken = new Set([...workflowsFor(ctx.store.list('workflow', workspaceId), workspaceId).map((w) => w.key), ...ctx.store.list('workflow', workspaceId).map((d) => d.data.key),
    ...ctx.store.list('breakdown', workspaceId).flatMap((b) => b.data.draftKey ?? [])]);
  const stem = words(from.split(/\s+/).slice(0, 6).join(' ')).slice(0, 48).replace(/-+$/, '') || 'new-workflow';
  for (let n = 1; ; n++) {
    const key = n === 1 ? (stem.length >= 2 ? stem : `workflow-${stem}`) : `${stem}-${n}`;
    if (!taken.has(key)) return key;
  }
}

/** One comment as the agent is told it. */
const told = (b: Breakdown, c: Breakdown['comments'][number], n: number) => {
  const item = c.itemId ? b.items.find((i) => i.id === c.itemId) : null;
  return `${n}. Comment ${c.id}${item ? `, on the item ${item.id} (“${item.title || item.text.slice(0, 80)}”)` : c.itemId ? ', on an item that is no longer there' : ', on the breakdown as a whole'}: "${c.text}"`;
};

/** A source as the canvas and the agent see it: what the studio read, numbers included, and what it could not. */
function sourceOf(ctx: OpContext, captureId: string) {
  const doc = ctx.store.find('capture', captureId);
  if (!doc) return null;
  const c = doc.data;
  return { id: doc.id, title: c.title || c.url, url: c.url, account: c.account, platform: c.platform, kind: c.kind, status: c.status, durationSec: c.durationSec, stats: c.stats, timesUsual: timesUsual(c), missing: c.missing, needsSignIn: c.needsSignIn };
}

/** The real frame of a source at a moment: taken by the studio from the video it holds. */
async function frameOf(ctx: OpContext, capture: Doc<'capture'>, at: number | null): Promise<string | null> {
  const c = capture.data;
  if (!c.video || at === null) return c.thumb ?? c.frames[0]?.media ?? c.sheet ?? null;
  const held = c.frames.find((f) => Math.abs(f.t - at) < 0.05);
  if (held) return held.media;
  const dir = fs.mkdtempSync(path.join(ctx.config.workDir, 'breakdown-'));
  try {
    const out = path.join(dir, 'frame.jpg');
    const t = Math.min(at, Math.max(0, (c.durationSec ?? at) - 0.1));
    if (!(await frameAt(await ctx.media.local(c.video), t, out, AbortSignal.timeout(60_000)))) return null;
    return (await ctx.media.addFile(out, `${capture.id}-${at}s.jpg`, [c.video])).id;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const itemIn = z.object({
  id: slug, group: slug, kind: z.enum(['point', 'frame', 'sticky', 'question', 'gap']),
  title: z.string().max(160).default(''), text: z.string().max(1500).default(''),
  basis: z.enum(BASES).describe('How you know it: seen, heard, read, measured, told (the person said it) or inferred (your own reading).'),
  at: z.number().min(0).optional().describe('Seconds into the video.'), to: z.number().min(0).optional(),
  source: id.optional().describe('A frame: the source it is from. With `at`, the studio takes that exact frame of the video itself.'),
  media: id.optional().describe('A frame: a picture the studio already holds, such as one the person attached.'),
  about: slug.optional().describe('The id of the item this one is about. An arrow is drawn to it.'),
  spot: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional().describe('Where on that item’s picture the arrow lands, from the top left.'),
  options: z.array(z.string().min(1).max(200)).max(8).default([]),
});

/** Ends a round: comments nobody closed are closed for it, or wait again when it was cut short. */
function endRound(store: Store, session: Session, how: 'done' | 'failed' | 'stopped'): void {
  const round = session.data.rounds.find((r) => r.status === 'acting');
  if (!round) return;
  change(store, session.id, how === 'done' ? 'Finished acting on the comments' : 'Stopped acting on the comments', (data) => {
    const r = data.rounds.find((x) => x.n === round.n)!;
    const taken = data.comments.filter((c) => r.commentIds.includes(c.id));
    if (how === 'done') {
      for (const c of taken) if (c.state === 'acting') Object.assign(c, { state: 'done', outcome: 'no-change', outcomeNote: 'The agent finished without saying what happened to this one. Ask again if it still matters.' });
      const done = taken.filter((c) => c.outcome === 'done').length;
      r.status = 'done';
      r.summary = taken.length ? `${done} done, ${taken.length - done} no change.` : 'Your answers were taken in.';
    } else {
      for (const c of taken) if (c.state === 'acting') Object.assign(c, { state: 'pending', round: null });
      r.status = 'stopped';
      r.summary = how === 'stopped' ? 'Stopped. Your comments are saved.' : 'The agent could not finish this round. Your comments are saved.';
    }
    r.endedAt = now();
  });
}

/** Listens for a mode's step for comments ending, and for the draft being saved or thrown away. */
export function attachModes(deps: { store: Store; runner: Runner; registry: Registry }): () => void {
  const { store, runner, registry } = deps;
  const offStep = runner.onSettled((run, step, how) => {
    const session = store.list('breakdown', run.workspaceId).find((b) => b.data.runId === run.id);
    if (session && step.on === 'comments') endRound(store, session, how);
  });
  const offCall = registry.onCall(({ name, input, ctx }) => {
    // The draft belongs to the breakdown it was drafted from, whatever key the agent gave it.
    if (name === 'workflow_draft' && ctx.actor.type === 'agent' && ctx.threadId && typeof input.key === 'string') {
      const at = runner.stepFor(ctx.threadId);
      const from = at ? store.list('breakdown', at.run.workspaceId).find((b) => b.data.runId === at.run.id) : null;
      if (from && from.data.draftKey !== input.key) change(store, from.id, 'Linked the draft to its breakdown', (data) => { data.draftKey = input.key as string; });
      return;
    }
    if (ctx.actor.type !== 'user' || (name !== 'workflow_save' && name !== 'workflow_remove') || typeof input.key !== 'string') return;
    const workspaceId = (typeof input.workspaceId === 'string' ? input.workspaceId : null) ?? ctx.workspaceId;
    const session = workspaceId ? store.list('breakdown', workspaceId).find((b) => b.data.draftKey === input.key && !b.data.outcome) : null;
    if (!session) return;
    change(store, session.id, name === 'workflow_save' ? 'The draft was saved as a workflow' : 'The draft was thrown away', (data) => { data.outcome = name === 'workflow_save' ? 'saved' : 'dropped'; });
    const run = session.data.runId ? store.find('workflowRun', session.data.runId) : null;
    const waiting = run?.data.steps.find((s) => s.kind === 'you' && run.data.states[s.id]?.status === 'waiting' && s.ask?.answeredBy.includes(name));
    if (run && waiting) runner.answer(run.id, waiting.id, { text: name === 'workflow_save' ? 'Saved the workflow.' : 'Threw the draft away.' });
  });
  return () => { offStep(); offCall(); };
}

const brief = (b: Session) => ({ id: b.id, rev: b.rev, ...b.data });

export const modeOps: Op[] = [
  defineOp({
    name: 'mode_start', title: 'Start a new workflow with a mode', personOnly: true,
    description: 'Starts making a new workflow with one of the modes: it studies what was given, lays a breakdown out for the person to check, and drafts only when they ask. `text` holds what was typed, by the key of what the mode asks for.',
    input: z.object({
      workspaceId: id.optional(), key: workflowKey, text: z.record(z.string().max(40), z.string().max(4000)).default({}), links: z.array(z.string().min(4).max(1000)).max(8).default([]),
      media: z.array(id).max(10).default([]), knowledge: z.array(z.string().max(40)).max(14).default([]), from: z.union([workflowKey, z.literal('')]).default(''),
      shelf: z.enum(['making', 'research', 'upkeep']).default('making'), ...choice,
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const all = workflowsFor(ctx.store.list('workflow', workspaceId), workspaceId);
      const mode = modesFor(all).find((w) => w.key === input.key);
      if (!mode) throw new StoreError('not_found', `There is no mode called ${input.key} here.`);
      const start = input.from ? all.find((w) => w.key === input.from && w.shelf !== 'modes') : undefined;
      if (input.from && !start) throw new StoreError('not_found', `There is no workflow called ${input.from} to start from.`);
      const files = input.media.map((m) => ctx.media.get(m));
      const stray = files.find((f) => !f.mime.startsWith('image/') && !f.mime.startsWith('video/'));
      if (stray) throw new StoreError('invalid', `${stray.name} is not a picture or a video.`);
      const images = files.filter((f) => f.mime.startsWith('image/')).length;
      const videos = files.length - images;
      const typed = Object.values(input.text).join('\n');
      const links = [...new Set([...input.links.map((l) => l.trim()), ...(typed.match(LINKS) ?? [])])].slice(0, 8);
      const missing = modeMissing(mode.inputs, { text: input.text, links, images, videos });
      if (missing) throw new StoreError('invalid', missing);
      const wanted = (input.text.wanted ?? Object.values(input.text).find((t) => t.trim()) ?? '').trim();
      const draftKey = draftKeyFor(ctx, workspaceId, wanted || `${mode.title} workflow`);
      const reads = input.knowledge.filter((k) => knowledge(k));
      const session = ctx.store.write(ctx.actor, `Started a new workflow with “${mode.title}”`, (w) => w.create('breakdown', {
        runId: null, modeKey: mode.key, modeTitle: mode.title, given: { wanted, links, media: input.media }, draftKey,
        title: '', summary: '', sources: [], groups: [], items: [], comments: [], rounds: [], laid: 0, approvedAt: '', outcome: '',
      }, { workspaceId }));
      const inputs: Record<string, unknown> = {
        ...Object.fromEntries(Object.entries(input.text).map(([k, v]) => [k, v.trim()])), wanted, links, images, videos, files: files.length, oneFile: files.length === 1,
        media: files.map((f) => `${f.id} (${f.mime.startsWith('video/') ? `video${f.durationSec ? `, ${Math.round(f.durationSec)}s` : ''}` : 'picture'}, ${f.name})`).join('; '),
        knowledge: reads.map((k) => knowledge(k)!.call).join('; '), kinds: KNOWLEDGE.map((k) => `${k.key} (${k.name})`).join(', '),
        from: start?.key ?? '', shelf: start?.shelf ?? input.shelf, making: (start?.shelf ?? input.shelf) === 'making', draftKey, breakdownId: session.id,
        ...(files.length ? { attachments: input.media } : {}),
      };
      try {
        const { run, sent } = ctx.runner.start(mode.key, { workspaceId }, inputs, { provider: input.provider, model: input.model, effort: input.effort }, { place: `breakdown:${session.id}`, label: `New workflow: ${mode.title}`, strict: true });
        change(ctx.store, session.id, 'Started the mode', (data) => { data.runId = run.id; });
        return { id: session.id, runId: run.id, mode: mode.title, draftKey, ...(sent ?? {}) };
      } catch (error) {
        ctx.store.write(SYSTEM, 'The mode could not start', (w) => w.remove(session.id));
        throw error;
      }
    },
  }),
  defineOp({
    name: 'mode_new', title: 'Make a mode of your own', personOnly: true,
    description: 'Makes a mode for this brand: a copy of another mode to change (`from`), or a blank one with the usual five steps. The modes the studio ships are never changed, only copied.',
    input: z.object({ workspaceId: id.optional(), from: workflowKey.optional(), title: z.string().min(2).max(160).optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const all = workflowsFor(ctx.store.list('workflow', workspaceId), workspaceId);
      const source = input.from ? modesFor(all).find((w) => w.key === input.from) : undefined;
      if (input.from && !source) throw new StoreError('not_found', `There is no mode called ${input.from} here.`);
      const taken = new Set([...all.map((w) => w.key), ...ctx.store.list('workflow', workspaceId).map((d) => d.data.key)]);
      const title = input.title?.trim() || (source ? `${source.title} (yours)` : 'New mode');
      const stem = `mode-${words(title).slice(0, 40).replace(/-+$/, '') || 'mine'}`;
      let key = stem;
      for (let n = 2; taken.has(key); n++) key = `${stem}-${n}`;
      const base = source ? { purpose: source.purpose, inputs: source.inputs, steps: source.steps } : blankMode(key, title);
      return ctx.store.write(ctx.actor, source ? `Made a copy of the mode “${source.title}”` : 'Made a new mode', (w) => {
        const saved = w.create('workflow', {
          key, title, purpose: base.purpose, shelf: 'modes', fits: {}, inputs: base.inputs, steps: base.steps, from: source ? { key: source.key, rev: source.rev } : null,
          shipped: false, proposal: null, changeNote: source ? `Copied from “${source.title}”` : 'Made here', draft: false, learned: [],
        }, { workspaceId });
        return { id: saved.id, key, title, rev: saved.rev, shipped: isShippedMode(key) };
      });
    },
  }),
  defineOp({
    name: 'breakdown_save', title: 'Lay out a breakdown',
    description: 'Puts what was learned on the canvas the person reads before a workflow is drafted. `groups` sets the groups, in order. Each item is added, or replaces the item with the same id; `remove` takes items off. An item says how you know it (`basis`). A frame is a real picture from the content: pass `source` and `at` and the studio takes that frame of the video itself, or `media` for a picture it holds. A sticky points at another item with `about`. Numbers a source carries show on its card: never type them. Follow the playbook "breakdown-canvas".',
    input: z.object({
      breakdownId: id.optional(), title: z.string().max(200).optional(), summary: z.string().max(1500).optional(),
      sources: z.array(id).max(12).optional().describe('The sources you read for it (capture ids).'),
      groups: z.array(z.object({ id: slug, title: z.string().min(1).max(80), says: z.string().max(300).default('') })).max(12).optional(),
      items: z.array(itemIn).max(80).default([]), remove: z.array(slug).max(160).default([]),
    }),
    run: async (ctx, input) => {
      const session = mine(ctx, input.breakdownId);
      const b = session.data;
      const workspaceId = session.workspaceId!;
      const sources = input.sources ?? b.sources;
      for (const s of sources) if (ctx.store.find('capture', s)?.workspaceId !== workspaceId) throw new StoreError('not_found', `There is no source ${s} here. Pass the ids capture_url or capture_import gave you.`);
      const groups = input.groups ?? b.groups;
      const known = new Set(groups.map((g) => g.id));
      const strayGroup = [...b.items.filter((i) => !input.remove.includes(i.id) && !input.items.some((n) => n.id === i.id)), ...input.items].find((i) => !known.has(i.group));
      if (strayGroup) throw new StoreError('invalid', `The item ${strayGroup.id} is in the group ${strayGroup.group}, which is not one of the groups (${[...known].join(', ') || 'none yet: pass `groups`'}).`);
      const notSaved: Array<{ id: string; why: string }> = [];
      const next = new Map(b.items.filter((i) => !input.remove.includes(i.id)).map((i) => [i.id, i]));
      let frames = 0;
      for (const item of input.items) {
        const was = next.get(item.id);
        let media: string | null = null;
        if (item.kind === 'frame') {
          const source = item.source ? ctx.store.find('capture', item.source) : null;
          if (item.source && source?.workspaceId !== workspaceId) { notSaved.push({ id: item.id, why: `There is no source ${item.source} here.` }); continue; }
          const held = item.media ? ctx.media.find(item.media) : null;
          if (item.media && !held?.mime.startsWith('image/')) { notSaved.push({ id: item.id, why: `${item.media} is not a picture the studio holds.` }); continue; }
          media = held?.id ?? (source ? await frameOf(ctx, source, item.at ?? null).catch(() => null) : null);
          if (!media) { notSaved.push({ id: item.id, why: 'A frame needs a real picture: pass `source` (and `at` for a video), or `media`. No picture could be taken for this one.' }); continue; }
          frames++;
        }
        if (!item.title.trim() && !item.text.trim() && item.kind !== 'frame') { notSaved.push({ id: item.id, why: 'It says nothing: give it a title or text.' }); continue; }
        const { source: _source, media: _media, ...rest } = item;
        next.set(item.id, { ...rest, media, at: item.at ?? null, to: item.to ?? null, about: item.about ?? null, spot: item.spot ?? null, answer: was?.kind === 'question' ? was.answer : '', answerSent: was?.kind === 'question' ? was.answerSent : false });
      }
      // An arrow needs something to land on.
      const items: BreakdownItem[] = [...next.values()].map((i) => (i.about && (!next.has(i.about) || i.about === i.id) ? { ...i, about: null, spot: null } : i));
      if (items.length > 160) throw new StoreError('invalid', 'That is more than 160 items. Take some off with `remove`.');
      const saved = change(ctx.store, session.id, b.laid ? 'Changed the breakdown' : 'Laid out the breakdown', (data) => {
        if (input.title !== undefined) data.title = input.title;
        if (input.summary !== undefined) data.summary = input.summary;
        data.sources = sources;
        data.groups = groups;
        data.items = items;
        data.laid += 1;
      }, ctx.actor);
      const inferred = items.filter((i) => i.basis === 'inferred').length;
      return {
        id: saved.id, groups: groups.length, items: items.length, frames: items.filter((i) => i.kind === 'frame').length, framesTaken: frames, inferred,
        questions: items.filter((i) => i.kind === 'question').length, ...(notSaved.length ? { notSaved, fix: 'Those items were not saved. Put right what is said and save only them again.' } : {}),
        next: 'The person reads it on the canvas, comments and answers. Nothing is drafted until they ask.',
      };
    },
  }),
  defineOp({
    name: 'breakdown_get', title: 'Read a breakdown', readOnly: true,
    description: 'The canvas as it stands: its groups and items, the person’s answers to the questions, every comment and how it ended, and the sources with the numbers the studio read.',
    input: z.object({ breakdownId: id.optional() }),
    run: (ctx, input) => {
      const session = mine(ctx, input.breakdownId);
      const b = session.data;
      return {
        id: session.id, mode: b.modeTitle, given: b.given, title: b.title, summary: b.summary, approved: Boolean(b.approvedAt), draftKey: b.draftKey,
        sources: b.sources.flatMap((s) => sourceOf(ctx, s) ?? []),
        groups: b.groups.map((g) => ({ ...g, items: b.items.filter((i) => i.group === g.id).map(({ answerSent: _sent, ...i }) => i) })),
        answers: b.items.filter((i) => i.kind === 'question').map((i) => ({ id: i.id, question: i.title || i.text, answer: i.answer || '(not answered)' })),
        comments: b.comments.map((c) => ({ id: c.id, on: c.itemId, text: c.text, state: c.state, outcome: c.outcome, note: c.outcomeNote })),
      };
    },
  }),
  defineOp({
    name: 'breakdown_comment', title: 'Save a comment on a breakdown', personOnly: true,
    description: 'Saves a comment on one item of a breakdown, or on the whole of it. It waits with the others: nothing starts until the person presses Act. With `commentId`, changes the words of a comment still waiting.',
    input: z.object({ breakdownId: id, commentId: slug.optional(), itemId: slug.optional(), text: z.string().min(1).max(2000) }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const text = input.text.trim();
      if (!text) throw new StoreError('invalid', 'Write a comment first.');
      const current = input.commentId ? session.data.comments.find((c) => c.id === input.commentId) : null;
      if (input.commentId && !current) throw new StoreError('not_found', 'That comment is gone.');
      if (current && current.state !== 'pending') throw new StoreError('conflict', current.state === 'acting' ? 'This comment is being acted on. Add another one: it waits for the next round.' : 'A closed comment stays as the record of what was asked. Add a new one.');
      if (input.itemId && !session.data.items.some((i) => i.id === input.itemId)) throw new StoreError('not_found', 'That item is no longer on the canvas.');
      const commentId = current?.id ?? `c${session.data.comments.length + 1}-${Math.random().toString(36).slice(2, 7)}`;
      const saved = change(ctx.store, session.id, current ? 'Changed a comment' : 'Saved a comment', (data) => {
        if (current) data.comments.find((c) => c.id === current.id)!.text = text;
        else data.comments.push({ id: commentId, itemId: input.itemId ?? null, text, at: now(), state: 'pending', round: null, outcome: '', outcomeNote: '' });
      }, ctx.actor);
      const waiting = saved.data.comments.filter((c) => c.state === 'pending').length;
      return { id: commentId, waiting, said: `Saved. I have ${counted(waiting, 'comment')} from you now. I will not start until you ask.` };
    },
  }),
  defineOp({
    name: 'breakdown_comment_remove', title: 'Delete a comment on a breakdown', personOnly: true,
    description: 'Deletes a comment that is still waiting.',
    input: z.object({ breakdownId: id, commentId: slug }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const current = session.data.comments.find((c) => c.id === input.commentId);
      if (!current) throw new StoreError('not_found', 'That comment is gone.');
      if (current.state !== 'pending') throw new StoreError('conflict', current.state === 'acting' ? 'This comment is being acted on.' : 'A closed comment stays as the record of what was asked.');
      change(ctx.store, session.id, 'Deleted a comment', (data) => { data.comments = data.comments.filter((c) => c.id !== current.id); }, ctx.actor);
      return { removed: current.id };
    },
  }),
  defineOp({
    name: 'breakdown_answer', title: 'Answer a question on a breakdown', personOnly: true,
    description: 'The person’s answer to a question the agent put on the canvas. It waits with the comments, and goes to the agent when they press Act or ask for the draft.',
    input: z.object({ breakdownId: id, itemId: slug, answer: z.string().max(1500) }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const item = session.data.items.find((i) => i.id === input.itemId && i.kind === 'question');
      if (!item) throw new StoreError('not_found', 'That question is no longer on the canvas.');
      change(ctx.store, session.id, 'Answered a question', (data) => { Object.assign(data.items.find((i) => i.id === item.id)!, { answer: input.answer.trim(), answerSent: false }); }, ctx.actor);
      return { id: item.id, answer: input.answer.trim() };
    },
  }),
  defineOp({
    name: 'breakdown_act', title: 'Act on the comments on a breakdown', personOnly: true,
    description: 'Hands the mode’s agent every comment waiting on a breakdown, and the answers not yet handed over, in one go. It corrects the canvas and closes each comment with what happened. Nothing is drafted.',
    input: z.object({ breakdownId: id }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const b = session.data;
      const run = b.runId ? ctx.store.find('workflowRun', b.runId) : null;
      if (!run) throw new StoreError('conflict', 'This breakdown has no run to hand the comments to.');
      if (b.rounds.some((r) => r.status === 'acting')) throw new StoreError('conflict', 'The comments are being acted on already. Stop that first, or wait for it to finish.');
      const step = reviseStep(run.data.steps);
      if (!step) throw new StoreError('invalid', 'This mode has no step that acts on comments. Add one to the mode (a step set to run on comments), or ask for the draft.');
      const look = lookStep(run.data.steps);
      if (run.data.status !== 'waiting' || (look && run.data.states[look.id]?.status !== 'waiting')) throw new StoreError('conflict', b.approvedAt ? 'You already asked for the draft. Comment on the draft’s steps instead, or start again.' : 'The breakdown is not ready for comments yet.');
      const pending = b.comments.filter((c) => c.state === 'pending');
      const answers = b.items.filter((i) => i.kind === 'question' && i.answer && !i.answerSent);
      if (!pending.length && !answers.length) throw new StoreError('invalid', 'There are no comments or answers waiting.');
      const n = Math.max(0, ...b.rounds.map((r) => r.n)) + 1;
      ctx.runner.give(run.id, 'Handed over the comments', (inputs) => ({
        ...inputs, comments: pending.map((c, i) => told(b, c, i + 1)).join('\n'),
        answers: answers.map((i) => `- ${i.title || i.text} (question ${i.id}): ${i.answer}`).join('\n'),
      }));
      const label = [pending.length ? counted(pending.length, 'comment') : '', answers.length ? counted(answers.length, 'answer') : ''].filter(Boolean).join(' and ');
      const sent = ctx.runner.side(run.id, step.id, { label: `Act on ${label}` });
      change(ctx.store, session.id, `Asked an agent to act on ${label}`, (data) => {
        for (const c of data.comments) if (c.state === 'pending') Object.assign(c, { state: 'acting', round: n });
        for (const i of data.items) if (answers.some((a) => a.id === i.id)) i.answerSent = true;
        data.rounds.push({ n, commentIds: pending.map((c) => c.id), answers: answers.length, status: 'acting', startedAt: now(), endedAt: '', messageId: sent?.messageId ?? null, summary: '' });
      }, ctx.actor);
      return { round: n, comments: pending.length, answers: answers.length, ...(sent ?? {}) };
    },
  }),
  defineOp({
    name: 'breakdown_outcome', title: 'Say what happened to a comment on a breakdown', agentOnly: true,
    description: 'Closes a comment you were handed on a breakdown: "done" with what changed on the canvas, or "no-change" with your reason. Every comment is closed with one or the other.',
    input: z.object({ breakdownId: id.optional(), commentId: slug, outcome: z.enum(['done', 'no-change']), note: z.string().min(3).max(600) }),
    run: (ctx, input) => {
      const session = mine(ctx, input.breakdownId);
      const current = session.data.comments.find((c) => c.id === input.commentId);
      if (!current) throw new StoreError('not_found', `There is no comment ${input.commentId}. The ids are in breakdown_get.`);
      if (current.state !== 'acting') throw new StoreError('conflict', current.state === 'pending' ? 'The person has not asked for this comment to be acted on yet.' : 'This comment is closed already.');
      change(ctx.store, session.id, input.outcome === 'done' ? 'Acted on a comment' : 'Left a comment as it is', (data) => {
        Object.assign(data.comments.find((c) => c.id === current.id)!, { state: 'done', outcome: input.outcome, outcomeNote: input.note });
      }, ctx.actor);
      return { id: current.id, outcome: input.outcome };
    },
  }),
  defineOp({
    name: 'breakdown_stop', title: 'Stop acting on the comments on a breakdown', personOnly: true,
    description: 'Ends the round under way. Comments not yet closed are saved and wait again.',
    input: z.object({ breakdownId: id }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const run = session.data.runId ? ctx.store.find('workflowRun', session.data.runId) : null;
      const step = run ? reviseStep(run.data.steps) : undefined;
      if (!session.data.rounds.some((r) => r.status === 'acting')) throw new StoreError('conflict', 'No comments are being acted on.');
      if (run && step) ctx.runner.stopStep(run.id, step.id);
      // A turn that was already gone leaves the round open: close it here.
      endRound(ctx.store, ctx.store.get('breakdown', session.id), 'stopped');
      return { stopped: true, waiting: ctx.store.get('breakdown', session.id).data.comments.filter((c) => c.state === 'pending').length };
    },
  }),
  defineOp({
    name: 'breakdown_approve', title: 'Ask for the draft', personOnly: true,
    description: 'The person says the breakdown is right. The mode goes on to draft the workflow from the canvas as it stands, with their answers. Comments still waiting go with it.',
    input: z.object({ breakdownId: id }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const b = session.data;
      const run = b.runId ? ctx.store.find('workflowRun', b.runId) : null;
      const look = run ? lookStep(run.data.steps) : undefined;
      if (!run || !look || run.data.states[look.id]?.status !== 'waiting' || run.data.status !== 'waiting') throw new StoreError('conflict', b.rounds.some((r) => r.status === 'acting') ? 'Your comments are being acted on. Wait for that to finish, or stop it.' : 'The breakdown is not waiting for you now.');
      const pending = b.comments.filter((c) => c.state === 'pending');
      change(ctx.store, session.id, 'Asked for the draft', (data) => {
        data.approvedAt = now();
        for (const i of data.items) if (i.kind === 'question' && i.answer) i.answerSent = true;
      }, ctx.actor);
      const said = pending.length ? ` ${counted(pending.length, 'comment')} still waiting: ${pending.map((c) => `"${c.text}"`).join('; ')}.` : '';
      ctx.runner.answer(run.id, look.id, { text: `The breakdown is right. Draft from it.${said}`.slice(0, 4000) });
      return { id: session.id, approved: true };
    },
  }),
  defineOp({
    name: 'breakdown_remove', title: 'Throw a breakdown away', personOnly: true,
    description: 'Removes a breakdown and stops its run. A draft it led to is thrown away with it unless it was saved. Sources it read stay in Brand.',
    input: z.object({ breakdownId: id }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const run = session.data.runId ? ctx.store.find('workflowRun', session.data.runId) : null;
      if (run && (run.data.status === 'running' || run.data.status === 'waiting')) {
        try { ctx.runner.stop(run.id); } catch (error) { console.error('[modes]', error); }
      }
      const draft = session.data.draftKey ? ctx.store.list('workflow', session.workspaceId).find((d) => d.workspaceId === session.workspaceId && d.data.key === session.data.draftKey && d.data.draft) : null;
      return ctx.store.write(ctx.actor, 'Threw a breakdown away', (w) => {
        if (draft) w.remove(draft.id);
        w.remove(session.id);
        return { removed: session.id };
      });
    },
  }),
  defineOp({
    name: 'breakdowns_list', title: 'List the breakdowns', readOnly: true,
    description: 'Each go at making a new workflow with a mode, newest first: what was given, where it stands and the draft it led to.',
    input: z.object({ workspaceId: id.optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      return ctx.store.list('breakdown', workspaceId).filter((b) => b.workspaceId === workspaceId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60)
        .map((b) => ({ id: b.id, mode: b.data.modeTitle, title: b.data.title, given: b.data.given, items: b.data.items.length, waiting: b.data.comments.filter((c) => c.state === 'pending').length, approved: Boolean(b.data.approvedAt), draftKey: b.data.draftKey, outcome: b.data.outcome, createdAt: b.createdAt }));
    },
  }),
];

export { brief as breakdownBrief };
