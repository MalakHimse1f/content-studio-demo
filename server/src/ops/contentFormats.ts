// Formats: the one rule. Nothing is made without a format, and no format exists without its workflow.
// A format is a pair under one key: what makes it work (a contentFormat record, or the studio's own words for one
// it ships) and how it is made (the workflow of that key). This file is the one place a piece is created (openPiece),
// the one place a format is checked for a post (formatFor), and the actions a person and an agent have on formats,
// on an idea's format decision, and on formats to study.
import { z } from 'zod';

import { FORMAT_KINDS, format as postFormat, id, platform as platformField, workflowKey, type Data, type Doc } from '@studio/shared/domain';
import { FORMAT_KIND_LABEL, formatKindOf, formatMakes, formatProblem, formatsFor, formatsForMatching, isShippedFormat, originLine, POSTS_OF, restsOn, whyHeading, type FormatInForce, type FormatKind } from '@studio/shared/formats';
import { FORMAT_LABEL } from '@studio/shared/labels';
import { workflowsFor } from '@studio/shared/workflows';
import { now, StoreError, type Store, type Writer } from '../store/store.ts';
import { citable } from './evidence.ts';
import { carryRecord } from './modes.ts';
import { defineOp, workspaceOf, type Op, type OpContext } from './registry.ts';

type Reads = Pick<Store, 'list'> | Pick<Writer, 'list'>;
type Post = Data<'concept'>['format'];
type Platform = Data<'concept'>['platform'];
type Decider = Data<'concept'>['formatBy'];
const SYSTEM = { type: 'system' as const };
const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() };
const words = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The formats a brand has, both halves joined. */
export const formatsOf = (reads: Reads, workspaceId: string): FormatInForce[] =>
  formatsFor(workflowsFor(reads.list('workflow', workspaceId), workspaceId), reads.list('contentFormat', workspaceId), workspaceId);

export const findFormat = (reads: Reads, workspaceId: string, key: string | null | undefined): FormatInForce | undefined =>
  (key ? formatsOf(reads, workspaceId).find((f) => f.key === key) : undefined);

/** The format a post is made in, checked: it exists, is on, and makes this kind of post on this platform. Refused otherwise. */
export function formatFor(reads: Reads, workspaceId: string, key: string, piece: { format: Post; platform: Platform }): FormatInForce {
  const found = findFormat(reads, workspaceId, key);
  const problem = formatProblem(found, key, piece);
  if (problem) throw new StoreError('invalid', problem);
  return found!;
}

/**
 * The one door. A piece is created here and nowhere else, and only with a format that is on and makes this kind of
 * post. Its workflow is that format's workflow: they share the key.
 */
export function openPiece(w: Writer, workspaceId: string, piece: { conceptId: string | null; title: string; accountId: string | null; platform: Platform; format: Post; campaignId?: string | null; formatKey: string | null | undefined; why?: string; by?: Decider }): Doc<'project'> {
  if (!piece.formatKey) throw new StoreError('invalid', 'Nothing is made without a format. Settle the format of this idea first: pick one the brand has, or study the new one.');
  const made = formatFor(w, workspaceId, piece.formatKey, piece);
  return w.create('project', {
    conceptId: piece.conceptId, title: piece.title, accountId: piece.accountId, platform: piece.platform, format: piece.format, campaignId: piece.campaignId ?? null,
    workflowKey: made.key, formatWhy: piece.why ?? '', formatBy: piece.by ?? '',
  }, { workspaceId });
}

const openStudies = (reads: Reads, workspaceId: string) => reads.list('formatStudy', workspaceId).filter((s) => s.workspaceId === workspaceId && s.data.status === 'open');

/** The decision an idea is saved with, checked. Returns what to store. */
export function formatDecision(reads: Reads, workspaceId: string, idea: { format: Post; platform: Platform; inspiredBy: unknown[] }, asked: { formatKey?: string | null; studyId?: string | null }): { formatKey: string | null; studyId: string | null } {
  const formatKey = asked.formatKey || null;
  const studyId = asked.studyId || null;
  if (formatKey && studyId) throw new StoreError('invalid', 'An idea is in a format (formatKey) or needs study (studyId), never both. Pass one.');
  if (formatKey) return { formatKey: formatFor(reads, workspaceId, formatKey, idea).key, studyId: null };
  if (studyId) {
    const study = reads.list('formatStudy', workspaceId).find((s) => s.id === studyId && s.workspaceId === workspaceId);
    if (!study) throw new StoreError('not_found', `There is no format to study ${studyId} here. See studies_list, or note one with study_save.`);
    // Studied already: the idea is in the format it became.
    if (study.data.status !== 'open' && study.data.formatKey) return { formatKey: formatFor(reads, workspaceId, study.data.formatKey, idea).key, studyId: null };
    if (study.data.status !== 'open') throw new StoreError('invalid', `“${study.data.name}” is no longer waiting to be studied. See studies_list.`);
    if (!idea.inspiredBy.length) throw new StoreError('invalid', 'An idea with no real post behind it can never need study: there is nothing to study. Pick the format it describes from formats_list.');
    return { formatKey: null, studyId };
  }
  return { formatKey: null, studyId: null };
}

/** What an agent is told when an idea comes with no decision. */
export const NO_DECISION = 'Every idea carries a format decision, and this one has none, so it was not saved. Read formats_list. Pass `formatKey` (the format it is made in) with one sentence of reason in `formatWhy`, or, only when no format covers the shape of the post, `studyId` (the format to study it waits under: studies_list, or note one with study_save).';

/** Every kept idea waiting on a study becomes a piece once that study has a format. Ideas not yet decided become ready. */
export function releaseStudy(w: Writer, workspaceId: string, studyId: string, formatKey: string): { pieces: number; ready: number; notYet: string[] } {
  let pieces = 0; let ready = 0;
  const notYet: string[] = [];
  for (const idea of w.list('concept', workspaceId).filter((c) => c.workspaceId === workspaceId && c.data.studyId === studyId)) {
    const made = findFormat(w, workspaceId, formatKey);
    if (formatProblem(made, formatKey, idea.data)) {
      // The format that came out of the study does not make this kind of post: the idea has no decision again.
      w.update('concept', idea.id, { studyId: null, formatKey: null, formatWhy: '', formatBy: '' });
      notYet.push(idea.data.title);
      continue;
    }
    const why = `Studied: “${made!.name}” was saved from the study this idea waited on.`;
    w.update('concept', idea.id, { studyId: null, formatKey, formatWhy: why, formatBy: 'study', formatAsk: null });
    ready++;
    if (idea.data.status === 'accepted' && !w.list('project', workspaceId).some((p) => p.data.conceptId === idea.id)) {
      const { title, accountId, platform, format, campaignId } = idea.data;
      openPiece(w, workspaceId, { conceptId: idea.id, title, accountId, platform, format, campaignId, formatKey, why, by: 'study' });
      pieces++;
    }
  }
  w.update('formatStudy', studyId, { status: 'studied', formatKey, breakdownId: null });
  return { pieces, ready, notYet };
}

