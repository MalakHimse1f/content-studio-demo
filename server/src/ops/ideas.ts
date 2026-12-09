// Ideas: proposed from real sources, never twice, and decided by the person with their reasons kept.
import { z } from 'zod';

import { concept, id, type Data, type Doc } from '@studio/shared/domain';
import { FORMATS_IN, typeOf, typesFor, typesInWords } from '@studio/shared/posts';
import { droppedSource, formatGap } from '@studio/shared/research';
import { sameIdea, stems, tooClose } from '@studio/shared/similar';
import { formatProblem } from '@studio/shared/formats';
import { now, StoreError, type Writer } from '../store/store.ts';
import { findFormat, formatDecision, NO_DECISION, openPiece } from './contentFormats.ts';
import { capped, citable, strongestFor, type Strength } from './evidence.ts';
import { humanized, ideaWords } from './humanized.ts';
import { defineOp, patchOf, workspaceOf, type Op, type OpContext } from './registry.ts';
import { runningRun } from './runs.ts';

const maybeWorkspace = { workspaceId: id.optional().describe('Defaults to the workspace the person is in.') };

export const fields = patchOf(concept.omit({ status: true, rejectReason: true, decidedAt: true, runId: true, score: true, scoreNotes: true, nearIds: true, campaignId: true, threadId: true, threadAt: true, formatBy: true, formatAsk: true }));

/** Everything already pitched or being made in a workspace. */
const catalog = (ctx: OpContext, workspaceId: string) => [
  ...ctx.store.list('concept', workspaceId).filter((c) => c.workspaceId === workspaceId).map((c) => ({ id: c.id, title: c.data.title, topic: c.data.topic, hook: c.data.hook, angle: c.data.angle, status: c.data.status, reason: c.data.rejectReason, ...(c.data.campaignId ? { campaignId: c.data.campaignId } : {}) })),
  ...ctx.store.list('project', workspaceId).filter((p) => p.workspaceId === workspaceId && !p.data.conceptId).map((p) => ({ id: p.id, title: p.data.title, topic: '', hook: '', angle: '', status: p.data.stage as string, reason: '' })),
];

/** Checks what is newly leaned on. Citations already on an idea stay, even if their source has since gone. */
function checkSources(ctx: OpContext, workspaceId: string, idea: Idea, before?: Idea) {
  const known = new Set(before?.inspiredBy.map((i) => i.captureId));
  for (const used of idea.inspiredBy) if (!known.has(used.captureId)) citable(ctx, workspaceId, used.captureId);
  if (idea.recipeId && idea.recipeId !== before?.recipeId) {
    const format = ctx.store.get('recipe', idea.recipeId);
    if (format.workspaceId !== workspaceId) throw new StoreError('invalid', 'That format belongs to another workspace.');
    const gap = formatGap(format.data, (c) => ctx.store.find('capture', c)?.data);
    if (gap) throw new StoreError('invalid', `Don't rest a new idea on “${format.data.name}” yet: it ${gap}. Fix the format with recipe_save first, or leave recipeId out.`);
  }
}

function checkTrend(ctx: OpContext, workspaceId: string, trendId: string | null | undefined) {
  if (trendId && ctx.store.get('trend', trendId).workspaceId !== workspaceId) throw new StoreError('invalid', 'That pattern belongs to another workspace.');
}

/** How strong the idea may be called. Claiming more than the sources carry is refused when it was asked for. */
function strengthOf(ctx: OpContext, idea: Idea, claimed: Strength | undefined): Strength {
  const limit = strongestFor(idea.inspiredBy.map((i) => ctx.store.find('capture', i.captureId)));
  if (claimed === 'strong' && limit !== 'strong') {
    throw new StoreError('invalid', 'Call an idea strong only when at least two real sources from different accounts, each broken down with capture_analyze, did at least twice what is usual for their account (account_scan gives that). Otherwise use "promising" or "thin".');
  }
  return capped(idea.strength, limit);
}

