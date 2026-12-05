// Kinds of posts a person can ask for, the ones that make sense by default, and how a text post
// is shown on each platform: where it folds and how long it may run.
import type { Data, Doc } from './domain.ts';

type Format = Data<'concept'>['format'];
type Platform = Data<'concept'>['platform'];

/**
 * The five types of content a brand can ask ideas for, in the order they are offered. Finer formats
 * (UGC, motion graphic, a meme, a viral style) live inside them and come from research.
 */
export const POST_TYPES: readonly Format[] = ['text_post', 'image_post', 'carousel', 'short_video', 'long_video'];

export const TYPE_LABEL: Partial<Record<Format, string>> = {
  text_post: 'Text', image_post: 'Image', carousel: 'Carousel', short_video: 'Short form video', long_video: 'Long form video',
};

/** The formats each type takes in. Every format belongs to exactly one, so older ideas and choices still find their place. */
export const FORMATS_IN: Record<string, readonly Format[]> = {
  text_post: ['text_post', 'blog_post', 'newsletter', 'tandem', 'campaign'],
  image_post: ['image_post', 'meme', 'story', 'ad'],
  carousel: ['carousel'],
  short_video: ['short_video', 'ugc_video', 'motion_graphic', 'brand_video'],
  long_video: ['long_video'],
};

/** Which of the five a format belongs to. */
export const typeOf = (format: Format): Format => POST_TYPES.find((t) => FORMATS_IN[t]!.includes(format)) ?? 'text_post';

const BY_PLATFORM: Record<Platform, Format[]> = {
  linkedin: ['text_post', 'carousel', 'image_post'],
  x: ['text_post', 'image_post'],
  instagram: ['carousel', 'short_video', 'image_post'],
  tiktok: ['short_video'],
  youtube: ['short_video', 'long_video'],
  facebook: ['image_post', 'short_video', 'text_post'],
  blog: ['text_post'],
  newsletter: ['text_post'],
};

/** The five, in order, from any list of formats old or new. */
const ordered = (list: Iterable<Format>) => {
  const set = new Set([...list].map(typeOf));
  return POST_TYPES.filter((f) => set.has(f));
};

/** What fits when the person hasn't said: what the locked strategy posts, else what the accounts' platforms carry. */
export function defaultTypes(platforms: Platform[], planned: Format[] = []): Format[] {
  const fromPlan = ordered(planned);
  if (fromPlan.length) return fromPlan;
  const fromPlatforms = ordered(platforms.flatMap((p) => BY_PLATFORM[p] ?? []));
  return fromPlatforms.length ? fromPlatforms : ['text_post', 'image_post', 'carousel', 'short_video'];
}

/** The kinds of posts this workspace asks for: the person's choice, or the default. */
export function typesFor(workspace: Doc<'workspace'>, accounts: Doc<'account'>[], strategies: Doc<'strategy'>[]): { types: Format[]; chosen: boolean } {
  const chosen = ordered(workspace.data.postTypes ?? []);
  if (chosen.length) return { types: chosen, chosen: true };
  const ws = workspace.id;
  const locked = strategies.filter((s) => s.workspaceId === ws && s.data.locked).sort((a, b) => b.data.version - a.data.version)[0];
  const platforms = accounts.filter((a) => a.workspaceId === ws).flatMap((a) => a.data.platforms.map((p) => p.platform));
  return { types: defaultTypes(platforms, locked?.data.cadence.flatMap((c) => c.formats) ?? []), chosen: false };
}

/** One type asked for: how many ideas, and what the person wants from it, if they said. */
export type Ask = { type: Format; note: string; count: number };

/** Most ideas of one type a run is asked for. */
export const MOST_OF_A_TYPE = 5;

/** The brand's types with what it said about each; one idea each unless it said more. */
export function asksFor(workspace: Doc<'workspace'>, types: readonly Format[]): Ask[] {
  return types.map((type) => ({ type, note: workspace.data.typeAsks?.[type]?.note ?? '', count: workspace.data.typeAsks?.[type]?.count ?? 1 }));
}

