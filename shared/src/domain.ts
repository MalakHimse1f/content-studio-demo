// The product model. Every stored record is a "doc" of one of these kinds.
// Zod schemas are the contract for the web app, the HTTP API and the agent tools alike.
import { z } from 'zod';

export const id = z.string().min(1).max(80);
const text = (max = 4000) => z.string().max(max);
const iso = z.string().max(40);
const workflowKeyField = z.string().regex(/^[a-z0-9-]{2,60}$/);

export const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'linkedin', 'x', 'facebook', 'blog', 'newsletter'] as const;
export const platform = z.enum(PLATFORMS);
export const FORMATS = [
  'image_post', 'carousel', 'meme', 'short_video', 'ugc_video', 'brand_video', 'motion_graphic',
  'long_video', 'text_post', 'blog_post', 'newsletter', 'story', 'ad', 'tandem', 'campaign',
] as const;
export const format = z.enum(FORMATS);

/**
 * Where a piece of brand knowledge came from: who saved it, how, and from which workflow run, step and page.
 * Optional everywhere. A record saved before this existed shows a source worked out from what it already holds
 * (see originOf in knowledge.ts).
 */
export const origin = z.object({
  by: z.enum(['you', 'agent', 'studio']),
  how: z.enum(['typed', 'link', 'file', 'website', 'workflow', 'declined-idea', 'feedback']),
  runId: id.optional(),
  stepId: z.string().max(40).optional(),
  /** The workflow and step by name, as they were called when it was saved. */
  workflow: text(160).optional(),
  step: text(120).optional(),
  url: text(1000).optional(),
  model: text(120).optional(),
  at: iso.optional(),
});
export type Origin = z.infer<typeof origin>;

/** The brand's look: colors, type and what it should feel like. Agents read it before making a picture or graphic. */
export const look = z.object({
  palette: z.array(z.object({ name: text(60).default(''), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/) })).max(12).default([]),
  type: text(400).default(''),
  notes: text(1500).default(''),
});

export const workspace = z.object({
  name: text(120),
  kind: z.enum(['brand', 'client']).default('brand'),
  website: text(300).default(''),
  about: text(4000).default(''),
  timezone: text(60).default(''),
  setupStep: z.enum(['new', 'researching', 'review', 'ready']).default('new'),
  status: z.enum(['active', 'archived']).default('active'),
  budget: z.object({ monthlyLimit: z.number().min(0).default(0), unit: text(20).default('credits') }).default({ monthlyLimit: 0, unit: 'credits' }),
  scheduling: z.enum(['agent', 'ask']).default('agent'),
  /**
   * Who checks finished work for this brand, on steps set to "The agent you chose for checks": '' not chosen yet,
   * 'same' the agent that made it, or the id of a connected agent. Nothing goes to a second agent unless one is named here.
   */
  checkBy: text(40).default(''),
  /** The kinds of posts the person wants ideas for. Empty: what fits the accounts and strategy. */
  postTypes: z.array(format).max(12).default([]),
  /** For each chosen type: how many ideas a run brings, and what the person wants from it. */
  typeAsks: z.record(z.string(), z.object({ note: text(300).default(''), count: z.number().int().min(1).max(5).default(1) })).default({}),
  /** Competitors and creators the person removed: research never adds or cites them again. */
  droppedPeers: z.array(z.object({ name: text(120), handle: text(120).default(''), platform: platform.nullable().default(null) })).max(200).default([]),
  address: text(300).default(''),
  phone: text(60).default(''),
  look: look.prefault({}),
  /** Where each field of the basics and the look came from, by field name. */
  origins: z.record(z.string(), origin).default({}),
  /**
   * What the studio changed here when formats arrived, so it can be read and undone: each thing, what it was and what
   * it is now. Written once, by the studio.
   */
  formatsPass: z.object({
    at: iso, undoneAt: iso.default(''),
    changes: z.array(z.object({ kind: text(40), id, what: text(300), was: z.record(z.string(), z.unknown()), now: z.record(z.string(), z.unknown()), made: z.boolean().default(false) })).max(5000).default([]),
  }).nullable().default(null),
});

export const account = z.object({
  type: z.enum(['brand', 'person']),
  name: text(120),
  role: text(120).default(''),
  platforms: z.array(z.object({
    platform,
    handle: text(120).default(''),
    url: text(300).default(''),
    audience: z.number().min(0).nullable().default(null),
    unit: text(40).default('followers'),
    source: text(300).default(''),
  })).default([]),
  voice: text(4000).default(''),
  voiceRef: id.nullable().default(null),
  origin: origin.optional(),
});

export const strategy = z.object({
  version: z.number().int().min(1),
  locked: z.boolean().default(false),
  lockedAt: iso.nullable().default(null),
  goal: text(1000),
  pillars: z.array(z.object({ name: text(120), share: z.number().min(0).max(100), note: text(600).default(''), why: text(900).default('') })),
  cadence: z.array(z.object({ accountId: id, platform, perWeek: z.number().min(0).max(70), formats: z.array(format).default([]), reason: text(600).default('') })).default([]),
  roles: z.array(z.object({ accountId: id, text: text(600) })).default([]),
  /** What this version changed, and who asked for it. */
  changeNote: text(600).default(''),
  askedBy: z.enum(['', 'you', 'research']).default(''),
  /** Drafted by an agent that had been reading the web, until the person locks it. */
  fromWeb: z.boolean().default(false),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
  origin: origin.optional(),
});

export const proposal = z.object({
  summary: text(600),
  changes: z.array(z.object({ kind: z.enum(['add', 'remove', 'rewrite']), what: text(600), reason: text(900), effect: text(600).default(''), captureIds: z.array(id).default([]) })),
  next: strategy,
  status: z.enum(['open', 'applied', 'discarded']).default('open'),
  /** The locked version it was written against. */
  base: z.number().int().min(1),
  origin: z.enum(['asked', 'research']).default('asked'),
  appliedVersion: z.number().int().nullable().default(null),
  fromWeb: z.boolean().default(false),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
});

/** How a note about the voice is meant. Empty for any other note. */
export const VOICE_KINDS = ['', 'rule', 'prefer', 'avoid', 'good_example', 'bad_example'] as const;

export const peer = z.object({
  kind: z.enum(['competitor', 'creator']),
  name: text(120),
  platform: platform.nullable().default(null),
  handle: text(120).default(''),
  url: text(300).default(''),
  audience: z.number().min(0).nullable().default(null),
  audienceFrom: text(200).default(''),
  /** Posts a week, only when it was counted, with what it was counted from. */
  perWeek: z.number().min(0).max(200).nullable().default(null),
  basis: text(200).default(''),
  summary: text(1500).default(''),
  worksForThem: z.array(text(300)).default([]),
  /** For creators: how their work looks and sounds, and why it fits this audience. */
  style: text(600).default(''),
  /** Why it was picked: for a creator, why their audience overlaps; for a competitor, how it competes. */
  fit: text(600).default(''),
  captureIds: z.array(id).default([]),
  /** The person picked this creator to borrow structure from. */
  inUse: z.boolean().default(false),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
  /** Turned off: kept with its history, and no step reads it. */
  active: z.boolean().default(true),
  origin: origin.optional(),
});

/** Evidence read from a real source. Numbers and quotes are written by the capture tools, not typed by an agent. */
export const capture = z.object({
  url: text(1000),
  kind: z.enum(['video', 'post', 'page', 'screenshot', 'file']),
  platform: platform.or(z.literal('web')),
  method: z.enum(['video-tool', 'browser', 'user-upload']),
  status: z.enum(['reading', 'read', 'partial', 'blocked']),
  /** What is happening while it is being read. */
  step: text(120).default(''),
  problem: text(600).default(''),
  /** What could not be read, in plain words. Never filled in by guessing. */
  missing: z.array(text(300)).default([]),
  /** True when the site wanted a signed-in visitor. */
  needsSignIn: z.boolean().default(false),
  /** What is usual for this account, to tell a hit from an ordinary post. */
  baseline: z.object({
    /** The usual figure for the account: views, or reactions where a platform doesn't show views (LinkedIn). */
    medianViews: z.number().min(0),
    sample: z.number().int().min(1),
    measure: z.enum(['views', 'reactions']).default('views'),
  }).nullable().default(null),
  title: text(500).default(''),
  account: text(200).default(''),
  audience: z.number().nullable().default(null),
  postedAt: iso.nullable().default(null),
  capturedAt: iso,
  durationSec: z.number().nullable().default(null),
  stats: z.object({
    views: z.number().nullable().default(null),
    likes: z.number().nullable().default(null),
    comments: z.number().nullable().default(null),
    shares: z.number().nullable().default(null),
    saves: z.number().nullable().default(null),
  }).default({ views: null, likes: null, comments: null, shares: null, saves: null }),
  caption: text(8000).default(''),
  text: text(60000).default(''),
  transcript: z.array(z.object({ t: z.number(), text: text(1000) })).default([]),
  transcriptSource: text(80).default(''),
  comments: z.array(z.object({ author: text(120).default(''), text: text(1500), likes: z.number().nullable().default(null) })).default([]),
  cuts: z.array(z.number()).default([]),
  frames: z.array(z.object({ t: z.number(), media: id })).default([]),
  /** How the picture moves, measured on this computer: never what is moving. */
  motion: z.object({
    /** Seconds between readings. */
    step: z.number(),
    /** How much of the picture changes, 0 to 100, one per step. */
    change: z.array(z.number()).max(4000),
    /** Per shot: what the whole picture does (read as the camera) and how much moves inside the frame. */
    shots: z.array(z.object({
      from: z.number(), to: z.number(), camera: text(80), inside: z.enum(['still', 'some', 'lots']), change: z.number(),
      moves: z.array(z.object({ from: z.number(), to: z.number(), camera: text(80) })).default([]),
    })).max(500),
    /** Half a second around each frame time laid over itself, so what moved leaves a trail. */
    trails: id.nullable().default(null),
  }).nullable().default(null),
  /** What the sound does, measured on this computer from the sound track: never what makes it. */
  sound: z.object({
    step: z.number(),
    /** dB below full scale, one per step. */
    loudness: z.array(z.number()).max(4000),
    hits: z.array(z.object({ t: z.number(), strength: z.number(), pitch: z.enum(['low', 'mid', 'high']) })).max(600),
    pulse: z.object({ bpm: z.number(), steadiness: z.number() }).nullable().default(null),
    quiet: z.array(z.object({ from: z.number(), to: z.number() })).max(200).default([]),
    cutsOnHits: z.object({ on: z.number(), of: z.number() }).nullable().default(null),
    /** Time left to right, pitch low to high, brightness how loud. */
    picture: id.nullable().default(null),
  }).nullable().default(null),
  /** The sound as the platform names it. */
  track: z.object({ title: text(300), artist: text(200).default('') }).nullable().default(null),
  sheet: id.nullable().default(null),
  thumb: id.nullable().default(null),
  video: id.nullable().default(null),
  /** The file as it was brought in by hand, so it can be read again. */
  file: id.nullable().default(null),
  /** Words this account really wrote and posted: what its voice is learned from. */
  ownBy: id.nullable().default(null),
  /** The agent's reading of the piece after looking at it. */
  analysis: z.object({
    hook: text(600),
    beats: z.array(z.object({ from: z.number(), to: z.number(), what: text(600) })).default([]),
    framing: text(600).default(''),
    light: text(600).default(''),
    audio: text(600).default(''),
    pacing: text(600).default(''),
    onScreenText: text(600).default(''),
    commentThemes: z.array(text(300)).default([]),
    whyItWorks: text(1200).default(''),
    /** For a post that is words: how the words do it. Only what was read. */
    text: z.object({
      /** What the lines before "…more" do, so someone opens the rest. */
      beforeFold: text(600),
      /** How it is built, in order: story, list, turn, proof, close. */
      structure: text(800).default(''),
      /** Line breaks, sentence and paragraph length, white space. */
      rhythm: text(400).default(''),
      /** What makes it believable: a number, a name, a moment only the writer could know. */
      proof: text(600).default(''),
      ending: text(400).default(''),
      /** How the writer sounds. */
      voice: text(400).default(''),
    }).nullable().default(null),
  }).nullable().default(null),
  origin: origin.optional(),
});

