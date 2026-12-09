// Formats. A format is a pair: what makes it work (knowledge) and how we make it (its workflow, under the same key).
// Nothing is made without a format, and no format exists without its workflow. The studio ships 24 as data, each
// specific on purpose. A brand reads them in full, switches them off, and changes one by making a copy of its own.
import type { Data, Doc } from './domain.ts';
import { FORMAT_KINDS } from './domain.ts';
import type { WorkflowInForce } from './workflows.ts';

export type FormatKind = (typeof FORMAT_KINDS)[number];
export type FormatOrigin = Data<'contentFormat'>['origin'];
type Post = Data<'concept'>['format'];
type Platform = Data<'concept'>['platform'];

/** The mode that studies a kind of post: a video, a carousel, an image, or a post of words. */
export const modeForPost = (post: Post): string => {
  const kind = formatKindOf(post);
  return kind === 'short_video' || kind === 'long_video' ? 'mode-video' : kind === 'carousel' ? 'mode-carousel' : kind === 'image' ? 'mode-image' : 'mode-post';
};

export const FORMAT_KIND_LABEL: Record<FormatKind, string> = {
  short_video: 'Short video', long_video: 'Long video', image: 'Image', carousel: 'Carousel', text_post: 'Text post', article: 'Article',
};

/** The kinds of post each kind of format makes. */
export const POSTS_OF: Record<FormatKind, readonly Post[]> = {
  short_video: ['short_video', 'ugc_video', 'brand_video', 'motion_graphic'],
  long_video: ['long_video'],
  image: ['image_post', 'meme', 'story', 'ad'],
  carousel: ['carousel'],
  text_post: ['text_post', 'tandem', 'campaign'],
  article: ['blog_post', 'newsletter'],
};

/** Which kind of format a kind of post belongs to. */
export const formatKindOf = (post: Post): FormatKind => FORMAT_KINDS.find((k) => POSTS_OF[k].includes(post)) ?? 'text_post';

export type Shape = Array<{ when: string; what: string }>;
export type ShippedFormat = {
  key: string; name: string; kind: FormatKind;
  /** What makes it work, in one line. */
  works: string;
  /** Why this usually works: the studio's general advice, not measured for anyone. */
  why: string;
  shape: Shape;
  /** The kinds of post it makes, when narrower than its kind. */
  posts?: Post[];
  /** One of the first dozen, which between them cover every kind of post but long video. */
  starred?: boolean;
};

const s = (when: string, what: string) => ({ when, what });

