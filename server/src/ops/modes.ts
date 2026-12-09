// Making a new workflow with a mode. A mode is a workflow on the shelf `modes`: it studies what the person gives,
// lays what it learned out on a canvas (the breakdown), takes their comments, and drafts only when they ask. The
// breakdown is one record per go. Comments follow the rule the rest of the studio has: they are saved and wait,
// one press of Act hands all of them to the mode's own step for comments, and every one is closed with what happened.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import { BASES, id, workflowKey, type Breakdown, type BreakdownItem, type BreakdownSource, type Data, type Doc } from '@studio/shared/domain';
import { formatKindOf, formatsFor, makesWholePiece, POSTS_OF, type FormatKind } from '@studio/shared/formats';
import { KNOWLEDGE, knowledge } from '@studio/shared/knowledge';
import { blankMode, isShippedMode, lookStep, modeMissing, partsNotice, reviseStep } from '@studio/shared/modes';
import { timesUsual } from '@studio/shared/research';
import { modesFor, workflowsFor } from '@studio/shared/workflows';
import { frameAt } from '../research/video.ts';
import { now, StoreError, type Store } from '../store/store.ts';
import type { Runner } from '../workflows/runner.ts';
import { defineOp, workspaceOf, type Op, type OpContext, type Registry } from './registry.ts';
import { releaseStudy } from './contentFormats.ts';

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

/** A key for the draft, from what was asked for, taken by no workflow here (`mine` is a key this draft may keep). */
function draftKeyFor(store: Store, workspaceId: string, from: string, mine = ''): string {
  const taken = new Set([...workflowsFor(store.list('workflow', workspaceId), workspaceId).map((w) => w.key), ...store.list('workflow', workspaceId).map((d) => d.data.key),
    ...store.list('breakdown', workspaceId).flatMap((b) => b.data.draftKey ?? [])]);
  taken.delete(mine);
  const stem = words(from.split(/\s+/).slice(0, 6).join(' ')).slice(0, 48).replace(/-+$/, '') || 'new-workflow';
  for (let n = 1; ; n++) {
    const key = n === 1 ? (stem.length >= 2 ? stem : `workflow-${stem}`) : `${stem}-${n}`;
    if (!taken.has(key)) return key;
  }
}

/**
 * Re-keys a draft just made under `key` to a key from its name, when they differ. The breakdown's earlier draft under
 * that name (the same draft step run again) is replaced, so only the newest draft is left. Returns the key it ends under.
 */
function nameKey(store: Store, session: Session, key: string, name: string): string {
  const workspaceId = session.workspaceId!;
  const drafts = store.list('workflow', workspaceId).filter((d) => d.workspaceId === workspaceId && d.data.draft);
  const made = drafts.find((d) => d.data.key === key);
  if (!made || !words(name)) return key;
  const earlier = session.data.draftKey && session.data.draftKey !== key ? drafts.find((d) => d.data.key === session.data.draftKey) : undefined;
  const wanted = draftKeyFor(store, workspaceId, name, earlier?.data.key ?? (session.data.draftKey === key ? key : ''));
  if (wanted === key) return key;
  store.write(SYSTEM, `Named the draft “${made.data.title}” by its name`, (w) => {
    if (earlier && earlier.data.key === wanted) w.remove(earlier.id);
    w.update('workflow', made.id, { key: wanted });
  });
  return wanted;
}

/** One comment as the agent is told it. */
const told = (ctx: OpContext, b: Breakdown, c: Breakdown['comments'][number], n: number) => {
  const item = c.itemId ? b.items.find((i) => i.id === c.itemId) : null;
  const where = item ? `, on the item ${item.id} (“${item.title || item.text.slice(0, 80)}”)` : c.itemId ? ', on an item that is no longer there' : ', on the breakdown as a whole';
  if (!c.gave) return `${n}. Comment ${c.id}${where}: "${c.text}"`;
  // Something the person gave because it could not be read: every part of it is named, and what to do with it.
  const files = c.gave.media.flatMap((m) => ctx.media.find(m) ?? []);
  const named = (list: typeof files) => list.map((f) => `${f.id} (${f.name})`).join(', ');
  const pictures = files.filter((f) => f.mime.startsWith('image/'));
  const videos = files.filter((f) => f.mime.startsWith('video/'));
  const pasted = [c.gave.text, ...files.filter((f) => f.mime.startsWith('text/')).map((f) => `[${f.name}]\n${ctx.media.text(f.id).slice(0, 60_000)}`)].filter((t) => t.trim()).join('\n\n');
  return [
    `${n}. Comment ${c.id}${where}. This is something I am giving you because you could not read it yourself: "${c.text}"`,
    pictures.length ? `   Pictures, in the order I attached them: ${named(pictures)}. Look at every one with media_view, six at a time.` : '',
    videos.length ? `   Video: ${named(videos)}. Bring it in with capture_import, then call capture_get with wait: true until it is read.` : '',
    c.gave.links.length ? `   Links: ${c.gave.links.join(' ')}. Read them with capture_url.` : '',
    pasted ? `   Words I pasted (${pasted.length} characters), between the lines:\n-----\n${pasted}\n-----` : '',
    '   Study it and redo that part of the breakdown from it. Give every item that rests on what I gave the basis `given`, never seen, heard or read, so the canvas shows it came from me. Take the gap it fills off the canvas, or say what is still missing.',
  ].filter(Boolean).join('\n');
};