/** A format learned from several real examples, written so it can be made again. */
export const recipe = z.object({
  name: text(160),
  platform,
  format,
  summary: text(1000),
  /** The order it runs in. `when` is a time span for video ("0–3 s") or a place ("Slide 1"). */
  skeleton: z.array(z.object({ when: text(40), what: text(400) })).min(2).max(14),
  /** What stays the same every time, and what changes. */
  fixed: z.array(text(400)).min(1).max(12),
  variable: z.array(text(400)).max(12).default([]),
  rules: z.object({ shots: text(800).default(''), captions: text(800).default(''), sound: text(800).default('') }).default({ shots: '', captions: '', sound: '' }),
  whyItWorks: text(1500).default(''),
  /** What the same accounts' ordinary posts do differently. Without it, a habit looks like a cause. */
  contrast: text(800),
  avoid: z.array(text(400)).max(12).default([]),
  needs: z.array(text(400)).max(12).default([]),
  /** The examples: posts that worked and share the shape. */
  captureIds: z.array(id).min(3).max(20),
  /** Ordinary posts read to compare against, so a habit isn't mistaken for the cause. */
  contrastIds: z.array(id).max(8).default([]),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
  /** Turned off: kept with its history, and no step reads it. */
  active: z.boolean().default(true),
  origin: origin.optional(),
});

export const run = z.object({
  firstIdea: z.boolean().default(false),
  trigger: z.enum(['button', 'ask', 'setup', 'agent']),
  prompt: text(2000).default(''),
  /** The kinds of posts asked for; ideas of any other kind are refused while it runs. */
  formats: z.array(format).max(12).default([]),
  /** How many of each type, and what was wanted from it. */
  asks: z.array(z.object({ type: format, note: text(300).default(''), count: z.number().int().min(1).max(5).default(1) })).max(5).default([]),
  /** Steering for this run only: links to read and pictures to look at. The words are `prompt`. */
  links: z.array(text(1000)).max(5).default([]),
  images: z.array(id).max(4).default([]),
  /** Ideas from a format: every idea of this run is made in it, and any other is refused. */
  formatKey: workflowKeyField.nullable().default(null),
  status: z.enum(['running', 'done', 'failed', 'stopped']),
  threadId: id.nullable().default(null),
  /** The request that started it; its turn ending is what ends the run. */
  messageId: id.nullable().default(null),
  startedAt: iso,
  finishedAt: iso.nullable().default(null),
  steps: z.array(z.object({ at: iso, text: text(300) })).default([]),
  summary: text(2000).default(''),
});

export const trend = z.object({
  runId: id.nullable().default(null),
  name: text(160),
  direction: z.enum(['rising', 'steady', 'falling']).default('rising'),
  note: text(800).default(''),
  captureIds: z.array(id).default([]),
});

/** Who settled an idea's or a piece's format. */
export const FORMAT_KINDS = ['short_video', 'long_video', 'image', 'carousel', 'text_post', 'article'] as const;
export const FORMAT_DECIDERS = ['', 'agent', 'you', 'study', 'pass'] as const;

export const sketch = z.object({
  kind: z.enum(['slides', 'shots', 'post', 'chapters', 'headings']),
  lines: z.array(z.object({ label: text(60).default(''), text: text(400) })).min(1).max(20),
});

export const concept = z.object({
  runId: id.nullable().default(null),
  trendId: id.nullable().default(null),
  accountId: id.nullable().default(null),
  platform,
  format,
  title: text(160),
  angle: text(600),
  hook: text(300),
  sketch,
  inspiredBy: z.array(z.object({ captureId: id, borrow: text(500) })).default([]),
  /** The format of the real posts it makes its own version of, in words: "UGC talking head", "motion graphic explainer". */
  seenFormat: text(160).default(''),
  /** The format it is made in, when one has been learned. */
  recipeId: id.nullable().default(null),
  recordingReason: text(400).default(''),
  /** The subject or claim in a few words, so the same point isn't pitched twice in other words. */
  topic: text(200).default(''),
  /** The strategy pillar it serves, by name. */
  pillar: text(120).default(''),
  /** Other ways to open it. */
  altHooks: z.array(text(300)).max(4).default([]),
  /** What only the person can answer, asked on the idea itself. */
  questions: z.array(text(300)).max(3).default([]),
  originality: text(800).default(''),
  whyNow: z.array(text(300)).max(4).default([]),
  risks: z.array(text(300)).max(4).default([]),
  strength: z.enum(['strong', 'promising', 'thin']).default('promising'),
  score: z.number().min(0).max(100).nullable().default(null),
  scoreNotes: z.array(z.object({ factor: text(60), score: z.number().min(0).max(100), note: text(300).default('') })).default([]),
  aiLook: z.enum(['real', 'intentionally_ai', 'graphic']).default('real'),
  status: z.enum(['new', 'accepted', 'rejected']).default('new'),
  rejectReason: text(600).default(''),
  decidedAt: iso.nullable().default(null),
  /** Earlier ideas this stands close to; `distinctFrom` says how it differs. */
  nearIds: z.array(id).max(4).default([]),
  distinctFrom: text(600).default(''),
  /** The campaign it was planned for. Until it is kept, it is decided on the campaign, not in the deck. */
  campaignId: id.nullable().default(null),
  /**
   * The format decision. Exactly one of the two for an idea saved since formats arrived: the format it is made in
   * (`formatKey`, which is also its workflow's key), or the format to study it waits under (`studyId`). Both empty
   * means nobody has decided yet: an idea from before formats, or one whose format has since gone.
   */
  formatKey: workflowKeyField.nullable().default(null),
  studyId: id.nullable().default(null),
  /** One sentence on why this format, and who decided: an agent, the person, a study, or the pass that ran when formats arrived. */
  formatWhy: text(400).default(''),
  formatBy: z.enum(FORMAT_DECIDERS).default(''),
  /** When the format was not obvious: the closest ones an agent put in front of the person, and whether "it is a new format" is offered. */
  formatAsk: z.object({
    candidates: z.array(z.object({ key: workflowKeyField, why: text(300).default('') })).max(4).default([]),
    study: z.boolean().default(false), says: text(400).default(''), at: iso.default(''),
  }).nullable().default(null),
  /** The request that pitched or last revised it, so the result shows where it was asked. */
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
});

/** A day, written YYYY-MM-DD, in the workspace's own time zone. */
export const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a day as YYYY-MM-DD');

export const RECORD_STATUSES = ['not_sent', 'in_review', 'sent', 'changes_requested', 'approved', 'rejected', 'posted', 'archived'] as const;

/**
 * A run of pieces that work together toward one end, for a while. The person says what they know;
 * an agent plans the thread and the pieces from research. Each piece is an ordinary idea, kept or turned down.
 */