/** The formats the studio ships. No real post is behind any of them, and none claims a number. */
export const SHIPPED_FORMATS: ShippedFormat[] = [
  // ---- Short video ----
  {
    key: 'talking-head', name: 'Talking head, one point', kind: 'short_video', starred: true, posts: ['short_video', 'ugc_video', 'brand_video'],
    works: 'One person, one claim said in the first three seconds, one proof, done.',
    why: 'A face and a plain claim tell a viewer at once what they will get. One point is easy to finish, and a finished video is shown to more people.',
    shape: [s('0 to 3 s', 'The claim, said to camera in one sentence.'), s('3 to 20 s', 'The one proof: a number, a thing shown, or what happened.'), s('Last 5 s', 'The claim again in other words, or what to do with it. No second point.')],
  },
  {
    key: 'camera-demo', name: 'Show how it works', kind: 'short_video', starred: true, posts: ['short_video', 'ugc_video', 'brand_video'],
    works: 'The result first, then the steps in the hand, in real time.',
    why: 'Seeing the result first gives a reason to watch the steps. Real hands in real time are believed where a polished cut is not.',
    shape: [s('0 to 3 s', 'The finished result, shown.'), s('Middle', 'The steps in order, hands in frame, nothing skipped that a viewer would need.'), s('End', 'The result again, with the one thing that makes it work.')],
  },
  {
    key: 'ugc', name: 'Customer style video', kind: 'short_video', starred: true, posts: ['ugc_video', 'short_video'],
    works: 'Looks like a person made it: a phone, a real room, an honest reaction.',
    why: 'People trust a person more than a brand. A phone in a real room reads as a recommendation, not an advert.',
    shape: [s('0 to 4 s', 'A short hook in ordinary words, to camera.'), s('Middle', 'What they tried and what happened, with the thing in their hand.'), s('End', 'Their honest verdict. No end card, no music.')],
  },
  {
    key: 'reaction', name: 'Reaction', kind: 'short_video', posts: ['short_video', 'ugc_video', 'brand_video'],
    works: 'A source moment gives the host something specific to answer.',
    why: 'The source brings its own attention, and the host adds what only they know. The viewer gets both in less time than either alone.',
    shape: [s('0 to 5 s', 'The source moment or the question, as short as gives context.'), s('Middle', 'The host answers it: what is right, what is wrong, what is missing.'), s('End', 'What the viewer should take from it.')],
  },
  {
    key: 'voice-commentary', name: 'Story told over clips', kind: 'short_video', posts: ['short_video', 'ugc_video', 'brand_video'],
    works: 'A real voice carries a story while the pictures prove it.',
    why: 'A voice holds attention through cuts, and every picture is evidence for the line being said.',
    shape: [s('0 to 3 s', 'The line that opens the story, over its strongest picture.'), s('Middle', 'The story in beats, each line with a clip or picture that shows it.'), s('End', 'How it turned out, and why it matters.')],
  },
  {
    key: 'motion-video', name: 'Animated explainer', kind: 'short_video', starred: true, posts: ['motion_graphic', 'short_video', 'brand_video'],
    works: 'One idea drawn step by step in text, charts and motion.',
    why: 'Motion shows how parts relate faster than words can. One idea built in steps is easy to follow with the sound off.',
    shape: [s('0 to 3 s', 'The question or claim, as large text.'), s('Middle', 'The idea built one step at a time: each step adds one thing on screen.'), s('End', 'The whole picture at once, then the one line to remember.')],
  },
  {
    key: 'screen-in-hand', name: 'The real app in someone’s hand', kind: 'short_video', posts: ['short_video', 'ugc_video', 'brand_video'],
    works: 'A person uses the product on a device and the screen shows the real thing.',
    why: 'A real screen in a real hand proves the product exists and does what is said. It is the closest thing to trying it.',
    shape: [s('0 to 3 s', 'The device in a hand, the screen already showing the thing that matters.'), s('Middle', 'One job done on the real app, tap by tap, large enough to read.'), s('End', 'The result on the screen, held for a moment.')],
  },
  {
    key: 'short-video', name: 'Scene by scene story', kind: 'short_video', starred: true, posts: ['short_video', 'ugc_video', 'brand_video'],
    works: 'A small story in four to six shots, each shot one beat.',
    why: 'A story gives a reason to stay to the end. One beat per shot keeps the pace up and every shot earning its place.',
    shape: [s('Shot 1', 'The hook: who it is and what they want or what is wrong.'), s('Shots 2 to 4', 'What they try, one beat each, with a turn.'), s('Last shot', 'The payoff: what changed.')],
  },
  // ---- Long video ----
  {
    key: 'deep-dive', name: 'Deep dive in chapters', kind: 'long_video',
    works: 'A promise up front, chapters that each pay something off, a recap.',
    why: 'A clear promise earns the first minute. Chapters that each deliver give a viewer a reason to stay for the next, and a recap makes it worth saving.',
    shape: [s('First 30 s', 'The promise: what the viewer will know or be able to do by the end, and why to trust it.'), s('Chapters', 'Three to six chapters. Each opens with its own question and ends on its payoff.'), s('Recap', 'Each payoff in one line, then where to go next.')],
  },
  {
    key: 'full-tutorial', name: 'Full tutorial', kind: 'long_video',
    works: 'One job done from start to finish, mistakes included.',
    why: 'A viewer can follow along and finish the job. Showing the mistakes is what makes it believable and what they came for.',
    shape: [s('First 30 s', 'The finished result and what is needed to follow along.'), s('The job', 'Every step in order, in real time where it matters, with the mistakes and how each was put right.'), s('End', 'The result checked, what to do if theirs looks different, and what to try next.')],
  },
  // ---- Image ----
  {
    key: 'bold-line', name: 'One bold line', kind: 'image', starred: true, posts: ['image_post', 'story', 'ad'],
    works: 'A single sentence that stands alone, set large.',
    why: 'It is read in the time a thumb takes to pass it. A line that stands alone is easy to agree with, save and send.',
    shape: [s('The image', 'One sentence, large, with nothing competing for the eye.'), s('The caption', 'Two or three lines that earn the sentence: where it came from, or what to do with it.')],
  },
  {
    key: 'photo-caption', name: 'Real photo, caption tells the story', kind: 'image', posts: ['image_post', 'story'],
    works: 'An unpolished photo stops the scroll and the caption gives it meaning.',
    why: 'A real photo looks like a post from a person, so it is not skipped as an advert. The caption is where the reader finds out why it matters.',
    shape: [s('The image', 'One real photo, as taken. No text on it.'), s('Caption, first line', 'What the photo does not say by itself.'), s('Caption, rest', 'The short story behind it, ending on what changed.')],
  },
  {
    key: 'meme-twist', name: 'Meme with our twist', kind: 'image', posts: ['meme', 'image_post'],
    works: 'A template people already know, with a punchline only this brand could write.',
    why: 'A known template is understood at once. The twist is what makes it ours and what gets it sent to a friend.',
    shape: [s('The image', 'The template as people know it, with our words in its usual places.'), s('The caption', 'One line at most. The image carries the joke.')],
  },
  // ---- Carousel ----
  {
    key: 'step-by-step', name: 'Step by step', kind: 'carousel', starred: true,
    works: 'One step per slide, the result on the last.',
    why: 'Each slide promises the next. A reader who starts wants to reach the result, and a set of steps is saved to come back to.',
    shape: [s('Slide 1', 'The result promised, in a few large words.'), s('Middle slides', 'One step each, numbered, with what to do and what it looks like.'), s('Last slide', 'The result, and the one thing people get wrong.')],
  },
  {
    key: 'myths-fixes', name: 'Myths and fixes', kind: 'carousel', starred: true,
    works: 'The belief on one slide, the fix on the next, strongest first.',
    why: 'A belief the reader holds makes them stop. The fix on the next slide rewards the swipe, and leading with the strongest keeps them going.',
    shape: [s('Slide 1', 'How many myths, and about what.'), s('Pairs', 'A myth as people say it, then the fix on the next slide, strongest pair first.'), s('Last slide', 'The one fix to start with.')],
  },
  {
    key: 'before-after', name: 'Before and after', kind: 'carousel',
    works: 'The problem, what changed, the result with a number.',
    why: 'A before and an after is a whole story in two pictures. The number is what makes it believed.',
    shape: [s('Slide 1', 'The before, as bad as it really was.'), s('Middle slides', 'What changed, one change per slide.'), s('Last slide', 'The after, with a number that was measured.')],
  },
  // ---- Text post ----
  {
    key: 'story-lesson', name: 'A story with a lesson', kind: 'text_post', starred: true,
    works: 'Opens in the middle of a moment, turns once, ends on what changed.',
    why: 'A moment already under way pulls a reader past the fold. One turn keeps it short, and ending on what changed gives them something to take away.',
    shape: [s('Before the fold', 'The middle of a moment: where, what was said or done.'), s('Body', 'What led there, then the one turn.'), s('Close', 'What changed because of it, in one or two lines.')],
  },
  {
    key: 'contrarian-take', name: 'The contrarian take', kind: 'text_post',
    works: 'Names what everyone believes, says why it is wrong, brings its own proof.',
    why: 'Disagreeing with a common belief earns the click to read more. It only holds if the proof is the writer’s own.',
    shape: [s('Before the fold', 'The belief, as people say it, and that it is wrong.'), s('Body', 'Why it is wrong, with proof the writer has first hand.'), s('Close', 'What to believe or do instead.')],
  },
  {
    key: 'practical-list', name: 'The practical list', kind: 'text_post', starred: true,
    works: 'A promise in the first line, three to seven short points, a one line close.',
    why: 'A list says how long it will take before it is opened. Short points are easy to scan and to save.',
    shape: [s('Line 1', 'The promise: what the list gives and to whom.'), s('Body', 'Three to seven points, one or two lines each, the best first.'), s('Close', 'One line: the point to start with.')],
  },
  {
    key: 'sharp-thought', name: 'One sharp thought', kind: 'text_post',
    works: 'A single observation with no set-up, short enough to quote.',
    why: 'With no set-up there is nothing to skip. A thought short enough to quote gets quoted.',
    shape: [s('The whole post', 'One observation in one to three lines. No introduction, no list, no ask.')],
  },
  // ---- Article ----
  {
    key: 'how-to-guide', name: 'How-to guide', kind: 'article', starred: true, posts: ['blog_post'],
    works: 'A problem the reader has, the steps in order, an example for each.',
    why: 'People search for a problem they have now. Steps in order with an example each let them solve it without leaving the page.',
    shape: [s('Opening', 'The problem, in the reader’s words, and what they will have by the end.'), s('Sections', 'One step per section, in order, each with a worked example.'), s('Close', 'What to check when it does not work, and the next thing to learn.')],
  },
  {
    key: 'the-argument', name: 'The argument', kind: 'article', starred: true, posts: ['blog_post'],
    works: 'One claim, three supports, the best objection answered.',
    why: 'One claim is easy to remember and to repeat. Answering the best objection is what moves a reader who disagreed.',
    shape: [s('Opening', 'The claim, stated plainly, and why it matters now.'), s('Three sections', 'One support each, with evidence that can be checked.'), s('Objection', 'The strongest case against, put fairly, and the answer.'), s('Close', 'The claim again, and what follows from it.')],
  },
  {
    key: 'case-study', name: 'Case study', kind: 'article', posts: ['blog_post'],
    works: 'Who, the problem, what was done, the numbers.',
    why: 'A real case answers "would it work for someone like me". The numbers are the proof, so they have to be real.',
    shape: [s('Who', 'Who it was, in enough detail that a reader sees themselves.'), s('The problem', 'What was wrong and what it cost.'), s('What was done', 'The changes, in the order they happened.'), s('The numbers', 'What was measured, before and after, and over how long.')],
  },
  {
    key: 'newsletter-issue', name: 'Newsletter issue', kind: 'article', posts: ['newsletter', 'blog_post'],
    works: 'One main piece and a few short items, in one voice.',
    why: 'One main piece gives the issue a reason to be opened. A few short items reward the reader who has a minute, and one voice makes it feel like a letter.',
    shape: [s('Subject line', 'What the main piece gives, in under 50 characters.'), s('Main piece', 'One piece of 300 to 600 words with a single point.'), s('Short items', 'Two to four items of a few lines each: a link, a number, a thing tried.'), s('Sign off', 'One line in the writer’s own voice.')],
  },
];