/** Why research can't find real examples of a type on this computer yet, or '' when it can. */
export function cannotRead(type: Format, tools: { video: boolean; browser: boolean }): string {
  const video = type === 'short_video' || type === 'long_video';
  if (video && !tools.video) return 'This computer can’t download videos yet, so these may not come back.';
  if (!video && !tools.browser) return 'This computer has no browser to read posts with yet, so these may not come back.';
  return '';
}

/** The kinds in words, for an agent: "text posts, carousels". */
export const typesInWords = (types: readonly Format[]) => types.map((t) => (TYPE_LABEL[typeOf(t)] ?? t).toLowerCase() + (typeOf(t) === 'text_post' ? ' posts' : '')).join(', ');

/** The platforms a text-only post can go out on. */
export const TEXT_PLATFORMS: readonly Platform[] = ['linkedin', 'x', 'facebook', 'instagram'];

/**
 * How each platform shows a text post: the most it takes, and where the feed cuts it with "…more"
 * (whichever comes first of a number of characters and a number of lines). The fold is approximate:
 * it moves a little with the screen it is read on.
 */
export const TEXT_RULES: Partial<Record<Platform, { limit: number; foldChars: number; foldLines: number; more: string }>> = {
  linkedin: { limit: 3000, foldChars: 210, foldLines: 3, more: '…more' },
  x: { limit: 280, foldChars: 280, foldLines: 12, more: 'Show more' },
  facebook: { limit: 63206, foldChars: 480, foldLines: 5, more: 'See more' },
  instagram: { limit: 2200, foldChars: 125, foldLines: 2, more: 'more' },
};

export const rulesOf = (platform: Platform) => TEXT_RULES[platform] ?? TEXT_RULES.linkedin!;

/** Where the feed cuts the post, as a character index, or null when all of it shows. */
export function foldAt(text: string, platform: Platform): number | null {
  const rules = rulesOf(platform);
  let at = Math.min(text.length, rules.foldChars);
  let lines = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '\n') continue;
    lines++;
    if (lines >= rules.foldLines) {
      at = Math.min(at, i);
      break;
    }
  }
  if (at >= text.trimEnd().length) return null;
  // The feed doesn't cut a word in half.
  const space = text.lastIndexOf(' ', at);
  return text[at] === '\n' || text[at] === ' ' || space < at - 24 ? at : space;
}

const EMOJI = /\p{Extended_Pictographic}/gu;

