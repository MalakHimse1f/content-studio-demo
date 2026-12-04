// The studio: one board and its drafts for each piece being made. The person and agents work on the
// same things. Agents say what belongs on a board and what it is about; the studio decides where it sits.
import { randomBytes } from 'node:crypto';
import { z } from 'zod';

import { articleOf, hasLegacyArticleFrames, sameArticleImage } from '@studio/shared/article';
import { commentTarget } from '@studio/shared/commentTarget';
import { articleLayout, boardItem, comment, draft, id, type Data, type Doc } from '@studio/shared/domain';
import { placeInDraft } from '@studio/shared/draftLayout';
import { finalReview, LANE_NAMES, reviewRange, reviewRevisionReady } from '@studio/shared/finalReview';
import { FORMAT_LABEL, isVideoFormat, PLATFORM_LABEL } from '@studio/shared/labels';
import { placesOf, stylingIn } from '@studio/shared/media';
import { rulesOf } from '@studio/shared/posts';
import { newId, now, StoreError, type Writer } from '../store/store.ts';
import { flagged } from './review.ts';
import { followDraft, MAKING_RULES, versionsOf } from './versions.ts';
import { draftWords, humanized } from './humanized.ts';
import { defineOp, patchOf, type Op, type OpContext } from './registry.ts';

type Item = Data<'boardItem'>;
type Kind = Item['kind'];
type Box = { x: number; y: number; w: number; h: number };

/** How wide each kind is drawn, and the least height it takes. */
const SIZE: Record<Kind, { w: number; h: number }> = {
  brief: { w: 310, h: 200 }, format: { w: 206, h: 120 }, inspiration: { w: 190, h: 410 }, sheet: { w: 210, h: 250 },
  guide: { w: 240, h: 130 }, palette: { w: 220, h: 110 }, reference: { w: 172, h: 245 }, link: { w: 230, h: 100 },
  sticky: { w: 176, h: 140 }, note: { w: 280, h: 40 },
};
/** Lines some words take when about `fit` characters go on one. */
const lines = (words: string, fit: number) => (words ? words.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / fit)), 0) : 0);
/** The room a card takes once its words are on it. Slightly generous, so nothing lands on top of it. */
export function sizeOf(kind: Kind, title = '', text = ''): { w: number; h: number } {
  const { w, h } = SIZE[kind];
  const tall = kind === 'brief' ? 70 + lines(title, 34) * 19 + lines(text, 46) * 17
    : kind === 'format' ? 40 + lines(title, 20) * 19 + lines(text, 26) * 19
    : kind === 'sticky' ? 48 + lines(text, 21) * 19
    : kind === 'note' ? 10 + lines(text, 32) * 22
    : kind === 'sheet' ? h + Math.min(3, lines(text, 32)) * 17
    : kind === 'guide' ? 66 + Math.min(6, lines(text, 36)) * 17
    : h;
  return { w, h: Math.min(1600, Math.max(h, tall)) };
}
/** Where each kind of thing starts, and which way a second one goes. */
const HOME: Record<Kind, { x: number; y: number; across: boolean }> = {
  brief: { x: 0, y: 0, across: false }, format: { x: 420, y: 0, across: true }, inspiration: { x: 420, y: 270, across: true },
  sticky: { x: 0, y: 350, across: false }, sheet: { x: 420, y: 610, across: true }, guide: { x: 0, y: 900, across: true },
  palette: { x: 270, y: 900, across: true }, reference: { x: 520, y: 900, across: true }, link: { x: 220, y: 350, across: false },
  note: { x: 0, y: 1160, across: true },
};
const GAP = 28;
/** Longest the words an agent puts on each kind of card may run: a board is read at a glance. */
const STICKY_MAX = 240;
const AGENT_MAX: Partial<Record<Kind, number>> = { brief: 700, format: 220, inspiration: 120, sheet: 140, sticky: STICKY_MAX };
const tooLong = (kind: Kind, text: string) => {
  const max = AGENT_MAX[kind];
  if (max && text.length > max) throw new StoreError('invalid', kind === 'sticky' ? `A sticky holds one finding, under ${max} characters.` : `The text on a ${kind} card stays under ${max} characters; this is ${text.length}. Say the one thing that matters.`);
};

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w + GAP / 2 && b.x < a.x + a.w + GAP / 2 && a.y < b.y + b.h + GAP / 2 && b.y < a.y + a.h + GAP / 2;

/** A free spot: beside what it is about (over the top row, under anything else), else at the kind's own place. */
export function placeFor(kind: Kind, taken: Box[], about?: Box, size: { w: number; h: number } = SIZE[kind]): Box {
  const home = HOME[kind];
  const free = (box: Box) => !taken.some((t) => overlaps(box, t));
  if (about) {
    const under = { x: about.x, y: about.y + about.h + GAP, ...size };
    const over = { x: about.x, y: about.y - size.h - GAP, ...size };
    const near = (about.y <= 0 ? [over, under] : [under, over]).find(free);
    if (near) return near;
  }
  const box = about ? { x: about.x, y: about.y + about.h + GAP, ...size } : { x: home.x, y: home.y, ...size };
  for (let i = 0; i < 300; i++) {
    const hit = taken.find((t) => overlaps(box, t));
    if (!hit) break;
    // A row grows to the right; something hanging into it from above pushes it down instead.
    if (!about && home.across && hit.y >= box.y - 1) box.x = hit.x + hit.w + GAP;
    else box.y = hit.y + hit.h + GAP;
  }
  return box;
}

const short = (prefix: string) => `${prefix}_${randomBytes(4).toString('hex')}`;
const brief = (doc: Doc) => ({ id: doc.id, rev: doc.rev, ...(doc.data as object) });
const isAgent = (ctx: OpContext) => ctx.actor.type !== 'user';

const inProject = <K extends 'boardItem' | 'connector' | 'draft' | 'comment'>(ctx: OpContext, kind: K, project: Doc<'project'>): Doc<K>[] =>
  ctx.store.list(kind, project.workspaceId).filter((d) => (d.data as { projectId: string }).projectId === project.id) as Doc<K>[];

/** Anything a connector may end on: a thing on the board, or a frame or shot of a draft. */
function ends(ctx: OpContext, project: Doc<'project'>): Set<string> {
  return new Set([
    ...inProject(ctx, 'boardItem', project).map((d) => d.id),
    ...inProject(ctx, 'draft', project).flatMap((d) => [d.id, ...d.data.frames.map((f) => f.id), ...(d.data.video?.shots.map((s) => s.id) ?? [])]),
  ]);
}

function sheetIn(ctx: OpContext, workspaceId: string, refId: string) {
  const sheet = ctx.store.find('libraryItem', refId);
  if (!sheet || sheet.workspaceId !== workspaceId) throw new StoreError('invalid', `${refId} is not a sheet in this workspace's Library (see library_list).`);
  return sheet;
}