export const isShippedFormat = (key: string) => SHIPPED_FORMATS.some((f) => f.key === key);
export const shippedFormat = (key: string) => SHIPPED_FORMATS.find((f) => f.key === key);

/**
 * The general workflows a piece could be put on before formats. They stay in code so old runs, links and stored
 * versions still open, and are on no shelf: their steps live on as the "how" half of the shipped formats.
 */
export const GENERAL_WORKFLOWS: readonly string[] = ['carousel', 'text-post', 'article'];

/** A format as a brand has it: both halves, where it came from and whether it is on. */
export type FormatInForce = {
  key: string; name: string;
  kind: FormatKind | '';
  works: string; why: string; shape: Shape; counts: string[];
  origin: FormatOrigin;
  /** The studio ships it: read-only, changed by making a copy. */
  shipped: boolean;
  active: boolean;
  captureIds: string[]; contrastIds: string[];
  breakdownId: string | null;
  from: string | null;
  note: string;
  /** How it is made. */
  workflow: WorkflowInForce;
  /** The brand's record of the knowledge half, if it keeps one. */
  doc: Doc<'contentFormat'> | null;
  /** The kinds of post it makes. */
  posts: Post[];
  platforms: Platform[];
};

/** A making workflow that makes a whole piece, so it is the "how" half of a format. Parts of the making (mend a clip) are not. */
export const makesWholePiece = (w: Pick<WorkflowInForce, 'shelf' | 'inputs' | 'key'>): boolean =>
  w.shelf === 'making' && !w.inputs.some((i) => i.required) && !GENERAL_WORKFLOWS.includes(w.key);

