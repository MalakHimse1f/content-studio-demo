// Versions: the pictures and video made for a draft. Each run is kept (A1, A2…), one is picked as final,
// and nothing that costs money is made without the person's OK.
import { z } from 'zod';

import type { Data, Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { aspectOf, CUT, PIXELS, placesOf, placesToMake, slotOf, stillMissing, type Place } from '@studio/shared/media';
import { MOST_SECONDS } from '../media/making.ts';
import { KNOWN_FONTS } from '../media/render.ts';
import { StoreError, type Writer } from '../store/store.ts';
import { defineOp, type Op, type OpContext } from './registry.ts';

const id = z.string().min(1).max(80);
const choice = { provider: z.enum(['claude', 'codex', 'antigravity']).optional(), model: z.string().max(80).optional(), effort: z.string().max(30).optional() };
type Version = Data<'version'>;
type Slot = Version['items'][number];

const brief = (doc: Doc) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });
const isAgent = (ctx: OpContext) => ctx.actor.type !== 'user';

export const versionsOf = (ctx: OpContext, project: Doc<'project'>): Doc<'version'>[] =>
  ctx.store.list('version', project.workspaceId).filter((v) => v.data.projectId === project.id);

/** The request being worked on is over, however it ended: nothing more is coming for what it was making. */
export function endMaking(w: Writer, workspaceId: string | null, messageId: string): void {
  if (!workspaceId) return;
  for (const version of w.list('version', workspaceId)) if (version.data.messageId === messageId && version.data.making) w.update('version', version.id, { making: false });
}

function draftFor(ctx: OpContext, draftId: string) {
  const draft = ctx.store.get('draft', draftId);
  return { draft, project: ctx.store.get('project', draft.data.projectId) };
}

function versionFor(ctx: OpContext, versionId: string) {
  const version = ctx.store.get('version', versionId);
  const project = ctx.store.get('project', version.data.projectId);
  const draft = ctx.store.get('draft', version.data.draftId ?? '');
  return { version, project, draft };
}

const isFinal = (project: Doc<'project'>, versionId: string) => project.data.finalVersionId === versionId;

function nextLabel(ctx: OpContext, project: Doc<'project'>, draft: Doc<'draft'>) {
  const taken = versionsOf(ctx, project).filter((v) => v.data.draftId === draft.id).map((v) => Number(v.data.label.slice(draft.data.label.length)) || 0);
  return `${draft.data.label}${Math.max(0, ...taken) + 1}`;
}

/** The words a place starts with, taken from the draft. */
function wordsFor(draft: Data<'draft'>, place: string): Pick<Slot, 'typeset' | 'headline' | 'sub'> {
  const frame = draft.frames.find((f) => f.id === place);
  if (frame) return { typeset: Boolean(frame.headline || frame.sub), headline: frame.headline, sub: frame.sub };
  const shot = draft.video?.shots.find((s) => s.id === place);
  return { typeset: false, headline: shot?.onScreen ?? '', sub: '' };
}

const empty = (draft: Data<'draft'>, place: string, earlier: string[] = [], kept: Slot['kept'] = {}): Slot =>
  ({ frameId: place, media: null, composed: null, ...wordsFor(draft, place), prompt: '', tool: '', note: '', refIds: [], own: false, earlier, kept });

/** The history of a place once what is in it now leaves for `next`. */
function retired(item: Slot, next: string | null): Pick<Slot, 'earlier' | 'kept'> {
  const others = item.earlier.filter((m) => m !== next && m !== item.media);
  const leaving = item.media && item.media !== next ? [item.media] : [];
  // Going back to an older file puts this one at the far end, so going back again reaches the one before that.
  const earlier = (next && item.earlier.includes(next) ? [...leaving, ...others] : [...others, ...leaving]).slice(-30);
  const { own, typeset, headline, sub, prompt, tool, note, refIds } = item;
  const all = { ...item.kept, ...(item.media ? { [item.media]: { own, typeset, headline, sub, prompt, tool, note, refIds } } : {}) };
  return { earlier, kept: Object.fromEntries(Object.entries(all).filter(([m]) => earlier.includes(m))) };
}