export const campaign = z.object({
  name: text(120),
  /** What it is for: the launch, the offer, the change it should bring about. */
  goal: text(600),
  /** Who it is for. */
  audience: text(600).default(''),
  from: day,
  to: day,
  platforms: z.array(platform).max(8).default([]),
  accountIds: z.array(id).max(12).default([]),
  /** Anything else the person knows: dates, offer, stock, what must or must not happen. */
  known: text(2000).default(''),
  /** The one idea a viewer recognises in every piece. */
  thread: text(400).default(''),
  /** Why the plan is shaped this way, from what was read. */
  why: text(1200).default(''),
  captureIds: z.array(id).max(20).default([]),
  /** The plan, in order. Each piece is an idea (concept) with this campaign's id. */
  pieces: z.array(z.object({
    conceptId: id,
    day,
    /** Its part in the campaign, in two or three words: Tease, Launch, Proof, Last call. */
    role: text(40).default(''),
    why: text(400).default(''),
    /** A turned-down piece this one was planned to replace. */
    replaces: id.nullable().default(null),
    /** It runs as a paid ad rather than an organic post. */
    paid: z.boolean().default(false),
    /** The idea existed before it joined the plan, so taking it out never deletes it. */
    joined: z.boolean().default(false),
  })).max(40).default([]),
  /** The kinds of posts it is planned in. Empty: the workspace's choice. */
  postTypes: z.array(format).max(12).default([]),
  status: z.enum(['active', 'archived']).default('active'),
  /** Where it stands with the client. */
  record: z.enum(RECORD_STATUSES).default('not_sent'),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
});

export const STAGES = ['todo', 'board', 'draft', 'media', 'done'] as const;
export const project = z.object({
  conceptId: id.nullable().default(null),
  title: text(160),
  accountId: id.nullable().default(null),
  platform,
  format,
  stage: z.enum(STAGES).default('todo'),
  record: z.enum(RECORD_STATUSES).default('not_sent'),
  finalVersionId: id.nullable().default(null),
  campaignId: id.nullable().default(null),
  boardBuilt: z.boolean().default(false),
  /** The making workflow this piece follows, and its current run. */
  /** Each press of Act on this piece's comments, oldest first. */
  rounds: z.array(z.lazy(() => feedbackRound)).max(200).default([]),
  /** The format the piece is made in. A format and its workflow share one key, so this names both. */
  workflowKey: workflowKeyField.optional(),
  runId: id.nullable().optional(),
  /** Why this format, in one sentence, and who decided. */
  formatWhy: text(400).default(''),
  formatBy: z.enum(FORMAT_DECIDERS).default(''),
  /** Which Brand asset fills each role of its format, by the role's key, and when the person said these are the ones. Nothing is generated before that. */
  cast: z.object({ picks: z.record(z.string(), z.lazy(() => rolePick)).default({}), confirmedAt: iso.default('') }).prefault({}),
  /** Things flagged on this piece that the person said are fine. */
  waved: z.array(z.object({ key: text(300), quote: text(300).default(''), why: text(300).default(''), at: iso })).max(200).default([]),
});

/** A look at a finished piece by an agent that didn't make it. */
export const review = z.object({
  projectId: id,
  draftId: id,
  /** Null for a piece that is words only. */
  versionId: id.nullable().default(null),
  status: z.enum(['looking', 'done', 'failed']),
  /** What it was looking at, so a later change shows. */
  mark: text(40),
  /** Whether it would take this for the work of a person who thought about it. */
  passes: z.boolean().default(false),
  summary: text(400).default(''),
  findings: z.array(z.object({ id: text(40), place: text(80).default(''), serious: z.boolean(), seen: text(300), fix: text(300).default('') })).max(8).default([]),
  by: text(160).default(''),
  error: text(600).default(''),
  threadId: id.nullable().default(null),
  messageId: id.nullable().default(null),
});

export const boardItem = z.object({
  projectId: id,
  space: text(80).default('board'),
  kind: z.enum(['brief', 'format', 'inspiration', 'sheet', 'reference', 'guide', 'sticky', 'note', 'link', 'palette']),
  x: z.number(),
  y: z.number(),
  w: z.number().min(40).max(1600).default(200),
  h: z.number().min(20).max(1600).default(140),
  rot: z.number().min(-6).max(6).default(0),
  title: text(300).default(''),
  text: text(4000).default(''),
  author: z.enum(['user', 'agent']),
  refId: id.nullable().default(null),
  media: id.nullable().default(null),
  url: text(1000).default(''),
  sent: z.boolean().default(false),
  /** The person reworded a card an agent made; until it is sent, the agent leaves it as they left it. */
  edited: z.boolean().default(false),
});

export const connector = z.object({
  projectId: id,
  space: text(80).default('board'),
  from: id,
  to: id,
  author: z.enum(['user', 'agent']),
  sent: z.boolean().default(false),
});

export const recordingBrief = z.object({
  kind: z.enum(['voice', 'camera']),
  direction: z.string().trim().min(1).max(600).describe('What to say or show, with framing or recording direction.'),
  why: z.string().trim().min(1).max(400).describe('Why the real recording belongs in this shot.'),
  seconds: z.number().min(0.3).max(600).describe('Target length in seconds.'),
  needsSound: z.boolean().default(false).describe('For camera, the take must have an audio track. Voice always requires one.'),
});

export const recordingTake = z.object({
  projectId: id,
  draftId: id,
  shotId: id,
  kind: recordingBrief.shape.kind,
  name: text(200),
  original: id,
  playable: id,
  seconds: z.number().positive(),
  hasSound: z.boolean(),
});

export const PRODUCTION_PRESETS = ['voice-commentary', 'camera-demo', 'hands-demo', 'text-and-sound', 'reaction', 'ad-reel'] as const;
export const productionPreset = z.string().regex(/^[a-z0-9-]{2,60}$/);

export const excerptLayout = z.enum(['stacked', 'source']);
export const excerptSettings = z.object({
  creator: z.string().trim().min(1).max(200),
  reference: z.string().trim().min(1).max(1000),
  from: z.number().min(0).max(86400).multipleOf(0.001),
  to: z.number().min(0).max(86400).multipleOf(0.001),
  layout: excerptLayout,
  audio: z.enum(['host', 'source', 'silent']),
  rights: z.enum(['unreviewed', 'cleared', 'restricted']),
  permission: z.string().trim().max(500).default(''),
});
export const sourceExcerpt = excerptSettings.extend({
  captureId: id.nullable().default(null),
  original: id,
  media: id,
  duration: z.number().positive(),
  hasSound: z.boolean(),
});

export const SOUND_ROLES = ['music', 'meme', 'effect', 'light_whoosh', 'transition'] as const;
export const SOUND_ROLE_LABEL = { music: 'Music', meme: 'Meme sound', effect: 'Sound effect', light_whoosh: 'Light whoosh', transition: 'Other transition' } as const;
export const soundAsset = z.object({
  media: id,
  original: id,
  name: z.string().trim().min(1).max(200),
  role: z.enum(SOUND_ROLES).default('effect'),
  source: z.string().trim().min(1).max(400),
  licence: text(400).default(''),
  rights: z.enum(['unreviewed', 'cleared', 'restricted']).default('unreviewed'),
});

export const captionCue = z.object({
  shotId: id.nullable().default(null),
  at: z.number().min(0).max(600),
  seconds: z.number().min(0.1).max(30),
  words: z.string().trim().min(1).max(110),
  motion: z.enum(['hold', 'fade', 'pop']).default('pop'),
});

export const soundCue = z.object({
  shotId: id.nullable().default(null),
  at: z.number().min(0).max(600),
  media: id,
  from: z.number().min(0).max(3600).default(0),
  seconds: z.number().min(0.1).max(120).nullable().default(null),
  volume: z.number().min(0).max(1).default(0.6),
});

export const shot = z.object({
  id,
  part: text(60),
  from: z.number().min(0),
  to: z.number().min(0),
  sees: text(800),
  camera: text(400).default(''),
  onScreen: text(300).default(''),
  voice: text(600).default(''),
  recording: recordingBrief.nullable().default(null),
  excerpt: excerptLayout.nullable().optional().describe('Request a source excerpt on this shot. Use stacked with a camera recording request, or source for a full-frame clip.'),
  startFrame: text(500).default(''),
  endFrame: text(500).default(''),
  chain: z.boolean().default(false),
  /** A real screen recording shown on a device someone is using (playbook screen-in-hand). */
  screen: z.enum(['', 'phone', 'laptop', 'desktop']).default(''),
  refIds: z.array(id).default([]),
});

const articleImage = z.object({
  id,
  media: id.nullable().default(null),
  alt: text(300).default(''),
  caption: text(801).default(''),
});

export const articleLayout = z.object({
  headline: text(300).default(''),
  imageBrief: text(1000).default(''),
  hero: articleImage.nullable().default(null),
  inline: z.array(articleImage.extend({
    /** A section heading and occurrence, or null to place it at the end. */
    after: text(40010).nullable().default(null),
  })).max(30).default([]),
});
const articleSnapshot = articleLayout.omit({ imageBrief: true }).extend({ body: text(40000) });

export const draft = z.object({
  projectId: id,
  label: text(8),
  /** The version whose pictures stand on this draft's canvas. */
  showing: id.nullable().default(null),
  note: text(400).default(''),
  preset: z.object({ key: productionPreset, revision: text(100), title: text(160).default(''), purpose: text(400).default(''), body: text(60000).default('') }).nullable().default(null),
  caption: text(5000).default(''),
  hashtags: z.array(text(80)).default([]),
  body: text(40000).default(''),
  article: articleLayout.extend({
    inheritFrames: z.literal(true).optional(),
    /** Migrated figures may keep their original empty alt text while their asset stays the same. */
    legacyAlt: z.array(z.object({ id, media: id })).max(30).optional(),
  }).nullable().default(null),
  frames: z.array(z.object({
    id,
    headline: text(300).default(''),
    sub: text(500).default(''),
    picture: text(900).default(''),
    refIds: z.array(id).default([]),
  })).default([]),
  video: z.object({
    aspect: z.enum(['9:16', '1:1', '4:5', '16:9']).default('9:16'),
    durationSec: z.number().min(1).max(1200),
    music: text(400).default(''),
    style: z.enum(['ugc', 'brand', 'motion']).default('brand'),
    continuity: z.object({
      characters: text(1200).default(''),
      products: text(1200).default(''),
      places: text(1200).default(''),
      light: text(600).default(''),
      wardrobe: text(600).default(''),
      voice: text(600).default(''),
    }),
    shots: z.array(shot).min(1).max(60),
  }).nullable().default(null),
});