/** What can be counted about a post's words, by the studio, so nobody has to guess it. */
export function textShape(text: string, platform: Platform) {
  const t = text.replace(/\r\n/g, '\n').trim();
  const fold = foldAt(t, platform);
  const paragraphs = t.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const lines = t.split('\n').filter((l) => l.trim());
  return {
    chars: t.length,
    words: t ? t.split(/\s+/).length : 0,
    lines: lines.length,
    paragraphs: paragraphs.length,
    /** Lines standing alone, a common LinkedIn rhythm. */
    oneLiners: paragraphs.filter((p) => !p.includes('\n') && p.split(/\s+/).length <= 14).length,
    beforeFold: fold === null ? t : t.slice(0, fold).trim(),
    folds: fold !== null,
    hashtags: (t.match(/(^|\s)#[\p{L}\d_]+/gu) ?? []).length,
    links: (t.match(/https?:\/\/\S+|lnkd\.in\/\S+/g) ?? []).length,
    emoji: (t.match(EMOJI) ?? []).length,
    endsWithQuestion: /\?\s*(#[\p{L}\d_]+\s*)*$/u.test(t),
  };
}

export type TextShape = ReturnType<typeof textShape>;

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length;
const middle = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : 0);
/** A line that starts like an item in a list: a number, a bullet, an arrow or an emoji. */
const LIST_MARK = /^(\d+[.)]|\d️?⃣|[-•*–→>▪►✓✔✅❌]|\p{Extended_Pictographic})/u;

/**
 * The shape of a piece of writing in numbers, so a format can be written down exactly and a draft
 * checked against it: blocks and their lines in order, words per line, sentences, list lines, devices.
 */
export function textMeasures(text: string, platform: Platform) {
  const t = text.replace(/\r\n/g, '\n').trim();
  const blocks = t.split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const lines = blocks.flat();
  const perLine = lines.map(wordCount);
  const sentences = t.split(/(?<=[.!?…])\s+|\n+/).filter((s) => /[\p{L}\d]/u.test(s)).map(wordCount);
  const marks = lines.map((l) => l.match(LIST_MARK)?.[0]).filter((m): m is string => Boolean(m));
  const words = t.match(/[\p{L}']+/gu) ?? [];
  const count = (re: RegExp) => (t.match(re) ?? []).length;
  return {
    ...textShape(t, platform),
    /** Lines in each block between blank lines, in order: "1-1-3-1". */
    blockLines: blocks.map((b) => b.length).join('-'),
    wordsPerLine: { median: middle(perLine), min: perLine.length ? Math.min(...perLine) : 0, max: Math.max(0, ...perLine), inOrder: perLine.join(' ') },
    firstLine: { chars: lines[0]?.length ?? 0, words: perLine[0] ?? 0 },
    lastLine: { chars: lines.at(-1)?.length ?? 0, words: perLine.at(-1) ?? 0 },
    sentences: { count: sentences.length, medianWords: middle(sentences), maxWords: Math.max(0, ...sentences) },
    listLines: marks.length,
    listMarks: [...new Set(marks)].join(' '),
    questions: count(/\?/g),
    exclamations: count(/!/g),
    capsWords: words.filter((w) => w.length >= 2 && w === w.toUpperCase() && /\p{Lu}/u.test(w)).length,
    dashes: count(/[—–]|\s-\s|--/g),
    person: { i: words.filter((w) => /^(i|i'm|i've|i'd|i'll|me|my)$/i.test(w)).length, we: words.filter((w) => /^(we|we're|we've|us|our)$/i.test(w)).length, you: words.filter((w) => /^(you|you're|you've|your)$/i.test(w)).length },
  };
}

/** What an agent is told about the kinds asked for. */
export const typesAsk = (types: readonly Format[]) =>
  types.length ? `Pitch only these types: ${ordered(types).map((t) => `${typesInWords([t])} (format ${FORMATS_IN[t]!.filter((f) => f !== 'tandem' && f !== 'campaign').join(' or ')})`).join(', ')}; any other type is refused.` : '';

/** How research for posts that are words goes, for every request that asks for them. */
export const TEXT_STUDY = `For text posts (words only, as a person posts on LinkedIn or X): find text posts that did far better than usual for people like the ones who post here (for an executive, other executives and founders in the same field). Find their public addresses with your own web search (linkedin.com/posts/…) and read each with capture_url: the studio reads the words with their line breaks, the reactions, the comments and the writer's followers. LinkedIn shows nobody but the writer how many saw a post, so reactions are the measure. A company or showcase page can be listed with account_scan; a person's profile can't without signing in, so read four or more posts by the same person and the studio works out what is usual for them from those. Break each one down with capture_analyze, filling \`text\`: what the lines before the fold do, how it is built, its rhythm, what makes it believable, how it ends, how the writer sounds. Where three or more share a shape, from two or more writers, save it as a format with recipe_save (format text_post; skeleton places such as "Lines 1–2, before the fold", "Body", "Close"; rules.captions for line breaks and length), with an ordinary post by one of them to compare. Read the account's own posts to learn how they sound (sources marked as their own writing; mark a post the studio read with capture_own). Never invent an experience, number, quote or opinion for a real person: an idea that needs one asks for it in questions, and the sketch leaves a [bracket].`;

export const wantsText = (types: readonly Format[]) => types.some((t) => typeOf(t) === 'text_post');