/** A key for a new format of this brand's, taken by no workflow here. */
function freeKey(reads: Reads, workspaceId: string, stem: string): string {
  const taken = new Set([...workflowsFor(reads.list('workflow', workspaceId), workspaceId).map((x) => x.key), ...reads.list('workflow', workspaceId).map((d) => d.data.key)]);
  const base = (words(stem).slice(0, 48).replace(/-+$/, '') || 'format');
  for (let n = 1; ; n++) {
    const key = n === 1 ? (base.length >= 2 ? base : `format-${base}`) : `${base}-${n}`;
    if (!taken.has(key)) return key;
  }
}

/** The knowledge half as a brand keeps it, from what is in force. */
const knowledgeOf = (f: FormatInForce): Data<'contentFormat'> => ({
  key: f.key, name: f.name, kind: f.kind, works: f.works, why: f.why, worked: f.doc?.data.worked ?? '', shape: f.shape, counts: f.counts, origin: f.origin,
  captureIds: f.captureIds, contrastIds: f.contrastIds, breakdownId: f.breakdownId, from: f.from, active: f.active, note: f.note,
});

/** Writes a brand's record of a format's knowledge: new, or changed. */
function setKnowledge(w: Writer, workspaceId: string, f: FormatInForce, patch: Partial<Data<'contentFormat'>>): Doc<'contentFormat'> {
  // For a format the studio ships, the brand's record holds only what the brand may set.
  const allowed = f.shipped ? { ...(patch.active !== undefined ? { active: patch.active } : {}), ...(patch.counts ? { counts: patch.counts } : {}) } : patch;
  return f.doc ? w.update('contentFormat', f.doc.id, allowed) : w.create('contentFormat', { ...knowledgeOf(f), ...allowed }, { workspaceId });
}

/**
 * A brand's own copy of a format: both halves under a new key. The one it came from stays as it is. With `posts`, the
 * copy is grounded in them: it rests on real examples and says what worked.
 */
export function copyFormat(ctx: Pick<OpContext, 'store' | 'actor'>, workspaceId: string, source: FormatInForce, options: { name?: string; posts?: string[]; worked?: string; breakdownId?: string | null } = {}): { key: string; id: string } {
  const grounded = Boolean(options.posts?.length);
  const name = options.name?.trim() || (grounded ? `${source.name} (yours)` : `${source.name} (copy)`);
  const key = freeKey(ctx.store, workspaceId, `${source.key}-mine`);
  const w0 = source.workflow;
  const saved = ctx.store.write(ctx.actor, `Made a copy of the format “${source.name}”`, (w) => {
    const flow = w.create('workflow', {
      key, title: name, purpose: w0.purpose, shelf: 'making', fits: { formats: [...source.posts], ...(source.platforms.length ? { platforms: [...source.platforms] } : {}) }, inputs: w0.inputs, roles: w0.roles, steps: w0.steps,
      from: { key: w0.key, rev: w0.rev }, shipped: false, proposal: null, changeNote: `Made from “${source.name}”`, draft: false, learned: [],
    }, { workspaceId });
    w.create('contentFormat', {
      ...knowledgeOf(source), key, name, origin: grounded ? 'studied' : source.origin, from: source.key, active: true, counts: source.counts,
      captureIds: grounded ? [...new Set(options.posts)] : source.captureIds, worked: options.worked ?? '', breakdownId: options.breakdownId ?? source.breakdownId,
      note: '',
    }, { workspaceId });
    return flow;
  });
  if (w0.doc) carryRecord(ctx.store as Store, w0.doc.id, saved, `Copied from “${source.name}”`);
  return { key, id: saved.id };
}

/** One format as it is listed: enough to tell them apart and to match an idea. */
const listed = (ctx: OpContext, f: FormatInForce, all: FormatInForce[]) => {
  const rests = restsOn(f, (c) => ctx.store.find('capture', c)?.data.account);
  const source = f.from ? all.find((x) => x.key === f.from) : undefined;
  return {
    key: f.key, name: f.name, kind: f.kind, kindName: f.kind ? FORMAT_KIND_LABEL[f.kind] : 'Not said yet', makes: f.posts, platforms: f.platforms, works: f.works, counts: f.counts,
    origin: f.origin, originLine: originLine(f), shipped: f.shipped, on: f.active, posts: rests.posts, strong: rests.strong, from: f.from, cameFrom: source ? `${source.name}${source.shipped ? ' (shipped)' : ''}` : '', steps: f.workflow.steps.length,
    version: f.shipped ? 'Shipped' : `Yours v${f.workflow.rev}`,
    // Kept in step: the format it came from has changed since.
    updatesAvailable: Boolean(source && f.workflow.from?.key === source.key && f.workflow.from.rev !== source.workflow.rev),
  };
};

const studyBrief = (ctx: OpContext, s: Doc<'formatStudy'>) => ({
  id: s.id, name: s.data.name, says: s.data.says, makes: s.data.format, platform: s.data.platform, posts: s.data.captureIds, status: s.data.status, formatKey: s.data.formatKey, breakdownId: s.data.breakdownId,
  ideas: ctx.store.list('concept', s.workspaceId).filter((c) => c.data.studyId === s.id).map((c) => ({ id: c.id, title: c.data.title, kept: c.data.status === 'accepted' })),
});

/** The piece that goes with an idea, if it has one. */
const pieceOf = (reads: Reads, workspaceId: string, conceptId: string) => reads.list('project', workspaceId).find((p) => p.data.conceptId === conceptId);