/** A source as the canvas and the agent see it: what the studio read, numbers included, and what it could not. */
function sourceOf(store: Store, captureId: string): BreakdownSource | null {
  const doc = store.find('capture', captureId);
  if (!doc) return null;
  const c = doc.data;
  return {
    id: doc.id, title: c.title || c.url, url: c.url, account: c.account, platform: c.platform, kind: c.kind, status: c.status, durationSec: c.durationSec, thumb: c.thumb ?? c.frames[0]?.media ?? c.sheet ?? null, problem: c.problem,
    stats: { views: c.stats.views ?? null, likes: c.stats.likes ?? null, comments: c.stats.comments ?? null, shares: c.stats.shares ?? null, saves: c.stats.saves ?? null },
    timesUsual: timesUsual(c), missing: c.missing, needsSignIn: c.needsSignIn,
  };
}

/** The canvas as it stands, kept before a round changes it. */
const canvasOf = (b: Breakdown) => ({ title: b.title, summary: b.summary, groups: structuredClone(b.groups), items: structuredClone(b.items) });

/**
 * Makes a breakdown the record of how a workflow was made: it names the workflow by its record, not its key, and
 * holds the sources as they were read. From then on it needs neither the run, the mode nor the sources to stay.
 */
/**
 * The conversation over a breakdown: what the person said in the agent's panel and what the agent replied, in order.
 * The step requests the studio itself sent are left out. Kept with the record when the format is saved.
 */
export function talkOf(store: Store, session: Session): NonNullable<Breakdown['kept']>['talk'] {
  const threads = new Set(store.list('thread', session.workspaceId ?? undefined).filter((t) => t.data.place === `breakdown:${session.id}`).map((t) => t.id));
  if (!threads.size) return session.data.kept?.talk ?? [];
  const words = (m: Doc<'message'>) => m.data.parts.flatMap((p) => (p.type === 'text' ? p.text : [])).join('\n').trim();
  const said = store.list('message', session.workspaceId ?? undefined).filter((m) => threads.has(m.data.threadId) && (m.data.role === 'user' || m.data.role === 'agent')).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const talk: NonNullable<Breakdown['kept']>['talk'] = [];
  // A step's own request opens each turn the studio started: the person did not type it, so it is not conversation.
  let fromStep = false;
  for (const m of said) {
    const text = words(m);
    if (m.data.role === 'user') { fromStep = Boolean(m.data.prompt); if (fromStep || !text) continue; }
    if (!text) continue;
    talk.push({ who: m.data.role === 'user' ? 'you' : 'agent', by: m.data.role === 'agent' ? m.data.by ?? '' : '', text: text.slice(0, 8000), at: m.createdAt });
  }
  return talk.slice(-300);
}

function keep(store: Store, session: Session, workflow: Doc<'workflow'>, from = ''): void {
  const run = session.data.runId ? store.find('workflowRun', session.data.runId) : null;
  change(store, session.id, 'Kept the breakdown with the workflow it led to', (data) => {
    data.workflowId = workflow.id;
    data.outcome = 'saved';
    const held = data.kept?.sources ?? [];
    data.kept = { at: data.kept?.at || now(), from: from || data.kept?.from || '', sources: data.sources.map((s) => sourceOf(store, s) ?? held.find((h) => h.id === s)).filter((x): x is BreakdownSource => Boolean(x)), talk: talkOf(store, session) };
    if (!data.mode) data.mode = { version: isShippedMode(data.modeKey) ? 'Shipped' : '', rev: null, shipped: isShippedMode(data.modeKey), steps: run?.data.steps ?? [] };
    else if (!data.mode.steps.length && run) data.mode.steps = run.data.steps;
  });
  try { pairUp(store, session, workflow); } catch (error) { console.error('[formats]', error); }
}

const MODE_KIND: Record<string, FormatKind> = { 'mode-video': 'short_video', 'mode-carousel': 'carousel', 'mode-image': 'image', 'mode-post': 'text_post' };

/**
 * Save format saves the pair. The workflow a study led to gets its other half here, in the same breath: what makes it
 * work, from what the draft step wrote and the canvas, with the posts it rests on. It is "studied" when real posts are
 * behind it and "described by you" when it came from words alone. Ideas that waited on the study become ready, and
 * the kept ones become pieces.
 */