const joinedCut = z.object({
  media: id, from: text(40), shotLengths: z.array(z.number().positive()).max(60).optional(),
  excerpts: z.record(id, sourceExcerpt).optional(),
});

/** How a file stood in a place, so putting it back brings all of it back. */
const placeMemory = z.object({
  own: z.boolean(), typeset: z.boolean(), headline: text(300), sub: text(500), prompt: text(8000), tool: text(120), note: text(300), refIds: z.array(id).max(20),
  start: id.nullable().optional(),
  /** Where a clip was trimmed to start. */
  from: z.number().min(0).optional(),
  joined: joinedCut.optional(),
});

/** One place a picture or clip goes in a version: a slide, a shot, or the finished video ("cut"). */
export const versionPlace = z.object({
  frameId: text(80),
  media: id.nullable().default(null),
  /** The picture with the studio's words set on it, ready to post. */
  composed: id.nullable().default(null),
  /** The studio sets the words over this picture. False when the picture carries its own. */
  typeset: z.boolean().default(false),
  headline: text(300).default(''),
  sub: text(500).default(''),
  /** What it was made from, or a prompt to paste into another tool when nothing here can make it. */
  prompt: text(8000).default(''),
  tool: text(120).default(''),
  note: text(300).default(''),
  refIds: z.array(id).max(20).default([]),
  /** The person's own file; an agent doesn't replace it unasked. */
  own: z.boolean().default(false),
  /** The real photo it was made from (a startPhoto), kept with the file so it can be seen beside it. */
  start: id.nullable().default(null),
  /** What filled this place before, newest last, so it can be put back. */
  earlier: z.array(id).max(30).default([]),
  kept: z.record(z.string(), placeMemory).default({}),
});

export const FRAMINGS = ['fill', 'close', 'whole'] as const;
export const WORD_PLACES = ['top', 'middle', 'bottom', 'off'] as const;

/** What was changed about one shot in the edit. Anything left out follows the draft. */
export const cutShot = z.object({
  /** Seconds into the clip where the shot starts. */
  from: z.number().min(0).max(1200).optional(),
  seconds: z.number().min(0.3).max(120).optional(),
  framing: z.enum(FRAMINGS).optional(),
  /** Where the on-screen words sit. */
  words: z.enum(WORD_PLACES).optional(),
  /** A still moves in slowly. */
  push: z.boolean().optional(),
  keepSound: z.boolean().optional(),
  zoomIn: z.boolean().optional(),
  /** A voice line or sound effect that starts with the shot. */
  sound: id.nullable().optional(),
});

/** How a version's shots are joined into the finished video. */
export const videoEdit = z.object({
  shots: z.record(z.string(), cutShot).default({}),
  /** One voice recording laid under the whole piece. */
  voice: id.nullable().default(null),
  music: id.nullable().default(null),
  musicVolume: z.number().min(0).max(1).default(0.3),
  /** Whether the voice and the music are the person's own files, put in by them: no agent changes those unasked. */
  yours: z.object({ voice: z.boolean().default(false), music: z.boolean().default(false) }).prefault({}),
  /** Seconds into the music where the video starts. */
  musicFrom: z.number().min(0).max(3600).default(0),
  takes: z.record(id, z.object({ takeId: id, media: id, kind: recordingBrief.shape.kind, hasSound: z.boolean().default(false), from: z.number().min(0).max(600).default(0) })).default({}),
  captions: z.array(captionCue.extend({ id })).max(300).default([]),
  cues: z.array(soundCue.extend({ id })).max(80).default([]),
  excerpts: z.record(id, sourceExcerpt).default({}),
  /** The file the studio last joined and what it was joined from, so a later change shows. */
  joined: joinedCut.nullable().default(null),
});

export const version = z.object({
  projectId: id,
  draftId: id.nullable().default(null),
  /** A Final review copy owns its words independently of the shared draft. */
  reviewOf: id.nullable().default(null),
  /** The article as approved, independent of its working draft. */
  article: articleSnapshot.nullable().default(null),
  label: text(24),
  items: z.array(versionPlace).default([]),
  /** The family the studio sets its words in over this set's pictures, to match the brand. Empty: the studio's own. */
  typeface: text(80).default(''),
  edit: videoEdit.prefault({}),
  caption: text(5000).default(''),
  hashtags: z.array(text(80)).default([]),
  madeWith: z.array(text(200)).default([]),
  playbooks: z.array(z.object({ key: text(80), rev: z.number() })).default([]),
  cost: z.number().min(0).nullable().default(null),
  /** A note to the person about what to check before posting. */
  disclosure: text(300).default(''),
  /** The line that goes out with the post saying it shows someone made with AI. The person writes it. */
  aiLine: text(300).default(''),
  /** The files and video settings the person answered for. An empty line means nobody. */
  aiAnswer: text(80).nullable().default(null),
  record: z.enum(RECORD_STATUSES).default('not_sent'),
  note: text(600).default(''),
  /** An agent is working on this one now; places still empty are on their way. */
  making: z.boolean().default(false),
  threadId: id.nullable().default(null),
  /** The request being worked on, so "making" ends when that turn does. */
  messageId: id.nullable().default(null),
});

export const reviewLane = z.enum(['words', 'video', 'voice', 'music', 'mixed']);
export const reviewRevision = z.object({ versionId: id, cutId: text(160) });

export const COMMENT_QUOTE_LIMIT = 1000;

export const comment = z.object({
  projectId: id,
  about: text(200).optional(),
  versionLabel: text(80).optional(),
  anchor: z.object({
    kind: z.enum(['project', 'item', 'frame', 'spot', 'time', 'text']),
    targetId: text(80).default(''),
    x: z.number().min(0).max(1).nullable().default(null),
    y: z.number().min(0).max(1).nullable().default(null),
    t: z.number().min(0).nullable().default(null),
    /** The version being looked at when it was said. */
    versionId: id.nullable().default(null),
    /** The words picked out, for a comment on part of a text. */
    quote: text(COMMENT_QUOTE_LIMIT).optional(),
    /** Where the person made the comment. Older comments are located using their anchor. */
    stage: z.enum(['board', 'drafts', 'edit', 'final']).optional(),
    /** Canvas card within the anchor, such as a shot's picture note. */
    card: text(100).optional(),
    /** Where on that card the person clicked, as a share of its width and height. Its marker stays there. */
    pin: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
    /** Field within the stable card or draft owner. */
    field: text(100).optional(),
    /** File displayed at a spot, or null when the artwork was still a placeholder. */
    artwork: id.nullable().optional(),
    /** A range on the exact cut displayed by the Final player, in seconds. */
    review: z.object({
      cutId: text(160).min(1), lane: reviewLane, start: z.number().min(0), end: z.number().min(0),
      sourceId: text(160).optional(),
    }).optional(),
  }),
  messages: z.array(z.object({
    by: z.enum(['user', 'agent']), at: iso, text: text(4000),
    requestId: id.optional(),
    outcome: z.enum(['done', 'failed', 'stopped']).optional(),
    revision: reviewRevision.optional(),
  })),
  sent: z.boolean().default(false),
  resolved: z.boolean().default(false),
  /** Where it stands: saved and waiting, being acted on in a round, or closed with an outcome. A comment made
   * before comments waited has none: it was answered when it was made. */
  state: z.enum(['pending', 'acting', 'done']).optional(),
  /** The Studio view it was made on. */
  view: z.enum(['board', 'drafts', 'edit', 'final']).optional(),
  /** The step it asks to have done again, when it was made from a step. */
  stepId: text(60).optional(),
  /** The round that took it. */
  round: z.number().int().nullable().default(null),
  outcome: z.enum(['', 'done', 'no-change']).default(''),
  outcomeNote: text(600).default(''),
});

/** One press of Act: the comments it took, the steps done again for them, and how it ended. */
export const feedbackRound = z.object({
  n: z.number().int(),
  commentIds: z.array(id).max(200),
  /** The board changes handed over with the comments. */
  board: z.number().int().default(0),
  status: z.enum(['acting', 'done', 'stopped']),
  startedAt: iso, endedAt: iso.default(''),
  /** The planning turn. */
  messageId: id.nullable().default(null),
  planned: z.boolean().default(false),
  steps: z.array(z.object({
    stepId: text(60), title: text(160).default(''), commentIds: z.array(id).max(200), brief: text(600).default(''),
    status: z.enum(['todo', 'running', 'done', 'failed']).default('todo'),
  })).max(20).default([]),
  summary: text(600).default(''),
});

export const estimate = z.object({
  projectId: id.nullable().default(null),
  threadId: id.nullable().default(null),
  title: text(200),
  items: z.array(z.object({ label: text(200), count: z.number().int().min(1), unitCost: z.number().min(0).nullable() })).min(1),
  unit: text(30).default('credits'),
  retries: z.number().int().min(0).max(20).default(0),
  ceiling: z.number().min(0).nullable(),
  tool: text(120).default(''),
  /** The tool calls this covers, by name. */
  uses: z.array(text(120)).default([]),
  /** False when the prices are the agent's own worst case, not the service's quote. */
  quoted: z.boolean().default(true),
  status: z.enum(['waiting', 'approved', 'declined', 'finished']).default('waiting'),
  spent: z.number().min(0).default(0),
  decidedAt: iso.default(''),
  /** Paid tool calls let through so far; never more than the items plus the retry allowance. */
  calls: z.number().int().min(0).default(0),
  /** The version waiting on this, when the spending is for one. */
  versionId: id.nullable().default(null),
  /** Set when the service charged more than was quoted. Nothing more is spent under it. */
  over: text(300).default(''),
});