/** Sets or changes an idea's format decision, and keeps its piece in step: created when the idea is kept and now ready, moved to the new format, or taken back when it has not been started. */
export function decideFormat(ctx: OpContext, idea: Doc<'concept'>, to: { formatKey: string | null; studyId: string | null }, why: string, by: Decider) {
  const workspaceId = idea.workspaceId!;
  const piece = pieceOf(ctx.store, workspaceId, idea.id);
  const running = piece ? ctx.runner.runOf(piece) : null;
  const live = running && (running.data.status === 'running' || running.data.status === 'waiting');
  if (piece && live && to.formatKey !== piece.data.workflowKey) throw new StoreError('conflict', `“${piece.data.title}” is being made now, on “${running!.data.title}”. Stop that first: changing the format changes how it is made.`);
  if (piece && to.studyId && piece.data.stage !== 'todo') throw new StoreError('conflict', `“${piece.data.title}” is already being made. Change its format in Studio instead of sending it back to study.`);
  return ctx.store.write(ctx.actor, to.formatKey ? 'Set the format of an idea' : 'Marked an idea as needing study', (w) => {
    const doc = w.update('concept', idea.id, { formatKey: to.formatKey, studyId: to.studyId, formatWhy: why, formatBy: by, formatAsk: null });
    if (to.formatKey) {
      // Bug 3: the piece is settled again. Its format and its workflow are one thing and move together.
      if (piece) w.update('project', piece.id, { workflowKey: to.formatKey, formatWhy: why, formatBy: by, ...(piece.data.workflowKey !== to.formatKey ? { runId: live ? piece.data.runId : null } : {}) });
      else if (doc.data.status === 'accepted') {
        const { title, accountId, platform, format, campaignId } = doc.data;
        openPiece(w, workspaceId, { conceptId: doc.id, title, accountId, platform, format, campaignId, formatKey: to.formatKey, why, by });
      }
    } else if (piece) w.remove(piece.id);
    return { id: doc.id, formatKey: doc.data.formatKey, studyId: doc.data.studyId, formatWhy: doc.data.formatWhy, formatBy: doc.data.formatBy };
  });
}

/** Notes a format to study, or adds posts to one already noted under that name. */
export function noteStudy(ctx: OpContext, workspaceId: string, input: { id?: string; name: string; says?: string; format: Post; platform?: Platform | null; captureIds: string[]; recipeId?: string | null }): Doc<'formatStudy'> {
  const all = ctx.store.list('formatStudy', workspaceId).filter((s) => s.workspaceId === workspaceId);
  const same = input.id ? all.find((s) => s.id === input.id) : all.find((s) => s.data.status === 'open' && words(s.data.name) === words(input.name));
  if (input.id && !same) throw new StoreError('not_found', 'That format to study is gone. See studies_list.');
  const known = new Set(same?.data.captureIds ?? []);
  for (const c of input.captureIds) if (!known.has(c)) citable(ctx, workspaceId, c);
  const captureIds = [...new Set([...(same?.data.captureIds ?? []), ...input.captureIds])].slice(0, 20);
  const run = ctx.threadId ? ctx.store.list('run', workspaceId).find((r) => r.data.threadId === ctx.threadId && r.data.status === 'running') : null;
  return ctx.store.write(ctx.actor, same ? `Added to the format to study “${same.data.name}”` : `Noted a format to study: “${input.name}”`, (w) => (same
    ? w.update('formatStudy', same.id, { captureIds, ...(input.says ? { says: input.says } : {}), ...(input.id ? { name: input.name, format: input.format } : {}) })
    : w.create('formatStudy', { name: input.name, says: input.says ?? '', format: input.format, platform: input.platform ?? null, captureIds, status: 'open', formatKey: null, breakdownId: null, fromConceptId: null, recipeId: input.recipeId ?? null, runId: run?.id ?? null }, { workspaceId })));
}

const formatIn = { workspaceId: id.optional(), key: workflowKey };