function pairUp(store: Store, session: Session, workflow: Doc<'workflow'>): void {
  const workspaceId = workflow.workspaceId;
  // Not a way of making a whole piece: saved as a workflow only. The draft says why before it is saved (whyNoFormat).
  if (!workspaceId || !makesWholePiece(workflow.data)) return;
  const b = store.get('breakdown', session.id).data;
  const posts = b.sources.filter((s) => store.find('capture', s)?.workspaceId === workspaceId);
  const study = b.studyId ? store.find('formatStudy', b.studyId) : null;
  const kind: FormatKind | '' = b.format?.kind || (workflow.data.fits.formats?.length ? formatKindOf(workflow.data.fits.formats[0]!) : study ? formatKindOf(study.data.format) : MODE_KIND[b.modeKey] ?? '');
  store.write(SYSTEM, `Saved the format “${workflow.data.title}” with its workflow`, (w) => {
    const have = w.list('contentFormat', workspaceId).find((d) => d.workspaceId === workspaceId && d.data.key === workflow.data.key);
    const data: Data<'contentFormat'> = {
      key: workflow.data.key, name: b.format?.name || workflow.data.title, kind, works: b.format?.works || workflow.data.purpose, why: b.format?.why || b.summary, worked: '', shape: b.format?.shape ?? [], counts: have?.data.counts ?? [],
      origin: posts.length ? 'studied' : 'described', captureIds: [...new Set([...posts, ...(study?.data.captureIds ?? [])])].slice(0, 40), contrastIds: have?.data.contrastIds ?? [], breakdownId: session.id,
      from: b.formatFrom ?? (workflow.data.from && workflow.data.from.key !== workflow.data.key ? workflow.data.from.key : null), active: true, note: '',
    };
    if (have) w.update('contentFormat', have.id, data); else w.create('contentFormat', data, { workspaceId });
    // Bug 4: the workflow says the kind of post it fits, so it is never offered for another.
    if (kind && !workflow.data.fits.formats?.length) w.update('workflow', workflow.id, { fits: { ...workflow.data.fits, formats: [...POSTS_OF[kind]] } });
    if (study && study.data.status === 'open') releaseStudy(w, workspaceId, study.id, workflow.data.key);
  });
}

/** The formats a brand has, for a study to check against first. */
export const formatsHere = (store: Store, workspaceId: string) => formatsFor(workflowsFor(store.list('workflow', workspaceId), workspaceId), store.list('contentFormat', workspaceId), workspaceId);

/**
 * Breakdowns saved before records were kept get theirs: the workflow they led to, their sources, the mode's steps
 * from the run, and the canvas before each round where the store still has that version.
 */
export function keepSaved(store: Store): void {
  for (const session of store.list('breakdown')) {
    const b = session.data;
    if (b.outcome !== 'saved' || !b.draftKey) continue;
    if (!b.workflowId || !b.kept) {
      const workflow = b.workflowId ? store.find('workflow', b.workflowId) : store.list('workflow', session.workspaceId ?? undefined).find((d) => d.workspaceId === session.workspaceId && d.data.key === b.draftKey && !d.data.draft);
      if (workflow) keep(store, session, workflow);
    }
    if (b.rounds.some((r) => !r.before && r.status !== 'acting')) {
      const past = store.history(session.id).filter((h) => !h.deleted).sort((x, y) => x.rev - y.rev);
      const before = new Map<number, ReturnType<typeof canvasOf>>();
      for (const r of b.rounds) {
        if (r.before) continue;
        const last = [...past].reverse().find((h) => !(h.data as Breakdown).rounds.some((x) => x.n === r.n));
        if (last) before.set(r.n, canvasOf(last.data as Breakdown));
      }
      if (before.size) change(store, session.id, 'Kept the canvas as it stood before each round', (data) => { for (const r of data.rounds) if (!r.before && before.has(r.n)) r.before = before.get(r.n)!; });
    }
  }
}