/** One paid call the studio let through, so the same thing is not paid for twice without anyone noticing. */
export const charge = z.object({
  estimateId: id,
  threadId: id,
  messageId: text(80).default(''),
  callId: text(200).default(''),
  server: text(120),
  tool: text(120),
  /** A fingerprint of exactly what was asked for. */
  asked: text(64).default(''),
  /** The request in a few words: its prompt, for the most part. */
  what: text(300).default(''),
  status: z.enum(['sent', 'answered', 'failed', 'unknown']).default('sent'),
  /** What the service answered, shortened: enough to look the result up. */
  answer: text(1500).default(''),
  /** What the service said it took, when it says. */
  charged: z.number().min(0).nullable().default(null),
  /** True once a turn that knew about it ran to its end. */
  settled: z.boolean().default(false),
  /** The person agreed to send the same thing again. */
  repeated: z.boolean().default(false),
});

export const job = z.object({
  projectId: id.nullable().default(null),
  kind: z.enum(['image', 'video', 'audio', 'render', 'capture', 'other']),
  label: text(200),
  targets: z.array(text(80)).default([]),
  status: z.enum(['running', 'done', 'failed']),
  progress: z.number().min(0).max(1).nullable().default(null),
  error: text(600).default(''),
  startedAt: iso,
  /** The file it made, and frames from it for whoever has to check it. */
  result: id.nullable().default(null),
  looks: z.array(id).max(8).default([]),
  /** What the studio noticed in the drawing that its maker should fix. */
  issues: z.array(text(400)).max(8).default([]),
});

/** The kinds of thing Brand keeps as assets. */
export const ASSET_KINDS = ['character', 'product', 'environment', 'brand_kit', 'guidelines', 'voice', 'saved_post', 'style', 'reference'] as const;
export const libraryItem = z.object({
  kind: z.enum(ASSET_KINDS),
  name: text(160),
  description: text(4000).default(''),
  media: z.array(z.object({ media: id, view: text(80).default('') })).default([]),
  specs: z.array(z.object({ name: text(80), value: text(600) })).default([]),
  labelText: text(1000).default(''),
  url: text(1000).default(''),
  isAi: z.boolean().default(false),
  /** The words every prompt repeats for this thing, so it comes out the same. */
  promptText: text(1500).default(''),
  /** Filled in by an agent that had read the web, and not yet looked over by the person. */
  check: z.boolean().default(false),
  /** The person has looked at it as it stands and said it can be made from. Any agent change ends that. */
  approved: z.boolean().default(false),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
  /** The person has named it, or accepted the name the studio suggested. Until then no step can call it. */
  named: z.boolean().default(true),
  origin: origin.optional(),
});

/** What the team has told agents about one brand. Read by every agent working on that brand. */
export const note = z.object({
  /** Always the brand's own. Notes once shared by every brand were dropped (CS-020). */
  scope: z.literal('workspace').default('workspace'),
  /** The takeaway in a few words. Empty until an agent or the person names it. */
  title: text(80).default(''),
  titleOrigin: z.enum(['', 'agent', 'person']).default(''),
  /** Where a title being written for it stands. */
  titling: z.enum(['', 'queued', 'writing', 'failed']).default(''),
  /** Set when only the title was written behind the scenes: the version its words are still at. */
  contentRev: z.number().int().nullable().default(null),
  topic: z.enum(['taste', 'voice', 'visual', 'video', 'process', 'facts', 'other']).default('other'),
  text: text(1500),
  original: text(2000).default(''),
  source: text(300).default(''),
  voiceKind: z.enum(VOICE_KINDS).default(''),
  /** A voice note about one person who posts, not the whole workspace. */
  accountId: id.nullable().default(null),
  /** The turned-down idea this was learned from. */
  conceptId: id.nullable().default(null),
  /** Where an agent saved it from, so the receipt can be shown and undone there. */
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
  /** What that agent saved, and what was there before (null for a new note), so undo takes back only that. */
  receipt: z.object({ text: text(1500), before: z.object({ text: text(1500), topic: text(20), active: z.boolean() }).nullable() }).nullable().default(null),
  active: z.boolean().default(true),
  /** Saved by an agent that had just been reading the web: not followed until the person says so. */
  proposed: z.boolean().default(false),
  /** The note a proposal would change, and how it stood when the change was suggested. */
  replaces: id.nullable().default(null),
  replacesRev: z.number().int().default(0),
  origin: origin.optional(),
});

/** The version of a note's words, which naming it in the background leaves alone. */
export const noteRev = (n: { rev: number; data: { contentRev: number | null } }) => n.data.contentRev ?? n.rev;

/** Something an agent that has been reading the web wants done. It happens only if the person says so. */
export const suggestion = z.object({
  op: text(80),
  input: z.record(z.string(), z.unknown()),
  summary: text(400),
  detail: text(1600).default(''),
  /** The records it would change, as they were when it was asked. */
  targets: z.array(z.object({ id, rev: z.number().int() })).default([]),
  /** Who asked. It runs as them, so an agent\u2019s limits still apply. */
  actor: z.union([
    z.object({ type: z.literal('agent'), provider: text(80), model: text(80), threadId: id.nullable() }),
    z.object({ type: z.literal('outside'), name: text(160) }),
  ]),
  status: z.enum(['open', 'done', 'dropped']).default('open'),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
});

/** One style of a type of thing, such as one way to make a demo to camera. The studio ships one style of each
 * type (its key is the type); people craft more. Stored for every brand ("everyone") or for one brand. */
export const playbook = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,60}$/),
  /** The type it is a style of. Empty: its own key, as for the shipped styles and anything saved before types. */
  type: z.union([z.literal(''), z.string().regex(/^[a-z0-9-]{2,60}$/)]).default(''),
  scope: z.enum(['everyone', 'workspace']),
  title: text(160),
  purpose: text(400),
  body: text(60000),
  changeNote: text(600).default(''),
  /** What it replaced, so the change can be shown. */
  before: text(60000).default(''),
  /** Dropped: no longer in force, but its versions stay and can be gone back to. */
  off: z.boolean().default(false),
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
});

/** A skill: how-to someone outside the studio wrote, read from a link (or given by the person) and kept as it was
 * read, pinned at one commit. Studio-wide. Only words: the agent of a step that names it reads it; it brings no tool,
 * no permission and nothing to run. Only the person adds one. */
export const SKILL_FILE_KINDS = ['text', 'script', 'other'] as const;
export const skillFile = z.object({
  path: text(300),
  kind: z.enum(SKILL_FILE_KINDS),
  bytes: z.number().int().min(0),
  /** The text as kept. Empty for a script or another file the studio does not use, and for one it could not read. */
  text: text(200_000).default(''),
  /** Read and kept. A text file left out (too large, too many) is listed, not read. */
  read: z.boolean().default(true),
});
export const skillNotice = z.object({ what: text(120), file: text(300).default(''), line: z.number().int().min(0).default(0), quote: text(400).default('') });
export const skillSource = z.object({
  url: text(1000), host: text(80), owner: text(120), repo: text(160), path: text(400), ref: text(160),
  commit: text(80), committedAt: iso.default(''), author: text(160).default(''),
});
export const skill = z.object({
  key: z.string().regex(/^[a-z0-9-]{2,60}$/),
  title: text(160),
  /** What it is for, in its author's words. */
  purpose: text(1200).default(''),
  origin: z.enum(['link', 'given', 'copy']),
  source: skillSource.nullable().default(null),
  /** The licence found, as named, or empty when none was found. */
  licence: text(160).default(''),
  /** ok: a licence that allows use; none: none found; limited: it forbids commercial use or is not one the studio knows. */
  licenceKind: z.enum(['ok', 'none', 'limited']).default('none'),
  files: z.array(skillFile).max(80).default([]),
  /** The main text's path among the files. */
  main: text(300).default('SKILL.md'),
  fingerprint: text(80).default(''),
  /** The studio's own count of the files it read, out of the text files there were. */
  parts: z.object({ read: z.number().int().min(0), total: z.number().int().min(0) }).default({ read: 0, total: 0 }),
  /** Tools it names for itself (allowed-tools and the like). Shown, never granted. */
  asksFor: z.array(text(120)).max(40).default([]),
  notices: z.array(skillNotice).max(60).default([]),
  /** read: kept, not on any step yet and not followed; added: the person said yes; off: switched off, steps run without it. */
  state: z.enum(['read', 'added', 'off']).default('read'),
  decidedAt: iso.default(''),
  /** A copy the person changes: where it came from. It no longer follows the source. */
  from: z.object({ key: text(60), commit: text(80).default('') }).nullable().default(null),
  /** A newer version read from the source when the person asked, waiting for their OK. */
  newer: z.object({ commit: text(80), committedAt: iso.default(''), files: z.array(skillFile).max(80), notices: z.array(skillNotice).max(60).default([]), fingerprint: text(80).default('') }).nullable().default(null),
  changeNote: text(600).default(''),
  /** The conversation that read it, which may read it in full before it is added. */
  threadId: id.nullable().default(null),
  threadAt: iso.default(''),
});

export const slot = z.object({
  projectId: id,
  versionId: id.nullable().default(null),
  accountId: id.nullable().default(null),
  platform,
  at: iso,
  status: z.enum(['proposed', 'scheduled', 'posted', 'skipped']).default('scheduled'),
  by: z.enum(['user', 'agent']),
  reason: text(900).default(''),
  postedAt: iso.nullable().default(null),
  postUrl: text(1000).default(''),
  after: z.array(z.object({ id, offsetHours: z.number().min(0).max(2000), action: text(400), reason: text(600).default(''), done: z.boolean().default(false), checkin: z.boolean().default(false) })).default([]),
  /** Where it stood before an agent moved it, so the person can put it back. */
  previous: z.object({ at: iso, by: z.enum(['user', 'agent']), reason: text(900).default('') }).nullable().default(null),
});