/**
 * Never the same idea twice. An exact repeat of a title or opening is refused; a near one needs a
 * concrete difference. A revision that changes the title, subject or opening answers for everything
 * it is near; a smaller one only for what it newly resembles. Returns the ideas it stands next to.
 */
function checkRepeat(ctx: OpContext, workspaceId: string, idea: Idea, difference: string, self?: { id: string; before: Idea }): string[] {
  const others = catalog(ctx, workspaceId).filter((o) => o.id !== self?.id);
  const reshaped = self !== undefined && (['title', 'topic', 'hook'] as const).some((k) => [...stems(self.before[k])].sort().join() !== [...stems(idea[k])].sort().join());
  const fresh = (test: typeof tooClose, all = false) => others.filter((o) => test(idea, o) && (all || !(self && test(self.before, o))));
  const named = (list: typeof others) => list.slice(0, 4).map((c) => `“${c.title}” (${c.status === 'rejected' ? `turned down${c.reason ? `: ${c.reason}` : ''}` : c.status})`).join('; ');
  const same = fresh(sameIdea);
  if (same.length) throw new StoreError('conflict', `That repeats what has already been pitched: ${named(same)}. It was not saved. Pitch a different idea instead, from another post or angle.`);
  const close = fresh(tooClose, reshaped);
  if (close.length && difference.trim().length < 20) {
    throw new StoreError('conflict', `This is too close to what has already been pitched: ${named(close)}. It was not saved. Pitch a different idea instead, or say concretely in distinctFrom what makes this a different piece.`);
  }
  return others.filter((o) => tooClose(idea, o)).slice(0, 4).map((o) => o.id);
}

type Idea = Doc<'concept'>['data'];
type Format = Data<'concept'>['format'];

/**
 * An agent's new idea keeps to what the person asked for: in a run, its types and numbers, from a real
 * example, naming the format it saw; outside one, the types the brand chose. A campaign keeps to its own.
 */
function checkType(ctx: OpContext, workspaceId: string, idea: Idea, run: Doc<'run'> | null, forCampaign: boolean) {
  const type = typeOf(idea.format);
  const wanted = (types: Format[]) => `Pitch it as one of those (format ${types.flatMap((t) => FORMATS_IN[t]!).join(', ')}), or pitch something else.`;
  const { droppedPeers } = ctx.store.get('workspace', workspaceId).data;
  for (const used of idea.inspiredBy) {
    const source = ctx.store.find('capture', used.captureId);
    const gone = source && droppedSource(droppedPeers, source.data);
    if (gone) throw new StoreError('invalid', `They removed ${gone.name} from their sources. Don't cite its posts; pitch from another.`);
  }
  if (!run) {
    if (forCampaign) return;
    const { types, chosen } = typesFor(ctx.store.get('workspace', workspaceId), ctx.store.list('account', workspaceId), ctx.store.list('strategy', workspaceId));
    if (chosen && !types.includes(type)) throw new StoreError('invalid', `This brand wants ${typesInWords(types)} only. ${wanted(types)}`);
    return;
  }
  const kinds = [...new Set(run.data.formats.map(typeOf))];
  if (kinds.length && !kinds.includes(type)) throw new StoreError('invalid', `They asked for ${typesInWords(kinds)} only. ${wanted(kinds)}`);
  const ask = run.data.asks.find((a) => typeOf(a.type) === type);
  const made = ctx.store.list('concept', workspaceId).filter((c) => c.data.runId === run.id && typeOf(c.data.format) === type).length;
  if (ask && made >= ask.count) throw new StoreError('invalid', `That makes more than the ${ask.count} ${typesInWords([type])} they asked for. Pitch a type that is still short, or finish.`);
  if (!idea.inspiredBy.length) throw new StoreError('invalid', 'Cite in inspiredBy at least one real post you read. An idea never goes out without a real example.');
  if (!idea.seenFormat.trim() && !idea.recipeId) throw new StoreError('invalid', 'Name in seenFormat the format of the posts you are making your own version of, such as “UGC talking head” or “motion graphic explainer”.');
}