/** The record of how a workflow was made, when a mode made it. */
export const recordOf = (store: Store, workflowId: string): Session | undefined =>
  store.list('breakdown').filter((b) => b.data.workflowId === workflowId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

/** A copy of a workflow takes the record of how it was made with it: another brand's copy gets its own, with the sources as they were read. */
export function carryRecord(store: Store, fromWorkflowId: string, to: Doc<'workflow'>, from: string): void {
  const record = recordOf(store, fromWorkflowId);
  if (!record || recordOf(store, to.id)?.data.kept?.from === from) return;
  const b = record.data;
  store.write(SYSTEM, 'Copied the breakdown a workflow was made from', (w) => w.create('breakdown', {
    ...structuredClone(b), runId: null, draftKey: to.data.key, workflowId: to.id, outcome: 'saved',
    kept: { at: b.kept?.at || now(), from, sources: b.kept?.sources ?? b.sources.flatMap((s) => sourceOf(store, s) ?? []), talk: b.kept?.talk ?? talkOf(store, record) },
    mode: b.mode ?? { version: '', rev: null, shipped: isShippedMode(b.modeKey), steps: (b.runId ? store.find('workflowRun', b.runId)?.data.steps : null) ?? [] },
  }, { workspaceId: to.workspaceId }));
}

/** How many pictures the studio itself holds of what was given: the ones the person attached, and the ones it got from each link. */
function heldPictures(ctx: OpContext, b: Breakdown, sources: string[]): { uploads: number; held: number } {
  const uploads = b.given.media.filter((m) => ctx.media.find(m)?.mime.startsWith('image/')).length;
  const got = sources.reduce((n, s) => { const c = ctx.store.find('capture', s)?.data; return n + (c ? Math.max(c.frames.length, c.thumb || c.sheet ? 1 : 0) : 0); }, 0);
  return { uploads, held: uploads + got };
}

/** What a run is told it holds, after the person has added to it. */
const givenInputs = (ctx: OpContext, media: string[]) => {
  const files = media.flatMap((m) => ctx.media.find(m) ?? []);
  return files.length ? {
    images: files.filter((f) => f.mime.startsWith('image/')).length, videos: files.filter((f) => f.mime.startsWith('video/')).length, files: files.length, oneFile: files.length === 1,
    media: files.map((f) => `${f.id} (${f.mime.startsWith('video/') ? 'video' : f.mime.startsWith('image/') ? 'picture' : 'file'}, ${f.name})`).join('; '), attachments: files.map((f) => f.id),
  } : {};
};

/** Hands every waiting comment and answer to the mode's step for comments, as one round. */
function actOn(ctx: OpContext, session: Session) {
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
    ...inputs, comments: pending.map((c, i) => told(ctx, b, c, i + 1)).join('\n'), ...givenInputs(ctx, b.given.media),
    answers: answers.map((i) => `- ${i.title || i.text} (question ${i.id}): ${i.answer}`).join('\n'),
  }));
  const label = [pending.length ? counted(pending.length, 'comment') : '', answers.length ? counted(answers.length, 'answer') : ''].filter(Boolean).join(' and ');
  const sent = ctx.runner.side(run.id, step.id, { label: `Act on ${label}` });
  change(ctx.store, session.id, `Asked an agent to act on ${label}`, (data) => {
    const before = canvasOf(data);
    for (const c of data.comments) if (c.state === 'pending') Object.assign(c, { state: 'acting', round: n });
    for (const i of data.items) if (answers.some((a) => a.id === i.id)) i.answerSent = true;
    data.rounds.push({ n, commentIds: pending.map((c) => c.id), answers: answers.length, status: 'acting', startedAt: now(), endedAt: '', messageId: sent?.messageId ?? null, summary: '', before });
  }, ctx.actor);
  return { round: n, comments: pending.length, answers: answers.length, ...(sent ?? {}) };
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
  use: z.enum(['format', 'example', 'kept']).optional().describe('What a workflow may take from it. format: part of the format or a reason it works, true of anything made this way. example: a particular of this one piece (its topic, words, people, objects, exact shots, numbers), kept as evidence only. kept: a particular the person chose to keep. Leave it out for what they asked for, questions and gaps.'),
  at: z.number().min(0).optional().describe('Seconds into the video.'), to: z.number().min(0).optional(),
  source: id.optional().describe('A frame: the source it is from. With `at`, the studio takes that exact frame of the video itself.'),
  media: id.optional().describe('A frame: a picture the studio already holds, such as one the person attached.'),
  about: slug.optional().describe('The id of the item this one is about. An arrow is drawn to it.'),
  spot: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional().describe('Where on that item’s picture the arrow lands, from the top left.'),
  options: z.array(z.string().min(1).max(200)).max(8).default([]),
  answer: z.string().max(1500).optional().describe('For kind question only: what the person decided, in their own words, as they said it in the conversation. A question is put on the canvas only once it is decided.'),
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
      const said = input.format as Breakdown['format'] | undefined;
      // The key comes from the name the draft was given, not from the words it was asked for with. A study of a format
      // to study keeps the key of the name it was noted under.
      const key = from && !from.data.studyId ? nameKey(store, from, input.key as string, said?.name || (typeof input.title === 'string' ? input.title : '')) : input.key as string;
      if (from && from.data.draftKey !== key) change(store, from.id, 'Linked the draft to its breakdown', (data) => { data.draftKey = key; });
      // The other half of the pair, as the draft step wrote it: kept with the study until the person saves.
      if (from && said) change(store, from.id, 'Kept what makes the format work', (data) => { data.format = { name: said.name ?? '', kind: said.kind ?? '', works: said.works ?? '', why: said.why ?? '', shape: said.shape ?? [] }; });
      return;
    }
    if (ctx.actor.type !== 'user' || (name !== 'workflow_save' && name !== 'workflow_remove') || typeof input.key !== 'string') return;
    const workspaceId = (typeof input.workspaceId === 'string' ? input.workspaceId : null) ?? ctx.workspaceId;
    const session = workspaceId ? store.list('breakdown', workspaceId).find((b) => b.data.draftKey === input.key && !b.data.outcome) : null;
    if (!session) return;
    const made = name === 'workflow_save' ? store.list('workflow', workspaceId!).find((d) => d.workspaceId === workspaceId && d.data.key === input.key && !d.data.draft) : undefined;
    if (made) keep(store, session, made);
    else change(store, session.id, name === 'workflow_save' ? 'The draft was saved as a workflow' : 'The draft was thrown away', (data) => { data.outcome = name === 'workflow_save' ? 'saved' : 'dropped'; });
    // Thrown away: nothing is saved, and the ideas that waited still need the study.
    if (!made && session.data.studyId && store.find('formatStudy', session.data.studyId)?.data.breakdownId === session.id) store.write(SYSTEM, 'The study was thrown away', (w) => w.update('formatStudy', session.data.studyId!, { breakdownId: null }));
    const run = session.data.runId ? store.find('workflowRun', session.data.runId) : null;
    const waiting = run?.data.steps.find((s) => s.kind === 'you' && run.data.states[s.id]?.status === 'waiting' && s.ask?.answeredBy.includes(name));
    if (run && waiting) runner.answer(run.id, waiting.id, { text: name === 'workflow_save' ? 'Saved the workflow.' : 'Threw the draft away.' });
  });
  return () => { offStep(); offCall(); };
}

