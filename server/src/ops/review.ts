// Whether a piece reads as made by a person who thought about it. Rules check the words for free; an
// agent that has seen none of the making looks at the whole thing and says what gives it away.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import { articleMarkdown, articleOf } from '@studio/shared/article';
import { id, type Data, type Doc } from '@studio/shared/domain';
import { CUT, cutState, placesOf, slotOf, stillMissing } from '@studio/shared/media';
import { disclosureTell, lookMark, pictureTells, postedWords, rulesFor, tellsIn, WAVED, type Tell } from '@studio/shared/tells';
import { now, StoreError, type Writer } from '../store/store.ts';
import { defineOp, type Op, type OpContext } from './registry.ts';
import { pieceContext, pieceStepWords } from '../workflows/context.ts';

type Project = Doc<'project'>;
type Draft = Doc<'draft'>;
type Version = Doc<'version'>;

const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() };

/** What the rules flag in a draft, or in a version's own words, leaving out what the person waved through. */
export function tellsFor(ctx: OpContext, project: Project, draft: Draft, version?: Version | null): Tell[] {
  const ws = project.workspaceId!;
  const rules = rulesFor(project, {
    workspace: ctx.store.get('workspace', ws),
    playbooks: ctx.store.list('playbook', ws), notes: ctx.store.list('note', ws), captures: ctx.store.list('capture', ws), sheets: ctx.store.list('libraryItem', ws),
    strategies: ctx.store.list('strategy', ws), checkins: ctx.store.list('checkin', ws), boardItems: ctx.store.list('boardItem', ws), comments: ctx.store.list('comment', ws),
  });
  const waved = new Set(ctx.store.get('project', project.id).data.waved.map((w) => w.key));
  const pictures = pictureTells(draft.data, version?.data, ctx.store.list('startPhoto', ws));
  return [...tellsIn(postedWords(draft.data, version?.data), rules, version?.data), ...pictures].filter((t) => !waved.has(t.key));
}

/** The same, said to the agent that is writing. */
export const flagged = (ctx: OpContext, project: Project, draft: Draft, version?: Version | null) =>
  tellsFor(ctx, project, draft, version).map((t) => `${t.label}: ${t.why}`);

/** A look ends with the request that asked for it, however that ended. */
export function endReview(w: Writer, workspaceId: string | null, messageId: string, how: 'done' | 'failed' | 'stopped', error = ''): void {
  if (!workspaceId) return;
  for (const look of w.list('review', workspaceId)) {
    if (look.data.messageId !== messageId || look.data.status !== 'looking') continue;
    w.update('review', look.id, { status: 'failed', error: (how === 'stopped' ? 'The look was stopped before it finished.' : how === 'failed' ? error || 'The agent could not finish looking.' : 'The agent finished without saying what it saw.').slice(0, 600) });
  }
}

/** The pictures, clips and words exactly as a reader would get them. */
function asPosted(ctx: OpContext, project: Project, draft: Draft, version: Version | null): string {
  if (project.data.format === 'blog_post') return articleMarkdown(version?.data.article ?? articleOf(draft.data, version?.data), (media) => media);
  const lines: string[] = [];
  if (version && draft.data.video) {
    const cut = slotOf(version.data, CUT)?.media;
    if (cut) lines.push(`The video: media ${cut}${ctx.media.get(cut).durationSec ? `, ${ctx.media.get(cut).durationSec!.toFixed(1)}s` : ''}. Look through it with clip_frames (count 32, then closer at anything odd).`);
  } else if (version) {
    placesOf(draft.data).forEach((p) => {
      const item = slotOf(version.data, p.id)!;
      const over = item.typeset && (item.headline || item.sub) ? ` The studio sets these words over it: “${[item.headline, item.sub].filter(Boolean).join(' / ')}”.` : '';
      lines.push(`${p.label} (${p.id}): media ${item.composed ?? item.media}.${item.composed ? '' : over}`);
    });
  }
  const from = version?.data ?? draft.data;
  if (draft.data.body) lines.push(`The text (body):\n${draft.data.body}`);
  if (from.caption) lines.push(`Caption (caption):\n${from.caption}`);
  if (version?.data.aiLine && (version.data.aiAnswer === disclosureTell(draft.data, version.data)?.key || project.data.finalVersionId === version.id)) lines.push(`The person’s line saying someone was made with AI, which goes out after the caption: ${version.data.aiLine}`);
  if (from.hashtags.length) lines.push(`Hashtags: ${from.hashtags.join(' ')}`);
  const spoken = version && cutState(draft.data, version.data) === 'whole' ? [] : draft.data.video?.shots.filter((s) => s.voice).map((s) => `${s.id}: ${s.voice}`) ?? [];
  if (spoken.length) lines.push(`Written to be said (check whether it is in the video):\n${spoken.join('\n')}`);
  return lines.join('\n');
}

