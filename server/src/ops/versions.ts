// Versions: the pictures and video made for a draft. Each run is kept (A1, A2…), one is picked as final,
// and nothing that costs money is made without the person's OK.
import { z } from 'zod';

import { articleOf, articleProblems, canOmitArticleAlt, hasLegacyArticleFrames } from '@studio/shared/article';
import { cutShot, videoEdit, type Data, type Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { aspectOf, CUT, cutSettings, cutState, madeWithWords, PIXELS, placesOf, gapsIn, placesToMake, postedGaps, slotOf, stillMissing, unfilledShots, type Place } from '@studio/shared/media';
import { activeExcerpts, adSoundAllowed, excerptApprovalIssue, missingRecordings, productionTimingIssues, soundForMedia } from '@studio/shared/production';
import { overlayBehind } from '@studio/shared/screen';
import { aiPerson, disclosureTell, showsAiPerson } from '@studio/shared/tells';
import { MOST_SECONDS } from '../media/making.ts';
import { KNOWN_FONTS } from '../media/render.ts';
import { StoreError, type Writer } from '../store/store.ts';
import { validateProduction } from './production.ts';
import { flagged } from './review.ts';
import { unschedule } from './schedule.ts';
import { humanized } from './humanized.ts';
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
  const taken = versionsOf(ctx, project)
    .filter((v) => v.data.draftId === draft.id || (v.data.article && v.data.label.startsWith(draft.data.label)))
    .map((v) => Number(v.data.label.slice(draft.data.label.length)) || 0);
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
  ({ frameId: place, media: null, composed: null, ...wordsFor(draft, place), prompt: '', tool: '', note: '', refIds: [], own: false, start: null, earlier, kept });

/** The history of a place once what is in it now leaves for `next`. */
function retired(item: Slot, next: string | null, joined?: Version['edit']['joined']): Pick<Slot, 'earlier' | 'kept'> {
  const others = item.earlier.filter((m) => m !== next && m !== item.media);
  const leaving = item.media && item.media !== next ? [item.media] : [];
  // Going back to an older file puts this one at the far end, so going back again reaches the one before that.
  const earlier = (next && item.earlier.includes(next) ? [...leaving, ...others] : [...others, ...leaving]).slice(-30);
  const { own, typeset, headline, sub, prompt, tool, note, refIds, start } = item;
  const join = joined && joined.media === item.media && joined.excerpts ? { joined } : {};
  const all = { ...item.kept, ...(item.media ? { [item.media]: { own, typeset, headline, sub, prompt, tool, note, refIds, start, ...join } } : {}) };
  return { earlier, kept: Object.fromEntries(Object.entries(all).filter(([m]) => earlier.includes(m))) };
}

const emptied = (draft: Data<'draft'>, item: Slot, joined?: Version['edit']['joined']) => { const past = retired(item, null, joined); return empty(draft, item.frameId, past.earlier, past.kept); };

/** A video still being drawn or joined for a version, even after the agent that asked has gone on. */
const drawing = (ctx: OpContext, version: Doc<'version'>) => ctx.store.list('job', version.workspaceId).some((j) => j.data.status === 'running' && j.data.targets[0] === version.id);

/** Whether a shot holds footage: a moving clip, which usually cost money and is worth keeping in part. */
const footage = (ctx: OpContext, draft: Data<'draft'>, item: Slot | undefined) => Boolean(item?.media && draft.video?.shots.some((s) => s.id === item.frameId) && ctx.media.find(item.media)?.mime.startsWith('video/'));

/**
 * A new version of a draft: empty, or carrying over another one with the places to be made again
 * cleared. A shot to be remade keeps its clip until a new one replaces it, so the good part is there
 * to use; `fresh` clears those too, for when everything is asked for anew.
 */
export function createVersion(ctx: OpContext, project: Doc<'project'>, draft: Doc<'draft'>, { from, remake, fresh = false, making, threadId, messageId }: {
  from?: Doc<'version'> | null; remake?: string[]; fresh?: boolean; making: boolean; threadId: string | null; messageId: string | null;
}): Doc<'version'> {
  const places = placesOf(draft.data);
  const reviewed = from && (ctx.reviewedSource?.id === from.id || from.data.reviewOf) ? from : null;
  const cleared = new Set((remake ?? []).filter((p) => fresh || !footage(ctx, draft.data, from ? slotOf(from.data, p) : undefined)));
  const items = places.map((p) => {
    const carried = from ? slotOf(from.data, p.id) : undefined;
    if (!carried) return empty(draft.data, p.id);
    if (cleared.has(p.id)) {
      const reset = emptied(draft.data, carried);
      return reviewed ? { ...reset, headline: carried.headline, sub: carried.sub } : reset;
    }
    // Asked to be remade, it may be replaced here even when it is their own file.
    if (remake?.includes(p.id)) return { ...carried, own: false };
    if (reviewed || drawnIn(carried)) return carried;
    const words = wordsFor(draft.data, p.id);
    const same = words.headline === carried.headline && words.sub === carried.sub;
    return { ...carried, headline: words.headline, sub: words.sub, composed: same ? carried.composed : null };
  });
  // A video the studio joined belongs to the shots it was joined from: make any of them again and it goes.
  let edit = from?.data.edit;
  if (from && edit && remake?.some((p) => draft.data.video?.shots.some((s) => s.id === p))) {
    const at = items.findIndex((i) => i.frameId === CUT);
    if (at >= 0 && items[at]!.media && items[at]!.media === edit.joined?.media) items[at] = emptied(draft.data, items[at]!, edit.joined);
    edit = { ...edit, shots: Object.fromEntries(Object.entries(edit.shots).map(([k, v]) => [k, cleared.has(k) ? { ...v, from: undefined } : v])) };
  }
  const label = nextLabel(ctx, project, draft);
  return ctx.store.write(ctx.actor, `Started version ${label} of “${project.data.title}”`, (w) => {
    const doc = w.create('version', {
      projectId: project.id, draftId: draft.id, label, items, ...(from?.data.typeface ? { typeface: from.data.typeface } : {}), ...(edit ? { edit } : {}),
      caption: reviewed?.data.caption ?? draft.data.caption, hashtags: reviewed?.data.hashtags ?? draft.data.hashtags,
      ...(reviewed ? { aiLine: reviewed.data.aiLine, reviewOf: reviewed.id } : {}), making, threadId, messageId,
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
  if (!shown || shown.data.reviewOf || isFinal(project, shown.id)) return null;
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

export { madeWithWords };

/** The rules for making media, the same wherever it is asked for. */
export const MAKING_RULES = `How each place gets made:
- Generated video is the expensive part, so a clip that goes wrong part way is not thrown away. A new version opened to remake a shot keeps its clip until you replace it. First see whether trimming around the fault is enough (video_edit from and seconds, free). If the shot needs the time, keep the good stretch, generate only what is missing, starting from the frame at the cut, and join them with clip_splice. A whole new take is only for a clip with nothing usable in it, and you say why. Price only the seconds being made. playbook_get video, “Use what you paid for”.
- Pass each page you write straight to graphic_render or motion_render as \`html\`. Writing scripts to build pages only stops the work while they approve commands.
- A photograph: your own built-in image tool, if you have one; their asking covers it. Anything that charges credits or money: estimate_propose first, then end your turn and wait. If you have neither, version_put with only \`prompt\` (a complete prompt they can paste into another tool) and say so.
- Graphics, charts, lettering and motion: write them in HTML and have the studio draw them, free, with graphic_render or motion_render. Never use a video generator for motion graphics.
- Where the draft describes a photograph, make a photograph. A drawing is no stand-in: if you can't make one, leave the place for their own file with only \`prompt\`, and say what to shoot. Draw it only if they ask for drawings, and then take any claim that it was photographed out of the words.
- No words may say something was photographed, filmed or tested unless it was.
- Words over a photograph stay out of the picture: put it with typeset true and the studio sets the headline and the line under it across the bottom third (a deeper band on tall slides). Compose for that: ask for calm space there with the subject above it, then media_view the \`composed\` picture version_put returns and remake the photograph if the words sit on the subject or a face.
- A set reads as one: pass \`typeface\` to version_put (a fonts_list family) matching the brand and any slides you drew in code.
- A person who should look real rather than produced (organic, UGC, creator-style, when the research says that is the right kind): start from a real photo of a similar scene, not one generated from nothing, and replace the person with the character from their sheet. Follow playbook_get real-photo. Save the photo with start_photo_save before you use it and pass its id as \`start\` to version_put, so its source and licence stay with the file.
- A shot whose \`screen\` is set shows their real screen recording on a device someone is using. Don't generate the screen: follow playbook_get screen-in-hand. screen_get says what the shot still needs; the studio lays the recording itself, free.
- Everything that repeats comes from the Library: library_get each sheet in the draft's refIds, attach its pictures as references, and list the sheets you used in refIds.
- A video made of shots: keep the on-screen words out of every still and clip. The studio sets them, trims and frames the shots and mixes the sound when it joins them (video_edit, then video_join). Music and voice are sound files brought in with media_import; use only ones you have the right to publish.
- Check a moving clip frame by frame with clip_frames before you put it in. Where a shot continues the one before, take that clip's last frame (clip_frames with at ["last"]) and start from it. After joining, compare what should stay the same across every cut in the pictures the join returns.
Look at every result with media_view before you put it with version_put, and remake anything that looks machine-made, drifts from its sheet or spells anything wrong.`;

function mediaTask(project: Doc<'project'>, draft: Doc<'draft'>, version: Doc<'version'>, places: Place[], instruction: string, moving: boolean) {
  const video = draft.data.video;
  const size = PIXELS[aspectOf(project.data, draft.data)];
  const kind = !video
    ? `Make the pictures at ${size.w}×${size.h}.`
    : video.style === 'motion'
      ? `This is a motion piece: draw the whole video in code, ${size.w}×${size.h}, ${video.durationSec}s, with motion_render into the place "${CUT}".`
      : moving
        ? `They have looked at the stills and want these shots moving. For each, make a clip at ${size.w}×${size.h} that starts from its still (the file in the place now; where a clip is there already, from its opening frame), at least as long as the shot. Video generation costs money: price every clip and the retries you expect with estimate_propose and end your turn before making any. When part of a clip goes wrong, keep the rest and remake only that stretch; try it at most twice, then say what is wrong. Follow the video and multi-shot playbooks.`
        : `For each empty shot make a still of its opening frame, ${size.w}×${size.h}, consistent across shots, so they can look at them side by side before anything moving is paid for. Where a shot already holds a moving clip and you are asked to change it, keep what still works and remake only what doesn’t (see the first rule below), unless they ask for a whole new take. When every shot is filled, the studio joins them into one video.`;
  return `Make version ${version.data.label} (${version.id}) of draft ${draft.data.label} of “${project.data.title}” (project ${project.id}, ${FORMAT_LABEL[project.data.format].toLowerCase()} for ${PLATFORM_LABEL[project.data.platform]}). ${kind}
The places to fill:
${describe(version, places)}${instruction ? `\nWhat they asked for: ${instruction}` : ''}
Read project_get (the draft, their stickies and comments), the team notes, library_list and the playbooks that apply (playbook_get: ${video ? 'video, multi-shot, motion, ugc, real-photo, screen-in-hand as they fit' : 'images, real-photo, carousels, motion as they fit'}).
${MAKING_RULES}
When everything is in, call version_finish. If anything made by AI could pass as real, say so in its \`disclosure\`: that is a note to the person, who writes the line that goes out with the post. Finish with two sentences in plain words: what you made, and what they should check.`;
}

const placeNames = (places: Place[], draft: Data<'draft'>) => (places.length === 1 ? places[0]!.label.toLowerCase() : draft.video ? 'the video' : 'the pictures');

/** Asking for one shot's clip to be put right from a moment on, keeping what comes before. */
function patchTask(project: Doc<'project'>, draft: Doc<'draft'>, version: Doc<'version'>, patch: { number: number; shot: string; media: string; seconds: number; from: number; at: number; need: number; note: string }) {
  const { number, shot, media, seconds, from, at, need, note } = patch;
  return `Version ${version.data.label} (${version.id}) of draft ${draft.data.label} of “${project.data.title}” (project ${project.id}) carries the last one over with one thing to put right.
Shot ${number} (place ${shot}) holds clip ${media}, ${seconds}s long; the shot starts ${from}s into it. It is good up to ${at}s into the clip and goes wrong after that.${note ? ` What goes wrong: ${note}` : ''}
Keep the good stretch and remake only the other ${need}s:
1. Look at the clip with clip_frames around ${at}s. If the fault has already begun there, cut earlier.
2. Take the frame at your cut (clip_frames with at) and start the new generation from it, with the same model, sheets and light.
3. Price only the seconds being made, at the shortest length the model offers that covers them, with estimate_propose. End your turn and wait.
4. Join them with clip_splice [{"media": "${media}", "from": ${from}, "to": your cut}, {"media": the new clip}] and check every seam. If it comes right again before the end and the model takes a first and a last frame, make only the gap and keep the end too.
5. version_put the result into ${shot}, then video_join.
${MAKING_RULES}
When it is in, call version_finish. Finish with two sentences in plain words: what you kept and what you remade.`;
}

/**
 * The same for a shot that shows a screen recording laid over a green-screen clip: the green-screen clip is
 * what is cut and continued, in green, and the studio lays the recording over the joined clip again. The laid
 * clip itself is never continued: a video model would invent the app's screen, and that part couldn't be laid.
 */
function screenPatchTask(project: Doc<'project'>, draft: Doc<'draft'>, version: Doc<'version'>, patch: { number: number; shot: string; plate: string; seconds: number; from: number; at: number; need: number; note: string }) {
  const { number, shot, plate, seconds, from, at, need, note } = patch;
  return `Version ${version.data.label} (${version.id}) of draft ${draft.data.label} of “${project.data.title}” (project ${project.id}) carries the last one over with one thing to put right.
Shot ${number} (place ${shot}) shows their screen recording laid over green-screen clip ${plate} (the plate), ${seconds}s long; the shot starts ${from}s into it. It is good up to ${at}s and goes wrong after that.${note ? ` What goes wrong: ${note}` : ''}
The plate and the laid clip run frame for frame together. Keep the good stretch of the plate and remake only the other ${need}s of it, in green:
1. Look at the plate with clip_frames around ${at}s (and screen_get for where its green was lost). If the fault has already begun there, cut earlier.
2. Take the plate’s frame at your cut (clip_frames on ${plate} with at) and start the new generation from it, with the same model, keeping the screen flat pure green (#00FF00) edge to edge and moving only the hands and the camera. Send the studio’s own file (media_path), never an address from memory. Never continue the laid clip: the model would invent the app’s screen.
3. Price only the seconds being made, at the shortest length the model offers that covers them, with estimate_propose. End your turn and wait.
4. Join them with clip_splice [{"media": "${plate}", "from": 0, "to": your cut}, {"media": the new clip}] and check the seam. Keep the plate from 0 so the recording stays in step.
5. screen_set with draftId ${draft.id}, shotId ${shot}, plate the joined clip and keeps your cut. The studio lays the recording over it again by itself, keeps the shot’s trim and puts it in the shot: job_wait, then check the frames it hands you.
${MAKING_RULES}
When it is in, call version_finish. Finish with two sentences in plain words: what you kept and what you remade.`;
}

/** Sends the request a version waits on. Nothing is left behind when it can't be sent. */
function askFor(ctx: OpContext, project: Doc<'project'>, draft: Doc<'draft'>, version: Doc<'version'>, created: boolean, ask: { label: string; text: string; provider?: 'claude' | 'codex' | 'antigravity' | undefined; model?: string | undefined; effort?: string | undefined }) {
  let sent: { threadId: string; messageId: string };
  try {
    sent = ctx.agents.send({
      workspaceId: project.workspaceId, place: `project:${project.id}`, label: ask.label, text: ask.text,
      attachments: [], provider: ask.provider, model: ask.model, effort: ask.effort,
    });
  } catch (error) {
    if (created) ctx.store.write(ctx.actor, 'Nothing could be asked', (w) => {
      w.update('draft', draft.id, { showing: draft.data.showing });
      w.update('project', project.id, { stage: project.data.stage });
      w.remove(version.id);
    });
    throw error;
  }
  return ctx.store.write(ctx.actor, `Asked for ${version.data.label}`, (w) => brief(w.update('version', version.id, { making: true, ...sent })));
}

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
  start: id.nullable().optional().describe('The real photo it was made from (start_photo_save), kept with the file.'),
  typeface: z.string().max(80).regex(/^[\w .'-]*$/, 'Give the family name alone, as fonts_list reports it.').optional().describe('The family the studio sets its words in on every slide of this version (fonts_list). Empty: the studio’s own.'),
});

/** What arriving footage takes over when it, or a stretch of it, is known here: how it was made, and from what.
 * A clip with any made stretch in it isn't the person's own, whichever shot or version that stretch was made for. */
function cutFromHere(ctx: OpContext, workspaceId: string, current: Slot, media: string): Partial<Pick<Slot, 'prompt' | 'tool' | 'refIds' | 'start' | 'own'>> {
  const sources = [...ctx.media.sources(media)];
  const records = (slot: Slot) => sources.flatMap((m) => (m === slot.media ? [slot] : slot.kept?.[m] ? [slot.kept[m]] : []));
  const here = records(current);
  const elsewhere = ctx.store.list('version', workspaceId).flatMap((v) => v.data.items.flatMap(records)).filter((r) => !r.own && Boolean(r.tool || r.prompt || r.start || r.refIds?.length));
  const made = [...here.filter((r) => !r.own), ...elsewhere];
  const source = made.find((r) => r.refIds?.length && madeWithWords([r.tool])[0] !== 'Drawn in code') ?? made.find((r) => r === current) ?? made[0] ?? here[0];
  if (!source) return {};
  const all = [...made, ...here];
  return { prompt: source.prompt, tool: source.tool, refIds: [...new Set(all.flatMap((r) => r.refIds ?? []))], start: source.start ?? all.find((r) => r.start)?.start ?? null, own: !made.length };
}

/** What would go out as a bracket. */
function noBlanks(gaps: string[]) {
  if (gaps.length) throw new StoreError('invalid', `Fill in ${gaps.slice(0, 4).join(', ')}${gaps.length > 4 ? ` and ${gaps.length - 4} more` : ''} first. ${gaps.length === 1 ? 'It' : 'They'} would be posted as written.`);
}

function presenterOf(ctx: OpContext, project: Doc<'project'>, draft: Data<'draft'>, version: Data<'version'>) {
  return aiPerson(draft, version, ctx.store.list('startPhoto', project.workspaceId!), ctx.store.list('libraryItem', project.workspaceId!), (media) => ctx.media.showsAiPerson(media));
}

/** The person answers for the media going out before this version can be approved. */
function checkDisclosure(ctx: OpContext, project: Doc<'project'>, draft: Data<'draft'>, version: Data<'version'>) {
  const question = disclosureTell(draft, version);
  if (!question) return;
  const answered = version.aiAnswer === question.key;
  if (answered && version.aiLine.trim()) return;
  const presenter = presenterOf(ctx, project, draft, version);
  if (presenter) throw new StoreError('invalid', `This shows a person made or put there with AI (${presenter.label}). Write the line that says so on the Final step first, and turn on the platform's AI label.`);
  if (!answered) throw new StoreError('invalid', 'Say first whether anyone here is made with AI. Add the line on the Final step, or answer that nobody is.');
}

function checkFinal(ctx: OpContext, project: Doc<'project'>, draft: Doc<'draft'>, version: Doc<'version'>, timingReviewed?: string) {
  const missing = stillMissing(draft.data, version.data);
  if (missing.length) throw new StoreError('invalid', `${version.data.label} is incomplete. ${missing.map((p) => p.label.toLowerCase()).join(', ')} ${missing.length === 1 ? 'is' : 'are'} still empty.`);
  if (version.data.making || drawing(ctx, version)) throw new StoreError('conflict', `${version.data.label} is still being made.`);
  const cut = cutState(draft.data, version.data);
  if (cut !== 'whole') {
    if (draft.data.video) validateProduction(ctx, draft, version);
    const setups = ctx.store.list('screenDemo', project.workspaceId!).filter((d) => d.data.draftId === draft.id);
    (draft.data.video?.shots ?? []).forEach((shot, i) => {
      const setup = setups.find((d) => d.data.shotId === shot.id);
      const media = slotOf(version.data, shot.id)?.media;
      if (shot.screen && setup && media && overlayBehind(setup.data) && ctx.media.sources(media).has(setup.data.result!)) {
        throw new StoreError('invalid', `Shot ${i + 1} still shows the screen overlay from before your latest change. Lay the recording again, then approve ${version.data.label}.`);
      }
    });
    if (draft.data.video && draft.data.video.style !== 'motion' && cut === 'none') throw new StoreError('invalid', `Join the shots of ${version.data.label} into one video first.`);
    if (cut === 'behind') throw new StoreError('invalid', `The video of ${version.data.label} is missing the latest changes. Join it again, then approve it.`);
    const source = excerptApprovalIssue(draft.data, version.data);
    if (source) throw new StoreError('invalid', source.message);
    if (cut === 'current' && timingReviewed !== version.data.edit.joined?.from
      && productionTimingIssues(draft.data, version.data, (media) => ctx.media.find(media)).length) {
      throw new StoreError('invalid', 'Check the cut captions and voice on Final before approving this version.');
    }
  }
  noBlanks(postedGaps(draft.data, version.data).all);
  checkDisclosure(ctx, project, draft.data, version.data);
}

/** Pick the exact document in one write. The schedule points to this version. */
function pickArticle(ctx: OpContext, project: Doc<'project'>, input: { draftId?: string; versionId?: string | null; draftRev?: number; versionRev?: number }) {
  if (project.data.finalVersionId) throw new StoreError('conflict', 'This article already has an approved version. Reopen it to approve a change.');
  const from = input.versionId ? ctx.store.get('version', input.versionId) : null;
  if (from?.data.article) throw new StoreError('conflict', 'This approval is already in the article history. Choose a working draft to approve a new version.');
  const draft = ctx.store.get('draft', input.draftId ?? from?.data.draftId ?? '');
  if (draft.data.projectId !== project.id || (from && from.data.draftId !== draft.id)) throw new StoreError('invalid', 'Choose a draft from this article.');
  if (input.draftRev !== undefined && draft.rev !== input.draftRev) throw new StoreError('conflict', 'The draft changed. Read the updated article before approving.');
  const legacy = hasLegacyArticleFrames(draft.data);
  const shown = legacy && draft.data.showing ? ctx.store.find('version', draft.data.showing) : null;
  const source = from ?? shown;
  if (input.versionRev !== undefined && source?.rev !== input.versionRev) throw new StoreError('conflict', 'The images changed. Read the updated article before approving.');
  const article = articleOf(draft.data, source?.data);
  const problem = articleProblems(article, (file) => Boolean(ctx.media.find(file)?.mime.startsWith('image/')), (image) => canOmitArticleAlt(draft.data, image))[0];
  if (problem) throw new StoreError('invalid', problem);
  const label = nextLabel(ctx, project, draft);
  return ctx.store.write(ctx.actor, `Picked ${label} as final for “${project.data.title}”`, (w) => {
    const picked = w.create('version', { projectId: project.id, draftId: draft.id, label, article }, { workspaceId: project.workspaceId });
    if (!legacy) w.update('draft', draft.id, { showing: picked.id });
    return brief(w.update('project', project.id, { finalVersionId: picked.id, stage: 'done' }));
  });
}

/** Puts something in a place of a version, keeping what was there before. */
export async function putPlace(ctx: OpContext, input: z.infer<typeof putInput>, selected?: Version['edit']['takes'][string]) {
  if (input.typeface) {
    // A computer that can't draw can't say; the words fall back to the studio's own type there.
    const here = await ctx.making.renderer.fonts([input.typeface]).catch(() => null);
    if (here && !here.length) throw new StoreError('invalid', `${input.typeface} isn't on this computer. fonts_list says which families are.`);
  }
  const { version, project, draft } = versionFor(ctx, input.versionId);
  if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Start a new version from it (version_start with from) to change anything.`);
  const known = placesOf(draft.data).find((p) => p.id === input.place);
  if (!known) throw new StoreError('invalid', `This draft has no place "${input.place}". Its places: ${placesOf(draft.data).map((p) => `${p.id} (${p.label})`).join(', ')}.`);
  if (input.media) fits(ctx, draft.data, input.place, input.media);
  for (const ref of input.refIds ?? []) {
    const sheet = ctx.store.get('libraryItem', ref);
    if (sheet.workspaceId !== project.workspaceId) throw new StoreError('invalid', 'That sheet belongs to another client.');
  }
  if (input.start) {
    const photo = ctx.store.get('startPhoto', input.start);
    if (photo.workspaceId !== project.workspaceId) throw new StoreError('invalid', 'That photo belongs to another client.');
  }
  const current = slotOf(version.data, input.place) ?? empty(draft.data, input.place);
  humanized(ctx, project.workspaceId!, [input.headline, input.sub], [current.headline, current.sub, wordsFor(draft.data, input.place)]);
  const swapping = input.media !== undefined && input.media !== current.media;
  if (swapping && isAgent(ctx) && current.own && current.media) throw new StoreError('conflict', `${known.label} holds their own file. Leave it, or ask them to take it out.`);
  const { versionId: _, place, media, typeface, ...said } = input;
  const retyped = typeface !== undefined && typeface !== (version.data.typeface ?? '');
  if (said.tool !== undefined) said.tool = madeWithWords([said.tool])[0] ?? '';
  const now = version.data.reviewOf ? current : wordsFor(draft.data, place);
  const { from: trimBefore, joined: keptJoin, ...before } = (swapping && media ? current.kept?.[media] : undefined) ?? ({} as Partial<Slot['kept'][string]>);
  const carried = swapping && media && !current.kept?.[media] ? cutFromHere(ctx, project.workspaceId!, current, media) : {};
  const next: Slot = {
    ...current,
    // What arrives now was made for the words as they are now. A new file leaves the old one's story behind.
    ...(swapping ? { headline: now.headline, sub: now.sub, prompt: '', tool: '', note: '', refIds: [], start: null, composed: null, own: !isAgent(ctx) && Boolean(media) } : {}),
    ...(swapping && !isAgent(ctx) ? { typeset: Boolean(now.headline || now.sub) && !draft.data.video } : {}),
    ...carried,
    // A file put back returns as it was; words the studio sets are today's.
    ...before,
    ...(version.data.reviewOf || before.typeset ? { headline: now.headline, sub: now.sub } : {}),
    ...Object.fromEntries(Object.entries(said).filter(([, v]) => v !== undefined)),
    ...(swapping ? retired(current, media ?? null, input.place === CUT ? version.data.edit.joined : undefined) : {}),
    frameId: place,
    media: media === undefined ? current.media : media,
  };
  if (next.typeset !== current.typeset || next.headline !== current.headline || next.sub !== current.sub) next.composed = null;
  ctx.store.write(ctx.actor, `${swapping ? 'Filled' : 'Changed'} ${known.label.toLowerCase()} in ${version.data.label}`, (w) => {
    const held = w.list('version', project.workspaceId).find((v) => v.id === version.id)!.data.items;
    const was = w.list('version', project.workspaceId).find((v) => v.id === version.id)!.data.edit;
    // Where a clip was trimmed to start belongs to that file: it leaves with it and comes back with it.
    const trim = swapping ? was.shots[place]?.from : undefined;
    if (trim && current.media && next.kept[current.media]) next.kept = { ...next.kept, [current.media]: { ...next.kept[current.media]!, from: trim } };
    const trimmed = swapping && (trim !== undefined || trimBefore !== undefined);
    const takes = { ...was.takes };
    if (selected) takes[place] = selected;
    else if (swapping && takes[place]?.kind === 'camera') delete takes[place];
    const edit = {
      ...was, takes,
      ...(keptJoin && place === CUT ? { joined: keptJoin } : {}),
      ...(trimmed ? { shots: { ...was.shots, [place]: { ...was.shots[place], from: trimBefore } } } : {}),
    };
    const items = held.some((i) => i.frameId === place) ? held.map((i) => (i.frameId === place ? next : i)) : [...held, next];
    w.update('version', version.id, {
      items: retyped ? items.map((i) => (i.typeset ? { ...i, composed: null } : i)) : items,
      ...(retyped ? { typeface } : {}),
      ...(selected || swapping ? { edit } : {}),
    });
  });
  if (next.media && (ctx.media.showsAiPerson(next.media) || showsAiPerson(next, ctx.store.list('startPhoto', project.workspaceId), ctx.store.list('libraryItem', project.workspaceId)))) {
    ctx.media.markAiPerson(next.media);
  }
  // Ordinary versions share the draft's words. A Final review copy edits only its own.
  if (!version.data.reviewOf && input.headline !== undefined && draft.data.showing === version.id && draft.data.video?.shots.some((s) => s.id === place)) {
    ctx.store.write(ctx.actor, 'Changed the words on a shot', (w) => w.update('draft', draft.id, { video: { ...draft.data.video!, shots: draft.data.video!.shots.map((s) => (s.id === place ? { ...s, onScreen: next.headline } : s)) } }));
  }
  // The person filling the last empty shot gets a first cut without asking.
  if (swapping && next.media && !isAgent(ctx) && place !== CUT && draft.data.video) autoJoin(ctx, version.id, false);
  // Words belong to the draft too, so the canvas and the finished slide never disagree.
  if ((input.headline !== undefined || input.sub !== undefined) && draft.data.showing === version.id && draft.data.frames.some((f) => f.id === place)) {
    ctx.store.write(ctx.actor, 'Changed the words on a slide', (w) => w.update('draft', draft.id, { frames: draft.data.frames.map((f) => (f.id === place ? { ...f, headline: next.headline, sub: next.sub } : f)) }));
  }
  if (retyped || (next.typeset && next.media && !next.composed)) await ctx.making.letter(version.id).catch((error: Error) => {
    if (!(error instanceof StoreError)) throw error;
  });
  const after = ctx.store.get('version', version.id);
  return { versionId: version.id, place, ...slotOf(after.data, place), stillEmpty: stillMissing(draft.data, after.data).map((p) => `${p.id} (${p.label})`) };
}

/** Joins a version's shots and puts the result in its finished-video place, keeping the cut before. */
function startJoin(ctx: OpContext, versionId: string): Doc<'job'> {
  const { version, project, draft } = versionFor(ctx, versionId);
  if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Start a new version from it.`);
  if (draft.data.video?.style === 'motion') throw new StoreError('invalid', 'A motion piece is drawn whole with motion_render; there is nothing to join.');
  const held = slotOf(version.data, CUT);
  if (isAgent(ctx) && held?.own && held.media) throw new StoreError('conflict', 'The finished video is their own file. Leave it, or ask them to take it out.');
  // A join started now would miss the shots still on their way.
  if (!isAgent(ctx) && version.data.making) throw new StoreError('conflict', `Shots are still being made for ${version.data.label}. Join when they are in.`);
  if (drawing(ctx, version)) throw new StoreError('conflict', `A video is already being made for ${version.data.label}.`);
  validateProduction(ctx, draft, version);
  const actor = ctx.actor;
  const excerpts = activeExcerpts(draft.data, version.data);
  return ctx.making.join(actor, version.id, ({ media, mark, shotLengths }) => {
    ctx.store.write(actor, `Joined ${version.data.label}`, (w) => {
      const now = w.list('version', project.workspaceId).find((v) => v.id === version.id);
      if (!now) return;
      const current = slotOf(now.data, CUT) ?? empty(draft.data, CUT);
      // A reuse decision can change while FFmpeg is running. Carry it only for the same excerpt.
      const joinedExcerpts = Object.fromEntries(Object.entries(excerpts).map(([id, snapshot]) => {
        const held = now.data.edit.excerpts[id];
        const unchanged = held && held.original === snapshot.original && held.media === snapshot.media
          && held.from === snapshot.from && held.to === snapshot.to && held.layout === snapshot.layout && held.audio === snapshot.audio;
        return [id, unchanged ? held : snapshot];
      }));
      const next: Slot = { ...current, ...retired(current, media, now.data.edit.joined), media, composed: null, own: false, typeset: false, headline: '', sub: '', prompt: '', tool: '', note: '', refIds: [] };
      w.update('version', version.id, {
        items: now.data.items.some((i) => i.frameId === CUT) ? now.data.items.map((i) => (i.frameId === CUT ? next : i)) : [...now.data.items, next],
        edit: { ...now.data.edit, joined: { media, from: mark, shotLengths, ...(Object.keys(joinedExcerpts).length ? { excerpts: joinedExcerpts } : {}) } },
      });
    });
  });
}

/**
 * A video whose shots are all in gets its first cut without being asked, and with `again` one that is
 * behind its shots is joined afresh. A computer that can't join leaves the shots as they are; asking
 * by hand says why.
 */
function autoJoin(ctx: OpContext, versionId: string, again: boolean): Doc<'job'> | null {
  const { version, project, draft } = versionFor(ctx, versionId);
  const video = draft.data.video;
  if (!video || video.style === 'motion' || version.data.making || isFinal(project, version.id) || drawing(ctx, version)) return null;
  if (unfilledShots(draft.data, version.data).length || missingRecordings(draft.data, version.data).length) return null;
  const state = cutState(draft.data, version.data);
  if (state === 'current' || state === 'whole' || (state === 'behind' && !again)) return null;
  try {
    return startJoin(ctx, versionId);
  } catch (error) {
    if (!(error instanceof StoreError)) throw error;
    return null;
  }
}

/** What to tell an agent about a job it started or asked after. */
function jobReply(job: Doc<'job'>) {
  const { status, progress, error, result, looks } = job.data;
  if (status === 'running') return { jobId: job.id, status, progress, next: 'Still being made. Call job_wait with this id.' };
  if (status === 'failed') return { jobId: job.id, status, error };
  const { issues } = job.data;
  if (job.data.kind === 'video') {
    return { jobId: job.id, status, media: result, images: looks, ...(issues?.length ? { notes: issues } : {}), next: 'Each row of the pictures is a shot: its first, middle and last frame. Compare faces, clothes, products, labels, light and where things are across every cut, and check the words. Fix what drifts, then join again.' };
  }
  return { jobId: job.id, status, media: result, images: looks, ...(issues?.length ? { fix: issues } : {}), next: `${issues?.length ? 'Fix what is listed and draw it again. ' : ''}The pictures are frames from the video. Check them; look closer with media_view if needed.` };
}

export const versionOps: Op[] = [
  defineOp({
    name: 'recording_use', title: 'Choose a recording take', personOnly: true,
    description: 'Uses an attached take in the matching shot of a version. A camera take fills the picture and a voice take plays over that shot. Earlier takes stay available.',
    input: z.object({ versionId: id, takeId: id, from: z.number().min(0).max(600).optional() }),
    run: async (ctx, input) => {
      const { version, project, draft } = versionFor(ctx, input.versionId);
      if (isFinal(project, version.id)) throw new StoreError('conflict', 'Reopen this piece to choose a different take.');
      const take = ctx.store.get('recordingTake', input.takeId);
      const { shotId, kind, playable, seconds, hasSound } = take.data;
      const request = draft.data.video?.shots.find((s) => s.id === shotId)?.recording;
      if (take.data.draftId !== draft.id || !request || request.kind !== kind || (request.needsSound && !hasSound)) {
        throw new StoreError('invalid', 'This take does not fit the current recording request.');
      }
      if ((input.from ?? 0) >= seconds - 0.1) throw new StoreError('invalid', 'Start the voice earlier in the recording.');
      const selected = { takeId: take.id, media: playable, kind, hasSound, from: kind === 'voice' ? input.from ?? 0 : 0 };
      if (kind === 'camera') return putPlace(ctx, { versionId: version.id, place: shotId, media: playable }, selected);
      return ctx.store.write(ctx.actor, 'Chose a voice take', (w) => brief(w.update('version', version.id, { edit: {
        ...version.data.edit, takes: { ...version.data.edit.takes, [shotId]: selected },
      } })));
    },
  }),
  defineOp({
    name: 'media_make', title: 'Make pictures or video', personOnly: true,
    description: 'Has an agent make the media for a draft, as a new version, or fill places still empty in one.',
    input: z.object({ draftId: id, instruction: z.string().max(600).default(''), from: id.optional(), versionId: id.optional(), places: z.array(id).max(60).optional(), moving: z.boolean().default(false).describe('Turn the stills in these shots into moving clips.'), ...choice }),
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
      const requestedCamera = new Set(draft.data.video?.shots.filter((s) => s.recording?.kind === 'camera' || s.excerpt || (filling ?? from)?.data.edit.excerpts[s.id]).map((s) => s.id));
      const targets = (input.places ? places.filter((p) => input.places!.includes(p.id))
        : filling ? stillMissing(draft.data, filling.data) : placesToMake(draft.data)).filter((p) => !requestedCamera.has(p.id));
      if (!targets.length) throw new StoreError('invalid', requestedCamera.size ? 'Use Production to attach the requested recordings or source clips.' : 'Nothing in this version is empty.');
      const instruction = input.instruction.trim();
      // Made again with nothing said: everything the studio made is made anew. With a request, the agent changes what it asks for.
      const remake = (input.places ?? (instruction ? [] : places.filter((p) => !(from && slotOf(from.data, p.id)?.own)).map((p) => p.id))).filter((p) => !requestedCamera.has(p));
      const version = filling ?? createVersion(ctx, project, draft, { from, remake, fresh: !input.places && !instruction, making: true, threadId: null, messageId: null });
      const what = input.moving ? (targets.length === 1 ? `${targets[0]!.label.toLowerCase()} moving` : 'the shots moving') : placeNames(targets, draft.data);
      const label = instruction ? `${version.data.label}: ${instruction}` : filling ? `Make ${what} for ${version.data.label}` : from ? `Make ${from.data.label} again` : `Make ${what} for draft ${draft.data.label}`;
      return askFor(ctx, project, draft, version, !filling, { label, text: mediaTask(project, draft, version, targets, instruction, input.moving), provider: input.provider, model: input.model, effort: input.effort });
    },
  }),
  defineOp({
    name: 'version_patch', title: 'Remake the rest of a clip', personOnly: true,
    description: 'A shot’s clip is good up to a moment (`at`, seconds into the clip) and wrong after it: opens a new version and asks an agent to keep the good stretch and remake only what is missing. Anything paid is priced for approval first.',
    input: z.object({ versionId: id, shotId: id, at: z.number().min(0).max(1200), note: z.string().max(600).default(''), ...choice }),
    run: (ctx, input) => {
      const { version: from, project, draft } = versionFor(ctx, input.versionId);
      const number = (draft.data.video?.shots.findIndex((s) => s.id === input.shotId) ?? -1) + 1;
      if (!number) throw new StoreError('invalid', 'That shot is no longer in the draft.');
      const media = slotOf(from.data, input.shotId)?.media;
      const info = media ? ctx.media.get(media) : null;
      if (!info?.mime.startsWith('video/')) throw new StoreError('invalid', 'Only a moving clip can be kept in part.');
      const set = cutSettings(draft.data, from.data, input.shotId);
      const round = (n: number) => Math.round(n * 100) / 100;
      const need = round(set.seconds - (input.at - set.from));
      if (input.at - set.from < 0.2) throw new StoreError('invalid', 'Almost nothing comes before that moment. Ask for a new take instead.');
      if (need < 0.2 || (info.durationSec && input.at > info.durationSec + 0.05)) throw new StoreError('invalid', 'Nothing of the shot comes after that moment.');
      if (versionsOf(ctx, project).some((v) => v.data.draftId === draft.id && (v.data.making || drawing(ctx, v)))) throw new StoreError('conflict', 'Something is already being made for this draft. Wait for it, or stop it.');
      const version = createVersion(ctx, project, draft, { from, remake: [], making: true, threadId: null, messageId: null });
      // Asking for the rest to be remade is their leave to replace it here, even when the clip is their own file.
      ctx.store.write(ctx.actor, 'Opened the shot for remaking', (w) => w.update('version', version.id, { items: version.data.items.map((i) => (i.frameId === input.shotId ? { ...i, own: false } : i)) }));
      const note = input.note.trim();
      // A screen-recording shot is remade on its green-screen clip, which runs frame for frame with the laid one.
      const screen = ctx.store.list('screenDemo', project.workspaceId).find((d) => d.data.draftId === draft.id && d.data.shotId === input.shotId && d.data.plate && d.data.result === media);
      const plate = screen ? ctx.media.get(screen.data.plate!) : null;
      return askFor(ctx, project, draft, version, true, {
        label: `Remake shot ${number} from ${round(input.at - set.from)}s, keeping what comes before${note ? `: ${note}` : ''}`.slice(0, 200),
        text: screen && plate
          ? screenPatchTask(project, draft, version, { number, shot: input.shotId, plate: plate.id, seconds: round(plate.durationSec ?? info.durationSec ?? 0), from: set.from, at: round(input.at), need, note })
          : patchTask(project, draft, version, { number, shot: input.shotId, media: media!, seconds: round(info.durationSec ?? 0), from: set.from, at: round(input.at), need, note }),
        provider: input.provider, model: input.model, effort: input.effort,
      });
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
      const kept = (input.remake ?? []).filter((p) => footage(ctx, draft.data, slotOf(version.data, p)));
      return {
        ...brief(version), places: placesOf(draft.data).map((p) => `${p.id} (${p.label})`),
        ...(kept.length ? { clipsKept: `${kept.join(', ')} still hold their clips. Keep what is good: trim, or make only the part that is wrong and join it on with clip_splice (playbook_get video, “Use what you paid for”). version_put replaces a clip.` } : {}),
      };
    },
  }),
  defineOp({
    name: 'version_put', title: 'Put a picture or clip in a version',
    description: 'Fills one place of a version with a file already in the studio (media_import brings yours in). Say what made it: `tool`, `prompt` and the Library sheets used in `refIds`. With typeset true the studio sets the headline and sub over the picture, in `typeface` when you give one, and returns the result as `composed`; use false when the picture already carries its words. What was there is kept and can be put back.',
    input: putInput,
    run: putPlace,
  }),
  defineOp({
    name: 'version_finish', title: 'Finish a version', agentOnly: true,
    description: 'Say you are done with a version. `note` is one short sentence in plain words on what this version is or what changed; no sizes, formats or code. `madeWith` names tools and models as a person would. `disclosure` is a note to the person about what to check before posting, for example that a picture made by AI passes as a photograph. The line viewers read is theirs to write on the Final step.',
    input: z.object({ versionId: id, note: z.string().max(240).optional(), disclosure: z.string().max(300).optional(), madeWith: z.array(z.string().max(200)).max(20).optional(), cost: z.number().min(0).optional() }),
    run: (ctx, input) => {
      const { version, project, draft } = versionFor(ctx, input.versionId);
      const { versionId, ...said } = input;
      if (said.note && SHOPTALK.test(said.note)) throw new StoreError('invalid', 'The note is for the person: one plain sentence, with no sizes, formats, code or tool names.');
      humanized(ctx, project.workspaceId!, [said.note, said.disclosure], [version.data.note, version.data.disclosure]);
      if (said.madeWith) said.madeWith = madeWithWords(said.madeWith);
      const missing = stillMissing(draft.data, version.data);
      ctx.store.write(ctx.actor, `Finished ${version.data.label}`, (w) => {
        w.update('version', versionId, { ...said, making: false });
        w.update('project', project.id, {});
      });
      const joining = autoJoin(ctx, versionId, true);
      const tells = flagged(ctx, project, draft, ctx.store.get('version', versionId));
      return { versionId, stillEmpty: missing.map((p) => `${p.id} (${p.label})`), ...(joining ? { joining: joining.id, note: 'The studio is joining the shots into one video.' } : {}), ...(tells.length ? { tells } : {}) };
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
    input: z.object({ projectId: id, versionId: id.nullable().optional(), draftId: id.optional(), draftRev: z.number().int().optional(), versionRev: z.number().int().optional(), timingReviewed: id.optional() }),
    run: async (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      if (project.data.format === 'blog_post') {
        if (ctx.store.list('slot', project.workspaceId).some((slot) => slot.data.projectId === project.id && slot.data.status === 'posted')) {
          throw new StoreError('conflict', 'This article has gone out. Its approved version stays with the post.');
        }
        if (input.versionId !== null) return pickArticle(ctx, project, input);
        const version = project.data.finalVersionId ? ctx.store.find('version', project.data.finalVersionId) : null;
        const draft = version?.data.draftId ? ctx.store.find('draft', version.data.draftId) : null;
        return ctx.store.write(ctx.actor, `Reopened “${project.data.title}”`, (w) => {
          if (version && !version.data.article && draft) w.update('version', version.id, { article: articleOf(draft.data, version.data) });
          unschedule(w, project);
          return brief(w.update('project', project.id, { finalVersionId: null, stage: 'draft' }));
        });
      }
      if (input.versionId === null) {
        return ctx.store.write(ctx.actor, `Reopened “${project.data.title}”`, (w) => (unschedule(w, project), brief(w.update('project', project.id, { finalVersionId: null, stage: 'media' }))));
      }
      let version = input.versionId ? ctx.store.get('version', input.versionId) : null;
      if (!version) {
        const { draft } = draftFor(ctx, input.draftId ?? '');
        if (draft.data.projectId !== project.id) throw new StoreError('invalid', 'That draft belongs to another piece.');
        if (placesOf(draft.data).length) throw new StoreError('invalid', 'Pick one of its versions.');
        noBlanks(postedGaps(draft.data, { items: [], edit: videoEdit.parse({}), caption: draft.data.caption, hashtags: draft.data.hashtags }).all);
        version = createVersion(ctx, project, draft, { making: false, threadId: null, messageId: null });
      }
      if (version.data.projectId !== project.id) throw new StoreError('invalid', 'That version belongs to another piece.');
      const draft = ctx.store.get('draft', version.data.draftId ?? '');
      checkFinal(ctx, project, draft, version, input.timingReviewed);
      // Setting the words takes time. Read the latest version before approving it.
      await ctx.making.letter(version.id).catch(() => {});
      const picked = ctx.store.get('version', version.id);
      checkFinal(ctx, ctx.store.get('project', project.id), ctx.store.get('draft', draft.id), picked, input.timingReviewed);
      return ctx.store.write(ctx.actor, `Picked ${picked.data.label} as final for “${project.data.title}”`, (w) => {
        w.update('draft', draft.id, { showing: picked.id });
        for (const slot of w.list('slot', project.workspaceId)) {
          if (slot.data.projectId === project.id && (slot.data.status === 'scheduled' || slot.data.status === 'proposed')) {
            w.update('slot', slot.id, { versionId: picked.id });
          }
        }
        return brief(w.update('project', project.id, { finalVersionId: picked.id, stage: 'done' }));
      });
    },
  }),
  defineOp({
    name: 'version_disclose', title: 'Answer who was made with AI', personOnly: true,
    description: 'Save the line viewers read, or pass nobody: true. An empty line by itself clears the answer.',
    input: z.object({ versionId: id, line: z.string().trim().max(300).default(''), nobody: z.boolean().default(false), key: z.string().max(80).optional() }),
    run: (ctx, input) => {
      const { version, project, draft } = versionFor(ctx, input.versionId);
      if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Reopen the piece to change what goes out.`);
      // The player still shows the old cut, so there is nothing yet to answer for.
      if (draft.data.video && cutState(draft.data, version.data) === 'behind') throw new StoreError('conflict', 'Join the video again first, so you answer for what goes out.');
      const question = disclosureTell(draft.data, version.data);
      if (!question || (input.key && input.key !== question.key)) throw new StoreError('conflict', 'The media changed. Check what goes out and answer again.');
      if (input.nobody && presenterOf(ctx, project, draft.data, version.data)) {
        throw new StoreError('invalid', 'This shows a person made with AI. Add the line that says so.');
      }
      const aiLine = input.nobody ? '' : input.line;
      noBlanks(gapsIn(aiLine));
      const aiAnswer = aiLine || input.nobody ? question.key : null;
      return ctx.store.write(ctx.actor, aiLine ? 'Saved the AI line' : input.nobody ? 'Answered that nobody was made with AI' : 'Cleared the AI answer', (w) => brief(w.update('version', version.id, { aiLine, aiAnswer })));
    },
  }),
  defineOp({
    name: 'version_remove', title: 'Remove a version', guarded: true, description: 'Deletes a version that is no longer wanted. Its files stay in the studio.',
    input: z.object({ id }),
    run: (ctx, input) => {
      if (ctx.store.get('version', input.id).data.article) throw new StoreError('conflict', 'Approved article versions stay in the article history.');
      const { version, project, draft } = versionFor(ctx, input.id);
      if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Reopen the piece first.`);
      return ctx.store.write(ctx.actor, `Removed ${version.data.label}`, (w) => {
        for (const c of w.list('comment', project.workspaceId)) if (c.data.anchor.versionId === version.id) {
          w.update('comment', c.id, c.data.anchor.review ? { resolved: true } : { resolved: true, anchor: { ...c.data.anchor, versionId: null } });
        }
        w.remove(version.id);
        const left = w.list('version', project.workspaceId).filter((v) => v.data.draftId === draft.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        if (draft.data.showing === version.id) w.update('draft', draft.id, { showing: left.at(-1)?.id ?? null });
        if (!w.list('version', project.workspaceId).some((v) => v.data.projectId === project.id) && project.data.stage === 'media') w.update('project', project.id, { stage: 'draft' });
        return { removed: version.id };
      });
    },
  }),
  defineOp({
    name: 'video_edit', title: 'Change the edit',
    description: 'Changes how a version’s shots are joined. For one shot (`shot.id`): `from` (seconds into its clip), `seconds` it runs, `framing` (fill, close, whole), `words` (where the on-screen words sit, or off), `push` (a still drifts in), `keepSound` (the clip’s own sound), `zoomIn` (a light zoom settles after the cut), `sound` (a voice line or effect that starts with it); `reset` goes back to the draft’s timing. For the whole piece: `voice` and `music` (sound files’ media ids, or null), `musicVolume` 0–1, `musicFrom` seconds. For words on a Final review copy, change its shot headline with version_put. On other edits the words are the shot’s onScreen in the draft. Then video_join.',
    input: z.object({
      versionId: id,
      shot: cutShot.extend({ id, reset: z.boolean().optional() }).optional(),
      voice: id.nullable().optional(), music: id.nullable().optional(),
      musicVolume: z.number().min(0).max(1).optional(), musicFrom: z.number().min(0).max(3600).optional(),
    }),
    run: (ctx, input) => {
      const { version, project, draft } = versionFor(ctx, input.versionId);
      if (isFinal(project, version.id)) throw new StoreError('conflict', `${version.data.label} is picked as final. Start a new version from it (version_start with from) to change anything.`);
      if (!draft.data.video || draft.data.video.style === 'motion') throw new StoreError('invalid', 'Only a video made of shots has an edit.');
      if (input.shot && !draft.data.video.shots.some((s) => s.id === input.shot!.id)) throw new StoreError('invalid', `This draft has no shot "${input.shot.id}".`);
      const sounds = ctx.store.list('soundAsset', project.workspaceId);
      for (const sound of [input.voice, input.music, input.shot?.sound]) {
        if (!sound) continue;
        const media = ctx.media.get(sound);
        if (!media.mime.startsWith('audio/')) throw new StoreError('invalid', `${media.name} is not a sound file.`);
        const asset = soundForMedia(sounds, sound)?.data;
        if (asset?.rights === 'restricted') throw new StoreError('invalid', `Choose another sound. ${asset.name} is marked restricted.`);
      }
      if (draft.data.preset?.key === 'ad-reel') {
        if (input.shot?.sound && !adSoundAllowed(sounds, input.shot.sound)) throw new StoreError('invalid', 'Use a light whoosh for a transition in this ad reel.');
        if (input.music && !adSoundAllowed(sounds, input.music, true)) throw new StoreError('invalid', 'Choose music from the sound library for this ad reel.');
      }
      if (input.shot?.from) {
        const held = slotOf(version.data, input.shot.id)?.media;
        const info = held ? ctx.media.get(held) : null;
        if (info?.mime.startsWith('video/') && info.durationSec && input.shot.from > info.durationSec - 0.3) throw new StoreError('invalid', `That clip is ${info.durationSec.toFixed(1)}s long; it can’t start at ${input.shot.from}s.`);
      }
      const { versionId: _, shot, ...whole } = input;
      return ctx.store.write(ctx.actor, `Changed the edit of ${version.data.label}`, (w) => {
        const held = w.list('version', project.workspaceId).find((v) => v.id === version.id)!.data.edit;
        const shots = { ...held.shots };
        if (shot) {
          const { id: shotId, reset, ...change } = shot;
          shots[shotId] = videoEdit.shape.shots.unwrap().valueType.parse({ ...(reset ? {} : shots[shotId]), ...Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)) });
        }
        const said = Object.fromEntries(Object.entries(whole).filter(([, v]) => v !== undefined));
        return brief(w.update('version', version.id, { edit: { ...held, ...said, shots } }));
      });
    },
  }),
  defineOp({
    name: 'video_join', title: 'Join the shots into one video',
    description: 'Joins a version’s shots, in the draft’s order, into its finished video: trimmed and framed as video_edit says, with each shot’s on-screen words set over it and the voice, sounds and music mixed. Free, on this computer. Every shot needs something in it. Returns each shot’s first, middle and last frame to check; if it is still joining when this returns, call job_wait.',
    input: z.object({ versionId: id }),
    run: async (ctx, input) => {
      const job = startJoin(ctx, input.versionId);
      return isAgent(ctx) ? jobReply(await ctx.making.wait(job.id, 40_000)) : { jobId: job.id };
    },
  }),
  defineOp({
    name: 'clip_splice', title: 'Keep the good parts of clips',
    description: 'Joins good stretches of clips into one clip, free, on this computer: how footage already paid for is kept when only part of it went wrong. Give the parts in order, each with `from` and `to` in seconds into its own clip, for example the old clip up to just before the fault, then the newly generated rest. Returns the new media, where the seams are, and `check`, a picture with a row per seam (two frames before, two after): look at it with media_view, then version_put the media.',
    input: z.object({ parts: z.array(z.object({ media: id, from: z.number().min(0).max(1200).default(0), to: z.number().min(0).max(1200).optional() })).min(2).max(8) }),
    run: async (ctx, input) => {
      const done = await ctx.making.splice(input.parts);
      return { ...done, next: 'Look at `check` with media_view. If a seam shows (a jump in position, light or face), move the cut or cut to another angle there. Then version_put the new media.' };
    },
  }),
  defineOp({
    name: 'clip_frames', title: 'Take frames from a video', agentOnly: true, looking: true,
    description: 'Gets pictures out of a video the studio holds, to check it frame by frame or to start a following shot. With `at` (seconds, "first" or "last", up to 6) each comes back full size, ready to use as a reference or a first frame. Without it, `count` frames spread over the whole video come back on sheets of 16, in order. A still picture comes back as it is.',
    input: z.object({ media: id, at: z.array(z.union([z.number().min(0), z.enum(['first', 'last'])])).min(1).max(6).optional(), count: z.number().int().min(4).max(48).default(16) }),
    run: async (ctx, input) => {
      const taken = await ctx.making.frames(input.media, { at: input.at, count: input.count });
      return { ...taken, images: taken.frames };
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
      const { media, issues } = await ctx.making.still(pageOf(ctx, input), { width: input.width, height: input.height }, `${input.name}.png`, input.html ? undefined : input.htmlMedia);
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
        projectId, label: input.label, targets: versionId && place ? [versionId, place] : [], html: page, htmlMedia: input.html ? undefined : input.htmlMedia,
        width: input.width, height: input.height, seconds, fps: input.fps, audio: input.audio ?? null,
        look: input.look ?? [0, seconds / 2, Math.max(0, seconds - 0.05)],
        then: versionId && place ? async (media) => { await putPlace(ctx, { versionId, place, media, typeset: false, tool: 'Drawn in code' }); } : undefined,
      });
      return jobReply(await ctx.making.wait(job.id, 40_000));
    },
  }),
  defineOp({
    name: 'job_wait', title: 'Wait for something being made', readOnly: true, agentOnly: true,
    description: 'Waits up to 40 seconds for a video being drawn or joined and says how it stands.',
    input: z.object({ id }),
    run: async (ctx, input) => jobReply(await ctx.making.wait(input.id, 40_000)),
  }),
  defineOp({
    name: 'job_stop', title: 'Stop something being made', description: 'Stops a video being drawn or joined.',
    input: z.object({ id }),
    run: (ctx, input) => (ctx.making.stop(input.id), { stopping: input.id }),
  }),
];