const brief = (b: Session) => ({ id: b.id, rev: b.rev, ...b.data });


/**
 * The look step of a mode is being passed, however it is answered: from the breakdown, or from the run's own page.
 * It is refused while something the person gave has not been studied, and the breakdown is marked as approved.
 */
export function passLook(ctx: OpContext, runId: string, stepId: string): void {
  const run = ctx.store.find('workflowRun', runId);
  if (!run || lookStep(run.data.steps)?.id !== stepId) return;
  const session = ctx.store.list('breakdown', run.workspaceId).find((d) => d.data.runId === runId);
  if (!session) return;
  const unstudied = session.data.comments.filter((c) => c.state === 'pending' && c.gave);
  if (unstudied.length) throw new StoreError('conflict', `You gave ${counted(unstudied.length, 'thing')} that ${unstudied.length === 1 ? 'has' : 'have'} not been studied yet. Press Act so the breakdown takes ${unstudied.length === 1 ? 'it' : 'them'} in, or delete ${unstudied.length === 1 ? 'it' : 'them'}, then ask for the draft.`);
  if (session.data.rounds.some((r) => r.status === 'acting')) throw new StoreError('conflict', 'Your comments are being acted on. Wait for that to finish, or stop it.');
  change(ctx.store, session.id, 'Asked for the draft', (data) => {
    data.approvedAt = now();
    data.asking = 0;
    for (const i of data.items) if (i.kind === 'question' && i.answer) i.answerSent = true;
  }, ctx.actor);
}
export const modeOps: Op[] = [
  defineOp({
    name: 'mode_start', title: 'Start a new workflow with a mode', personOnly: true,
    description: 'Starts making a new workflow with one of the modes: it studies what was given, lays a breakdown out for the person to check, and drafts only when they ask. `text` holds what was typed, by the key of what the mode asks for.',
    input: z.object({
      workspaceId: id.optional(), key: workflowKey, text: z.record(z.string().max(40), z.string().max(4000)).default({}), links: z.array(z.string().min(4).max(1000)).max(8).default([]),
      media: z.array(id).max(10).default([]), knowledge: z.array(z.string().max(40)).max(14).default([]), from: z.union([workflowKey, z.literal('')]).default(''),
      shelf: z.enum(['making', 'research', 'upkeep']).default('making'), ...choice,
      studyId: id.optional().describe('The format to study this is a study of. Its posts go in as examples, and the ideas waiting on it become pieces when the format is saved.'),
      conceptId: id.optional().describe('The idea the study was started from, so the person lands back on it.'),
      ground: workflowKey.optional().describe('Study a post in this format: the format it grounds, or starts from.'),
    }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const all = workflowsFor(ctx.store.list('workflow', workspaceId), workspaceId);
      const mode = modesFor(all).find((w) => w.key === input.key);
      if (!mode) throw new StoreError('not_found', `There is no mode called ${input.key} here.`);
      const study = input.studyId ? ctx.store.get('formatStudy', input.studyId) : null;
      if (study && (study.workspaceId !== workspaceId || study.data.status !== 'open')) throw new StoreError('invalid', 'That format to study is no longer waiting to be studied.');
      const going = study?.data.breakdownId ? ctx.store.find('breakdown', study.data.breakdownId) : null;
      if (going && !going.data.outcome) throw new StoreError('conflict', `“${study!.data.name}” is being studied already. Open that study, or throw it away first.`);
      const fromKey = input.ground || input.from;
      const start = fromKey ? all.find((w) => w.key === fromKey && w.shelf !== 'modes') : undefined;
      if (fromKey && !start) throw new StoreError('not_found', `There is no workflow called ${fromKey} to start from.`);
      const files = input.media.map((m) => ctx.media.get(m));
      const stray = files.find((f) => !f.mime.startsWith('image/') && !f.mime.startsWith('video/'));
      if (stray) throw new StoreError('invalid', `${stray.name} is not a picture or a video.`);
      const images = files.filter((f) => f.mime.startsWith('image/')).length;
      const videos = files.length - images;
      const typed = Object.values(input.text).join('\n');
      // A study of a format to study opens with its posts already in it: the one the idea came from first, then the rest.
      const lead = input.conceptId ? ctx.store.find('concept', input.conceptId)?.data.inspiredBy.map((i) => i.captureId) ?? [] : [];
      const held = study ? [...new Set([...lead.filter((c) => study.data.captureIds.includes(c)), ...study.data.captureIds])].flatMap((c) => ctx.store.find('capture', c)?.data.url || []) : [];
      const links = [...new Set([...input.links.map((l) => l.trim()), ...(typed.match(LINKS) ?? []), ...held])].slice(0, 8);
      const missing = modeMissing(mode.inputs, { text: input.text, links, images, videos });
      if (missing) throw new StoreError('invalid', missing);
      const wanted = (input.text.wanted ?? Object.values(input.text).find((t) => t.trim()) ?? '').trim();
      // A studied format is keyed by what it was called when it was noted, not by the mode that studied it.
      const draftKey = draftKeyFor(ctx.store, workspaceId, study?.data.name || wanted || `${mode.title} workflow`);
      const reads = input.knowledge.filter((k) => knowledge(k));
      // A link to something made of parts: the agent has to say how many it read.
      const partsUnit = links.length ? mode.inputs.find((i) => i.type === 'links' && i.parts?.trim())?.parts?.trim() ?? '' : '';
      const session = ctx.store.write(ctx.actor, `Started a new workflow with “${mode.title}”`, (w) => w.create('breakdown', {
        runId: null, modeKey: mode.key, modeTitle: mode.title, given: { wanted, text: Object.fromEntries(Object.entries(input.text).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)), links, media: input.media }, draftKey,
        mode: { version: isShippedMode(mode.key) ? 'Shipped' : `Yours v${mode.rev}`, rev: mode.doc ? mode.rev : null, shipped: isShippedMode(mode.key), steps: mode.steps },
        parts: partsUnit ? { unit: partsUnit, total: null, read: 0, declared: false, uploads: images, held: images } : null,
        title: '', summary: '', sources: [], groups: [], items: [], comments: [], rounds: [], laid: 0, approvedAt: '', outcome: '', workflowId: null, kept: null,
        studyId: study?.id ?? null, formatFrom: start && formatsHere(ctx.store, workspaceId).some((f) => f.key === start.key) ? start.key : null, format: null,
      }, { workspaceId }));
      if (study) ctx.store.write(SYSTEM, 'Started the study', (w) => w.update('formatStudy', study.id, { breakdownId: session.id, fromConceptId: input.conceptId ?? null }));
      const inputs: Record<string, unknown> = {
        ...Object.fromEntries(Object.entries(input.text).map(([k, v]) => [k, v.trim()])), wanted, links, images, videos, files: files.length, oneFile: files.length === 1,
        media: files.map((f) => `${f.id} (${f.mime.startsWith('video/') ? `video${f.durationSec ? `, ${Math.round(f.durationSec)}s` : ''}` : 'picture'}, ${f.name})`).join('; '),
        knowledge: reads.map((k) => knowledge(k)!.call).join('; '), kinds: KNOWLEDGE.map((k) => `${k.key} (${k.name})`).join(', '),
        from: start?.key ?? '', shelf: start?.shelf ?? input.shelf, making: (start?.shelf ?? input.shelf) === 'making', draftKey, breakdownId: session.id,
        studyName: study?.data.name ?? '', studySays: study?.data.says ?? '', posts: held.length,
        ...(files.length ? { attachments: input.media } : {}),
      };
      try {
        const { run, sent } = ctx.runner.start(mode.key, { workspaceId }, inputs, { provider: input.provider, model: input.model, effort: input.effort }, { place: `breakdown:${session.id}`, label: `New workflow: ${mode.title}`, strict: true });
        change(ctx.store, session.id, 'Started the mode', (data) => { data.runId = run.id; });
        return { id: session.id, runId: run.id, mode: mode.title, draftKey, ...(sent ?? {}) };
      } catch (error) {
        ctx.store.write(SYSTEM, 'The mode could not start', (w) => { w.remove(session.id); if (study) w.update('formatStudy', study.id, { breakdownId: null }); });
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
      asking: z.number().int().min(0).max(6).optional().describe('How many questions you are asking the person in your reply, right now. The studio opens the conversation for them. Leave it out when you ask nothing.'),
      parts: z.object({ total: z.number().int().min(0).max(200).nullable(), read: z.number().int().min(0).max(200) }).optional()
        .describe('When what was shown is made of parts, such as the slides of a carousel: how many there are (`total`, null when you cannot tell) and how many you saw in full (`read`). A cover or a preview is one. The person is told when some were not read.'),
    }),
    run: async (ctx, input) => {
      const session = mine(ctx, input.breakdownId);
      const b = session.data;
      const workspaceId = session.workspaceId!;
      const sources = input.sources ?? b.sources;
      const pictures = heldPictures(ctx, b, sources);
      if (b.parts && !input.parts && (!b.parts.declared || b.parts.uploads !== pictures.uploads)) {
        throw new StoreError('invalid', `Say how much of it you could read: pass \`parts\` with how many ${b.parts.unit}s there are (\`total\`, or null when you cannot tell) and how many you saw in full (\`read\`). Count a ${b.parts.unit} only when you saw the whole of it. The person is told when some were not read.`);
      }
      if (input.parts && input.parts.total !== null && input.parts.read > input.parts.total) throw new StoreError('invalid', `You cannot have read ${input.parts.read} of ${input.parts.total}. Put the counts right.`);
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
        // Questions are asked in the conversation. The canvas carries only what the person decided.
        if (item.kind === 'question' && !(item.answer ?? (was?.kind === 'question' ? was.answer : '')).trim()) { notSaved.push({ id: item.id, why: 'A question is asked in your reply, not on the canvas. Ask it there and count it in `asking`. Once the person has decided, put it here with `answer`, what they decided in their own words.' }); continue; }
        const { source: _source, media: _media, answer: decided, ...rest } = item;
        next.set(item.id, { ...rest, use: item.kind === 'question' || item.kind === 'gap' ? '' : item.use ?? '', media, at: item.at ?? null, to: item.to ?? null, about: item.about ?? null, spot: item.spot ?? null, answer: item.kind === 'question' ? (decided ?? (was?.kind === 'question' ? was.answer : '')).trim() : '', answerSent: item.kind === 'question' ? true : false });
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
        data.asking = input.asking ?? 0;
        if (data.parts) data.parts = { ...data.parts, ...(input.parts ? { total: input.parts.total, read: input.parts.read, declared: true } : {}), ...pictures };
      }, ctx.actor);
      // Told in the run too, by the studio, whatever the agent wrote.
      const notice = partsNotice(saved.data.parts);
      const was = partsNotice(b.parts);
      if (notice && notice.title !== was?.title && ctx.threadId) {
        ctx.store.write(SYSTEM, 'Said what could not be read', (w) => w.create('message', { threadId: ctx.threadId!, role: 'event', parts: [{ type: 'text', text: `${notice.title}. ${notice.text} ${notice.offer}` }] }, { workspaceId }));
      }
      const inferred = items.filter((i) => i.basis === 'inferred').length;
      const sorted = items.filter((i) => i.use);
      const unsorted = items.filter((i) => !i.use && i.group !== 'asked' && (i.kind === 'point' || i.kind === 'frame' || i.kind === 'sticky'));
      return {
        ...(sorted.length ? { format: sorted.filter((i) => i.use === 'format').length, example: sorted.filter((i) => i.use === 'example').length, kept: sorted.filter((i) => i.use === 'kept').length } : {}),
        ...(sorted.length && unsorted.length ? { unsorted: unsorted.map((i) => i.id).slice(0, 40), sort: 'Those items do not say whether they are format or belong to this example only. Save them again with `use`.' } : {}),
        id: saved.id, groups: groups.length, items: items.length, frames: items.filter((i) => i.kind === 'frame').length, framesTaken: frames, inferred,
        questions: items.filter((i) => i.kind === 'question').length, ...(notice ? { told: `The person is shown this on the canvas: "${notice.title}". Say the same wherever you describe what you read.` } : {}), ...(notSaved.length ? { notSaved, fix: 'Those items were not saved. Put right what is said and save only them again.' } : {}),
        ...(input.asking ? { asking: input.asking, ask: 'Ask those questions in your reply now, numbered. The conversation is opened for the person, who answers there and can ask back.' } : {}),
        next: 'The person reads it on the canvas and comments. Questions and answers go through the conversation. Nothing is drafted until they ask.',
      };
    },
  }),
  defineOp({
    name: 'breakdown_get', title: 'Read a breakdown', readOnly: true,
    description: 'The canvas as it stands: its groups and items, what the person decided in the conversation, every comment and how it ended, and the sources with the numbers the studio read.',
    input: z.object({ breakdownId: id.optional() }),
    run: (ctx, input) => {
      const session = mine(ctx, input.breakdownId);
      const b = session.data;
      return {
        id: session.id, mode: b.modeTitle, given: b.given, title: b.title, summary: b.summary, approved: Boolean(b.approvedAt), draftKey: b.draftKey,
        sources: b.sources.flatMap((s) => sourceOf(ctx.store, s) ?? b.kept?.sources.find((k) => k.id === s) ?? []), ...(b.parts ? { parts: b.parts } : {}),
        groups: b.groups.map((g) => ({ ...g, items: b.items.filter((i) => i.group === g.id).map(({ answerSent: _sent, ...i }) => i) })),
        decided: b.items.filter((i) => i.kind === 'question' && i.answer).map((i) => ({ id: i.id, question: i.title || i.text, decision: i.answer })),
        comments: b.comments.map((c) => ({ id: c.id, on: c.itemId, text: c.text, state: c.state, outcome: c.outcome, note: c.outcomeNote, ...(c.gave ? { gave: { pictures: c.gave.media, links: c.gave.links, pastedCharacters: c.gave.text.length } } : {}) })),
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
        else data.comments.push({ id: commentId, itemId: input.itemId ?? null, text, at: now(), state: 'pending', round: null, outcome: '', outcomeNote: '', gave: null });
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
    name: 'breakdown_act', title: 'Act on the comments on a breakdown', personOnly: true,
    description: 'Hands the mode’s agent every comment waiting on a breakdown, and the answers not yet handed over, in one go. It corrects the canvas and closes each comment with what happened. Nothing is drafted.',
    input: z.object({ breakdownId: id }),
    run: (ctx, input) => actOn(ctx, sessionOf(ctx, input.breakdownId)),
  }),
  defineOp({
    name: 'breakdown_give', title: 'Give a breakdown what could not be read', personOnly: true,
    description: 'The person supplies something the agent could not read: words they paste (a transcript, the text of a post), pictures or files they attach (the slides a link did not show, screenshots), or a link. It is saved on one item or on the whole breakdown and waits like a comment: nothing starts until the person presses Act.',
    input: z.object({
      breakdownId: id, itemId: slug.optional(), note: z.string().max(2000).default(''), text: z.string().max(60_000).default(''),
      media: z.array(id).max(24).default([]), links: z.array(z.string().min(4).max(1000)).max(8).default([]),
    }),
    run: (ctx, input) => {
      const session = sessionOf(ctx, input.breakdownId);
      const b = session.data;
      if (b.approvedAt || b.outcome) throw new StoreError('conflict', 'You already asked for the draft. Start a new one from the Workflows page to study more.');
      const item = input.itemId ? b.items.find((i) => i.id === input.itemId) : null;
      if (input.itemId && !item) throw new StoreError('not_found', 'That item is no longer on the canvas.');
      const pasted = input.text.trim();
      const links = [...new Set(input.links.map((l) => l.trim()).filter(Boolean))];
      const files = [...new Set(input.media)].map((m) => ctx.media.get(m));
      if (!pasted && !links.length && !files.length) throw new StoreError('invalid', 'Paste the words, attach a file or add a link first.');
      const stray = files.find((f) => !/^(image|video|text)\//.test(f.mime));
      if (stray) throw new StoreError('invalid', `${stray.name} cannot be read here. Attach pictures, a video or a text file, or paste the words.`);
      const fresh = files.filter((f) => !b.given.media.includes(f.id));
      if (b.given.media.length + fresh.length > 60) throw new StoreError('invalid', 'That is more files than one breakdown can hold. Leave some out.');
      const unit = b.parts?.unit ?? 'picture';
      const pictures = files.filter((f) => f.mime.startsWith('image/')).length;
      const what = [pictures ? counted(pictures, pictures === files.length && b.parts ? unit : 'picture') : '', files.length - pictures ? counted(files.length - pictures, 'file') : '', pasted ? `${pasted.length.toLocaleString('en-US')} characters of text` : '', links.length ? counted(links.length, 'link') : ''].filter(Boolean).join(', ');
      const text = input.note.trim() || (item ? `Here is what you could not read for “${item.title || item.text.slice(0, 80)}”.` : 'Here is something you could not read.');
      const commentId = `c${b.comments.length + 1}-${Math.random().toString(36).slice(2, 7)}`;
      const saved = change(ctx.store, session.id, `Gave ${what} to study`, (data) => {
        data.given.media = [...data.given.media, ...fresh.map((f) => f.id)];
        data.comments.push({ id: commentId, itemId: item?.id ?? null, text, at: now(), state: 'pending', round: null, outcome: '', outcomeNote: '', gave: { text: pasted, media: files.map((f) => f.id), links } });
      }, ctx.actor);
      const waiting = saved.data.comments.filter((c) => c.state === 'pending').length;
      return { id: commentId, gave: what, waiting, said: `Saved: ${what}. ${waiting === 1 ? 'It waits' : `It waits with ${counted(waiting - 1, 'other thing')} from you`} until you press Act. Then it is studied.` };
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
      passLook(ctx, run.id, look.id);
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
      const made = session.data.workflowId ? ctx.store.find('workflow', session.data.workflowId) : null;
      if (made) throw new StoreError('invalid', `This is the record of how “${made.data.title}” was made. It is kept for as long as that workflow is.`);
      const run = session.data.runId ? ctx.store.find('workflowRun', session.data.runId) : null;
      if (run && (run.data.status === 'running' || run.data.status === 'waiting')) {
        try { ctx.runner.stop(run.id); } catch (error) { console.error('[modes]', error); }
      }
      const draft = session.data.draftKey ? ctx.store.list('workflow', session.workspaceId).find((d) => d.workspaceId === session.workspaceId && d.data.key === session.data.draftKey && d.data.draft) : null;
      return ctx.store.write(ctx.actor, 'Threw a breakdown away', (w) => {
        // Throw away: nothing is saved, and the ideas still need study.
        const study = session.data.studyId ? w.list('formatStudy', session.workspaceId).find((x) => x.id === session.data.studyId) : null;
        if (study?.data.breakdownId === session.id) w.update('formatStudy', study.id, { breakdownId: null });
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
        .map((b) => ({ id: b.id, mode: b.data.modeTitle, modeVersion: b.data.mode?.version ?? '', workflowId: b.data.workflowId, title: b.data.title, given: b.data.given, items: b.data.items.length, waiting: b.data.comments.filter((c) => c.state === 'pending').length, approved: Boolean(b.data.approvedAt), draftKey: b.data.draftKey, outcome: b.data.outcome, createdAt: b.createdAt }));
    },
  }),
];

export { brief as breakdownBrief };