/** What a fresh look is shown: the piece as posted, and what the person already said is fine. */
export function lookWords(ctx: OpContext, project: Project, draft: Draft, version: Version | null) {
  const waved = project.data.waved.map((w) => `- ${w.quote}${w.why ? ` (their reason: ${w.why})` : ''}`).join('\n');
  return { posted: asPosted(ctx, project, draft, version), waved };
}

/** The fresh look, from the fresh-eyes step of the workflow that makes this kind of piece. */
function lookAsk(ctx: OpContext, project: Project, draft: Draft, version: Version | null): string {
  // Bug 2: the look is the piece's own workflow's, as this brand has it, not the default for the kind of post.
  return pieceStepWords(ctx, project, 'fresh-eyes', { ...pieceContext(ctx, project), ...lookWords(ctx, project, draft, version) }, 'looks at it with fresh eyes');
}

/** A look has been asked for: it is recorded, so the agent's report has somewhere to go. Only the latest look at a thing is kept. */
export function lookBegun(ctx: OpContext, project: Project, draft: Draft, version: Version | null, sent: { threadId: string; messageId: string }) {
  const label = version?.data.label ?? `draft ${draft.data.label}`;
  const earlier = ctx.store.list('review', project.workspaceId).filter((r) => r.data.draftId === draft.id && r.data.versionId === (version?.id ?? null));
  return ctx.store.write(ctx.actor, `Asked for a fresh look at ${label}`, (w) => {
    for (const r of earlier) w.remove(r.id);
    const doc = w.create('review', { projectId: project.id, draftId: draft.id, versionId: version?.id ?? null, status: 'looking', mark: lookMark(draft.data, version?.data), ...sent }, { workspaceId: project.workspaceId });
    return { id: doc.id, ...sent };
  });
}

const finding = z.object({
  place: z.string().max(80).default(''), serious: z.boolean(),
  seen: z.string().min(4).max(300).describe('What you noticed, one concrete sentence.'),
  fix: z.string().max(300).default('').describe('What to change, one sentence.'),
});