/** Longest an agent's opening may run. Any more is an explanation, not a hook. */
const HOOK = 160;
function checkShape(asked: Partial<Idea>) {
  const long = [asked.hook ?? '', ...(asked.altHooks ?? [])].find((h) => h.length > HOOK);
  if (long) throw new StoreError('invalid', `A hook is what is said or shown first, in under ${HOOK} characters. Tighten “${long.slice(0, 60)}…” and keep the explanation in the angle.`);
  if (/^\s*pillar[\s:-]/i.test(asked.angle ?? '')) throw new StoreError('invalid', 'Name the pillar in `pillar`, and start the angle with the idea itself.');
}

const projectFor = (w: Writer, workspaceId: string, conceptId: string) => w.list('project', workspaceId).find((p) => p.data.conceptId === conceptId);

/** Saves a new idea or revises one, with every check an agent's idea must pass. `also` runs in the same write. */
export function saveIdea(ctx: OpContext, input: { workspaceId?: string; id?: string; idea: Partial<Idea> }, extra: Partial<Idea> = {}, also?: (w: Writer, doc: Doc<'concept'>) => void) {
  const agent = ctx.actor.type !== 'user';
  const asked = { ...input.idea, ...extra } as Partial<Idea>;
  if (agent) checkShape(asked);
  const held = input.id ? ctx.store.get('concept', input.id) : null;
  humanized(ctx, held?.workspaceId ?? workspaceOf(ctx, input.workspaceId), ideaWords(asked), held ? ideaWords(held.data) : undefined, [asked.title]);
  const from = ctx.threadId ? { threadId: ctx.threadId, threadAt: now() } : {};
  if (input.id) {
    const current = ctx.store.get('concept', input.id);
    const next = concept.parse({ ...current.data, ...asked, ...from });
    // The format decision. It is checked whenever it is given, and whenever the kind of post changes under it.
    const redecided = asked.formatKey !== undefined || asked.studyId !== undefined;
    const reshapedPost = next.format !== current.data.format || next.platform !== current.data.platform;
    if (redecided) {
      const decision = formatDecision(ctx.store, current.workspaceId!, next, { formatKey: asked.formatKey ?? (asked.studyId ? null : current.data.formatKey), studyId: asked.studyId ?? (asked.formatKey ? null : current.data.studyId) });
      if (!decision.formatKey && !decision.studyId) throw new StoreError('invalid', agent ? NO_DECISION : 'Pick the format this idea is made in, or say it needs study.');
      Object.assign(next, decision, { formatBy: agent ? 'agent' : 'you', formatAsk: null });
      if (asked.formatWhy === undefined && (decision.formatKey !== current.data.formatKey || decision.studyId !== current.data.studyId)) next.formatWhy = agent ? '' : 'You picked it.';
      if (agent && next.formatWhy.trim().length < 8) throw new StoreError('invalid', 'Say in `formatWhy`, in one sentence, why this format.');
    } else if (reshapedPost && next.formatKey) {
      const problem = formatProblem(findFormat(ctx.store, current.workspaceId!, next.formatKey), next.formatKey, next);
      if (problem) throw new StoreError('invalid', `${problem} The kind of post changed, so say again which format it is made in (formatKey), or that it needs study (studyId).`);
    }
    const piece = ctx.store.list('project', current.workspaceId).find((p) => p.data.conceptId === current.id);
    if (piece && next.studyId && piece.data.stage !== 'todo') throw new StoreError('conflict', `“${piece.data.title}” is already being made. Change its format in Studio instead of sending it back to study.`);
    checkSources(ctx, current.workspaceId!, next, current.data);
    checkTrend(ctx, current.workspaceId!, asked.trendId);
    next.strength = strengthOf(ctx, next, asked.strength);
    // The person may word their own idea however they like.
    if (agent) next.nearIds = checkRepeat(ctx, current.workspaceId!, next, asked.distinctFrom ?? '', { id: current.id, before: current.data });
    return ctx.store.write(ctx.actor, 'Revised an idea', (w) => {
      const doc = w.update('concept', current.id, next);
      const project = projectFor(w, current.workspaceId!, current.id);
      // Bug 3: revising a kept idea settles its piece again. The piece's format and workflow are the idea's.
      if (project && next.studyId) w.remove(project.id);
      else if (project) w.update('project', project.id, { title: next.title, platform: next.platform, format: next.format, ...(next.formatKey && next.formatKey !== project.data.workflowKey ? { workflowKey: next.formatKey, formatWhy: next.formatWhy, formatBy: next.formatBy } : {}) });
      else if (next.status === 'accepted' && next.formatKey && redecided) openPiece(w, current.workspaceId!, { conceptId: current.id, title: next.title, accountId: next.accountId, platform: next.platform, format: next.format, campaignId: next.campaignId, formatKey: next.formatKey, why: next.formatWhy, by: next.formatBy });
      also?.(w, doc);
      return { id: doc.id, ...doc.data };
    });
  }
  const workspaceId = workspaceOf(ctx, input.workspaceId);
  const parsed = concept.safeParse({ ...asked, ...from });
  if (!parsed.success) throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `idea.${i.path.join('.')}: ${i.message}`).join('; '));
  const idea = parsed.data;
  if (idea.title.trim().length < 3 || idea.hook.trim().length < 3) throw new StoreError('invalid', 'An idea needs a title and a hook.');
  if (agent && idea.topic.trim().length < 3) throw new StoreError('invalid', 'Say in `topic` what the idea is about, in a few words. It is how repeats are caught.');
  checkSources(ctx, workspaceId, idea);
  checkTrend(ctx, workspaceId, idea.trendId);
  const run = runningRun(ctx, workspaceId);
  if (agent) checkType(ctx, workspaceId, idea, run, Boolean(asked.campaignId));
  // The one rule, for everyone: an idea is saved in a format the brand has, or under a format to study. Never neither.
  const decision = formatDecision(ctx.store, workspaceId, idea, asked);
  if (!decision.formatKey && !decision.studyId) throw new StoreError('invalid', agent ? NO_DECISION : 'Pick the format this idea is made in, or say it needs study.');
  if (run?.data.formatKey && decision.formatKey !== run.data.formatKey) throw new StoreError('invalid', `They asked for ideas in the format ${run.data.formatKey} only. Pitch this one in it (formatKey "${run.data.formatKey}"), or pitch another idea that fits it.`);
  if (agent && idea.formatWhy.trim().length < 8) throw new StoreError('invalid', 'Say in `formatWhy`, in one sentence, why this format, or what about the shape is new when it needs study.');
  Object.assign(idea, decision, { formatBy: agent ? 'agent' : 'you', formatAsk: null });
  if (!agent && !idea.formatWhy.trim()) idea.formatWhy = decision.formatKey ? 'You picked it.' : 'You said it needs study.';
  idea.runId = run?.id ?? null;
  idea.strength = strengthOf(ctx, idea, asked.strength);
  idea.nearIds = checkRepeat(ctx, workspaceId, idea, idea.distinctFrom);
  return ctx.store.write(ctx.actor, `Pitched “${idea.title}”`, (w) => {
    const doc = w.create('concept', idea, { workspaceId });
    also?.(w, doc);
    return { id: doc.id, ...doc.data };
  });
}