const SHELF_WORD: Record<string, string> = { setup: 'Setup', research: 'Research', upkeep: 'Upkeep', modes: 'Modes' };

/**
 * Why a workflow, saved, is not a format, in words a person reads after "saved without a format because", and what
 * to do if they wanted one. Empty when it makes a whole piece, so saving it makes a format Generate ideas can use.
 */
export function whyNoFormat(w: Pick<WorkflowInForce, 'shelf' | 'inputs' | 'key'>): { because: string; todo: string } | null {
  if (makesWholePiece(w)) return null;
  if (w.shelf !== 'making') return {
    because: `it is on the ${SHELF_WORD[w.shelf] ?? w.shelf} shelf, and only a workflow on the Making shelf makes whole pieces`,
    todo: 'If it should make posts, press Edit steps first and move it to the Making shelf. Otherwise save it as it is: it runs from its shelf.',
  };
  const asked = w.inputs.filter((i) => i.required).map((i) => `“${i.label}”`);
  if (asked.length) return {
    because: `it asks for ${asked.join(' and ')} before it starts, and a format has to start from an idea alone`,
    todo: `If it should make posts from ideas, press Edit steps first and make ${asked.length === 1 ? 'that input' : 'those inputs'} optional. Otherwise save it as it is: a making step can run it as a part of the making.`,
  };
  return { because: 'the studio keeps this workflow for old pieces only', todo: 'Start a new one from Study a format.' };
}