const emptied = (draft: Data<'draft'>, item: Slot) => { const past = retired(item, null); return empty(draft, item.frameId, past.earlier, past.kept); };

/** A video still being drawn for a version, even after the agent that asked has gone on. */
const drawing = (ctx: OpContext, version: Doc<'version'>) => ctx.store.list('job', version.workspaceId).some((j) => j.data.status === 'running' && j.data.targets[0] === version.id);

/** A new version of a draft: empty, or carrying over another one with the places to be made again cleared. */
export function createVersion(ctx: OpContext, project: Doc<'project'>, draft: Doc<'draft'>, { from, remake, making, threadId, messageId }: {
  from?: Doc<'version'> | null; remake?: string[]; making: boolean; threadId: string | null; messageId: string | null;
}): Doc<'version'> {
  const places = placesOf(draft.data);
  const items = places.map((p) => {
    const carried = from ? slotOf(from.data, p.id) : undefined;
    if (!carried) return empty(draft.data, p.id);
    if (remake?.includes(p.id)) return emptied(draft.data, carried);
    if (drawnIn(carried)) return carried;
    const words = wordsFor(draft.data, p.id);
    const same = words.headline === carried.headline && words.sub === carried.sub;
    return { ...carried, headline: words.headline, sub: words.sub, composed: same ? carried.composed : null };
  });
  const label = nextLabel(ctx, project, draft);
  return ctx.store.write(ctx.actor, `Started version ${label} of “${project.data.title}”`, (w) => {
    const doc = w.create('version', {
      projectId: project.id, draftId: draft.id, label, items, caption: draft.data.caption, hashtags: draft.data.hashtags, making, threadId, messageId,
    }, { workspaceId: project.workspaceId });
    w.update('draft', draft.id, { showing: doc.id });
    if (project.data.stage !== 'done') w.update('project', project.id, { stage: 'media' });
    return doc;
  });
}

/** A slide whose words are part of its picture keeps the ones it was made with, so a later change shows. */
const drawnIn = (item: Slot) => Boolean(item.media) && !item.typeset;

/** Keeps the version on a draft's canvas saying what the draft says. */
export function followDraft(w: Writer, project: Doc<'project'>, draft: Doc<'draft'>): string | null {
  const shown = draft.data.showing ? w.list('version', project.workspaceId).find((v) => v.id === draft.data.showing) : null;
  if (!shown || isFinal(project, shown.id)) return null;
  let changed = false;
  const items = shown.data.items.map((item) => {
    if (!draft.data.frames.some((f) => f.id === item.frameId) && !draft.data.video?.shots.some((s) => s.id === item.frameId)) return item;
    if (drawnIn(item) && draft.data.frames.some((f) => f.id === item.frameId)) return item;
    const words = wordsFor(draft.data, item.frameId);
    if (words.headline === item.headline && words.sub === item.sub) return item;
    changed = true;
    return { ...item, headline: words.headline, sub: words.sub, composed: null };
  });
  if (!changed && shown.data.caption === draft.data.caption && shown.data.hashtags.join('\n') === draft.data.hashtags.join('\n')) return null;
  w.update('version', shown.id, { items, caption: draft.data.caption, hashtags: draft.data.hashtags });
  return shown.id;
}

const describe = (version: Doc<'version'>, places: Place[]) => places.map((p) => {
  const item = slotOf(version.data, p.id);
  return `- ${p.id} · ${p.label}${item?.media ? ` (has ${item.media}${item.own ? ', their own file: leave it' : ''})` : ' (empty)'}`;
}).join('\n');

const SHOPTALK = /\b\d{3,4}\s?[x×]\s?\d{3,4}\b|\b(html|css|svg|fps)\b|\b(graphic|motion)_render\b/i;

