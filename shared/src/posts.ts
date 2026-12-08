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

const lockedOf = (strategies: Doc<'strategy'>[], ws: string) =>
  strategies.filter((s) => s.workspaceId === ws && s.data.locked).sort((a, b) => b.data.version - a.data.version)[0];

/**
 * The types asked for that the locked strategy plans no posts of. Research keeps to the strategy, so it may pitch none
 * of them. Empty when there is no locked strategy or it names no formats.
 */
export function unplanned(types: readonly Format[], strategies: Doc<'strategy'>[], ws: string): Format[] {
  const planned = ordered(lockedOf(strategies, ws)?.data.cadence.flatMap((c) => c.formats) ?? []);
  return planned.length ? types.filter((t) => !planned.includes(typeOf(t))) : [];
}

/** The kinds of posts this workspace asks for: the person's choice, or the default. */
export function typesFor(workspace: Doc<'workspace'>, accounts: Doc<'account'>[], strategies: Doc<'strategy'>[]): { types: Format[]; chosen: boolean } {
  const chosen = ordered(workspace.data.postTypes ?? []);
  if (chosen.length) return { types: chosen, chosen: true };
  const ws = workspace.id;
  const locked = lockedOf(strategies, ws);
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

const LIMIT_LINE = /^- (LinkedIn|X|Facebook|Instagram): at most (\d+) characters\. Cut after (\d+) characters or (\d+) lines, shown as “(.+?)”/gim;

/**
 * The limits as the playbook "Text limits by platform" states them. A line that is missing or no longer reads as a
 * limit falls back to the studio's own number, so a careless edit never leaves a platform without one.
 */
export function textRulesFrom(body: string | undefined): typeof TEXT_RULES {
  const rules = { ...TEXT_RULES };
  for (const m of (body ?? '').matchAll(LIMIT_LINE)) {
    const platform = m[1]!.toLowerCase() as Platform;
    const [limit, foldChars, foldLines] = [Number(m[2]), Number(m[3]), Number(m[4])];
    if (limit > 0 && foldChars > 0 && foldLines > 0) rules[platform] = { limit, foldChars, foldLines, more: m[5]! };
  }
  return rules;
}

/** The limits for a platform: from the playbook in force when its words are passed, else the studio's own. */
export const rulesOf = (platform: Platform, limits?: string) => {
  const rules = limits === undefined ? TEXT_RULES : textRulesFrom(limits);
  return rules[platform] ?? rules.linkedin!;
};

/** Where the feed cuts the post, as a character index, or null when all of it shows. */
export function foldAt(text: string, platform: Platform, limits?: string): number | null {
  const rules = rulesOf(platform, limits);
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

/** What an agent is told about the kinds asked for. */
export const typesAsk = (types: readonly Format[]) =>
  types.length ? `Pitch only these types: ${ordered(types).map((t) => `${typesInWords([t])} (format ${FORMATS_IN[t]!.filter((f) => f !== 'tandem' && f !== 'campaign').join(' or ')})`).join(', ')}; any other type is refused.` : '';

/** How research for posts that are words goes, for every request that asks for them. */
export const TEXT_STUDY = `For text posts (words only, as a person posts on LinkedIn or X): find text posts that did far better than usual for people like the ones who post here (for an executive, other executives and founders in the same field). Find their public addresses with your own web search (linkedin.com/posts/…) and read each with capture_url: the studio reads the words with their line breaks, the reactions, the comments and the writer's followers. LinkedIn shows nobody but the writer how many saw a post, so reactions are the measure. A company or showcase page can be listed with account_scan; a person's profile can't without signing in, so read four or more posts by the same person and the studio works out what is usual for them from those. Break each one down with capture_analyze, filling \`text\`: what the lines before the fold do, how it is built, its rhythm, what makes it believable, how it ends, how the writer sounds. Where three or more share a shape that none of the brand's formats covers (formats_list), note it as a format to study with study_save: a name, one line on the shape, and the posts. That is a note of what was seen, not a format: a format is only ever saved by a study, together with its workflow. Read studies_list first and reuse a name that is there before adding one. Read the account's own posts to learn how they sound (sources marked as their own writing; mark a post the studio read with capture_own). Never invent an experience, number, quote or opinion for a real person: an idea that needs one asks for it in questions, and the sketch leaves a [bracket].`;

export const wantsText = (types: readonly Format[]) => types.some((t) => typeOf(t) === 'text_post');
