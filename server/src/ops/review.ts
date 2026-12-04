// Whether a piece reads as made by a person who thought about it. Rules check the words for free; an
// agent that has seen none of the making looks at the whole thing and says what gives it away.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import { id, type Data, type Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { CUT, placesOf, slotOf, stillMissing } from '@studio/shared/media';
import { lookMark, postedWords, rulesFor, tellsIn, WAVED, type Tell } from '@studio/shared/tells';
import { now, StoreError, type Writer } from '../store/store.ts';
import { defineOp, type Op, type OpContext } from './registry.ts';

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
  return [...tellsIn(postedWords(draft.data, version?.data), rules, version?.data), ...photoTells(ctx, draft, version)].filter((t) => !waved.has(t.key));
}

/** Pictures started from a real photo: whether it may be used, and whether the person in it is said to be made with AI. */
function photoTells(ctx: OpContext, draft: Draft, version?: Version | null): Tell[] {
  if (!version) return [];
  const out: Tell[] = [];
  for (const p of placesOf(draft.data)) {
    const item = slotOf(version.data, p.id);
    const photo = item?.media && item.start ? ctx.store.find('startPhoto', item.start) : null;
    if (!photo) continue;
    const from = [photo.data.site, photo.data.author].filter(Boolean).join(', ') || 'a photo from elsewhere';
    if (photo.data.reuse === 'ask' || photo.data.reuse === 'no') {
      out.push({ id: `photo:${photo.id}@${p.id}`, key: `photo:${photo.id}`, place: p.id, label: p.label, quote: from, why: photo.data.reuse === 'no'
        ? 'It starts from a photo that may not be reused or changed. Posting it can get the post taken down or claimed. Use your own photo or one whose licence allows it.'
        : 'It starts from a photo whose licence doesn’t clearly allow reuse and changes. Check it, or use your own photo or one that allows it.' });
    }
    if (photo.data.use === 'person' && !version.data.disclosure.trim()) {
      out.push({ id: `disclose:${p.id}@${p.id}`, key: `disclose:${photo.id}`, place: p.id, label: p.label, quote: p.label, why: 'The person in it was put there with AI. Say so in a disclosure line and turn on the platform’s AI label.' });
    }
  }
  return out;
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
function asPosted(ctx: OpContext, draft: Draft, version: Version | null): string {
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
  if (from.hashtags.length) lines.push(`Hashtags: ${from.hashtags.join(' ')}`);
  const spoken = draft.data.video?.shots.filter((s) => s.voice).map((s) => `${s.id}: ${s.voice}`) ?? [];
  if (spoken.length) lines.push(`Written to be said (check whether it is in the video):\n${spoken.join('\n')}`);
  return lines.join('\n');
}

function lookTask(ctx: OpContext, project: Project, draft: Draft, version: Version | null): string {
  const account = project.data.accountId ? ctx.store.find('account', project.data.accountId)?.data.name : '';
  const fine = project.data.waved.map((w) => `- ${w.quote}${w.why ? ` (their reason: ${w.why})` : ''}`);
  return `You are a second pair of eyes on a ${FORMAT_LABEL[project.data.format].toLowerCase()} for ${PLATFORM_LABEL[project.data.platform]}${account ? `, posted as ${account}` : ''}. You did not make it.

This is what goes out:
${asPosted(ctx, draft, version)}

1. First look at it as a stranger scrolling would, before knowing anything about how it was made: media_view each picture, clip_frames for a video, and read the words as posted. Note what you notice and whether you would believe it.
2. Then check it: project_get (project ${project.id}) for what it was meant to do and what the person asked for, library_get for the sheets it uses, and look for people, products, labels or places that drift from their sheets, and for claims or numbers nothing backs. Follow playbook_get fresh-eyes, playbook_get humanizer and the team notes.
3. Report with review_report. passes is true only if you would take it for the work of a person who knows the subject and meant it. At most six findings, most serious first; none is fine when there is nothing. For each: place (a frame or shot id, "cut", "caption", "body", or "" for the whole piece), serious (a reader would scroll past, doubt it or call it AI, or it states something unbacked), seen (what you noticed, one concrete sentence) and fix (what to change, one sentence). Plain words, no ids in the sentences.
${fine.length ? `They have said these are fine on this piece; don't raise them again:\n${fine.join('\n')}\n` : ''}Change nothing. Then reply with one short sentence.`;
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
      const sent = ctx.agents.send({
        workspaceId: project.workspaceId, place: `project:${project.id}`, aside: true,
        label: `Look at ${label} with fresh eyes`, text: lookTask(ctx, project, draft, version),
        attachments: [], provider: input.provider, model: input.model, effort: input.effort,
      });
      return ctx.store.write(ctx.actor, `Asked for a fresh look at ${label}`, (w) => {
        // Only the latest look at a thing is kept.
        for (const r of earlier) w.remove(r.id);
        const doc = w.create('review', { projectId: project.id, draftId: draft.id, versionId: version?.id ?? null, status: 'looking', mark: lookMark(draft.data, version?.data), ...sent }, { workspaceId: project.workspaceId });
        return { id: doc.id, ...sent };
      });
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