/** What a person would call the tools used: the studio's own actions are one thing to them, or nothing. */
export const madeWithWords = (named: string[]) => [...new Set(named.flatMap((name) => {
  const tool = name.replace(/^mcp__studio__/, '').trim();
  if (/^(graphic_render|motion_render)$|^drawn in code/i.test(tool)) return ['Drawn in code'];
  return /^(media|version|project|library|playbook|job|fonts)_[a-z_]+$/.test(tool) ? [] : [tool];
}))];

/** The rules for making media, the same wherever it is asked for. */
export const MAKING_RULES = `How each place gets made:
- A photograph: your own built-in image tool, if you have one; their asking covers it. Anything that charges credits or money: estimate_propose first, then end your turn and wait. If you have neither, version_put with only \`prompt\` (a complete prompt they can paste into another tool) and say so.
- Graphics, charts, lettering and motion: write them in HTML and have the studio draw them, free, with graphic_render or motion_render. Never use a video generator for motion graphics.
- Where the draft describes a photograph, make a photograph. A drawing is no stand-in: if you can't make one, leave the place for their own file with only \`prompt\`, and say what to shoot. Draw it only if they ask for drawings, and then take any claim that it was photographed out of the words.
- No words may say something was photographed, filmed or tested unless it was.
- Words over a photograph stay out of the picture: put it with typeset true and the studio sets the headline and the line under it.
- Everything that repeats comes from the Library: library_get each sheet in the draft's refIds, attach its pictures as references, and list the sheets you used in refIds.
Look at every result with media_view before you put it with version_put, and remake anything that looks machine-made, drifts from its sheet or spells anything wrong.`;

function mediaTask(project: Doc<'project'>, draft: Doc<'draft'>, version: Doc<'version'>, places: Place[], instruction: string) {
  const video = draft.data.video;
  const size = PIXELS[aspectOf(project.data, draft.data)];
  const kind = !video
    ? `Make the pictures at ${size.w}×${size.h}.`
    : video.style === 'motion'
      ? `This is a motion piece: draw the whole video in code, ${size.w}×${size.h}, ${video.durationSec}s, with motion_render into the place "${CUT}".`
      : `Make a still for each shot first (its opening frame), ${size.w}×${size.h}, consistent across shots. Video clips need a tool they have OK'd the price for; the studio doesn't yet join shots into one video, so say what remains.`;
  return `Make version ${version.data.label} (${version.id}) of draft ${draft.data.label} of “${project.data.title}” (project ${project.id}, ${FORMAT_LABEL[project.data.format].toLowerCase()} for ${PLATFORM_LABEL[project.data.platform]}). ${kind}
The places to fill:
${describe(version, places)}${instruction ? `\nWhat they asked for: ${instruction}` : ''}
Read project_get (the draft, their stickies and comments), the team notes, library_list and the playbooks that apply (playbook_get: ${video ? 'video, multi-shot, motion, ugc as they fit' : 'images, carousels, motion as they fit'}).
${MAKING_RULES}
When everything is in, call version_finish, with a disclosure line if anything made by AI could pass as real. Finish with two sentences in plain words: what you made, and what they should check.`;
}

const placeNames = (places: Place[], draft: Data<'draft'>) => (places.length === 1 ? places[0]!.label.toLowerCase() : draft.video ? 'the video' : 'the pictures');

const html = z.string().min(20).max(400_000).optional().describe('The whole page as one string.');
const htmlMedia = id.optional().describe('Or the id of an .html file added with media_import.');
const pageOf = (ctx: OpContext, input: { html?: string; htmlMedia?: string }) => {
  if (input.html) return input.html;
  if (!input.htmlMedia) throw new StoreError('invalid', 'Pass html or htmlMedia.');
  return ctx.media.text(input.htmlMedia);
};
const CONTRACT = 'The page can reach nothing outside itself: write all CSS and script inline and name studio files as media:ID (for example <img src="media:m_…">). For type, use a family fonts_list reports, or a font file added with media_import (@font-face with src:url(media:m_…)).';