/**
 * The formats a brand has: the ones the studio ships, then its own. Every one is a whole-piece making workflow joined
 * with its knowledge, so a format without a workflow cannot be listed. A brand's own workflow with no knowledge saved
 * yet reads as "Described by you", from its purpose.
 */
export function formatsFor(workflows: WorkflowInForce[], docs: Doc<'contentFormat'>[], workspaceId: string | null): FormatInForce[] {
  const mine = docs.filter((d) => d.workspaceId === workspaceId && workspaceId !== null);
  const out: FormatInForce[] = [];
  for (const w of workflows) {
    if (!makesWholePiece(w)) continue;
    const doc = mine.find((d) => d.data.key === w.key) ?? null;
    const shipped = shippedFormat(w.key);
    if (shipped) {
      out.push({
        key: w.key, name: shipped.name, kind: shipped.kind, works: shipped.works, why: shipped.why, shape: shipped.shape, counts: doc?.data.counts ?? [],
        origin: 'shipped', shipped: true, active: doc?.data.active ?? true, captureIds: [], contrastIds: [], breakdownId: null, from: null, note: '',
        workflow: w, doc, posts: [...(w.fits.formats ?? shipped.posts ?? POSTS_OF[shipped.kind])], platforms: [...(w.fits.platforms ?? [])],
      });
      continue;
    }
    if (w.builtIn) continue;
    const kind = doc?.data.kind || (w.fits.formats?.length ? formatKindOf(w.fits.formats[0]!) : '');
    out.push({
      key: w.key, name: doc?.data.name || w.title, kind, works: doc?.data.works || w.purpose, why: doc?.data.why ?? '', shape: doc?.data.shape ?? [], counts: doc?.data.counts ?? [],
      origin: doc?.data.origin ?? 'described', shipped: false, active: doc?.data.active ?? true, captureIds: doc?.data.captureIds ?? [], contrastIds: doc?.data.contrastIds ?? [],
      breakdownId: doc?.data.breakdownId ?? null, from: doc?.data.from ?? (w.from && w.from.key !== w.key ? w.from.key : null), note: doc?.data.note ?? '',
      // Bug 4: a workflow that never said what it fits fits what its kind makes, and nothing until the kind is known.
      workflow: w, doc, posts: [...(w.fits.formats?.length ? w.fits.formats : kind ? POSTS_OF[kind] : [])], platforms: [...(w.fits.platforms ?? [])],
    });
  }
  return out;
}