const addable = z.object({
  kind: boardItem.shape.kind,
  title: z.string().max(300).default(''),
  text: z.string().max(4000).default(''),
  refId: id.nullable().default(null).describe('inspiration: a captureId. sheet or guide: a Library item id.'),
  media: id.nullable().default(null),
  url: z.string().max(1000).default(''),
  about: id.optional().describe('The thing on this board or draft it is about; it is placed there and connected to it.'),
  space: z.string().max(80).optional().describe('For a sticky, note, reference or link that sits on a draft: that draft id. Leave it out; `about` sets it.'),
  x: z.number().min(-4000).max(12000).optional(),
  y: z.number().min(-4000).max(12000).optional(),
});

/** What one new thing needs before it can go on the board. */
function checkItem(ctx: OpContext, workspaceId: string, item: z.infer<typeof addable>) {
  const { kind } = item;
  if (kind === 'inspiration') {
    const source = item.refId ? ctx.store.find('capture', item.refId) : null;
    if (!source || source.workspaceId !== workspaceId) throw new StoreError('invalid', 'An inspiration card needs refId: the captureId of a post read in this workspace.');
  }
  if (kind === 'sheet' && !item.refId) throw new StoreError('invalid', 'A sheet card needs refId: a Library item id (see library_list).');
  if ((kind === 'sheet' || kind === 'guide') && item.refId) sheetIn(ctx, workspaceId, item.refId);
  if (item.media && !ctx.media.find(item.media)) throw new StoreError('invalid', 'That file is not in the studio. Add it first.');
  if (item.url && !/^https?:\/\//i.test(item.url)) throw new StoreError('invalid', 'Links start with http:// or https://.');
  if (kind === 'reference' && !item.media && !item.url) throw new StoreError('invalid', 'A reference needs a picture or a link.');
  if (kind === 'link' && !item.url) throw new StoreError('invalid', 'A link needs its url.');
  if (!isAgent(ctx)) return;
  if ((kind === 'sticky' || kind === 'note') && !item.text.trim()) throw new StoreError('invalid', 'Say something on it.');
  tooLong(kind, item.text);
  if ((kind === 'brief' || kind === 'format') && !(item.title.trim() && item.text.trim())) throw new StoreError('invalid', `A ${kind} card needs a title and its text.`);
}

/** Only the loose things go on a draft; the cards that make up a board stay on the board. */
const LOOSE: Kind[] = ['sticky', 'note', 'reference', 'link'];

/** The draft a connector end belongs to, if it is a draft or part of one. */
const draftOf = (drafts: Array<Doc<'draft'>>, target: string) => drafts.find((d) => d.id === target || d.data.frames.some((f) => f.id === target) || d.data.video?.shots.some((s) => s.id === target));

/** An agent may not take back or write over what the person has put their own words to. */
const theirs = (item: Doc<'boardItem'>) => item.data.edited && !item.data.sent;
const HELD = 'They changed this and haven’t sent it to you yet. Leave it as they wrote it and answer with a sticky of your own (board_add with about).';

const frameInput = z.object({
  id: id.optional().describe('Keep the id of a frame you are changing.'),
  headline: z.string().max(300).default(''),
  sub: z.string().max(500).default(''),
  picture: z.string().max(900).default('').describe('What the picture shows, concretely enough to make or shoot it.'),
  refIds: z.array(id).max(8).default([]).describe('Library items the picture must be made from.'),
});
const shotInput = z.object({
  recording: draft.shape.video.unwrap().unwrap().shape.shots.element.shape.recording.unwrap().optional(),
  id: id.optional(), part: z.string().max(60), from: z.number().min(0), to: z.number().min(0), sees: z.string().min(1).max(800),
  camera: z.string().max(400).default(''), onScreen: z.string().max(300).default(''), voice: z.string().max(600).default(''),
  excerpt: draft.shape.video.unwrap().unwrap().shape.shots.element.shape.excerpt,
  startFrame: z.string().max(500).default(''), endFrame: z.string().max(500).default(''), chain: z.boolean().default(false),
  screen: z.preprocess((v) => (v === '' ? null : v), z.enum(['phone', 'laptop', 'desktop']).nullable().optional()).describe('The device, when the shot shows their real screen recording on a device someone is using (playbook screen-in-hand); null (or an empty string) for an ordinary shot. Left out, a kept shot keeps what it had.'), refIds: z.array(id).max(8).default([]),
});
const video = draft.shape.video.unwrap().unwrap();
const draftFields = patchOf(draft.omit({ projectId: true, label: true, showing: true, frames: true, video: true, preset: true, article: true })).extend({
  article: patchOf(articleLayout).optional(),
  frames: z.array(frameInput).max(30).optional(),
  video: z.object({
    aspect: z.enum(['9:16', '1:1', '4:5', '16:9']).default('9:16'),
    durationSec: z.number().min(1).max(1200),
    music: z.string().max(400).default(''),
    style: z.enum(['ugc', 'brand', 'motion']).default('brand'),
    continuity: z.object(Object.fromEntries(Object.keys(video.shape.continuity.shape).map((k) => [k, z.string().max(k === 'characters' || k === 'products' || k === 'places' ? 1200 : 600).default('')])) as Record<keyof typeof video.shape.continuity.shape, z.ZodDefault<z.ZodString>>),
    shots: z.array(shotInput).min(1).max(60),
  }).nullable().optional(),
});

/** What is lettered onto a picture is exactly what gets read, so a note on its look doesn't go in with it. */
function onlyRead(what: string, words: string, was: string | undefined) {
  const notes = stylingIn(words);
  if (notes.length && words !== was) throw new StoreError('invalid', `${what} holds only what a viewer reads; “${notes[0]}” would be lettered too. Say how it looks in the shot’s camera or in continuity.`);
}

/** The words on a draft are looked at before they are built from, so an agent keeps each to what a frame can show. */
function tooMuch(next: Data<'draft'>, before: Data<'draft'> | undefined) {
  const over = (what: string, words: string, max: number, was: string | undefined) => {
    if (words.length > max && words !== was) throw new StoreError('invalid', `${what} stays under ${max} characters; this is ${words.length}.`);
  };
  for (const f of next.frames) over('A frame’s picture', f.picture, next.frames.length > 1 ? 300 : 480, before?.frames.find((b) => b.id === f.id)?.picture);
  for (const s of next.video?.shots ?? []) {
    const was = before?.video?.shots.find((b) => b.id === s.id);
    over(`What the shot “${s.part}” shows`, s.sees, 260, was?.sees);
    over(`The camera for “${s.part}”`, s.camera, 120, was?.camera);
    over(`The voice line of “${s.part}”`, s.voice, 220, was?.voice);
    onlyRead(`The words on screen for “${s.part}”`, s.onScreen, was?.onScreen);
  }
  for (const f of next.frames) {
    const was = before?.frames.find((b) => b.id === f.id);
    onlyRead('A frame’s headline', f.headline, was?.headline);
    onlyRead('The line under a headline', f.sub, was?.sub);
  }
  for (const [key, words] of Object.entries(next.video?.continuity ?? {})) over(`continuity.${key}`, words, 300, before?.video?.continuity[key as 'light']);
}

const PICTURED = ['image_post', 'carousel', 'meme', 'story', 'ad'];
const WRITTEN = ['blog_post', 'newsletter'];

/** What a draft of this kind of piece needs before it is one. */
function checkDraft(ctx: OpContext, project: Doc<'project'>, next: Data<'draft'>, previous?: Data<'draft'>) {
  const { format } = project.data;
  if (format === 'carousel' && next.frames.length < 2) throw new StoreError('invalid', 'A carousel draft needs a frame for each slide.');
  if (PICTURED.includes(format) && !next.frames.length) throw new StoreError('invalid', 'This draft needs at least one frame saying what the picture is.');
  if (isVideoFormat(format) && !next.video) throw new StoreError('invalid', 'A video draft needs `video`: its length, what stays the same throughout (continuity), and the shots.');
  if (WRITTEN.includes(format) && !next.body.trim() && (format !== 'blog_post' || isAgent(ctx))) throw new StoreError('invalid', 'Write the piece itself in `body`.');
  if (format === 'blog_post') {
    const changedFrames = next.frames.length && JSON.stringify(next.frames) !== JSON.stringify(previous?.frames);
    const changedVideo = next.video && JSON.stringify(next.video) !== JSON.stringify(previous?.video);
    if (changedFrames || changedVideo) throw new StoreError('invalid', 'Articles use body and article fields. Leave out frames and video.');
    const figures = [...(next.article?.hero ? [next.article.hero] : []), ...(next.article?.inline ?? [])];
    if (new Set(figures.map((figure) => figure.id)).size !== figures.length) throw new StoreError('invalid', 'Give each article image its own id.');
    if (figures.some(({ media }) => media && !ctx.media.find(media)?.mime.startsWith('image/'))) throw new StoreError('invalid', 'Choose an image file for each article figure.');
  } else if (next.article) throw new StoreError('invalid', 'Article fields belong to an article draft.');
  if (format === 'text_post') {
    if (!next.caption.trim()) throw new StoreError('invalid', 'Write the whole post in `caption`, exactly as it would be posted.');
    if (next.frames.length || next.video) throw new StoreError('invalid', 'A text post is only words: leave frames and video out.');
    const { limit } = rulesOf(project.data.platform);
    const all = [next.caption, next.hashtags.map((h) => `#${h.replace(/^#/, '')}`).join(' ')].filter(Boolean).join('\n\n');
    if (isAgent(ctx) && all.length > limit) throw new StoreError('invalid', `${PLATFORM_LABEL[project.data.platform]} takes ${limit} characters; this is ${all.length}. Cut it.`);
  }
  for (const used of [...next.frames.flatMap((f) => f.refIds), ...(next.video?.shots.flatMap((s) => s.refIds) ?? [])]) sheetIn(ctx, project.workspaceId!, used);
  if (!next.video) return;
  let end = 0;
  for (const shot of next.video.shots) {
    if (shot.to <= shot.from) throw new StoreError('invalid', `The shot “${shot.part}” ends before it starts.`);
    if (shot.from < end - 0.05) throw new StoreError('invalid', `Shots run one after another; “${shot.part}” starts before the one before it ends.`);
    end = shot.to;
  }
  if (end > next.video.durationSec + 0.5) throw new StoreError('invalid', `The shots run to ${end}s but the video is ${next.video.durationSec}s.`);
}

const letter = (taken: string[]) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !taken.includes(l)) ?? 'Z';