export const reviewOps: Op[] = [
  defineOp({
    name: 'review_start', title: 'Have a fresh agent look', personOnly: true,
    description: 'Asks an agent that has seen none of the making to look at a version (or a words-only draft) and say what gives it away.',
    input: z.object({ draftId: id, versionId: id.nullable().default(null), ...choice }),
    run: (ctx, input) => {
      const draft = ctx.store.get('draft', input.draftId);
      const project = ctx.store.get('project', draft.data.projectId);
      const version = input.versionId ? ctx.store.get('version', input.versionId) : null;
      if (version && version.data.draftId !== draft.id) throw new StoreError('invalid', 'That version belongs to another draft.');
      if (!version && placesOf(draft.data).length) throw new StoreError('invalid', 'Pick one of its versions to look at.');
      if (version && stillMissing(draft.data, version.data).length) throw new StoreError('invalid', 'It can be looked at once nothing is empty.');
      if (version?.data.making) throw new StoreError('conflict', `${version.data.label} is still being made.`);
      if (version && draft.data.video && !slotOf(version.data, CUT)?.media) throw new StoreError('invalid', 'Join the shots into one video first.');
      const earlier = ctx.store.list('review', project.workspaceId).filter((r) => r.data.draftId === draft.id && r.data.versionId === (version?.id ?? null));
      if (earlier.some((r) => r.data.status === 'looking')) throw new StoreError('conflict', 'It is already being looked at.');
      const label = version?.data.label ?? `draft ${draft.data.label}`;
      // The piece's run looks with its own fresh-eyes check, which records itself as this look.
      const choice = { provider: input.provider, model: input.model, effort: input.effort };
      const made = [{ kind: 'draft', id: draft.id }, ...(version ? [{ kind: 'version', id: version.id }] : [])];
      const ran = ctx.runner.pieceStep(project, 'fresh-eyes', { inputs: { draftId: draft.id, versionId: version?.id ?? null }, choice, answering: 'review_start', made });
      if (ran.sent) return { id: ctx.store.list('review', project.workspaceId).find((r) => r.data.messageId === ran.sent!.messageId)?.id ?? null, ...ran.sent };
      const sent = ctx.agents.send({
        workspaceId: project.workspaceId, place: `project:${project.id}`, aside: true,
        label: `Look at ${label} with fresh eyes`, text: lookAsk(ctx, project, draft, version),
        attachments: [], provider: input.provider, model: input.model, effort: input.effort,
      });
      return lookBegun(ctx, project, draft, version, sent);
    },
  }),
  defineOp({
    name: 'review_report', title: 'Say what a fresh look found', agentOnly: true, looking: true,
    description: 'For an agent asked to look at a piece with fresh eyes: whether it passes as the thought-through work of a person, one sentence summing up, and what gives it away.',
    input: z.object({ passes: z.boolean(), summary: z.string().min(4).max(400).describe('One sentence: your honest overall impression.'), findings: z.array(finding).max(6).default([]) }),
    run: (ctx, input) => {
      const look = ctx.threadId ? ctx.store.list('review', ctx.workspaceId).find((r) => r.data.threadId === ctx.threadId && r.data.status === 'looking') : undefined;
      if (!look) throw new StoreError('invalid', 'Nothing here is waiting for a look. The person starts one from the piece.');
      const draft = ctx.store.get('draft', look.data.draftId);
      const known = new Set(['', 'caption', 'body', ...placesOf(draft.data).map((p) => p.id)]);
      const stray = input.findings.find((f) => !known.has(f.place));
      if (stray) throw new StoreError('invalid', `There is no place "${stray.place}". Use one of: ${[...known].filter(Boolean).join(', ')}, or "" for the whole piece.`);
      if (input.passes && input.findings.some((f) => f.serious)) throw new StoreError('invalid', 'It can’t pass with something serious in it.');
      if (!input.passes && !input.findings.length) throw new StoreError('invalid', 'Say what gives it away.');
      const by = ctx.actor.type === 'agent' ? ctx.actor.provider : '';
      ctx.store.write(ctx.actor, 'Looked at it with fresh eyes', (w) => {
        w.update('review', look.id, {
          status: 'done', passes: input.passes, summary: input.summary, by,
          findings: [...input.findings].sort((a, b) => Number(b.serious) - Number(a.serious)).map((f) => ({ ...f, id: `f_${randomBytes(4).toString('hex')}` })),
        });
      });
      // A look a workflow's check asked for is that check's verdict.
      const serious = input.findings.filter((f) => f.serious).map((f) => f.seen);
      if (ctx.actor.type === 'agent' && ctx.actor.threadId === ctx.threadId) ctx.runner.verdict({ threadId: ctx.threadId, messageId: look.data.messageId }, input.passes ? 'pass' : 'back', input.passes ? input.summary : [input.summary, ...serious].join(' '));
      return { recorded: true };
    },
  }),
  defineOp({
    name: 'review_read', title: 'Read what has been flagged', readOnly: true,
    description: 'For a piece: what the studio’s rules flag in each draft’s words, what fresh looks found, and what the person said is fine.',
    input: z.object({ projectId: id }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const drafts = ctx.store.list('draft', project.workspaceId).filter((d) => d.data.projectId === project.id);
      return {
        flagged: drafts.map((d) => ({ draftId: d.id, label: d.data.label, tells: tellsFor(ctx, project, d) })),
        looks: ctx.store.list('review', project.workspaceId).filter((r) => r.data.projectId === project.id).map((r) => ({ id: r.id, ...(r.data as Data<'review'>) })),
        fine: project.data.waved,
      };
    },
  }),
  defineOp({
    name: 'flag_wave', title: 'Say something flagged is fine', personOnly: true,
    description: 'The person’s word that a flagged thing is fine on this piece. With `why`, it is also saved as a note so agents and later looks learn it. `undo` brings the flag back.',
    input: z.object({ projectId: id, key: z.string().min(1).max(300), quote: z.string().max(300).default(''), why: z.string().max(300).default(''), undo: z.boolean().default(false) }),
    run: (ctx, input) => {
      if (input.key.startsWith('disclose:') && !input.undo) throw new StoreError('invalid', 'Answer about people made with AI on the Final step.');
      const project = ctx.store.get('project', input.projectId);
      const why = input.why.trim();
      return ctx.store.write(ctx.actor, input.undo ? 'Brought a flag back' : 'Said it is fine', (w) => {
        const others = w.list('project', project.workspaceId).find((p) => p.id === project.id)!.data.waved.filter((v) => v.key !== input.key);
        w.update('project', project.id, { waved: input.undo ? others : [...others, { key: input.key, quote: input.quote, why, at: now() }].slice(-200) });
        if (why && !input.undo) w.create('note', { scope: 'workspace', topic: 'taste', text: `Fine on “${project.data.title}”${input.quote ? `: “${input.quote.slice(0, 160)}”` : ''}. ${why}`, original: why, source: WAVED }, { workspaceId: project.workspaceId });
        return { waved: !input.undo };
      });
    },
  }),
];