/** Whether a file can stand in a place. */
function fits(ctx: OpContext, draft: Data<'draft'>, place: string, media: string) {
  const { mime } = ctx.media.get(media);
  const picture = mime.startsWith('image/') && mime !== 'image/svg+xml';
  const clip = mime.startsWith('video/');
  if (place === CUT && !clip) throw new StoreError('invalid', 'The finished video has to be a video file.');
  if (draft.video && !picture && !clip) throw new StoreError('invalid', 'A shot takes a picture or a video clip.');
  if (!draft.video && !picture) throw new StoreError('invalid', 'This place takes a picture (PNG, JPEG or WebP).');
}

const putInput = z.object({
  versionId: id,
  place: id.describe('The frame or shot id, or "cut" for the finished video.'),
  media: id.nullable().optional().describe('null empties the place.'),
  typeset: z.boolean().optional(), headline: z.string().max(300).optional(), sub: z.string().max(500).optional(),
  prompt: z.string().max(8000).optional(), tool: z.string().max(120).optional(), note: z.string().max(300).optional(), refIds: z.array(id).max(20).optional(),
});

/** Puts something in a place of a version, keeping what was there before. */
export async function putPlace(ctx: OpContext, input: z.infer<typeof putInput>) {
  const { version, project, draft } = versionFor(ctx, input.versionId);
  if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Start a new version from it (version_start with from) to change anything.`);
  const known = placesOf(draft.data).find((p) => p.id === input.place);
  if (!known) throw new StoreError('invalid', `This draft has no place "${input.place}". Its places: ${placesOf(draft.data).map((p) => `${p.id} (${p.label})`).join(', ')}.`);
  if (input.media) fits(ctx, draft.data, input.place, input.media);
  for (const ref of input.refIds ?? []) {
    const sheet = ctx.store.get('libraryItem', ref);
    if (sheet.workspaceId !== project.workspaceId) throw new StoreError('invalid', 'That sheet belongs to another client.');
  }
  const current = slotOf(version.data, input.place) ?? empty(draft.data, input.place);
  const swapping = input.media !== undefined && input.media !== current.media;
  if (swapping && isAgent(ctx) && current.own && current.media) throw new StoreError('conflict', `${known.label} holds their own file. Leave it, or ask them to take it out.`);
  const { versionId: _, place, media, ...said } = input;
  if (said.tool !== undefined) said.tool = madeWithWords([said.tool])[0] ?? '';
  const now = wordsFor(draft.data, place);
  const before = swapping && media ? current.kept?.[media] : undefined;
  const next: Slot = {
    ...current,
    // What arrives now was made for the words as they are now. A new file leaves the old one's story behind.
    ...(swapping ? { headline: now.headline, sub: now.sub, prompt: '', tool: '', note: '', refIds: [], composed: null, own: !isAgent(ctx) && Boolean(media) } : {}),
    ...(swapping && !isAgent(ctx) ? { typeset: Boolean(now.headline || now.sub) && !draft.data.video } : {}),
    // A file put back returns as it was; words the studio sets are today's.
    ...(before ? { ...before, ...(before.typeset ? { headline: now.headline, sub: now.sub } : {}) } : {}),
    ...Object.fromEntries(Object.entries(said).filter(([, v]) => v !== undefined)),
    ...(swapping ? retired(current, media ?? null) : {}),
    frameId: place,
    media: media === undefined ? current.media : media,
  };
  if (next.typeset !== current.typeset || next.headline !== current.headline || next.sub !== current.sub) next.composed = null;
  ctx.store.write(ctx.actor, `${swapping ? 'Filled' : 'Changed'} ${known.label.toLowerCase()} in ${version.data.label}`, (w) => {
    const held = w.list('version', project.workspaceId).find((v) => v.id === version.id)!.data.items;
    w.update('version', version.id, { items: held.some((i) => i.frameId === place) ? held.map((i) => (i.frameId === place ? next : i)) : [...held, next] });
  });
  // Words belong to the draft too, so the canvas and the finished slide never disagree.
  if ((input.headline !== undefined || input.sub !== undefined) && draft.data.showing === version.id && draft.data.frames.some((f) => f.id === place)) {
    ctx.store.write(ctx.actor, 'Changed the words on a slide', (w) => w.update('draft', draft.id, { frames: draft.data.frames.map((f) => (f.id === place ? { ...f, headline: next.headline, sub: next.sub } : f)) }));
  }
  if (next.typeset && next.media && !next.composed) await ctx.making.letter(version.id).catch((error: Error) => {
    if (!(error instanceof StoreError)) throw error;
  });
  const after = ctx.store.get('version', version.id);
  return { versionId: version.id, place, ...slotOf(after.data, place), stillEmpty: stillMissing(draft.data, after.data).map((p) => `${p.id} (${p.label})`) };
}

/** What to tell an agent about a job it started or asked after. */
function jobReply(job: Doc<'job'>) {
  const { status, progress, error, result, looks } = job.data;
  if (status === 'running') return { jobId: job.id, status, progress, next: 'Still drawing. Call job_wait with this id.' };
  if (status === 'failed') return { jobId: job.id, status, error };
  const { issues } = job.data;
  return { jobId: job.id, status, media: result, images: looks, ...(issues?.length ? { fix: issues } : {}), next: `${issues?.length ? 'Fix what is listed and draw it again. ' : ''}The pictures are frames from the video. Check them; look closer with media_view if needed.` };
}

export const versionOps: Op[] = [
  defineOp({
    name: 'media_make', title: 'Make pictures or video', personOnly: true,
    description: 'Has an agent make the media for a draft, as a new version, or fill places still empty in one.',
    input: z.object({ draftId: id, instruction: z.string().max(600).default(''), from: id.optional(), versionId: id.optional(), places: z.array(id).max(60).optional(), ...choice }),
    run: (ctx, input) => {
      const { draft, project } = draftFor(ctx, input.draftId);
      const places = placesOf(draft.data);
      if (!places.length) throw new StoreError('invalid', 'This draft is words only. Mark it final when it reads right.');
      const mine = versionsOf(ctx, project).filter((v) => v.data.draftId === draft.id);
      if (mine.some((v) => v.data.making || drawing(ctx, v))) throw new StoreError('conflict', 'Something is already being made for this draft. Wait for it, or stop it.');
      const filling = input.versionId ? ctx.store.get('version', input.versionId) : null;
      const from = input.from ? ctx.store.get('version', input.from) : null;
      for (const v of [filling, from]) if (v && v.data.draftId !== draft.id) throw new StoreError('invalid', 'That version belongs to another draft.');
      if (filling && isFinal(project, filling.id)) throw new StoreError('conflict', 'That version is picked as final.');
      const stray = input.places?.find((p) => !places.some((q) => q.id === p));
      if (stray) throw new StoreError('invalid', 'That place is no longer in the draft.');
      const instruction = input.instruction.trim();
      // Made again with nothing said: everything the studio made is made anew. With a request, the agent changes what it asks for.
      const remake = input.places ?? (instruction ? [] : places.filter((p) => !(from && slotOf(from.data, p.id)?.own)).map((p) => p.id));
      const version = filling ?? createVersion(ctx, project, draft, { from, remake, making: true, threadId: null, messageId: null });
      const targets = input.places
        ? places.filter((p) => input.places!.includes(p.id))
        : filling ? stillMissing(draft.data, version.data) : placesToMake(draft.data);
      if (!targets.length) throw new StoreError('invalid', 'Nothing in this version is empty.');
      const what = placeNames(targets, draft.data);
      const label = instruction ? `${version.data.label}: ${instruction}` : filling ? `Make ${what} for ${version.data.label}` : from ? `Make ${from.data.label} again` : `Make ${what} for draft ${draft.data.label}`;
      let sent: { threadId: string; messageId: string };
      try {
        sent = ctx.agents.send({
          workspaceId: project.workspaceId, place: `project:${project.id}`, label, text: mediaTask(project, draft, version, targets, instruction),
          attachments: [], provider: input.provider, model: input.model, effort: input.effort,
        });
      } catch (error) {
        if (!filling) ctx.store.write(ctx.actor, 'Nothing could be asked', (w) => {
          w.update('draft', draft.id, { showing: draft.data.showing });
          w.update('project', project.id, { stage: project.data.stage });
          w.remove(version.id);
        });
        throw error;
      }
      return ctx.store.write(ctx.actor, `Asked for ${version.data.label}`, (w) => brief(w.update('version', version.id, { making: true, ...sent })));
    },
  }),
  defineOp({
    name: 'version_start', title: 'Start a version',
    description: 'Opens a new version of a draft to put pictures or video into, for example when a comment calls for a picture to be remade. Pass `from` to carry another version over and `remake` with the places you will make again.',
    input: z.object({ draftId: id, from: id.optional(), remake: z.array(id).max(60).optional() }),
    run: (ctx, input) => {
      const { draft, project } = draftFor(ctx, input.draftId);
      if (!placesOf(draft.data).length) throw new StoreError('invalid', 'This draft is words only.');
      const from = input.from ? ctx.store.get('version', input.from) : null;
      if (from && from.data.draftId !== draft.id) throw new StoreError('invalid', 'That version belongs to another draft.');
      const messageId = ctx.threadId ? ctx.agents.current(ctx.threadId) : null;
      const open = messageId ? versionsOf(ctx, project).find((v) => v.data.draftId === draft.id && v.data.messageId === messageId && v.data.making) : null;
      if (open) return { ...brief(open), note: 'You already have this version open for this request.' };
      const version = createVersion(ctx, project, draft, { from, remake: input.remake, making: Boolean(messageId), threadId: ctx.threadId, messageId });
      return { ...brief(version), places: placesOf(draft.data).map((p) => `${p.id} (${p.label})`) };
    },
  }),
  defineOp({
    name: 'version_put', title: 'Put a picture or clip in a version',
    description: 'Fills one place of a version with a file already in the studio (media_import brings yours in). Say what made it: `tool`, `prompt` and the Library sheets used in `refIds`. With typeset true the studio sets the headline and sub over the picture; use false when the picture already carries its words. What was there is kept and can be put back.',
    input: putInput,
    run: putPlace,
  }),
  defineOp({
    name: 'version_finish', title: 'Finish a version', agentOnly: true,
    description: 'Say you are done with a version. `note` is one short sentence in plain words on what this version is or what changed; no sizes, formats or code. `madeWith` names tools and models as a person would. `disclosure` is the line the person needs before posting, for example when a picture made by AI passes as a photograph.',
    input: z.object({ versionId: id, note: z.string().max(240).optional(), disclosure: z.string().max(300).optional(), madeWith: z.array(z.string().max(200)).max(20).optional(), cost: z.number().min(0).optional() }),
    run: (ctx, input) => {
      const { version, project, draft } = versionFor(ctx, input.versionId);
      const { versionId, ...said } = input;
      if (said.note && SHOPTALK.test(said.note)) throw new StoreError('invalid', 'The note is for the person: one plain sentence, with no sizes, formats, code or tool names.');
      if (said.madeWith) said.madeWith = madeWithWords(said.madeWith);
      const missing = stillMissing(draft.data, version.data);
      ctx.store.write(ctx.actor, `Finished ${version.data.label}`, (w) => {
        w.update('version', versionId, { ...said, making: false });
        w.update('project', project.id, {});
      });
      return { versionId, stillEmpty: missing.map((p) => `${p.id} (${p.label})`) };
    },
  }),
  defineOp({
    name: 'version_show', title: 'Show a version on the canvas',
    description: 'Puts a version’s pictures on its draft’s canvas, or none (null).',
    input: z.object({ draftId: id, versionId: id.nullable() }),
    run: async (ctx, input) => {
      const { draft, project } = draftFor(ctx, input.draftId);
      const version = input.versionId ? ctx.store.get('version', input.versionId) : null;
      if (version && version.data.draftId !== draft.id) throw new StoreError('invalid', 'That version belongs to another draft.');
      const changed = ctx.store.write(ctx.actor, version ? `Put ${version.data.label} on the canvas` : 'Cleared the canvas', (w) => {
        const doc = w.update('draft', draft.id, { showing: version?.id ?? null });
        return followDraft(w, project, doc);
      });
      if (changed) ctx.making.letterSoon(changed);
      return { showing: version?.id ?? null };
    },
  }),
  defineOp({
    name: 'version_final', title: 'Pick the final version', personOnly: true,
    description: 'The person picks the version to post (or the words of a written draft), which finishes the piece. Pass versionId null to reopen it.',
    input: z.object({ projectId: id, versionId: id.nullable().optional(), draftId: id.optional() }),
    run: async (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      if (input.versionId === null) {
        return ctx.store.write(ctx.actor, `Reopened “${project.data.title}”`, (w) => brief(w.update('project', project.id, { finalVersionId: null, stage: 'media' })));
      }
      let version = input.versionId ? ctx.store.get('version', input.versionId) : null;
      if (!version) {
        const { draft } = draftFor(ctx, input.draftId ?? '');
        if (draft.data.projectId !== project.id) throw new StoreError('invalid', 'That draft belongs to another piece.');
        if (placesOf(draft.data).length) throw new StoreError('invalid', 'Pick one of its versions.');
        version = createVersion(ctx, project, draft, { making: false, threadId: null, messageId: null });
      }
      if (version.data.projectId !== project.id) throw new StoreError('invalid', 'That version belongs to another piece.');
      const draft = ctx.store.get('draft', version.data.draftId ?? '');
      const missing = stillMissing(draft.data, version.data);
      if (missing.length) throw new StoreError('invalid', `${version.data.label} isn’t complete: ${missing.map((p) => p.label.toLowerCase()).join(', ')} ${missing.length === 1 ? 'is' : 'are'} still empty.`);
      if (version.data.making || drawing(ctx, version)) throw new StoreError('conflict', `${version.data.label} is still being made.`);
      // What gets posted has its words on it.
      await ctx.making.letter(version.id).catch(() => {});
      const picked = version;
      return ctx.store.write(ctx.actor, `Picked ${picked.data.label} as final for “${project.data.title}”`, (w) => {
        w.update('draft', draft.id, { showing: picked.id });
        return brief(w.update('project', project.id, { finalVersionId: picked.id, stage: 'done' }));
      });
    },
  }),
  defineOp({
    name: 'version_remove', title: 'Remove a version', guarded: true, description: 'Deletes a version that is no longer wanted. Its files stay in the studio.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const { version, project, draft } = versionFor(ctx, input.id);
      if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Reopen the piece first.`);
      return ctx.store.write(ctx.actor, `Removed ${version.data.label}`, (w) => {
        for (const c of w.list('comment', project.workspaceId)) if (c.data.anchor.versionId === version.id) w.update('comment', c.id, { resolved: true, anchor: { ...c.data.anchor, versionId: null } });
        w.remove(version.id);
        const left = w.list('version', project.workspaceId).filter((v) => v.data.draftId === draft.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        if (draft.data.showing === version.id) w.update('draft', draft.id, { showing: left.at(-1)?.id ?? null });
        if (!w.list('version', project.workspaceId).some((v) => v.data.projectId === project.id) && project.data.stage === 'media') w.update('project', project.id, { stage: 'draft' });
        return { removed: version.id };
      });
    },
  }),
  defineOp({
    name: 'fonts_list', title: 'See which fonts are here', readOnly: true, agentOnly: true,
    description: 'The font families installed on this computer that graphic_render and motion_render can use. Pass `families` to ask about particular ones, for example the brand’s.',
    input: z.object({ families: z.array(z.string().min(1).max(80).regex(/^[^"\\;{}]+$/)).max(200).optional() }),
    run: async (ctx, input) => ({ installed: await ctx.making.renderer.fonts(input.families ?? KNOWN_FONTS) }),
  }),
  defineOp({
    name: 'graphic_render', title: 'Draw a graphic', agentOnly: true,
    description: `Draws a still picture from HTML and CSS you write: sharp, correctly spelled lettering, charts, cards and layouts, free, on this computer. ${CONTRACT} Returns the media id and shows it to you; pass versionId and place to put it straight into a version.`,
    input: z.object({ html, htmlMedia, width: z.number().int().min(200).max(2400), height: z.number().int().min(200).max(2400), name: z.string().max(120).default('graphic'), versionId: id.optional(), place: id.optional(), refIds: z.array(id).max(20).optional() }),
    run: async (ctx, input) => {
      const { media, issues } = await ctx.making.still(pageOf(ctx, input), { width: input.width, height: input.height }, `${input.name}.png`);
      const put = input.versionId && input.place
        ? await putPlace(ctx, { versionId: input.versionId, place: input.place, media, typeset: false, tool: 'Drawn in code', refIds: input.refIds })
        : null;
      return { media, images: [media], ...(issues.length ? { fix: issues, next: 'Fix what is listed and draw it again.' } : {}), ...(put ? { put: put.place, stillEmpty: put.stillEmpty } : {}) };
    },
  }),
  defineOp({
    name: 'motion_render', title: 'Draw a video', agentOnly: true,
    description: `Turns an animated page into an MP4, free, on this computer: the way to make motion graphics (never a video generator). Animate with CSS animations, the Web Animations API or SVG animation, which the studio steps through exactly; anything driven by script must be drawn by a function window.seek(seconds) (timers and requestAnimationFrame loops are not stepped). ${CONTRACT} Up to ${MOST_SECONDS} seconds. Pass versionId and place "${CUT}" (or a shot id) to put it in a version when it is done; \`audio\` is a sound file's media id to lay under it. If it is still drawing when this returns, call job_wait.`,
    input: z.object({
      html, htmlMedia, width: z.number().int().min(200).max(1920), height: z.number().int().min(200).max(1920), seconds: z.number().min(0.5).max(MOST_SECONDS), fps: z.number().int().min(12).max(30).default(30),
      audio: id.optional(), label: z.string().min(1).max(120).default('Motion graphic'), versionId: id.optional(), place: id.optional(), look: z.array(z.number().min(0)).max(8).optional().describe('Up to 8 moments, in seconds, to get back as pictures.'),
    }),
    run: async (ctx, input) => {
      const page = pageOf(ctx, input);
      let workspaceId = ctx.workspaceId;
      let projectId: string | null = null;
      if (input.versionId) {
        const { version, project, draft } = versionFor(ctx, input.versionId);
        if (!input.place || !placesOf(draft.data).some((p) => p.id === input.place)) throw new StoreError('invalid', `Say which place of ${version.data.label} it goes in.`);
        if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Start a new version from it.`);
        workspaceId = project.workspaceId;
        projectId = project.id;
      }
      if (!workspaceId) throw new StoreError('invalid', 'Say which version this is for.');
      const { seconds, versionId, place } = input;
      const job = ctx.making.motion(ctx.actor, workspaceId, {
        projectId, label: input.label, targets: versionId && place ? [versionId, place] : [], html: page,
        width: input.width, height: input.height, seconds, fps: input.fps, audio: input.audio ?? null,
        look: input.look ?? [0, seconds / 2, Math.max(0, seconds - 0.05)],
        then: versionId && place ? async (media) => { await putPlace(ctx, { versionId, place, media, typeset: false, tool: 'Drawn in code' }); } : undefined,
      });
      return jobReply(await ctx.making.wait(job.id, 40_000));
    },
  }),
  defineOp({
    name: 'job_wait', title: 'Wait for something being made', readOnly: true, agentOnly: true,
    description: 'Waits up to 40 seconds for a video being drawn and says how it stands.',
    input: z.object({ id }),
    run: async (ctx, input) => jobReply(await ctx.making.wait(input.id, 40_000)),
  }),
  defineOp({
    name: 'job_stop', title: 'Stop something being made', description: 'Stops a video being drawn.',
    input: z.object({ id }),
    run: (ctx, input) => (ctx.making.stop(input.id), { stopping: input.id }),
  }),
];