function dropEnds(w: Writer, project: Doc<'project'>, gone: Set<string>) {
  for (const line of w.list('connector', project.workspaceId)) if (line.data.projectId === project.id && (gone.has(line.data.from) || gone.has(line.data.to))) w.remove(line.id);
  for (const said of w.list('comment', project.workspaceId)) if (said.data.projectId === project.id && !said.data.resolved && gone.has(said.data.anchor.targetId)) w.update('comment', said.id, { resolved: true });
}

const projectName = (p: Doc<'project'>) => `“${p.data.title}” (project ${p.id}, ${FORMAT_LABEL[p.data.format].toLowerCase()} for ${PLATFORM_LABEL[p.data.platform]})`;

const choice = {
  provider: z.enum(['claude', 'codex', 'antigravity']).optional(),
  model: z.string().max(80).optional(),
  effort: z.string().max(30).optional(),
};
type Choice = { provider?: 'claude' | 'codex' | 'antigravity'; model?: string; effort?: string };

/** Hands the agent working on this piece something to do, in the piece's own place. */
const ask = (ctx: OpContext, project: Doc<'project'>, label: string, text: string, { provider, model, effort }: Choice, boardSend?: Data<'message'>['boardSend']) =>
  ctx.agents.send({ workspaceId: project.workspaceId, place: `project:${project.id}`, attachments: [], text, label: label.slice(0, 300), provider, model, effort, boardSend });

/** A post that is only words gets its own way of being made: no pictures, no shots. */
const textBoardTask = (p: Doc<'project'>) => `Put together the board for ${projectName(p)}, a post that is only words. Read project_get, the idea it came from, strategy_get, the team notes, the account's voice (account_get or workspace_overview), the playbook "text-posts" (playbook_get), the sources the idea borrows from (capture_get) and the account's own posts (captures_list; sources marked as their own writing). Then add to the board with board_add, text only:
- one brief card: the point of the post, who it is for, and why they would stop for it, in a few short lines;
- format cards, in order, for how it reads: the lines before the fold, the body, the close; from the learned format if there is one;
- an inspiration card for each source it borrows from, saying what to borrow from how it is written;
- two to four stickies, one finding each, from posts you actually read (what makes the opening work, the rhythm, the proof), each with \`about\` set to the card it informs;
- a sticky for each thing only the person can tell you (what happened, the figure, who said what, what they think), phrased as a question to them.
Make no pictures. Finish with one sentence on what is on the board.`;

const articleBoardTask = (p: Doc<'project'>) => `Put together the article board for ${projectName(p)}. Read project_get, the idea, the account's voice, the team notes and the sources it draws from. With board_add, make a brief for the reader and the main point, then format cards for how the argument or story develops across sections. Add sources with links and connect supporting evidence to the sections that use it. Ask in stickies for facts only the owner can supply. If a figure would help, describe its role on the relevant section card. Make the board in text and finish with one sentence on what it contains.`;

const boardTask = (p: Doc<'project'>) => p.data.format === 'blog_post' ? articleBoardTask(p) : p.data.format === 'text_post' ? textBoardTask(p) : `Put together the board for ${projectName(p)}. Read project_get, the idea it came from, strategy_get, the team notes, library_list and the sources the idea borrows from (capture_get, capture_frames). Then add to the board with board_add, text only, make no pictures or video:
- one brief card: the idea, who it is for, the angle and what makes it worth stopping for, in a few short lines;
- format cards, in order, for how it unfolds (Hook, Promise, Delivery, Payoff; for a carousel one per slide role; for an image post the hook and the caption idea), each with what happens and its timing if it moves;
- an inspiration card for each source it borrows from;
- a sheet card for every person, product or place in the Library it needs, and a guide card if there are brand guidelines;
- two to four stickies, one finding each, from research you actually read, each with \`about\` set to the card it informs.
If something it needs is missing from the Library, say so in a sticky rather than inventing it. Finish with one sentence on what is on the board.`;