export const ideaOps: Op[] = [
  defineOp({
    name: 'concepts_list', title: 'Read every idea', readOnly: true,
    description: 'Everything already pitched or made in this workspace, including ideas the user turned down and why. Read it before proposing anything: never pitch these again, and learn from the reasons.',
    input: z.object(maybeWorkspace),
    run: (ctx, input) => catalog(ctx, workspaceOf(ctx, input.workspaceId)),
  }),
  defineOp({
    name: 'concept_save', title: 'Save an idea',
    description: 'Put an idea on the backlog, or revise one (pass id; only what you pass changes). It needs a specific title, `topic` (the subject or claim in a few words), the angle (two or three sentences), the strategy `pillar` it serves, the hook (under 160 characters) in the words or picture that open it, two or three other ways to open it in `altHooks`, and a sketch of how it unfolds, ending on the payoff, each line about ten words (detail belongs in the angle). `inspiredBy` cites sources you read with capture_url (videos need a saved breakdown) and what exactly you borrow from each; `seenFormat` says in words the format of the real posts it makes its own version of. Every idea carries a format decision, and one without it is refused: `formatKey` is the format of this brand’s it is made in (formats_list), with one sentence of reason in `formatWhy`; or, only when no format covers the shape of the post, `studyId` is the format to study it waits under (studies_list, study_save). Exactly one of the two. Say in `originality` what makes it theirs. In `recordingReason` name the real voice or camera work the researched format calls for and why, when it applies. `whyNow` and `risks` are short and honest. Anything only the person can answer goes in `questions`, at most three. If it resembles something already pitched, say in `distinctFrom` how it differs, or pitch something else.',
    input: z.object({ ...maybeWorkspace, id: id.optional(), idea: fields }),
    run: (ctx, input) => saveIdea(ctx, input),
  }),
  defineOp({
    name: 'concept_decide', title: 'Keep or turn down an idea', guarded: true,
    description: 'Records the user’s decision on an idea. Only use it when they told you their decision. When turning one down, keep their reason in their own words: every agent learns from it.',
    input: z.object({ id, decision: z.enum(['keep', 'reject', 'reopen']), reason: z.string().max(600).optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, input.decision === 'keep' ? 'Kept an idea' : input.decision === 'reject' ? 'Turned down an idea' : 'Reopened an idea', (w) => {
      const current = w.get('concept', input.id);
      const workspaceId = current.workspaceId!;
      const status = input.decision === 'keep' ? 'accepted' : input.decision === 'reject' ? 'rejected' : 'new';
      const doc = w.update('concept', current.id, { status, rejectReason: status === 'rejected' ? (input.reason?.trim() ?? current.data.rejectReason) : '', decidedAt: status === 'new' ? null : now() });
      const project = projectFor(w, workspaceId, current.id);
      // The one door: keeping a ready idea makes the piece, on its format's workflow. Keeping one that needs study, or
      // one nobody has settled a format for, means "I want this": it waits, and no piece exists yet.
      const { title, accountId, platform, format, campaignId, formatKey, studyId, formatWhy, formatBy } = current.data;
      const ready = Boolean(formatKey) && !formatProblem(findFormat(w, workspaceId, formatKey), formatKey!, current.data);
      let piece = project ?? null;
      if (status === 'accepted' && !project && ready) piece = openPiece(w, workspaceId, { conceptId: current.id, title, accountId, platform, format, campaignId, formatKey, why: formatWhy, by: formatBy });
      // A piece nobody has started on goes with the idea; one already being made stays.
      if (status !== 'accepted' && project?.data.stage === 'todo') w.remove(project.id);
      const waits = status !== 'accepted' || piece ? null : studyId ? 'study' : 'format';
      return { id: doc.id, ...doc.data, pieceId: status === 'accepted' ? piece?.id ?? null : null, waits };
    }),
  }),
  defineOp({
    name: 'concept_remove', title: 'Remove an idea', guarded: true, description: 'Deletes an idea saved by mistake. To turn one down, use concept_decide so the reason is kept.',
    input: z.object({ id }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Removed an idea', (w) => (w.get('concept', input.id), w.remove(input.id), { removed: input.id })),
  }),
];