export const contentFormatOps: Op[] = [
  defineOp({
    name: 'formats_list', title: 'List the formats', readOnly: true,
    description: 'The formats this brand has: the ones the studio ships and its own. A format is a pair: what makes it work, and its workflow (how it is made). Each says the kinds of post it makes, where it came from (shipped, studied from real posts, or described by the person), what counts as it, and whether it is on. `toStudy` lists the formats to study: shapes seen in real posts that no format covers yet. Pass `makes` for the formats that make one kind of post. Every idea is made in one of these or waits under a format to study.',
    input: z.object({ workspaceId: id.optional(), makes: postFormat.optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const all = formatsOf(ctx.store, workspaceId).filter((f) => !input.makes || f.posts.includes(input.makes));
      return {
        formats: all.map((f) => listed(ctx, f, all)),
        toStudy: openStudies(ctx.store, workspaceId).map((s) => studyBrief(ctx, s)),
        forMatching: formatsForMatching(all),
        rule: 'Nothing is made without a format, and no format exists without its workflow. A format is saved only by a study.',
      };
    },
  }),
  defineOp({
    name: 'format_get', title: 'Read a format', readOnly: true,
    description: 'One format in full, both halves: what makes it work, why, its shape and what counts as it, and how it is made, step by step. Says where it came from and how many real posts it rests on.',
    input: z.object(formatIn),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const f = findFormat(ctx.store, workspaceId, input.key);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.key} here. See formats_list.`);
      return {
        ...listed(ctx, f, formatsOf(ctx.store, workspaceId)), whyHeading: whyHeading(f), why: f.why, worked: f.doc?.data.worked ?? '', shape: f.shape, examples: f.captureIds, compared: f.contrastIds, note: f.note,
        ...(f.shipped ? { advice: 'The studio’s general advice, not measured for you.' } : {}),
        workflow: { key: f.workflow.key, title: f.workflow.title, steps: f.workflow.steps.map((s) => ({ id: s.id, kind: s.kind, title: s.title, says: s.says })) },
      };
    },
  }),
  defineOp({
    name: 'format_switch', title: 'Switch a format on or off', personOnly: true,
    description: 'Switches a format off for this brand, or back on. One that is off is kept, and no idea is matched to it.',
    input: z.object({ ...formatIn, on: z.boolean() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const f = findFormat(ctx.store, workspaceId, input.key);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.key} here.`);
      return ctx.store.write(ctx.actor, `Switched “${f.name}” ${input.on ? 'on' : 'off'}`, (w) => (setKnowledge(w, workspaceId, f, { active: input.on }), { key: f.key, on: input.on }));
    },
  }),
  defineOp({
    name: 'format_counts', title: 'Say what counts as a format', personOnly: true,
    description: 'Keeps the lines under "What counts as this format". The next match reads them.',
    input: z.object({ ...formatIn, counts: z.array(z.string().min(2).max(300)).max(20) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const f = findFormat(ctx.store, workspaceId, input.key);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.key} here.`);
      return ctx.store.write(ctx.actor, `Changed what counts as “${f.name}”`, (w) => (setKnowledge(w, workspaceId, f, { counts: input.counts }), { key: f.key, counts: input.counts }));
    },
  }),
  defineOp({
    name: 'format_kind', title: 'Say what kind of post a format makes', personOnly: true,
    description: 'For a format of this brand’s own whose workflow never said what it fits: the kind of post it makes. Until it says, it is offered for nothing.',
    input: z.object({ ...formatIn, kind: z.enum(FORMAT_KINDS) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const f = findFormat(ctx.store, workspaceId, input.key);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.key} here.`);
      if (f.shipped || !f.workflow.doc) throw new StoreError('invalid', 'The studio ships this format and it stays as it is. Make a copy to change.');
      return ctx.store.write(ctx.actor, `“${f.name}” makes ${FORMAT_KIND_LABEL[input.kind].toLowerCase()} pieces`, (w) => {
        w.update('workflow', f.workflow.doc!.id, { fits: { ...f.workflow.fits, formats: [...POSTS_OF[input.kind]] }, changeNote: `Said what it fits: ${FORMAT_KIND_LABEL[input.kind].toLowerCase()}` });
        setKnowledge(w, workspaceId, f, { kind: input.kind });
        return { key: f.key, kind: input.kind };
      });
    },
  }),
  defineOp({
    name: 'format_copy', title: 'Make a copy of a format to change', personOnly: true,
    description: 'Makes this brand’s own copy of a format, both halves, under a new key. The one it came from is always kept. The copy has its own version history.',
    input: z.object({ ...formatIn, name: z.string().min(2).max(160).optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const f = findFormat(ctx.store, workspaceId, input.key);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.key} here.`);
      return copyFormat(ctx, workspaceId, f, { name: input.name });
    },
  }),
  defineOp({
    name: 'format_change', title: 'Change what a format of yours says', personOnly: true,
    description: 'Changes the words of the knowledge half of a format this brand made: its name, what makes it work, why, and its shape. A shipped one is changed by making a copy.',
    input: z.object({ ...formatIn, name: z.string().min(2).max(160).optional(), works: z.string().max(800).optional(), why: z.string().max(1500).optional(), shape: z.array(z.object({ when: z.string().max(60).default(''), what: z.string().min(1).max(400) })).max(14).optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const f = findFormat(ctx.store, workspaceId, input.key);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.key} here.`);
      if (f.shipped) throw new StoreError('invalid', 'The studio ships this format and it stays as it is. Make a copy to change.');
      const { workspaceId: _w, key: _k, ...patch } = input;
      return ctx.store.write(ctx.actor, `Changed the format “${f.name}”`, (w) => {
        const saved = setKnowledge(w, workspaceId, f, patch);
        if (input.name && f.workflow.doc) w.update('workflow', f.workflow.doc.id, { title: input.name });
        return { key: f.key, rev: saved.rev };
      });
    },
  }),
  defineOp({
    name: 'piece_format', title: 'Change the format of a piece', personOnly: true,
    description: 'Changes the format a piece is made in. Its workflow is that format’s workflow, so it changes with it: the two are never changed apart. Not while a run is making it: stop that first.',
    input: z.object({ projectId: id, key: workflowKey, why: z.string().max(400).default('') }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const workspaceId = project.workspaceId!;
      if (ctx.workspaceId && workspaceId !== ctx.workspaceId) throw new StoreError('invalid', 'That piece belongs to another brand.');
      const f = formatFor(ctx.store, workspaceId, input.key, project.data);
      const running = ctx.runner.runOf(project);
      if (running && (running.data.status === 'running' || running.data.status === 'waiting') && running.data.workflowKey !== f.key) {
        throw new StoreError('conflict', `“${project.data.title}” is going through “${running.data.title}” now. Stop it first.`);
      }
      const why = input.why.trim() || 'You picked it.';
      return ctx.store.write(ctx.actor, `“${project.data.title}” is now made as “${f.name}”`, (w) => {
        w.update('project', project.id, { workflowKey: f.key, formatWhy: why, formatBy: 'you' });
        const idea = project.data.conceptId ? w.list('concept', workspaceId).find((c) => c.id === project.data.conceptId) : null;
        if (idea) w.update('concept', idea.id, { formatKey: f.key, studyId: null, formatWhy: why, formatBy: 'you', formatAsk: null });
        return { projectId: project.id, key: f.key, title: f.name };
      });
    },
  }),
  defineOp({
    name: 'piece_make', title: 'Make a piece in a format', personOnly: true,
    description: 'Starts a piece straight from a format, with no idea behind it: a title, what it is about, and the account. It is created the way a kept idea is, so it carries the format and its workflow.',
    input: z.object({ ...formatIn, title: z.string().min(3).max(160), about: z.string().max(2000).default(''), accountId: id.optional(), platform: platformField.optional(), post: postFormat.optional() }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      const f = findFormat(ctx.store, workspaceId, input.key);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.key} here.`);
      const account = input.accountId ? ctx.store.get('account', input.accountId) : null;
      if (account && account.workspaceId !== workspaceId) throw new StoreError('invalid', 'That account belongs to another brand.');
      const post = input.post ?? f.posts[0];
      if (!post) throw new StoreError('invalid', `“${f.name}” has not said what kind of post it makes yet. Say so on its page first.`);
      const offered = account?.data.platforms.map((p) => p.platform) ?? [];
      const platform = input.platform ?? offered.find((p) => !f.platforms.length || f.platforms.includes(p)) ?? f.platforms[0] ?? (f.kind === 'article' ? 'blog' : f.kind === 'text_post' ? 'linkedin' : f.kind === 'long_video' ? 'youtube' : 'instagram');
      const about = input.about.trim();
      return ctx.store.write(ctx.actor, `Started “${input.title}” as “${f.name}”`, (w) => {
        const piece = openPiece(w, workspaceId, { conceptId: null, title: input.title.trim(), accountId: account?.id ?? null, platform, format: post, formatKey: f.key, why: 'You started it from this format.', by: 'you' });
        // What it is about goes on the board as the person's own note, where the board step reads it.
        if (about) w.create('boardItem', { projectId: piece.id, kind: 'note', x: 0, y: 1160, w: 280, h: 60, title: 'What this piece is about', text: about, author: 'user' }, { workspaceId });
        return { id: piece.id, title: piece.data.title, formatKey: f.key, format: f.name };
      });
    },
  }),
  defineOp({
    name: 'idea_format', title: 'Set the format of an idea', personOnly: true,
    description: 'The person settles or corrects an idea’s format: a format the brand has (`formatKey`), or "it is a new format" (`studyId` of a format to study, or `studyName` to note a new one). `countsAs` keeps the correction as a line under what counts as that format, which the next match reads.',
    input: z.object({ id, formatKey: workflowKey.optional(), studyId: id.optional(), studyName: z.string().min(3).max(160).optional(), why: z.string().max(400).default(''), countsAs: z.string().max(300).default('') }),
    run: (ctx, input) => {
      const idea = ctx.store.get('concept', input.id);
      const workspaceId = idea.workspaceId!;
      let studyId = input.studyId ?? null;
      if (!input.formatKey && !studyId && input.studyName) {
        if (!idea.data.inspiredBy.length) throw new StoreError('invalid', 'This idea has no real post behind it, so there is nothing to study. Pick a format for it.');
        studyId = noteStudy(ctx, workspaceId, { name: input.studyName, format: idea.data.format, platform: idea.data.platform, captureIds: idea.data.inspiredBy.map((i) => i.captureId).filter((c) => ctx.store.find('capture', c)) }).id;
      }
      if (!input.formatKey && !studyId) throw new StoreError('invalid', 'Pick a format, or say it is a new format to study.');
      const to = formatDecision(ctx.store, workspaceId, idea.data, { formatKey: input.formatKey, studyId });
      const result = decideFormat(ctx, idea, to, input.why.trim() || (to.formatKey ? 'You picked it.' : 'You said it is a new format.'), 'you');
      const line = input.countsAs.trim();
      const f = line && to.formatKey ? findFormat(ctx.store, workspaceId, to.formatKey) : undefined;
      if (f && line) ctx.store.write(ctx.actor, `Kept what counts as “${f.name}”`, (w) => setKnowledge(w, workspaceId, f, { counts: [...f.counts, line].slice(-20) }));
      return result;
    },
  }),
  defineOp({
    name: 'format_ask', title: 'Ask the person which format an idea is', agentOnly: true,
    description: 'When an idea’s format is not obvious: puts the two or three closest formats in front of the person, each with one line on why it might be the one. `study` true offers "it is a new format, study it", only for an idea that came from a real post. They pick on the idea.',
    input: z.object({ conceptId: id, candidates: z.array(z.object({ key: workflowKey, why: z.string().min(3).max(300) })).min(1).max(4), study: z.boolean().default(false), says: z.string().max(400).default('') }),
    run: (ctx, input) => {
      const idea = ctx.store.get('concept', input.conceptId);
      const workspaceId = idea.workspaceId!;
      const candidates = input.candidates.map((c) => ({ key: formatFor(ctx.store, workspaceId, c.key, idea.data).key, why: c.why }));
      const study = input.study && idea.data.inspiredBy.length > 0;
      ctx.store.write(ctx.actor, 'Asked which format an idea is', (w) => w.update('concept', idea.id, { formatAsk: { candidates, study, says: input.says, at: now() } }));
      return { asked: true, next: 'The person picks on the idea. Say in one sentence what you asked and stop.' };
    },
  }),
  defineOp({
    name: 'format_find', title: 'Find the format of an idea', personOnly: true,
    description: 'For an idea nobody has settled a format for: runs the short workflow "Find its format". An agent looks at the original, picks the format when it is obvious and writes why, and asks when it is not.',
    input: z.object({ id, ...choice }),
    run: (ctx, input) => {
      const idea = ctx.store.get('concept', input.id);
      const workspaceId = idea.workspaceId!;
      if (idea.data.formatKey && !formatProblem(findFormat(ctx.store, workspaceId, idea.data.formatKey), idea.data.formatKey, idea.data)) return { id: idea.id, formatKey: idea.data.formatKey, settled: true };
      const going = ctx.store.list('workflowRun', workspaceId).find((r) => r.data.workflowKey === 'find-format' && r.data.target.conceptId === idea.id && (r.data.status === 'running' || r.data.status === 'waiting'));
      if (going) return { id: idea.id, runId: going.id, settled: false };
      const inputs = { conceptId: idea.id, title: idea.data.title, cites: idea.data.inspiredBy.length > 0, post: FORMAT_LABEL[idea.data.format].toLowerCase() };
      const { run, sent } = ctx.runner.start('find-format', { workspaceId, conceptId: idea.id }, inputs, { provider: input.provider, model: input.model, effort: input.effort }, { place: 'backlog', label: `Find its format: ${idea.data.title}`.slice(0, 200), strict: true });
      return { id: idea.id, runId: run.id, settled: false, ...(sent ?? {}) };
    },
  }),
  defineOp({
    name: 'studies_list', title: 'List the formats to study', readOnly: true,
    description: 'The formats to study: shapes seen in real posts that no format here covers yet, each with its posts and the ideas waiting on it. A note of what was seen, not a format. Reuse one of these before noting another.',
    input: z.object({ workspaceId: id.optional() }),
    run: (ctx, input) => openStudies(ctx.store, workspaceOf(ctx, input.workspaceId)).map((s) => studyBrief(ctx, s)),
  }),
  defineOp({
    name: 'study_save', title: 'Note a format to study',
    description: 'Notes that several real posts share a shape none of the brand’s formats covers: a name, one line on the shape, the kind of post, and the posts (captureIds, read with capture_url). It is a note of what was seen, not a format: a format is saved only by a study, with its workflow. A name already noted gets the posts added to it. Ideas that need this shape pass its id as `studyId`.',
    input: z.object({ workspaceId: id.optional(), id: id.optional(), name: z.string().min(3).max(160), says: z.string().max(400).default(''), format: postFormat, platform: platformField.optional(), captureIds: z.array(id).min(1).max(20) }),
    run: (ctx, input) => {
      const workspaceId = workspaceOf(ctx, input.workspaceId);
      // Checked first: a shape a format already covers is not noted again.
      const covered = formatsOf(ctx.store, workspaceId).find((f) => f.active && words(f.name) === words(input.name));
      if (covered) throw new StoreError('invalid', `“${covered.name}” is a format this brand already has (${covered.key}). Make the ideas in it with formatKey instead of studying it again.`);
      const saved = noteStudy(ctx, workspaceId, input);
      return { ...studyBrief(ctx, saved), next: 'Pass this id as `studyId` on each idea that needs this format.' };
    },
  }),
  defineOp({
    name: 'study_same', title: 'Fold two formats to study together', personOnly: true,
    description: '"Same as": two notes are the same shape. The first is folded into the second, with its posts and the ideas waiting on it.',
    input: z.object({ id, sameAs: id }),
    run: (ctx, input) => {
      const from = ctx.store.get('formatStudy', input.id);
      const to = ctx.store.get('formatStudy', input.sameAs);
      if (from.id === to.id || from.workspaceId !== to.workspaceId) throw new StoreError('invalid', 'Pick another format to study to fold it into.');
      if (to.data.status !== 'open') throw new StoreError('invalid', `“${to.data.name}” is no longer waiting to be studied.`);
      return ctx.store.write(ctx.actor, `Folded “${from.data.name}” into “${to.data.name}”`, (w) => {
        const ideas = w.list('concept', from.workspaceId).filter((c) => c.data.studyId === from.id);
        for (const idea of ideas) w.update('concept', idea.id, { studyId: to.id });
        w.update('formatStudy', to.id, { captureIds: [...new Set([...to.data.captureIds, ...from.data.captureIds])].slice(0, 20) });
        w.update('formatStudy', from.id, { status: 'folded' });
        return { id: to.id, ideas: ideas.length };
      });
    },
  }),
  defineOp({
    name: 'study_is', title: 'Say a format to study is one you have', personOnly: true,
    description: '"It is one I have": the shape noted is a format the brand already has. The ideas waiting on it are made in that format, and the kept ones become pieces.',
    input: z.object({ id, formatKey: workflowKey }),
    run: (ctx, input) => {
      const study = ctx.store.get('formatStudy', input.id);
      const workspaceId = study.workspaceId!;
      const f = findFormat(ctx.store, workspaceId, input.formatKey);
      if (!f || !f.active) throw new StoreError('invalid', 'Pick a format that is on.');
      return ctx.store.write(ctx.actor, `“${study.data.name}” is “${f.name}”`, (w) => ({ id: study.id, formatKey: f.key, ...releaseStudy(w, workspaceId, study.id, f.key) }));
    },
  }),
  defineOp({
    name: 'study_remove', title: 'Remove a format to study', personOnly: true,
    description: 'Removes the note. Ideas that waited on it have no format settled again.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const study = ctx.store.get('formatStudy', input.id);
      return ctx.store.write(ctx.actor, `Removed the format to study “${study.data.name}”`, (w) => {
        for (const idea of w.list('concept', study.workspaceId).filter((c) => c.data.studyId === study.id)) w.update('concept', idea.id, { studyId: null, formatWhy: '', formatBy: '' });
        w.remove(study.id);
        return { removed: study.id };
      });
    },
  }),
  defineOp({
    name: 'study_fold', title: 'Add a study’s posts to a format instead', personOnly: true,
    description: 'When a study turns out to be of a format the brand already has: adds the posts it read to that format as examples instead of saving a new one. For a shipped format, the brand’s own copy is made and grounded in them, and the shipped one stays. Ideas waiting on the study are made in that format.',
    input: z.object({ breakdownId: id, formatKey: workflowKey }),
    run: (ctx, input) => {
      const session = ctx.store.get('breakdown', input.breakdownId);
      const workspaceId = session.workspaceId!;
      if (session.data.outcome) throw new StoreError('conflict', 'This study is already finished.');
      const f = findFormat(ctx.store, workspaceId, input.formatKey);
      if (!f) throw new StoreError('not_found', `There is no format called ${input.formatKey} here.`);
      const posts = session.data.sources.filter((s) => ctx.store.find('capture', s)?.workspaceId === workspaceId);
      if (!posts.length) throw new StoreError('invalid', 'This study has read no post yet, so there is nothing to add.');
      const worked = session.data.summary;
      // A shipped format is never changed: the brand's grounded copy takes the examples, and one already made is added to.
      const grounded = f.shipped ? formatsOf(ctx.store, workspaceId).find((x) => !x.shipped && x.from === f.key && x.origin === 'studied') : f;
      const key = grounded ? grounded.key : copyFormat(ctx, workspaceId, f, { posts, worked, breakdownId: null }).key;
      const run = session.data.runId ? ctx.store.find('workflowRun', session.data.runId) : null;
      if (run && (run.data.status === 'running' || run.data.status === 'waiting')) { try { ctx.runner.stop(run.id); } catch (error) { console.error('[formats]', error); } }
      return ctx.store.write(ctx.actor, `Added ${counted(posts.length, 'post')} to “${f.name}” as examples`, (w) => {
        if (grounded) setKnowledge(w, workspaceId, grounded, { captureIds: [...new Set([...grounded.captureIds, ...posts])].slice(0, 40), origin: 'studied', ...(worked && !grounded.doc?.data.worked ? { worked } : {}) });
        const draft = session.data.draftKey ? w.list('workflow', workspaceId).find((d) => d.workspaceId === workspaceId && d.data.key === session.data.draftKey && d.data.draft) : null;
        if (draft) w.remove(draft.id);
        w.update('breakdown', session.id, { outcome: 'dropped' });
        const released = session.data.studyId && w.list('formatStudy', workspaceId).some((s) => s.id === session.data.studyId) ? releaseStudy(w, workspaceId, session.data.studyId, key) : { pieces: 0, ready: 0, notYet: [] };
        return { formatKey: key, posts: posts.length, ...released };
      });
    },
  }),
  defineOp({
    name: 'formats_pass_undo', title: 'Undo what was set when formats arrived', personOnly: true,
    description: 'Puts back everything the studio changed in this brand when formats arrived: the format set on each older piece and idea, the notes made from older learned formats, and the keys of this brand’s own versions of workflows. Things changed by hand since are left alone.',
    input: z.object({ workspaceId: id.optional() }),
    run: (ctx, input) => undoPass(ctx.store, workspaceOf(ctx, input.workspaceId), ctx.actor),
  }),
];

// ---- When formats arrived: the one-time pass over older data -------------------------------------------------------

type Change = NonNullable<Data<'workspace'>['formatsPass']>['changes'][number];
export const PASS_NOTE = 'Set when formats arrived';

/**
 * What the pass would do to one brand, without doing it: each thing, what it is and what it would become. Nothing in
 * progress changes: a piece keeps its run and its steps.
 */
export function planPass(store: Store, workspaceId: string): { changes: Change[]; apply: (w: Writer) => void } {
  const changes: Change[] = [];
  const work: Array<(w: Writer) => void> = [];
  const flows = store.list('workflow', workspaceId).filter((d) => d.workspaceId === workspaceId);
  const taken = new Set([...workflowsFor(flows, workspaceId).map((x) => x.key), ...flows.map((d) => d.data.key)]);
  const moved = new Map<string, string>();
  // 1. A brand's own version of a workflow that is now a shipped format, or a general one: it becomes the brand's own
  //    format under a key of its own, with its history. Nothing of theirs is dropped.
  for (const doc of flows) {
    const k = doc.data.key;
    if (doc.data.draft || doc.data.shelf !== 'making') continue;
    if (!isShippedFormat(k) && !['carousel', 'text-post', 'article'].includes(k)) continue;
    const shipped = workflowsFor([], workspaceId).find((x) => x.key === k);
    const same = shipped && JSON.stringify(shipped.steps) === JSON.stringify(doc.data.steps) && shipped.title === doc.data.title;
    if (same) continue;
    let key = `${k}-mine`;
    for (let n = 2; taken.has(key); n++) key = `${k}-mine-${n}`;
    taken.add(key);
    moved.set(k, key);
    const title = doc.data.title === shipped?.title || !doc.data.title ? `${doc.data.title} (yours)` : doc.data.title;
    changes.push({ kind: 'workflow', id: doc.id, what: `Your version of “${doc.data.title}” is now your own format, “${title}”.`, was: { key: k, title: doc.data.title, from: doc.data.from }, now: { key, title }, made: false });
    work.push((w) => w.update('workflow', doc.id, { key, title, from: { key: k, rev: doc.data.from?.rev ?? 0 }, changeNote: `${PASS_NOTE}: your version of “${doc.data.title}” became a format of your own` }));
  }
  // 2. Every whole-piece making workflow of the brand's own gets its knowledge half, so it is a format with an origin.
  const have = new Set(store.list('contentFormat', workspaceId).filter((d) => d.workspaceId === workspaceId).map((d) => d.data.key));
  const breakdowns = store.list('breakdown', workspaceId).filter((b) => b.workspaceId === workspaceId);
  const MODE_KIND: Record<string, FormatKind> = { 'mode-video': 'short_video', 'mode-carousel': 'carousel', 'mode-image': 'image', 'mode-post': 'text_post' };
  for (const doc of flows) {
    const key = moved.get(doc.data.key) ?? doc.data.key;
    if (doc.data.draft || doc.data.shelf !== 'making' || doc.data.inputs.some((i) => i.required)) continue;
    if (!moved.has(doc.data.key) && (isShippedFormat(key) || ['carousel', 'text-post', 'article'].includes(key) || workflowsFor([], workspaceId).some((x) => x.key === key))) continue;
    if (have.has(key)) continue;
    const record = breakdowns.filter((b) => b.data.workflowId === doc.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const posts = record?.data.sources ?? [];
    const kind: FormatKind | '' = doc.data.fits.formats?.length ? formatKindOf(doc.data.fits.formats[0]!) : (record ? MODE_KIND[record.data.modeKey] ?? '' : '');
    const origin = posts.length ? 'studied' as const : 'described' as const;
    const name = moved.has(doc.data.key) ? (changes.find((c) => c.id === doc.id)!.now.title as string) : doc.data.title;
    const data: Data<'contentFormat'> = {
      key, name, kind, works: record?.data.summary.slice(0, 800) || doc.data.purpose, why: '', worked: '', shape: [], counts: [], origin, captureIds: posts, contrastIds: [],
      breakdownId: record?.id ?? null, from: moved.has(doc.data.key) ? doc.data.key : doc.data.from && doc.data.from.key !== key ? doc.data.from.key : null, active: true, note: PASS_NOTE,
    };
    changes.push({ kind: 'contentFormat', id: key, what: `“${name}” is now shown as a format: ${origin === 'studied' ? `studied from ${counted(posts.length, 'post')}` : 'described by you'}${kind ? '' : ', and it asks once what kind of post it makes'}.`, was: {}, now: { key, origin, kind }, made: true });
    work.push((w) => {
      w.create('contentFormat', data, { workspaceId });
      // Bug 4: a workflow that never said what it fits is marked with the kind of post it was studied from.
      if (kind && !doc.data.fits.formats?.length) w.update('workflow', doc.id, { fits: { ...doc.data.fits, formats: [...POSTS_OF[kind]] } });
    });
  }
  // 3. Older learned formats have no workflow, so they are not formats: each becomes a format to study, with its posts.
  const studies = store.list('formatStudy', workspaceId).filter((s) => s.workspaceId === workspaceId);
  const studyOf = new Map<string, string>();
  for (const recipe of store.list('recipe', workspaceId).filter((r) => r.workspaceId === workspaceId)) {
    const made = studies.find((s) => s.data.recipeId === recipe.id);
    if (made) { studyOf.set(recipe.id, made.id); continue; }
    const studyId = `study-${recipe.id}`.slice(0, 80);
    studyOf.set(recipe.id, studyId);
    changes.push({ kind: 'formatStudy', id: studyId, what: `The learned format “${recipe.data.name}” has no workflow, so it is now a format to study, with its ${counted(recipe.data.captureIds.length, 'post')} attached. “Finish it” runs the study.`, was: {}, now: { recipeId: recipe.id }, made: true });
    work.push((w) => w.create('formatStudy', {
      name: recipe.data.name, says: recipe.data.summary.slice(0, 400), format: recipe.data.format, platform: recipe.data.platform, captureIds: recipe.data.captureIds.slice(0, 20),
      status: recipe.data.active ? 'open' : 'folded', formatKey: null, breakdownId: null, fromConceptId: null, recipeId: recipe.id, runId: null,
    }, { id: studyId, workspaceId }));
  }
  // 4. Every older piece gets the shipped format whose steps it is already on. Its run and its steps stay as they are.
  const formats = formatsFor(workflowsFor(flows, workspaceId), [], workspaceId).map((f) => f.key);
  const ownKeys = new Set(flows.filter((d) => !d.data.draft && d.data.shelf === 'making').map((d) => d.data.key));
  const pieceKey = new Map<string, string>();
  for (const piece of store.list('project', workspaceId).filter((p) => p.workspaceId === workspaceId)) {
    const was = piece.data.workflowKey;
    let key = was && moved.has(was) ? moved.get(was)! : was;
    const isFormat = key && (isShippedFormat(key) || ownKeys.has(was ?? '') || moved.has(was ?? '') || formats.includes(key));
    if (!isFormat || ['carousel', 'text-post', 'article'].includes(key ?? '')) key = pickOld(piece.data.format, piece.data.platform, key);
    pieceKey.set(piece.id, key!);
    if (key === was && piece.data.formatBy) continue;
    if (key === was) { work.push((w) => w.update('project', piece.id, { formatWhy: 'It was already made this way.', formatBy: 'pass' })); continue; }
    changes.push({ kind: 'project', id: piece.id, what: `“${piece.data.title}” is made as “${nameOf(key!)}”${was ? `, the format with the steps of “${was}”` : ''}.`, was: { workflowKey: was ?? null, formatWhy: piece.data.formatWhy, formatBy: piece.data.formatBy }, now: { workflowKey: key }, made: false });
    work.push((w) => w.update('project', piece.id, { workflowKey: key, formatWhy: `${PASS_NOTE}. It is the format with the steps this piece was already on. Change it if it is not right.`, formatBy: 'pass' }));
  }
  // 5. A kept idea follows its piece. One still waiting that rested on a learned format needs that format studied.
  for (const idea of store.list('concept', workspaceId).filter((c) => c.workspaceId === workspaceId)) {
    if (idea.data.formatKey || idea.data.studyId) continue;
    const piece = store.list('project', workspaceId).find((p) => p.data.conceptId === idea.id);
    if (piece) {
      const key = pieceKey.get(piece.id)!;
      changes.push({ kind: 'concept', id: idea.id, what: `The idea “${idea.data.title}” is in the format of its piece.`, was: { formatKey: null, studyId: null, formatWhy: idea.data.formatWhy, formatBy: idea.data.formatBy }, now: { formatKey: key }, made: false });
      work.push((w) => w.update('concept', idea.id, { formatKey: key, formatWhy: PASS_NOTE, formatBy: 'pass' }));
    } else if (idea.data.status === 'new' && idea.data.recipeId && studyOf.has(idea.data.recipeId) && idea.data.inspiredBy.length) {
      const studyId = studyOf.get(idea.data.recipeId)!;
      changes.push({ kind: 'concept', id: idea.id, what: `The idea “${idea.data.title}” rested on a learned format with no workflow, so it needs that format studied.`, was: { formatKey: null, studyId: null, formatWhy: idea.data.formatWhy, formatBy: idea.data.formatBy }, now: { studyId }, made: false });
      work.push((w) => w.update('concept', idea.id, { studyId, formatWhy: `${PASS_NOTE}: it was pitched in a learned format that has no workflow yet.`, formatBy: 'pass' }));
    }
  }
  return { changes, apply: (w) => { for (const step of work) step(w); } };
}

const nameOf = (key: string) => formatsFor(workflowsFor([], null), [], null).find((f) => f.key === key)?.name ?? key;

/** The shipped format an older piece is given. */
export function pickOld(post: Post, platform: Platform, key: string | undefined): string {
  if (platform === 'newsletter' || post === 'newsletter') return 'newsletter-issue';
  const shipped = key && isShippedFormat(key) ? formatsFor(workflowsFor([], null), [], null).find((f) => f.key === key) : undefined;
  if (shipped && formatMakes(shipped, { format: post, platform })) return shipped.key;
  const first: Partial<Record<Post, string>> = {
    ugc_video: 'ugc', motion_graphic: 'motion-video', short_video: 'short-video', brand_video: 'short-video', long_video: 'deep-dive', meme: 'meme-twist',
    image_post: 'bold-line', story: 'bold-line', ad: 'bold-line', carousel: 'step-by-step', blog_post: 'how-to-guide',
  };
  return first[post] ?? 'story-lesson';
}

/**
 * Runs the pass once for every brand that has not had it, and again after a restore brings older data back. It is
 * written on the brand as a list anyone can read (Brand, Formats), and it can be undone.
 */
export function formatsArrived(store: Store): Array<{ workspaceId: string; changes: number }> {
  const done: Array<{ workspaceId: string; changes: number }> = [];
  for (const brand of store.list('workspace')) {
    try {
      const plan = planPass(store, brand.id);
      if (!plan.changes.length && brand.data.formatsPass) { if (plan.apply) store.write(SYSTEM, 'Noted how older pieces were made', (w) => plan.apply(w)); continue; }
      const before = brand.data.formatsPass && !brand.data.formatsPass.undoneAt ? brand.data.formatsPass.changes : [];
      // Undone by the person: it is not done again behind their back.
      if (brand.data.formatsPass?.undoneAt) continue;
      store.write(SYSTEM, plan.changes.length ? `Formats arrived: ${counted(plan.changes.length, 'thing')} set` : 'Formats arrived: nothing older to set', (w) => {
        plan.apply(w);
        w.update('workspace', brand.id, { formatsPass: { at: brand.data.formatsPass?.at || now(), undoneAt: '', changes: [...before, ...plan.changes].slice(-5000) } });
      });
      done.push({ workspaceId: brand.id, changes: plan.changes.length });
    } catch (error) {
      console.error('[formats]', brand.id, error);
    }
  }
  return done;
}

/** Puts back what the pass changed, where it still stands as the pass left it. */
export function undoPass(store: Store, workspaceId: string, actor: OpContext['actor'] = SYSTEM) {
  const brand = store.get('workspace', workspaceId);
  const pass = brand.data.formatsPass;
  if (!pass || pass.undoneAt) throw new StoreError('invalid', 'There is nothing to undo here.');
  let undone = 0; let left = 0;
  store.write(actor, 'Undid what was set when formats arrived', (w) => {
    for (const change of [...pass.changes].reverse()) {
      const kind = change.kind as 'workflow' | 'contentFormat' | 'formatStudy' | 'project' | 'concept';
      if (change.made) {
        const doc = kind === 'contentFormat' ? w.list('contentFormat', workspaceId).find((d) => d.data.key === change.id && d.data.note === PASS_NOTE) : w.list(kind, workspaceId).find((d) => d.id === change.id);
        // A format to study that has since been studied, or has ideas the person put under it, stays.
        const used = doc && kind === 'formatStudy' && ((doc as Doc<'formatStudy'>).data.status !== 'open' || w.list('concept', workspaceId).some((c) => c.data.studyId === doc.id && !pass.changes.some((x) => x.kind === 'concept' && x.id === c.id)));
        if (doc && !used) { w.remove(doc.id); undone++; } else left++;
        continue;
      }
      const doc = w.list(kind, workspaceId).find((d) => d.id === change.id);
      const stands = doc && Object.entries(change.now).every(([k, v]) => JSON.stringify((doc.data as Record<string, unknown>)[k] ?? null) === JSON.stringify(v ?? null));
      if (!doc || !stands) { left++; continue; }
      // A piece that had no workflow named goes back to having none.
      w.update(kind as 'project', doc.id, Object.fromEntries(Object.entries(change.was).map(([k, v]) => [k, k === 'workflowKey' && v === null ? undefined : v])) as never);
      undone++;
    }
    w.update('workspace', workspaceId, { formatsPass: { ...pass, undoneAt: now() } });
  });
  return { undone, left, note: left ? `${counted(left, 'thing')} had been changed since and ${left === 1 ? 'was' : 'were'} left as ${left === 1 ? 'it is' : 'they are'}.` : '' };
}