export const checkin = z.object({
  slotId: id,
  /** The step of the after-post plan that asks for it. */
  stepId: z.string().max(80).default(''),
  dueAt: iso,
  screenshot: id.nullable().default(null),
  metrics: z.array(z.object({ name: text(80), value: text(80), expected: text(80).default(''), verdict: z.enum(['above', 'within', 'below', 'unknown']).default('unknown') })).default([]),
  lessons: z.array(text(600)).default([]),
  status: z.enum(['waiting', 'reading', 'review', 'done']).default('waiting'),
});

export const plan = z.object({
  accountId: id,
  platform,
  perWeek: z.number().min(0).max(70),
  times: z.array(z.object({ day: z.number().int().min(0).max(6), time: text(5) })).default([]),
  reason: text(900).default(''),
});

export const record = z.object({
  targetKind: z.enum(['project', 'version', 'workspace', 'campaign']),
  targetId: id,
  status: z.enum(RECORD_STATUSES),
  recipient: text(200).default(''),
  channel: text(120).default(''),
  note: text(1500).default(''),
  by: z.enum(['user', 'agent']),
  at: iso,
});

export const thread = z.object({
  place: text(120),
  title: text(160).default(''),
  provider: text(40),
  model: text(80).default(''),
  effort: text(30).default(''),
  resume: text(200).default(''),
  status: z.enum(['idle', 'working', 'waiting', 'error']).default('idle'),
  /** The agent has read the web while working on this. */
  readWeb: z.boolean().default(false),
  /** A one-off look by a fresh agent: never carried on, and it changes nothing. */
  aside: z.boolean().default(false),
  /** When the person last marked the work here as seen, which folds it away. */
  clearedAt: iso.default(''),
  error: text(1500).default(''),
});

export const message = z.object({
  threadId: id,
  role: z.enum(['user', 'agent', 'event']),
  turn: text(80).default(''),
  parts: z.array(z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: text(120000) }),
    z.object({ type: z.literal('tool'), callId: text(120), name: text(200), title: text(400), state: z.enum(['running', 'done', 'failed']) }),
    z.object({ type: z.literal('image'), media: id }),
    z.object({
      type: z.literal('ask'),
      askId: text(120),
      title: text(600),
      detail: text(3000).default(''),
      /** The detail is a sentence for the person, not a command to show as code. */
      plain: z.boolean().optional(),
      state: z.enum(['waiting', 'allowed', 'denied', 'expired']),
    }),
    z.object({ type: z.literal('estimate'), estimateId: id }),
    /** The agent asks which style to make something in; the person's pick is sent back to it. */
    z.object({
      type: z.literal('choice'),
      askId: text(120),
      title: text(600),
      options: z.array(z.object({ key: text(80), title: text(160), why: text(300).default('') })).min(2).max(6),
      picked: text(80).default(''),
    }),
    z.object({ type: z.literal('error'), text: text(2000), kind: z.enum(['sign_in', 'limit', 'other']).default('other') }),
    /** The confirm card: add a skill the studio read to the steps the agent proposes. Only the person answers it. */
    z.object({
      type: z.literal('skill'),
      askId: text(120),
      skillId: id,
      /** The version of the skill the card shows, so a newer read is never added unseen. */
      rev: z.number().int(),
      /** What it was when the card was made: a skill read again since is not added unseen. */
      fingerprint: text(80).default(''),
      note: text(1200).default(''),
      targets: z.array(z.object({
        key: text(80), title: text(160),
        /** shipped: a shipped format, copied; builtin: the studio's default, made the brand's own version; yours: a new version. */
        how: z.enum(['shipped', 'builtin', 'yours']),
        steps: z.array(z.object({ id: text(40), title: text(120), kind: text(20), suggested: z.boolean(), why: text(300).default('') })).max(40),
        /** Ideas waiting in a shipped format that could move to the copy. */
        ideas: z.number().int().min(0).default(0),
      })).min(1).max(8),
      state: z.enum(['waiting', 'added', 'not_now']).default('waiting'),
      said: text(600).default(''),
    }),
    /** The agent asks which workflows a skill is for, when what the person named is not one workflow. */
    z.object({
      type: z.literal('skillWhich'),
      askId: text(120),
      title: text(600),
      options: z.array(z.object({ key: text(400), title: text(160), why: text(300).default('') })).min(2).max(10),
      picked: z.array(text(400)).max(10).default([]),
      answered: z.boolean().default(false),
    }),
    /** The studio could not read a skill's link: the person gives it instead. */
    z.object({
      type: z.literal('skillGive'),
      askId: text(120),
      url: text(1000).default(''),
      why: text(600),
      state: z.enum(['waiting', 'given', 'left']).default('waiting'),
    }),
  ])),
  by: text(160).default(''),
  /** Sent while the agent was still working; it is read when that turn ends. */
  queued: z.boolean().default(false),
  /** When a queued message was finally read, which is where it belongs in the conversation. */
  readAt: iso.default(''),
  /** Who the person chose to answer this message. */
  use: z.object({ provider: text(40), model: text(80), effort: text(30) }).nullable().default(null),
  /** What the agent is told, when the person is shown something shorter (an approval, for one). It can carry a whole long post. */
  prompt: text(80_000).default(''),
  /** What was on screen when it was sent, so “this” and “here” mean something. */
  looking: text(8000).default(''),
  boardSend: z.object({ cards: z.array(id), count: z.number().int().positive() }).optional(),
});

export const DEVICES = ['phone', 'laptop', 'desktop'] as const;
export const REUSE = ['own', 'free', 'ask', 'no'] as const;

/** A real photo a picture or clip starts from, with where it came from and whether it may be reused. */
export const startPhoto = z.object({
  media: id,
  /** "screen": someone using a device, for a screen recording; "person": a scene whose person is swapped for a character. */
  use: z.enum(['screen', 'person']),
  device: z.enum(['', ...DEVICES]).default(''),
  scene: text(600).default(''),
  /** The page it was found on. */
  url: text(1000).default(''),
  site: text(120).default(''),
  author: text(160).default(''),
  licence: text(200).default(''),
  licenceUrl: text(1000).default(''),
  /** own: the person's own photo; free: its licence allows reuse and changes; ask: not clear; no: it may not be reused or changed. */
  reuse: z.enum(REUSE),
  /** Whether a face shows. A screen-in-hand photo must have none. */
  faces: z.enum(['none', 'some']).default('none'),
  note: text(400).default(''),
  /** Put away: no longer offered, but kept because something was made from it, so its source and licence stay with that. */
  archived: z.boolean().default(false),
});

export const screenSettings = z.object({
  key: z.number().min(0).max(1).default(0.5),
  grow: z.number().min(0).max(6).default(1),
  light: z.number().min(0).max(1).default(0.5),
  soft: z.number().min(0).max(2).default(0.3),
  grain: z.number().min(0).max(10).default(2),
  turn: z.number().int().min(0).max(3).nullable().default(null),
  from: z.number().min(0).max(3600).default(0),
});

/** One shot made from a screen recording laid over a green-screen clip of a device someone is using. */
export const screenDemo = z.object({
  projectId: id,
  draftId: id,
  shotId: text(80),
  device: z.enum(DEVICES),
  /** The person's screen recording. */
  recording: id.nullable().default(null),
  /** The real photo the clip starts from. */
  photoId: id.nullable().default(null),
  /** The clip with the screen turned green: generated from the photo, or the person's own. */
  plate: id.nullable().default(null),
  plateBy: z.enum(['', 'agent', 'you']).default(''),
  /** The start photo the clip was made from, kept with it: changing the photo afterwards doesn't change what the clip shows. */
  plateFrom: id.nullable().default(null),
  /** Seconds at the start of the clip that are the clip before it, unchanged (a remake of only the rest), so the shot's trim still holds. */
  plateKeeps: z.number().min(0).max(1200).default(0),
  settings: screenSettings.prefault({}),
  status: z.enum(['', 'laying', 'done', 'failed']).default(''),
  jobId: id.nullable().default(null),
  /** The finished clip, and the version it was put in. */
  result: id.nullable().default(null),
  versionId: id.nullable().default(null),
  report: z.object({
    seconds: z.number(),
    lost: z.array(z.object({ from: z.number(), to: z.number() })),
    jitter: z.number(),
    green: z.number(),
    mended: z.number(),
    offEdge: z.number(),
    recordingEnds: z.number().nullable(),
    turn: z.number().int(),
    /** Where the screen runs off the picture: its shape is kept and the picture cuts it off. */
    edges: z.array(z.object({ from: z.number(), to: z.number() })).default([]),
    /** Lost at the very start or end: the screen there follows how it was moving. */
    guessed: z.array(z.object({ from: z.number(), to: z.number() })).default([]),
    held: z.number().default(0),
    fit: z.enum(['stretch', 'bars']).default('stretch'),
  }).nullable().default(null),
  /** Frames of the finished clip for checking it. */
  looks: z.array(id).max(8).default([]),
  error: text(600).default(''),
  /** What the inputs were when it was last laid, so a change shows as not laid yet. */
  laid: text(200).default(''),
  /** The clip, recording and starting second the last result was laid from, so a trim of the shot is kept when they haven't changed. */
  laidWith: z.object({ plate: id, recording: id, from: z.number() }).nullable().default(null),
});

/** The five kinds of step a workflow is made of. */
export const STEP_KINDS = ['agent', 'studio', 'you', 'check', 'workflow'] as const;
/** The shelves of the Workflows page, and `modes`: the ways a new workflow is made, which live under New workflow. */
export const SHELVES = ['setup', 'making', 'research', 'upkeep', 'modes'] as const;
export const workflowKey = workflowKeyField;
const stepId = z.string().regex(/^[a-z0-9-]{1,40}$/);
const opName = z.string().regex(/^[a-z_]{2,60}$/);