const textDraftTask = (p: Doc<'project'>, count: number, instruction: string) => {
  const rules = rulesOf(p.data.platform);
  return `Write ${count === 1 ? 'one more draft' : `${count} drafts that are genuinely different`} of ${projectName(p)}, a post that is only words${instruction ? `. What they want from it: ${instruction}` : ''}. Read project_get (the board, their stickies, notes and comments), the team notes, strategy_get, the account's voice and its own posts (sources marked as their own writing), the formats learned (read kind recipe) and the playbooks "humanizer", "text-posts" and "writing" (playbook_get). Save each with draft_save, the whole post in \`caption\` exactly as it would be posted, line breaks included, and nothing in frames, body or video. ${count === 1 ? '' : 'Each takes a different opening and a different shape (a story, a list of what changed, a turn from what most people think), not the same post reworded. '}The first ${rules.foldChars} characters or ${rules.foldLines} lines, whichever comes first, are all a feed shows before "${rules.more}": they must make a stranger open the rest. Stay under ${rules.limit} characters. Say in \`note\` what this draft tries and which learned format it follows, in a few words. Never write an experience, number, quote, name or opinion the person hasn't given you or the studio hasn't read: leave a [bracket saying what only they know] where the post needs one, and say in your last sentence what to ask them. Finish with one sentence on how the drafts differ.`;
};

const articleDraftTask = (p: Doc<'project'>, count: number, instruction: string) =>
  `Write ${count === 1 ? 'one more draft' : `${count} genuinely different drafts`} of ${projectName(p)}${instruction ? `. What they want from it: ${instruction}` : ''}. Read project_get, the board and the sources it cites, the account's voice, the team notes, and playbooks humanizer and writing. Save each through draft_save with article.headline and the full Markdown body, using ## for section headings. Preserve existing citations and link claims to the sources that actually support them. Use [? what only the owner knows] for details you need the owner to supply. If a specific image would help, say what it should show and where in article.imageBrief. Leave the actual figures for the owner to add. Say in note what each draft tries, then sum up how they differ.`;
const draftTask = (p: Doc<'project'>, count: number, instruction: string) => p.data.format === 'blog_post' ? articleDraftTask(p, count, instruction) : p.data.format === 'text_post' ? textDraftTask(p, count, instruction) : `Write ${count === 1 ? 'one more draft' : `${count} drafts that differ in a real way`} of ${projectName(p)}${instruction ? `. What they want from it: ${instruction}` : ''}. Read project_get (the board, their stickies and notes), the team notes, strategy_get, library_list and the playbooks that apply (playbook_get: humanizer, writing, and ${isVideoFormat(p.data.format) ? 'video and multi-shot' : 'carousels or images'}). Save each with draft_save: text only, make no pictures or video. Say in \`note\` what this draft tries, in a few words. ${isVideoFormat(p.data.format) ? 'Give video.continuity in full (who, what product, where, light, wardrobe, voice), so every shot can be made to match, and mark `chain` on shots that must continue from the one before. Where the format the piece learned from shows someone using an app on a phone, laptop or desktop, set that shot’s `screen` to the device: the studio lays their real screen recording on it (playbook screen-in-hand). When research calls for the person’s voice or camera, add shot.recording with kind, direction, why and target seconds. Say whether a camera take needs sound. Leave free narration in their own words. Use video_preset after saving a draft to pin optional production guidance. For a research-backed reaction, say which evidence supports the format, why this audience would care, what the owner adds and what they need to supply. Set excerpt on the relevant shot and read the reaction playbook. For a silent meme use the text-and-sound playbook and leave recording requests empty.' : 'For each frame say concretely what the picture shows and list the Library sheets it must be made from in refIds.'} Words a person would actually post: no filler, no hashtag piles. Headlines and on-screen words hold only what a viewer reads, never a note on how they look. Never write that something was done, tested, measured, bought or said unless the studio shows it was: if the piece depends on it, leave a [bracketed gap] and say in your last sentence what they need to confirm or actually do. Finish with one sentence on how the drafts differ.`;