/** Whether a format makes this kind of post on this platform. */
export const formatMakes = (f: Pick<FormatInForce, 'posts' | 'platforms'>, piece: { format: Post; platform: Platform }): boolean =>
  f.posts.includes(piece.format) && (!f.platforms.length || f.platforms.includes(piece.platform));

/** Why a format cannot be used for this post, in words the person or an agent can act on. Empty when it can. */
export function formatProblem(f: FormatInForce | undefined, key: string, piece: { format: Post; platform: Platform }): string {
  if (!f) return `There is no format called ${key} here. See formats_list.`;
  if (!f.active) return `“${f.name}” is switched off for this brand. Pick another format, or switch it on in Brand, Formats.`;
  if (!f.kind) return `“${f.name}” has not said what kind of post it makes yet. Say so on its page first.`;
  if (!formatMakes(f, piece)) return `“${f.name}” makes ${FORMAT_KIND_LABEL[f.kind].toLowerCase()} pieces, and this one is a ${piece.format.replace(/_/g, ' ')}. Pick a format that makes it, or say it needs study.`;
  return '';
}

/** How a format's origin reads on screen. */
export function originLine(f: Pick<FormatInForce, 'origin' | 'captureIds' | 'shipped' | 'from'>): string {
  const posts = f.captureIds.length;
  const counted = `${posts} ${posts === 1 ? 'post' : 'posts'}`;
  if (f.shipped) return 'Shipped. Not studied from real posts.';
  if (f.origin === 'studied') return f.from && isShippedFormat(f.from) ? `Yours. Grounded in ${counted}.` : `Studied from ${counted}`;
  return f.origin === 'shipped' ? 'Yours, copied from a shipped format. Not studied from real posts.' : 'Described by you. No post behind it.';
}

/** The heading over the "why" half: only a studied format says why it performed. */
export const whyHeading = (f: Pick<FormatInForce, 'origin'>) => (f.origin === 'studied' ? 'Why we think it performed' : 'Why this usually works');

/** How strong a studied format's "why" is: three posts from two accounts and one ordinary post to compare. A mark, not a gate. */
export function restsOn(f: Pick<FormatInForce, 'captureIds' | 'contrastIds'>, accountOf: (captureId: string) => string | undefined): { posts: number; accounts: number; compared: number; strong: boolean } {
  const accounts = new Set(f.captureIds.map(accountOf).filter(Boolean)).size;
  return { posts: f.captureIds.length, accounts, compared: f.contrastIds.length, strong: f.captureIds.length >= 3 && accounts >= 2 && f.contrastIds.length >= 1 };
}

/** The formats as an agent is told them, to match an idea: on, grouped by kind, with what counts as each. */
export function formatsForMatching(formats: FormatInForce[], posts?: readonly Post[]): string {
  const on = formats.filter((f) => f.active && f.kind && (!posts?.length || f.posts.some((p) => posts.includes(p))));
  return FORMAT_KINDS.flatMap((kind) => {
    const list = on.filter((f) => f.kind === kind);
    return list.length ? [`${FORMAT_KIND_LABEL[kind]}:`, ...list.map((f) => `- ${f.key}: ${f.name} (${f.shipped ? 'shipped' : f.origin === 'studied' ? 'studied' : 'described'}; makes ${f.posts.join(', ')}). ${f.works}${f.counts.length ? ` Counts as it: ${f.counts.join(' ')}` : ''}`)] : [];
  }).join('\n');
}

/**
 * Whether a run is still how this piece is being made. A run started before formats arrived, on a general workflow or
 * on the brand's version of one, stays the piece's run while the piece's format is the one the pass gave it: nothing in
 * progress changes. A format the person picked since is a new making.
 */
export const sameMaking = (runKey: string, project: { workflowKey?: string | null; formatBy?: string }): boolean => {
  const key = project.workflowKey;
  if (runKey === key) return true;
  return project.formatBy === 'pass' && (GENERAL_WORKFLOWS.includes(runKey) || Boolean(key && key.startsWith(`${runKey}-mine`)));
};