/** Something the studio does itself, without an agent: one of its own actions, with its settings. */
export const studioAction = z.object({ op: opName, settings: z.record(z.string(), z.unknown()).default({}) });
/** What the person is asked to do, and the actions of theirs that answer it. */
export const youAsk = z.object({ asks: text(2000), answeredBy: z.array(opName).max(8).default([]) });
/** What a run asks for when it starts. */
export const workflowInput = z.object({
  key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/),
  label: text(120),
  type: z.enum(['count', 'text', 'links', 'images', 'video', 'types', 'peer', 'account', 'source', 'version', 'sheet', 'piece']),
  required: z.boolean().default(false),
  /** A line under the label, saying what to give. */
  hint: text(240).optional(),
  /** Links: what one part of the thing behind the link is called, such as "slide". The agent must then say how many there are and how many it could read, and the person is told when some were not. */
  parts: text(40).optional(),
});
export const step = z.object({
  id: stepId,
  kind: z.enum(STEP_KINDS),
  title: text(120),
  /** What the step does, in one line, shown on its node. */
  says: text(300),
  /** Agent and check: the words the agent gets, with {placeholders}. */
  instructions: text(20000).optional(),
  /** Kept so steps saved before playbooks and knowledge had their own lists still read: these were playbook keys. */
  uses: z.array(z.string().regex(/^[a-z0-9-]{2,60}$/)).max(20).optional(),
  /** The playbooks the step follows. */
  playbooks: z.array(z.string().regex(/^[a-z0-9-]{2,60}$/)).max(20).optional(),
  /** Agent and check: the skills from outside the studio it follows, by key, read with skill_get. */
  skills: z.array(z.string().regex(/^[a-z0-9-]{2,60}$/)).max(10).optional(),
  /** The brand knowledge the step reads, by key (see knowledge.ts), besides what its words call as {brand.key}. */
  reads: z.array(z.string().regex(/^[a-z0-9-]{2,40}$/)).max(20).optional(),
  /** What the step adds, and where it lands: 'brand:competitors', 'backlog', 'studio', 'workflows'. */
  writes: z.array(z.object({ what: text(120), to: text(60) })).max(8).optional(),
  /** Who runs it: a set model, an agent other than the one that made the work, or nothing for the person's default. */
  model: z.union([z.object({ provider: z.enum(['claude', 'codex', 'antigravity']), model: text(80).default(''), effort: text(30).default('') }), z.literal('other-agent')]).nullable().optional(),
  /** The Studio view the step belongs to. */
  view: z.enum(['board', 'drafts', 'edit', 'final']).optional(),
  action: studioAction.optional(),
  ask: youAsk.optional(),
  /** Check: the earlier step a send back returns to, and how many times it may. */
  backTo: stepId.optional(),
  tries: z.number().int().min(1).max(9).optional(),
  /** Workflow: the workflow to run, or 'by-format' to pick the one that fits each piece. */
  workflow: workflowKey.optional(),
  /** The piece moves to this stage when the step starts. */
  stage: z.enum(STAGES).optional(),
  /** The result is kept, so running the workflow again skips this step. */
  keep: z.boolean().optional(),
  /** Not in the line of steps: it runs each time the person presses Act on their comments, then the run goes back to where it waited. */
  on: z.enum(['comments']).optional(),
});
/**
 * A role a workflow needs filled from Brand: a named slot, never a particular asset. Which asset fills it is chosen
 * for each piece, when it is made.
 */
export const workflowRole = z.object({
  key: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: text(80),
  /** The kind of Brand asset it takes. */
  kind: z.enum(ASSET_KINDS),
  /** What it is for in this format, in a sentence. */
  for: text(300).default(''),
  required: z.boolean().default(false),
  /** How many assets it can take. */
  count: z.number().int().min(1).max(6).default(1),
});
/** What fills one role on one piece: assets from Brand, one to be made new, or nothing because it was skipped. */
export const rolePick = z.object({
  assetIds: z.array(id).max(6).default([]),
  /** A new asset to make for it, in the person's or the agent's words. Empty when none is asked for. */
  make: text(300).default(''),
  skipped: z.boolean().default(false),
  why: text(300).default(''),
  by: z.enum(['you', 'agent']).default('you'),
});
export const workflow = z.object({
  key: workflowKey,
  title: text(160),
  purpose: text(400),
  shelf: z.enum(SHELVES),
  fits: z.object({ formats: z.array(format).optional(), platforms: z.array(platform).optional() }).default({}),
  inputs: z.array(workflowInput).max(12).default([]),
  /** The roles it needs filled from Brand. Steps name a role as {role.<key>}; the pick is made per piece. */
  roles: z.array(workflowRole).max(12).default([]),
  steps: z.array(step).min(1).max(40),
  /** What it was made from, and that one's revision then: the studio's default of the same key for a brand's own
   * version of a default, or the workflow a copy was made of. */
  from: z.object({ key: workflowKey, rev: z.number().int() }).nullable().default(null),
  /** Ships with the studio: read-only, cloneable. */
  shipped: z.boolean().default(false),
  /** An agent's change waiting for the person: a whole new list of steps, and why. */
  proposal: z.object({
    steps: z.array(step).min(1).max(40), reason: text(600), by: text(160).default(''), at: iso, rev: z.number().int(), threadId: id.nullable().default(null),
  }).nullable().default(null),
  changeNote: text(600).default(''),
  /** Drafted from a prompt and not saved yet: shown to the person, never in force. `learned` is what the agent
   * took from the examples, and `marks` says of each step whether it is the same as the default it started from. */
  draft: z.boolean().default(false),
  learned: z.array(text(400)).max(12).default([]),
});

const stepResult = z.object({
  text: text(20000).default(''),
  made: z.array(z.object({ kind: text(40), id })).max(200).default([]),
  verdict: z.enum(['pass', 'back']).optional(),
  reason: text(600).optional(),
});
/** One pass of a workflow over a piece, or over the brand for research. It keeps the steps as they were when it started. */
export const workflowRun = z.object({
  workflowKey,
  title: text(160),
  steps: z.array(step).min(1).max(40),
  target: z.object({ workspaceId: id, projectId: id.optional(), conceptId: id.optional(), peerId: id.optional(), accountId: id.optional() }),
  inputs: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(['running', 'waiting', 'done', 'failed', 'stopped']),
  /** The step running or waiting. */
  at: stepId.nullable().default(null),
  states: z.record(z.string(), z.object({
    status: z.enum(['todo', 'running', 'waiting', 'done', 'failed', 'skipped']),
    tries: z.number().int().min(0).default(0),
    startedAt: z.number().optional(),
    endedAt: z.number().optional(),
    messageId: id.optional(),
    /** The studio job a studio step waits on: joining the shots, laying a recording. */
    jobId: id.optional(),
    result: stepResult.optional(),
    error: text(600).optional(),
    kept: z.boolean().optional(),
    /** What the step read from Brand when it started: each kind of knowledge, and the version of every record in it. */
    read: z.array(z.object({ key: text(40), ids: z.array(z.object({ id, rev: z.number().int() })).max(80) })).max(20).optional(),
    /** The playbooks it followed, each at the version in force then. */
    followed: z.array(z.object({ key: text(60), version: text(80) })).max(20).optional(),
    /** The skills it named, each at the version in force, and whether its agent asked for it: the studio records it. */
    skills: z.array(z.object({
      key: text(60), rev: z.number().int(), commit: text(80).default(''), state: z.enum(['read', 'unread', 'off']),
      readAt: z.number().optional(), files: z.array(text(300)).max(80).default([]),
    })).max(10).optional(),
    /** Who ran it. */
    used: z.object({ provider: text(40), model: text(80).default(''), effort: text(30).default('') }).optional(),
  })).default({}),
  parent: z.object({ runId: id, stepId }).optional(),
  /** Where its agent turns happen when it has no piece: the page its button is on. */
  place: text(120).optional(),
  provider: z.enum(['claude', 'codex', 'antigravity']).optional(),
  model: text(80).optional(),
  effort: text(30).optional(),
});

/** How an agent knows a thing it put on a breakdown: it saw it, heard it, read it, the studio measured it, the person said it, the person gave it what it could not read itself, or it is the agent's own reading. */
/** What a workflow may take from an item on a breakdown. */
export const USES = ['', 'format', 'example', 'kept'] as const;
export const BASES = ['seen', 'heard', 'read', 'measured', 'told', 'given', 'inferred'] as const;
const slug = z.string().regex(/^[a-z0-9-]{1,40}$/);
export const breakdownItem = z.object({
  id: slug,
  group: slug,
  /** A point in words, a real frame or picture, a sticky about another item, a question for the person, or something that could not be read. */
  kind: z.enum(['point', 'frame', 'sticky', 'question', 'gap']),
  title: text(160).default(''),
  text: text(1500).default(''),
  /** A real frame, screenshot or picture from the content: never one that was made. */
  media: id.nullable().default(null),
  /** Seconds into a video, and where the stretch ends. */
  at: z.number().min(0).nullable().default(null),
  to: z.number().min(0).nullable().default(null),
  basis: z.enum(BASES).default('inferred'),
  /**
   * What a workflow may take from it: `format` carries over to anything made later, `example` belongs to this one piece
   * and is kept as evidence only, `kept` is a particular the person chose to keep. Empty when it is neither.
   */
  use: z.enum(USES).default(''),
  /** The item this one is about: an arrow is drawn to it. */
  about: slug.nullable().default(null),
  /** Where on that item's picture the arrow lands, as a share of its width and height. */
  spot: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).nullable().default(null),
  /** A question: answers to pick from, and what the person answered. */
  options: z.array(text(200)).max(8).default([]),
  answer: text(1500).default(''),
  /** The answer has been handed to the agent. */
  answerSent: z.boolean().default(false),
});
/** A source as it shows on a breakdown: what the studio read, numbers included, and what it could not. */
export const breakdownSource = z.object({
  id, title: text(500).default(''), url: text(1000).default(''), account: text(200).default(''), platform: text(80).default(''), kind: text(40).default(''), status: text(40).default(''),
  durationSec: z.number().nullable().default(null), thumb: id.nullable().default(null), problem: text(600).default(''),
  stats: z.object({ views: z.number().nullable().default(null), likes: z.number().nullable().default(null), comments: z.number().nullable().default(null), shares: z.number().nullable().default(null), saves: z.number().nullable().default(null) }).prefault({}),
  timesUsual: z.number().nullable().default(null), missing: z.array(text(300)).default([]), needsSignIn: z.boolean().default(false),
});
/**
 * One go at making a new workflow with a mode: what the person gave, the breakdown the mode's agent laid out before
 * drafting, the person's comments on it, and the draft it led to. Nothing here is a workflow until the draft is saved.
 */