export const studioOps: Op[] = [
  defineOp({
    name: 'project_get', title: 'Open a piece', readOnly: true,
    description: 'One piece in full: the idea it came from, everything on its board (who wrote each thing), the connectors, the drafts and the comments. A sticky or note connected to something is about that thing.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.id);
      const idea = project.data.conceptId ? ctx.store.find('concept', project.data.conceptId) : null;
      // A fresh reader gets what was asked for and what goes out, not the maker's cards and notes about it.
      const fresh = Boolean(ctx.threadId && ctx.store.find('thread', ctx.threadId)?.data.aside);
      const theirs = (d: Item) => !fresh || d.author === 'user' || d.edited;
      return {
        ...brief(project), workspaceId: project.workspaceId,
        idea: idea ? brief(idea) : null,
        board: inProject(ctx, 'boardItem', project).filter((i) => theirs(i.data)).map(({ id, data: d }) => ({ id, kind: d.kind, author: d.author, space: d.space, title: d.title, text: d.text, refId: d.refId, media: d.media, url: d.url, changedByThem: d.edited, unsent: !d.sent })),
        connectors: inProject(ctx, 'connector', project).filter((c) => !fresh || c.data.author === 'user').map(({ id, data: d }) => ({ id, from: d.from, to: d.to, author: d.author })),
        drafts: inProject(ctx, 'draft', project).map(brief).map((d) => (fresh ? { ...d, note: '' } : d)),
        versions: versionsOf(ctx, project).map((v) => ({ ...brief(v), ...(fresh ? { note: '' } : {}), final: v.id === project.data.finalVersionId })),
        comments: inProject(ctx, 'comment', project).map(brief).map((c) => (fresh ? { ...c, messages: (c as unknown as Data<'comment'>).messages.filter((m) => m.by === 'user') } : c)),
      };
    },
  }),
  defineOp({
    name: 'board_add', title: 'Add to a board',
    description: `Puts things on a piece's board. Kinds: brief, format (one card per part, in order), inspiration (refId = captureId), sheet and guide (refId = Library item), reference (a picture or link), palette, link, sticky (one finding, under ${STICKY_MAX} characters) and note. Keep cards short: a brief under ${AGENT_MAX.brief} characters, a format card under ${AGENT_MAX.format} (its timing goes in the title, not repeated in the text), an inspiration card under ${AGENT_MAX.inspiration} (only what to borrow; the post’s figures are already shown on it). Set \`about\` to connect it to what it concerns. Leave x and y out; the studio places it. When answering a sticky of theirs, add your own sticky with \`about\` set to it.`,
    input: z.object({ projectId: id, items: z.array(addable).min(1).max(30) }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const workspaceId = project.workspaceId!;
      for (const item of input.items) checkItem(ctx, workspaceId, item);
      // A link or reference carries the page's own title; the rest of a card is the agent's writing.
      humanized(ctx, workspaceId, input.items.map((i) => (['brief', 'format', 'sticky', 'note'].includes(i.kind) ? [i.title, i.text] : i.kind === 'inspiration' ? i.text : null)));
      const known = ends(ctx, project);
      const stray = input.items.find((i) => i.about && !known.has(i.about));
      if (stray) throw new StoreError('invalid', `There is nothing with id ${stray.about} in this piece.`);
      const here = inProject(ctx, 'boardItem', project);
      const drafts = inProject(ctx, 'draft', project);
      const spaces = input.items.map((item) => {
        const near = item.about ? here.find((i) => i.id === item.about)?.data.space ?? draftOf(drafts, item.about)?.id : undefined;
        const space = item.space ?? near ?? 'board';
        if (space !== 'board' && !drafts.some((d) => d.id === space)) throw new StoreError('invalid', `There is no draft ${space} in this piece.`);
        if (space !== 'board' && !LOOSE.includes(item.kind)) throw new StoreError('invalid', `A ${item.kind} card belongs on the board; only stickies, notes, references and links go on a draft.`);
        return space;
      });
      if (input.items.some((i) => i.kind === 'brief') && (here.some((i) => i.data.kind === 'brief') || input.items.filter((i) => i.kind === 'brief').length > 1)) throw new StoreError('conflict', 'This board already has its brief. Change it with board_change.');
      const taken: Array<Box & { id: string; space: string }> = here.map((i) => ({ id: i.id, space: i.data.space, x: i.data.x, y: i.data.y, w: i.data.w, h: i.data.h }));
      const author = isAgent(ctx) ? 'agent' : 'user';
      return ctx.store.write(ctx.actor, `Added to the board of “${project.data.title}”`, (w) => {
        const added = input.items.map(({ about, x, y, space: _asked, ...item }, n) => {
          const space = spaces[n]!;
          const there = taken.filter((t) => t.space === space);
          const target = there.find((t) => t.id === about);
          const size = sizeOf(item.kind, item.title, item.text);
          const on = drafts.find((d) => d.id === space);
          const box = x !== undefined && y !== undefined ? { x, y, ...size }
            : on && !target ? placeInDraft(on.data, about ?? on.id, there, size)
              : placeFor(item.kind, there, target, size);
          const doc = w.create('boardItem', { ...item, ...box, space, projectId: project.id, author, sent: author === 'agent' }, { workspaceId });
          taken.push({ id: doc.id, space, ...box });
          if (about) w.create('connector', { projectId: project.id, from: doc.id, to: about, author, sent: author === 'agent' }, { workspaceId });
          return brief(doc);
        });
        if (project.data.stage === 'todo') w.update('project', project.id, { stage: 'board' });
        return added;
      });
    },
  }),
  defineOp({
    name: 'board_change', title: 'Change something on a board',
    description: 'Changes the words on a board card, or moves it. Words the user wrote are theirs: answer them with a sticky of your own instead of rewriting them.',
    input: z.object({ id, rev: z.number().int().optional(), title: z.string().max(300).optional(), text: z.string().max(4000).optional(), x: z.number().min(-4000).max(12000).optional(), y: z.number().min(-4000).max(12000).optional(), w: z.number().min(40).max(1600).optional(), h: z.number().min(20).max(1600).optional(), space: z.string().max(80).optional() }),
    run: (ctx, { id: itemId, rev, ...patch }) => {
      const current = ctx.store.get('boardItem', itemId);
      if (patch.space !== undefined && patch.space !== current.data.space && patch.space !== 'board') {
        if (!LOOSE.includes(current.data.kind) || ctx.store.find('draft', patch.space)?.data.projectId !== current.data.projectId) throw new StoreError('invalid', 'Only stickies, notes, references and links can go on a draft of this piece.');
      }
      const reworded = (patch.title !== undefined && patch.title !== current.data.title) || (patch.text !== undefined && patch.text !== current.data.text);
      if (reworded && isAgent(ctx) && current.data.author === 'user') throw new StoreError('invalid', 'The user wrote that. Answer it with a sticky of your own (board_add with about).');
      if (reworded && isAgent(ctx) && theirs(current)) throw new StoreError('invalid', HELD);
      if (reworded && isAgent(ctx)) tooLong(current.data.kind, patch.text ?? '');
      if (reworded) humanized(ctx, current.workspaceId!, [patch.title, patch.text], [current.data.title, current.data.text]);
      // Longer words make a taller card; the studio keeps its size true so new things land clear of it.
      const size = reworded && patch.h === undefined ? { h: sizeOf(current.data.kind, patch.title ?? current.data.title, patch.text ?? current.data.text).h } : {};
      return ctx.store.write(ctx.actor, reworded ? 'Edited the board' : 'Moved something on the board', (w) =>
        brief(w.update('boardItem', itemId, { ...patch, ...size, ...(reworded && !isAgent(ctx) ? { sent: false, edited: current.data.author === 'agent' } : {}) }, { rev })));
    },
  }),
  defineOp({
    name: 'board_remove', title: 'Remove from a board', description: 'Takes a card or sticky off a board. Only the user removes their own.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const current = ctx.store.get('boardItem', input.id);
      if (isAgent(ctx) && current.data.author === 'user') throw new StoreError('invalid', 'Only the user removes what they put on the board.');
      if (isAgent(ctx) && theirs(current)) throw new StoreError('invalid', HELD);
      const project = ctx.store.get('project', current.data.projectId);
      return ctx.store.write(ctx.actor, 'Removed something from a board', (w) => {
        dropEnds(w, project, new Set([current.id]));
        w.remove(current.id);
        return { removed: current.id };
      });
    },
  }),
  defineOp({
    name: 'board_connect', title: 'Connect two things',
    description: 'Draws a connector from a sticky, note, sheet or reference to the card, frame or shot it concerns.',
    input: z.object({ projectId: id, from: id, to: id }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const known = ends(ctx, project);
      if (!known.has(input.from) || !known.has(input.to) || input.from === input.to) throw new StoreError('invalid', 'Connect two different things in this piece.');
      const already = inProject(ctx, 'connector', project).find((c) => (c.data.from === input.from && c.data.to === input.to) || (c.data.from === input.to && c.data.to === input.from));
      if (already) return brief(already);
      const author = isAgent(ctx) ? 'agent' : 'user';
      return ctx.store.write(ctx.actor, 'Connected two things', (w) => brief(w.create('connector', { ...input, author, sent: author === 'agent' }, { workspaceId: project.workspaceId })));
    },
  }),
  defineOp({
    name: 'board_disconnect', title: 'Remove a connector', description: 'Removes a connector. Only the user removes theirs.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const current = ctx.store.get('connector', input.id);
      if (isAgent(ctx) && current.data.author === 'user') throw new StoreError('invalid', 'Only the user removes a connector they drew.');
      return ctx.store.write(ctx.actor, 'Removed a connector', (w) => (w.remove(input.id), { removed: input.id }));
    },
  }),
  defineOp({
    name: 'draft_save', title: 'Write a draft',
    description: 'Creates a draft of a piece (omit id; it is labelled A, B, C) or changes one (pass id; only what you pass changes, and lists are replaced whole, so send every frame or shot, keeping the ids of those you keep). Image posts and carousels use `frames` plus `caption`; videos use `video` plus `caption`; articles use Markdown `body` and `article.headline`, with an optional `article.imageBrief`. Leave article hero and inline fields alone unless asked to change the figures. Be concrete and brief: a carousel frame’s picture under 300 characters (480 for a single image); a shot’s `sees` under 260, `camera` under 120 and `voice` under 220; what repeats across shots belongs in `video.continuity`, each entry under 300. For a shot calling for the person’s own voice or camera, add recording with kind, direction, why, seconds and needsSound. Leave it out to keep the request on an existing shot, or pass null to remove it. Text only: this makes no pictures or video.',
    input: z.object({ projectId: id.optional(), id: id.optional(), rev: z.number().int().optional(), draft: draftFields }),
    run: (ctx, input) => {
      const current = input.id ? ctx.store.get('draft', input.id) : null;
      const projectId = current?.data.projectId ?? input.projectId;
      if (!projectId) throw new StoreError('invalid', 'Say which piece: pass projectId.');
      const project = ctx.store.get('project', projectId);
      const given = input.draft;
      const legacy = project.data.format === 'blog_post' && current && hasLegacyArticleFrames(current.data) ? current : null;
      const inheritFrames = legacy && given.article?.inline === undefined ? true : undefined;
      const legacyVersion = legacy?.data.showing ? ctx.store.find('version', legacy.data.showing) : null;
      // A partial layout can still use the old frames. When inline images are explicitly replaced,
      // carry the legacy posting text into the body unless a new body was supplied.
      const migrated = legacy && given.article?.inline !== undefined ? articleOf(legacy.data, legacyVersion?.data) : undefined;
      const body = given.body ?? migrated?.body;
      const originalAlt = migrated?.inline ?? current?.data.article?.legacyAlt;
      const legacyAlt = originalAlt && given.article?.inline
        ? given.article.inline.flatMap((image) => image.media && originalAlt.some((original) => sameArticleImage(original, image))
          ? [{ id: image.id, media: image.media }] : [])
        : current?.data.article?.legacyAlt;
      const keep = (known: string[], prefix: string) => <T extends { id?: string }>(part: T) => ({ ...part, id: part.id && known.includes(part.id) ? part.id : short(prefix) });
      const others = inProject(ctx, 'draft', project);
      const merged = {
        ...current?.data,
        ...given,
        projectId,
        label: current?.data.label ?? letter(others.map((d) => d.data.label)),
        ...(given.article ? { article: { ...current?.data.article, ...given.article, inheritFrames, legacyAlt } } : {}),
        ...(body !== undefined ? { body } : {}),
        ...(given.frames ? { frames: given.frames.map(keep(current?.data.frames.map((f) => f.id) ?? [], 'fr')) } : {}),
        ...(given.video ? { video: { ...given.video, shots: given.video.shots.map(keep(current?.data.video?.shots.map((s) => s.id) ?? [], 'sh')).map((s) => {
          const before = current?.data.video?.shots.find((c) => c.id === s.id);
          return {
            ...s, recording: s.recording === undefined ? before?.recording ?? null : s.recording,
            screen: s.screen === undefined ? before?.screen ?? '' : s.screen ?? '',
            excerpt: s.excerpt === undefined ? before?.excerpt : s.excerpt,
          };
        }) } } : {}),
      };
      const parsed = draft.safeParse(merged);
      if (!parsed.success) throw new StoreError('invalid', parsed.error.issues.slice(0, 6).map((i) => `draft.${i.path.join('.')}: ${i.message}`).join('; '));
      const next = parsed.data;
      checkDraft(ctx, project, next, current?.data);
      for (const shot of next.video?.shots ?? []) {
        if (shot.excerpt && (shot.screen || next.video?.style === 'motion')) throw new StoreError('invalid', 'Use an ordinary video shot for a source excerpt.');
        if (shot.recording && (next.video?.style === 'motion' || (shot.screen && shot.recording.kind === 'camera'))) {
          throw new StoreError('invalid', 'Use an ordinary video shot for a recording request. A camera request needs its own shot.');
        }
      }
      // Words that are read from the draft when posting stay as approved.
      const approved = current && project.data.finalVersionId ? ctx.store.find('version', project.data.finalVersionId) : null;
      if (current && approved?.data.draftId === current.id) {
        if (project.data.format === 'blog_post' && (next.body !== current.data.body || JSON.stringify(next.article) !== JSON.stringify(current.data.article))) {
          throw new StoreError('conflict', 'This article is approved. Reopen the piece to change the approved draft.');
        }
        const words = !placesOf(current.data).length && (next.caption !== current.data.caption || next.hashtags.join() !== current.data.hashtags.join());
        const requests = (data: Data<'draft'>) => data.video?.shots.filter((s) => s.recording || s.excerpt).map((s) => [s.id, s.recording, s.excerpt]);
        if (words || next.body !== current.data.body || JSON.stringify(requests(next)) !== JSON.stringify(requests(current.data))) throw new StoreError('conflict', 'These words are approved. Reopen the piece to change them.');
      }
      if (isAgent(ctx) && (given.frames || given.video)) tooMuch(next, current?.data);
      humanized(ctx, project.workspaceId!, draftWords(next), current ? draftWords(current.data) : undefined);
      let relettered: string | null = null;
      const saved = ctx.store.write(ctx.actor, current ? `Changed draft ${next.label}` : `Wrote draft ${next.label} of “${project.data.title}”`, (w) => {
        const doc = current ? w.update('draft', current.id, next, { rev: input.rev }) : w.create('draft', next, { workspaceId: project.workspaceId });
        if (current) {
          const kept = new Set([...doc.data.frames.map((f) => f.id), ...(doc.data.video?.shots.map((s) => s.id) ?? [])]);
          dropEnds(w, project, new Set([...current.data.frames.map((f) => f.id), ...(current.data.video?.shots.map((s) => s.id) ?? [])].filter((p) => !kept.has(p))));
        }
        if (project.data.stage === 'todo' || project.data.stage === 'board') w.update('project', project.id, { stage: 'draft' });
        else w.update('project', project.id, {});
        // Pictures already on the canvas take the new words.
        if (!legacy || given.caption !== undefined || given.hashtags !== undefined || given.frames !== undefined) relettered = followDraft(w, project, doc);
        return brief(doc);
      });
      if (relettered) ctx.making.letterSoon(relettered);
      const tells = isAgent(ctx) ? flagged(ctx, project, ctx.store.get('draft', saved.id)) : [];
      return tells.length ? { ...saved, tells, next: 'These read as machine-made or unbacked. Rewrite them unless they are the person’s own words or you can point to where they come from.' } : saved;
    },
  }),
  defineOp({
    name: 'draft_remove', title: 'Remove a draft', guarded: true, description: 'Deletes a draft that is no longer wanted.',
    input: z.object({ id }),
    run: (ctx, input) => {
      const current = ctx.store.get('draft', input.id);
      const project = ctx.store.get('project', current.data.projectId);
      const left = inProject(ctx, 'draft', project).length - 1;
      const made = versionsOf(ctx, project).filter((v) => v.data.draftId === current.id);
      if (made.some((v) => v.id === project.data.finalVersionId)) throw new StoreError('conflict', 'The final version was made from this draft. Reopen the piece first.');
      return ctx.store.write(ctx.actor, `Removed draft ${current.data.label}`, (w) => {
        for (const v of made) {
          if (v.data.article) w.update('version', v.id, { draftId: null });
          else w.remove(v.id);
        }
        dropEnds(w, project, new Set([current.id, ...current.data.frames.map((f) => f.id), ...(current.data.video?.shots.map((s) => s.id) ?? [])]));
        // What stood on the draft: the person's own moves to the board, the agent's goes with it.
        const stood = w.list('boardItem', project.workspaceId).filter((i) => i.data.projectId === project.id && i.data.space === current.id);
        const onBoard = w.list('boardItem', project.workspaceId).filter((i) => i.data.projectId === project.id && i.data.space === 'board').map((i) => i.data);
        for (const item of stood) {
          if (item.data.author !== 'user') {
            dropEnds(w, project, new Set([item.id]));
            w.remove(item.id);
            continue;
          }
          const box = placeFor(item.data.kind, onBoard, undefined, { w: item.data.w, h: item.data.h });
          onBoard.push({ ...item.data, ...box });
          w.update('boardItem', item.id, { space: 'board', x: box.x, y: box.y });
        }
        w.remove(current.id);
        if (!left && (project.data.stage === 'draft' || project.data.stage === 'media')) w.update('project', project.id, { stage: 'board' });
        return { removed: current.id };
      });
    },
  }),
  defineOp({
    name: 'comment_ask', title: 'Comment', personOnly: true,
    description: 'A comment on something in a piece. The agent answers it straight away.',
    input: z.object({ projectId: id, commentId: id.optional(), anchor: comment.shape.anchor.optional(), about: z.string().max(200).default(''), text: z.string().min(1).max(2000), ...choice }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const current = input.commentId ? ctx.store.get('comment', input.commentId) : null;
      if (current && current.data.projectId !== project.id) throw new StoreError('invalid', 'That comment belongs to another piece.');
      let anchor = current?.data.anchor ?? input.anchor;
      if (!anchor) throw new StoreError('invalid', 'Say what the comment is on.');
      const seen = anchor.versionId ? ctx.store.find('version', anchor.versionId) : null;
      const draft = seen?.data.draftId ? ctx.store.find('draft', seen.data.draftId) : null;
      const displayed = anchor.review && seen && draft?.data.video && seen.data.projectId === project.id
        ? finalReview(draft.data, seen.data, (file) => ctx.media.find(file)) : null;
      if (!current && anchor.review) {
        const { cutId, lane, start, end, sourceId } = anchor.review;
        if (anchor.kind !== 'time' || !draft || !displayed || displayed.cutId !== cutId || displayed.duration <= 0
          || (sourceId && (!displayed.sources || displayed.sourceId !== sourceId))
          || (!displayed.lanes.some((offered) => offered === lane) && !(lane === 'mixed' && displayed.film))) {
          throw new StoreError('conflict', 'The cut or channel changed. Select the moment again in Final.');
        }
        const range = reviewRange(start, end, displayed.duration);
        anchor = { ...anchor, targetId: draft.id, t: range.start, x: null, y: null,
          review: { cutId, lane, ...range, sourceId: displayed.sources && (sourceId || (lane !== 'video' && lane !== 'mixed')) ? displayed.sourceId : undefined } };
      }
      const scoped = anchor.stage === 'board' || anchor.stage === 'drafts';
      const exact = scoped && (anchor.card || anchor.field || anchor.quote || anchor.artwork !== undefined);
      const original = exact ? commentTarget({
        board: inProject(ctx, 'boardItem', project), drafts: inProject(ctx, 'draft', project),
        versions: seen ? [seen] : ctx.store.list('version', project.workspaceId).filter((v) => v.data.projectId === project.id),
      }, anchor) : undefined;
      if (!current && exact && !original) throw new StoreError('conflict', 'Choose a current comment target or words that appear once in that field.');
      const commentId = current?.id ?? newId('comment');
      const words = input.text.trim();
      if (!words) throw new StoreError('invalid', 'Write a comment first.');
      const on = [anchor.kind, anchor.targetId, anchor.artwork === undefined ? '' : anchor.artwork ? 'artwork file ' + anchor.artwork : 'the artwork placeholder', anchor.card ? 'card ' + anchor.card : '', anchor.field ? 'field ' + anchor.field : '', anchor.quote ? `the words “${anchor.quote}”` : '', anchor.t === null ? '' : `at ${anchor.t}s`, anchor.x === null || anchor.y === null ? '' : `at ${Math.round(anchor.x * 100)}% across, ${Math.round(anchor.y * 100)}% down`].filter(Boolean).join(' ');
      const media = seen
        ? ` They said it looking at version ${seen.data.label} (${seen.id}). If only words the studio set over a picture need changing, draft_save does it and the studio sets them again; words drawn into a graphic mean drawing that place again. If a picture or clip has to change, open a new version (version_start with draftId ${seen.data.draftId}, from ${seen.id} and remake naming that place), make only that, and finish with version_finish.\n${MAKING_RULES}`
        : ' Make no pictures or video.';
      const review = anchor.review;
      const useFile = displayed?.film && (!displayed.sources || displayed.sourceId !== review?.sourceId);
      const task = review
        ? `A Final comment (${commentId}) in ${projectName(project)}, on ${LANE_NAMES[review.lane]} from ${review.start}s to ${review.end}s of version ${anchor.versionId}, exact cut ${review.cutId}: "${words}"\nRead project_get. ${displayed?.cutId === review.cutId
          ? `Use those times only on that cut. If a change is needed, start a separate version with version_start (draftId ${draft!.id}, from ${seen!.id}${useFile ? ', remake ["cut"]' : ''}) before changing anything. Keep the original and any approval intact. ${useFile ? `Use the displayed video file ${displayed.film} as the source; the current shot tracks are not a timing reference for it. Put the new video in the copy's cut slot.` : 'Change only the copy and join it.'} If the work will take a while, use comment_reply to tell the person what you are doing. Finish the version and wait with job_wait if a render is running. When the video is ready, use comment_reply with commentId ${commentId} and reviewVersionId set to the finished new version. If you cannot make the change, explain in comment_reply without reviewVersionId.\n${MAKING_RULES}`
          : `That cut is no longer displayed. Don't apply its times to another cut. Answer with comment_reply on ${commentId}; if a change is requested, ask for the moment on the current cut.`}`
        : exact && !original
        ? `A saved comment (${commentId}) in ${projectName(project)}: "${words}"\nIts original target is unavailable. Use comment_reply on ${commentId} to ask where the change belongs. Do not apply it to a replacement.`
        : `A comment (${commentId}) on ${on} in ${projectName(project)}: "${words}"\nRead project_get. ${exact ? 'Check that the original owner, field, words and artwork still match before acting. If the target was removed or replaced or the quoted words are ambiguous, ask for the location in comment_reply. ' : ''}Make the change it asks for (draft_save, board_change, board_add, video_caption, video_cue, video_excerpt or video_edit). Rejoin the video if you change its edit. Then answer with comment_reply on ${commentId} in a sentence or two saying what changed. If it asks for something the team notes or locked strategy rule out, don't do it: say which and offer what would work.${media}`;
      const { messageId: requestId } = ask(ctx, project, input.about ? `On ${input.about}: ${words}` : words, task, input);
      const message = { by: 'user' as const, at: now(), text: words, requestId };
      const card = ctx.store.find('boardItem', anchor.targetId);
      return ctx.store.write(ctx.actor, 'Commented', (w) => {
        if (!scoped && card?.data.projectId === project.id && !card.data.sent) w.update('boardItem', card.id, { sent: true });
        return brief(current
          ? w.update('comment', current.id, { messages: [...current.data.messages, message], resolved: false })
          : w.create('comment', { projectId: project.id, anchor, about: input.about, versionLabel: seen?.data.label, messages: [message], sent: true }, { id: commentId, workspaceId: project.workspaceId }));
      });
    },
  }),
  defineOp({
    name: 'comment_reply', title: 'Answer a comment', agentOnly: true,
    description: 'Answers a comment, saying shortly what changed. For a Final timeline comment, pass reviewVersionId once the new video made for this request is finished and ready to watch.',
    input: z.object({ commentId: id, text: z.string().min(1).max(1000), resolved: z.boolean().optional(), reviewVersionId: id.optional() }),
    run: (ctx, input) => {
      const current = ctx.store.get('comment', input.commentId);
      const active = ctx.threadId ? ctx.agents.current(ctx.threadId) : null;
      const requestId = active && current.data.messages.some((m) => m.by === 'user' && m.requestId === active) ? active : undefined;
      const anchor = current.data.anchor;
      if (anchor.review && !requestId) throw new StoreError('conflict', 'Answer this Final comment in its own request.');
      let revision: Data<'comment'>['messages'][number]['revision'];
      if (input.reviewVersionId) {
        const version = ctx.store.get('version', input.reviewVersionId);
        const original = anchor.versionId ? ctx.store.find('version', anchor.versionId) : null;
        if (!anchor.review || !requestId || !original || version.id === original.id || version.data.messageId !== requestId
          || version.data.projectId !== current.data.projectId || !version.data.draftId || version.data.draftId !== original.data.draftId) {
          throw new StoreError('conflict', 'Choose the new version made from this cut for this comment request.');
        }
        const draft = ctx.store.get('draft', version.data.draftId);
        const cutId = reviewRevisionReady(draft.data, version.data, (file) => ctx.media.find(file));
        if (!cutId || cutId === anchor.review.cutId) throw new StoreError('conflict', 'The revised video must be finished and ready to watch first.');
        revision = { versionId: version.id, cutId };
      }
      humanized(ctx, current.workspaceId!, input.text);
      return ctx.store.write(ctx.actor, 'Answered a comment', (w) => brief(w.update('comment', current.id, { messages: [...current.data.messages, { by: 'agent', at: now(), text: input.text, requestId, revision }], ...(input.resolved === undefined ? {} : { resolved: input.resolved }) })));
    },
  }),
  defineOp({
    name: 'comment_resolve', title: 'Resolve a comment', description: 'Marks a comment dealt with, or opens it again.',
    input: z.object({ commentId: id, resolved: z.boolean() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, input.resolved ? 'Resolved a comment' : 'Reopened a comment', (w) => brief(w.update('comment', input.commentId, { resolved: input.resolved }))),
  }),
  defineOp({
    name: 'board_build', title: 'Build the board', personOnly: true,
    description: 'Has an agent assemble the board of a piece from its idea, its sources and the Library. Text only.',
    input: z.object({ projectId: id, ...choice }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      ask(ctx, project, 'Put the board together', boardTask(project), input);
      return ctx.store.write(ctx.actor, `Started the board of “${project.data.title}”`, (w) => brief(w.update('project', project.id, { boardBuilt: true, ...(project.data.stage === 'todo' ? { stage: 'board' as const } : {}) })));
    },
  }),
  defineOp({
    name: 'drafts_make', title: 'Make drafts', personOnly: true,
    description: 'Has an agent write drafts from the board. Text only, so it costs nothing beyond the agent.',
    input: z.object({ projectId: id, count: z.number().int().min(1).max(3).optional().describe('Two by default; three for a post that is only words.'), instruction: z.string().max(400).default(''), ...choice }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const instruction = input.instruction.trim();
      const count = input.count ?? (project.data.format === 'text_post' ? 3 : 2);
      const label = instruction ? `New draft: ${instruction}` : count === 1 ? 'Write another draft' : `Make ${count} drafts`;
      ask(ctx, project, label, draftTask(project, count, instruction), input);
      return { asked: true };
    },
  }),
  defineOp({
    name: 'board_send', title: 'Send changes to the agent', personOnly: true,
    description: 'Hands the agent every sticky, note, reference and connector added or edited since the last send.',
    input: z.object({ projectId: id, ...choice }),
    run: (ctx, input) => {
      const project = ctx.store.get('project', input.projectId);
      const items = inProject(ctx, 'boardItem', project);
      // Something placed and left blank says nothing yet.
      const fresh = items.filter((i) => !i.data.sent && (i.data.author === 'user' || i.data.edited) && (i.data.title.trim() || i.data.text.trim() || i.data.url || i.data.media || i.data.refId));
      const lines = inProject(ctx, 'connector', project).filter((c) => c.data.author === 'user' && !c.data.sent);
      if (!fresh.length && !lines.length) throw new StoreError('invalid', 'Nothing has changed since you last sent.');
      const all = inProject(ctx, 'connector', project);
      const about = (itemId: string) => all.flatMap((c) => (c.data.from === itemId ? [c.data.to] : c.data.to === itemId ? [c.data.from] : []));
      const said = [
        ...fresh.map((i) => `- ${i.data.edited ? 'they reworded your ' : ''}${i.data.kind} ${i.id}${i.data.space === 'board' ? '' : ` on draft ${i.data.space}`}: ${JSON.stringify([i.data.title, i.data.text, i.data.url].filter(Boolean).join(' · ') || (i.data.media ? '(a picture)' : '(from the Library)'))}${about(i.id).length ? ` (about ${about(i.id).join(', ')})` : ''}`),
        ...lines.filter((c) => !fresh.some((i) => i.id === c.data.from || i.id === c.data.to)).map((c) => `- connected ${c.data.from} to ${c.data.to}`),
      ];
      // A connector from something new is part of that one change.
      const count = said.length;
      const cards = [...new Set([...fresh.map((i) => i.id), ...lines.flatMap((c) => [c.data.from, c.data.to])])];
      ask(ctx, project, count === 1 ? 'Sent 1 change on the board' : `Sent ${count} changes on the board`,
        `Their changes to ${projectName(project)} since they last sent:\n${said.join('\n')}\nRead project_get. A sticky or note connected to something is about that thing. Change what each one points at (draft_save, board_change on your own cards, board_add), answer each of their stickies with a short sticky of yours with \`about\` set to it, and finish with a short list of what you did. ${versionsOf(ctx, project).length ? `Where a change needs a new picture on a draft that already has versions, open one (version_start with from set to the version on that draft's canvas, \`showing\`), make only what changed, and finish with version_finish.\n${MAKING_RULES}` : 'If something needs new pictures or video, say so; make none now.'}`, input, { cards, count });
      ctx.store.write(ctx.actor, 'Sent board changes', (w) => {
        for (const i of fresh) w.update('boardItem', i.id, { sent: true });
        for (const c of lines) w.update('connector', c.id, { sent: true });
      });
      return { sent: count };
    },
  }),
];