export const breakdown = z.object({
  runId: id.nullable().default(null),
  modeKey: workflowKeyField,
  modeTitle: text(160).default(''),
  given: z.object({ wanted: text(4000).default(''), text: z.record(z.string(), text(4000)).default({}), links: z.array(text(1000)).max(12).default([]), media: z.array(id).max(60).default([]) }).prefault({}),
  /** The mode as it stood when this started: its version and its steps, kept so the record reads the same after the mode is changed or removed. */
  mode: z.object({ version: text(80).default(''), rev: z.number().int().nullable().default(null), shipped: z.boolean().default(false), steps: z.array(step).max(40).default([]) }).nullable().default(null),
  /**
   * When what was given is made of parts (the slides of a carousel): how many there are and how many were read, as
   * the agent has to say each time, with what the studio itself holds. `total` is null when nobody could tell.
   */
  parts: z.object({
    unit: text(40), total: z.number().int().min(0).nullable().default(null), read: z.number().int().min(0).default(0),
    declared: z.boolean().default(false), uploads: z.number().int().default(0), held: z.number().int().default(0),
  }).nullable().default(null),
  /** What was studied, in a few words, and the reading in short. */
  title: text(200).default(''),
  summary: text(1500).default(''),
  /** The sources the studio read for it. Their numbers come from those records, never from the agent. */
  sources: z.array(id).max(12).default([]),
  groups: z.array(z.object({ id: slug, title: text(80), says: text(300).default('') })).max(12).default([]),
  items: z.array(breakdownItem).max(160).default([]),
  comments: z.array(z.object({
    id: slug, itemId: slug.nullable().default(null), text: text(2000), at: iso,
    state: z.enum(['pending', 'acting', 'done']).default('pending'), round: z.number().int().nullable().default(null),
    outcome: z.enum(['', 'done', 'no-change']).default(''), outcomeNote: text(600).default(''),
    /** What the person gave for something that could not be read: words they pasted, files they attached, links. It waits and is acted on like any comment. */
    gave: z.object({ text: text(60000).default(''), media: z.array(id).max(24).default([]), links: z.array(text(1000)).max(8).default([]) }).nullable().default(null),
  })).max(300).default([]),
  rounds: z.array(z.object({
    n: z.number().int(), commentIds: z.array(slug).max(300), answers: z.number().int().default(0),
    status: z.enum(['acting', 'done', 'stopped']), startedAt: iso, endedAt: iso.default(''), messageId: id.nullable().default(null), summary: text(600).default(''),
    /** The canvas as it stood before this round changed it. */
    before: z.object({
      title: text(200).default(''), summary: text(1500).default(''),
      groups: z.array(z.object({ id: slug, title: text(80), says: text(300).default('') })).max(12).default([]), items: z.array(breakdownItem).max(160).default([]),
    }).nullable().default(null),
  })).max(200).default([]),
  /** How many times the agent has laid the breakdown out or changed it. */
  laid: z.number().int().default(0),
  /** How many questions the agent is asking in the conversation right now. The conversation is opened for the person. */
  asking: z.number().int().min(0).default(0),
  /** The person said the breakdown is right and asked for the draft. */
  approvedAt: iso.default(''),
  /** The key the draft is saved under, and what became of it. */
  draftKey: workflowKeyField.nullable().default(null),
  outcome: z.enum(['', 'saved', 'dropped']).default(''),
  /** The workflow the draft was saved as. This breakdown is then the record of how that workflow was made. */
  workflowId: id.nullable().default(null),
  /** The format to study this is a study of, the format it grounds or starts from, and the format knowledge the draft step wrote. */
  studyId: id.nullable().default(null),
  formatFrom: workflowKeyField.nullable().default(null),
  format: z.object({
    name: text(160).default(''), kind: z.enum(['', ...FORMAT_KINDS]).default(''), works: text(800).default(''), why: text(1500).default(''),
    shape: z.array(z.object({ when: text(60).default(''), what: text(400) })).max(14).default([]),
  }).nullable().default(null),
  /** Written when the draft is saved: the sources as the studio read them then, so the record does not depend on them staying. */
  kept: z.object({
    at: iso, from: text(200).default(''), sources: z.array(breakdownSource).max(12).default([]),
    /** The conversation the person and the agent had over the breakdown, as it stood when the format was saved. */
    talk: z.array(z.object({ who: z.enum(['you', 'agent']), by: text(160).default(''), text: text(8000), at: iso })).max(300).default([]),
  }).nullable().default(null),
});

/** The six kinds of post a format makes. Formats are grouped by these on screen. */
/** Where a format came from, always shown: the studio wrote it, a study of real posts made it, or the person described it. */
export const FORMAT_ORIGINS = ['shipped', 'studied', 'described'] as const;

/**
 * The knowledge half of a format: what makes it work. Its other half is the workflow of the same key, which is how it
 * is made. Neither is saved without the other. For a format the studio ships, a brand's record under that key holds
 * only what the brand may set: whether it is on, and what counts as it.
 */
export const contentFormat = z.object({
  key: workflowKeyField,
  name: text(160),
  /** The kind of post it makes, or '' when an older workflow never said and the person has not been asked yet. */
  kind: z.enum(['', ...FORMAT_KINDS]).default(''),
  /** What makes it work, in a sentence or two. */
  works: text(800).default(''),
  /** Why we think it performed (studied), or why this usually works (shipped, described). */
  why: text(1500).default(''),
  /** What worked for accounts like this one, from the real posts a shipped format was grounded in. */
  worked: text(1500).default(''),
  /** How it unfolds, in order. */
  shape: z.array(z.object({ when: text(60).default(''), what: text(400) })).max(14).default([]),
  /** What counts as this format: corrections a person kept, read by the next match. */
  counts: z.array(text(300)).max(20).default([]),
  origin: z.enum(FORMAT_ORIGINS).default('described'),
  /** The real posts it rests on, and ordinary ones read to compare. */
  captureIds: z.array(id).max(40).default([]),
  contrastIds: z.array(id).max(8).default([]),
  /** The study it was saved from. */
  breakdownId: id.nullable().default(null),
  /** The format it came from, when a study or a copy started from one. */
  from: workflowKeyField.nullable().default(null),
  /** Switched off: kept, and no idea is matched to it. */
  active: z.boolean().default(true),
  /** A line the studio adds about how it came to be, such as "Set when formats arrived". */
  note: text(300).default(''),
});

/**
 * A format to study: a note that several real posts share a shape no format covers. It is not a format. Ideas that need
 * it wait under it, and become pieces when a study of it saves a format.
 */
export const formatStudy = z.object({
  name: text(160),
  says: text(400).default(''),
  format,
  platform: platform.nullable().default(null),
  captureIds: z.array(id).max(20).default([]),
  status: z.enum(['open', 'studied', 'folded']).default('open'),
  /** The format it became, or was folded into. */
  formatKey: workflowKeyField.nullable().default(null),
  /** The study under way. */
  breakdownId: id.nullable().default(null),
  /** The idea the person started the study from, so they land back on it. */
  fromConceptId: id.nullable().default(null),
  /** The older learned format this note was made from, when formats arrived. */
  recipeId: id.nullable().default(null),
  runId: id.nullable().default(null),
});

export type StepKind = (typeof STEP_KINDS)[number];
export type Shelf = (typeof SHELVES)[number];
export type StudioAction = z.infer<typeof studioAction>;
export type YouAsk = z.infer<typeof youAsk>;
export type Input = z.infer<typeof workflowInput>;
export type Step = z.infer<typeof step>;
export type Workflow = z.infer<typeof workflow>;
export type WorkflowRun = z.infer<typeof workflowRun>;
export type Breakdown = z.infer<typeof breakdown>;
export type BreakdownItem = z.infer<typeof breakdownItem>;
export type BreakdownSource = z.infer<typeof breakdownSource>;

export const KINDS = {
  workspace, account, strategy, proposal, peer, capture, recipe, run, trend, concept, campaign, project,
  boardItem, connector, draft, version, comment, estimate, charge, job, libraryItem, note, suggestion, playbook, skill, slot, checkin,
  plan, record, review, thread, message, startPhoto, screenDemo, recordingTake, soundAsset, workflow, workflowRun, breakdown, contentFormat, formatStudy,
} as const;

export type Kind = keyof typeof KINDS;
export type Data<K extends Kind> = z.infer<(typeof KINDS)[K]>;

export type Doc<K extends Kind = Kind> = {
  id: string;
  kind: K;
  workspaceId: string | null;
  rev: number;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  updatedBy: string;
  data: Data<K>;
};

export type MediaInfo = { id: string; mime: string; bytes: number; name: string; width: number | null; height: number | null; durationSec: number | null; createdAt: string; sources?: string[]; aiPerson?: boolean };
