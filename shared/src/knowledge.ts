// What the studio knows about a brand, by kind. One registry names every kind, says where it lives on the Brand page,
// reads it from the records that already hold it, and says how a workflow step calls it. The Brand page, the chips on
// a step, the popover behind a chip and "used by" all come from here, so they can never disagree.
// Nothing here stores anything: knowledge stays in its own records (note, peer, recipe, capture, libraryItem, ...).
import type { Data, Doc, Kind, Origin, Workflow } from './domain.ts';
import { FORMAT_KIND_LABEL, isShippedFormat, SHIPPED_FORMATS } from './formats.ts';
import { FORMAT_LABEL, LIBRARY_LABEL, PLATFORM_LABEL } from './labels.ts';
import { draftStrategy, lockedStrategy } from './strategy.ts';

/** Anything that can list records: the server's store, or the web app's copy of it. */
export type Reads = { list<K extends Kind>(kind: K, workspaceId: string): Doc<K>[] };

export type KnowledgeItem = { id: string; rev: number; kind: Kind; title: string; text: string };
export type KnowledgeRead = { items: KnowledgeItem[]; summary: string };

export type KnowledgeKind = {
  key: string;
  name: string;
  /** The section of the Brand page it lives in. */
  section: BrandSection;
  /** What it holds, in one line. */
  says: string;
  /** What an agent calls to read it. */
  tools: string[];
  /** The words a step's `{brand.key}` is filled with: what it is, and how to read it. */
  call: string;
  read(reads: Reads, workspaceId: string): KnowledgeRead;
};

export const BRAND_GROUPS = [
  { name: 'Who we are', sections: ['basics', 'accounts', 'strategy'] },
  { name: 'Sound and look', sections: ['voice', 'look'] },
  { name: 'Assets', sections: ['assets'] },
  { name: 'The field', sections: ['competitors', 'creators'] },
  { name: 'What we have learned', sections: ['formats', 'sources', 'lessons'] },
  { name: 'Notes and preferences', sections: ['notes', 'prefs'] },
] as const;
export type BrandSection = (typeof BRAND_GROUPS)[number]['sections'][number];

export const SECTION_NAME: Record<BrandSection, string> = {
  basics: 'Basics', accounts: 'Accounts', strategy: 'Strategy', voice: 'Voice', look: 'Styles and colors', assets: 'People, products, places',
  competitors: 'Competitors', creators: 'Creators to emulate', formats: 'Content types and formats', sources: 'Sources read', lessons: 'Lessons',
  notes: 'General notes', prefs: 'Preferences',
};
export const BRAND_SECTIONS = BRAND_GROUPS.flatMap((g) => g.sections) as BrandSection[];

const mine = <K extends Kind>(reads: Reads, kind: K, workspaceId: string) => reads.list(kind, workspaceId).filter((d) => d.workspaceId === workspaceId);
const workspaceOf = (reads: Reads, workspaceId: string) => reads.list('workspace', workspaceId).find((w) => w.id === workspaceId) ?? null;
const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const item = (doc: Doc, title: string, text: string): KnowledgeItem => ({ id: doc.id, rev: doc.rev, kind: doc.kind, title, text });
const clip = (words: string, max = 240) => (words.length > max ? `${words.slice(0, max - 1).trimEnd()}…` : words);

/** The notes in force: on, and not waiting for an OK. */
const liveNotes = (reads: Reads, workspaceId: string) => mine(reads, 'note', workspaceId).filter((n) => n.data.active && !n.data.proposed);
const noteItem = (n: Doc<'note'>) => item(n, n.data.title || clip(n.data.text, 80), n.data.text);
export const VOICE_KIND_LABEL: Record<Data<'note'>['voiceKind'], string> = { '': 'Voice note', rule: 'Voice rule', prefer: 'Words to use', avoid: 'Never', good_example: 'Sounds right', bad_example: 'Sounds wrong' };
/** A process note saved from a campaign or a declined idea is a lesson; the rest of "process" is how the team works. */
export const isLesson = (n: Doc<'note'>) => Boolean(n.data.conceptId) || (n.data.topic === 'process' && /campaign|check-in|turned down|declined|lesson/i.test(`${n.data.source} ${n.data.text}`));
export const GENERAL_TOPICS: ReadonlyArray<Data<'note'>['topic']> = ['facts', 'taste', 'process', 'other'];
export const LOOK_TOPICS: ReadonlyArray<Data<'note'>['topic']> = ['visual', 'video'];

const peers = (kind: 'competitor' | 'creator') => (reads: Reads, workspaceId: string): KnowledgeRead => {
  const all = mine(reads, 'peer', workspaceId).filter((p) => p.data.kind === kind && p.data.active);
  return {
    items: all.map((p) => item(p, p.data.name, [p.data.platform ? PLATFORM_LABEL[p.data.platform] : '', p.data.audience ? `${p.data.audience.toLocaleString('en-US')} followers` : '', p.data.summary || p.data.style || p.data.fit].filter(Boolean).join('. '))),
    summary: all.length ? counted(all.length, kind) : `No ${kind}s yet`,
  };
};

export const KNOWLEDGE: KnowledgeKind[] = [
  {
    key: 'basics', name: 'Brand basics', section: 'basics', says: 'The name, website, address, phone and what it sells.',
    tools: ['workspace_overview'], call: 'the brand basics (workspace_overview: name, website, about, address and phone)',
    read: (reads, ws) => {
      const w = workspaceOf(reads, ws);
      if (!w) return { items: [], summary: 'Not set' };
      const lines = [w.data.website, w.data.about, w.data.address, w.data.phone].filter((l) => l.trim());
      return { items: [item(w, w.data.name, lines.join('\n'))], summary: lines.length ? clip(lines.join(' · '), 120) : 'Only a name so far' };
    },
  },
  {
    key: 'accounts', name: 'Accounts', section: 'accounts', says: 'Who posts, where, and how each one sounds.',
    tools: ['workspace_overview', 'read'], call: 'the accounts that post and each one’s voice (workspace_overview)',
    read: (reads, ws) => {
      const all = mine(reads, 'account', ws);
      return {
        items: all.map((a) => item(a, a.data.name, [a.data.role, a.data.platforms.map((p) => `${PLATFORM_LABEL[p.platform]}${p.handle ? ` ${p.handle}` : ''}${p.audience ? `, ${p.audience.toLocaleString('en-US')} ${p.unit}` : ''}`).join('; '), a.data.voice].filter(Boolean).join('\n'))),
        summary: all.length ? counted(all.length, 'account') : 'No accounts yet',
      };
    },
  },
  {
    key: 'strategy', name: 'Strategy', section: 'strategy', says: 'The goal, the pillars and how often each account posts.',
    tools: ['strategy_get'], call: 'the strategy (strategy_get)',
    read: (reads, ws) => {
      const all = mine(reads, 'strategy', ws);
      const now = lockedStrategy(all) ?? draftStrategy(all);
      if (!now) return { items: [], summary: 'No strategy yet' };
      const text = [`Goal: ${now.data.goal}`, `Pillars: ${now.data.pillars.map((p) => `${p.name} ${p.share}%`).join(', ')}`].join('\n');
      return { items: [item(now, now.data.goal, text)], summary: `v${now.data.version}, ${now.data.locked ? 'locked' : 'a draft, not locked yet'}` };
    },
  },
  {
    key: 'voice', name: 'Voice', section: 'voice', says: 'Rules, words to use, words to never use, and lines that sound right or wrong.',
    tools: ['notes_list'], call: 'the voice notes (notes_list, topic voice, and each account’s voice)',
    read: (reads, ws) => {
      const all = liveNotes(reads, ws).filter((n) => n.data.topic === 'voice');
      return { items: all.map((n) => item(n, n.data.title || clip(n.data.text, 80), `${VOICE_KIND_LABEL[n.data.voiceKind]}: ${n.data.text}`)), summary: all.length ? counted(all.length, 'voice note') : 'No voice notes yet' };
    },
  },
  {
    key: 'look', name: 'Styles and colors', section: 'look', says: 'Colors, type and the look they like.',
    tools: ['workspace_overview', 'notes_list', 'library_list'], call: 'the brand’s look (workspace_overview for colors and type under `look`, notes_list topics visual and video, and the brand kit in library_list)',
    read: (reads, ws) => {
      const w = workspaceOf(reads, ws);
      const notes = liveNotes(reads, ws).filter((n) => LOOK_TOPICS.includes(n.data.topic));
      const look = w?.data.look;
      const items: KnowledgeItem[] = [];
      if (w && look && (look.palette.length || look.type || look.notes)) {
        items.push(item(w, 'Colors and type', [look.palette.length ? `Colors: ${look.palette.map((c) => `${c.name ? `${c.name} ` : ''}${c.hex}`).join(', ')}` : '', look.type ? `Type: ${look.type}` : '', look.notes].filter(Boolean).join('\n')));
      }
      items.push(...notes.map(noteItem));
      return { items, summary: items.length ? [look?.palette.length ? counted(look.palette.length, 'color') : '', notes.length ? counted(notes.length, 'look note') : ''].filter(Boolean).join(', ') || 'Type set' : 'Nothing yet' };
    },
  },
  {
    key: 'assets', name: 'Assets', section: 'assets', says: 'People, products and places as sheets, the brand kit, guidelines and references. Called by the name you gave each.',
    tools: ['library_list', 'library_get'], call: 'the Library sheets (library_list, then library_get for each one it needs)',
    read: (reads, ws) => {
      const all = mine(reads, 'libraryItem', ws).filter((l) => l.data.named);
      const approved = all.filter((l) => l.data.approved).length;
      return {
        items: all.map((l) => item(l, l.data.name, `${LIBRARY_LABEL[l.data.kind]}${l.data.approved ? ', approved' : ', a draft'}. ${l.data.description}`.trim())),
        summary: all.length ? `${approved} approved, ${counted(all.length - approved, 'draft')}` : 'No assets yet',
      };
    },
  },
  { key: 'competitors', name: 'Competitors', section: 'competitors', says: 'Businesses that sell the same kind of thing to the same buyers.', tools: ['peer_list'], call: 'the competitors (peer_list)', read: peers('competitor') },
  { key: 'creators', name: 'Creators to emulate', section: 'creators', says: 'Influencers whose structure and pacing are worth borrowing. Never their footage or words.', tools: ['peer_list'], call: 'the creators to emulate (peer_list)', read: peers('creator') },
  {
    key: 'types', name: 'Content types wanted', section: 'formats', says: 'The kinds of posts they want ideas for, and how many of each.',
    tools: ['workspace_overview'], call: 'the content types they want (workspace_overview: postTypes and typeAsks)',
    read: (reads, ws) => {
      const w = workspaceOf(reads, ws);
      const types = w?.data.postTypes ?? [];
      if (!w || !types.length) return { items: [], summary: 'Whatever fits the accounts and strategy' };
      const text = types.map((t) => { const ask = w.data.typeAsks[t]; return `${FORMAT_LABEL[t]}: ${ask?.count ?? 1} a run${ask?.note ? `. “${ask.note}”` : ''}`; }).join('\n');
      return { items: [item(w, types.map((t) => FORMAT_LABEL[t]).join(', '), text)], summary: counted(types.length, 'type') };
    },
  },
  {
    key: 'formats', name: 'Formats', section: 'formats', says: 'The formats this brand makes things in: the ones the studio ships, and its own, studied from real posts or described.',
    tools: ['formats_list', 'format_get'], call: 'the formats this brand has, shipped and its own (formats_list, then format_get for the ones it needs)',
    read: (reads, ws) => {
      const own = mine(reads, 'contentFormat', ws).filter((f) => f.data.active && !isShippedFormat(f.data.key));
      return {
        items: own.map((f) => item(f, f.data.name, `${f.data.kind ? FORMAT_KIND_LABEL[f.data.kind] : 'Kind not said yet'}, ${f.data.origin === 'described' ? 'described by you' : `from ${counted(f.data.captureIds.length, 'post')}`}. ${f.data.works}`)),
        summary: `${SHIPPED_FORMATS.length} shipped${own.length ? `, ${counted(own.length, 'format')} of its own` : ''}`,
      };
    },
  },
  {
    key: 'sources', name: 'Sources read', section: 'sources', says: 'Real posts the studio has read and broken down. Ideas cite them and formats are learned from them.',
    tools: ['captures_list', 'capture_get'], call: 'the sources read (captures_list, then capture_get for the ones it needs)',
    read: (reads, ws) => {
      const all = mine(reads, 'capture', ws);
      return { items: all.slice(-60).reverse().map((c) => item(c, c.data.title || c.data.url, [c.data.account, c.data.analysis?.whyItWorks ?? c.data.analysis?.hook ?? ''].filter(Boolean).join('. '))), summary: all.length ? counted(all.length, 'post') : 'Nothing read yet' };
    },
  },
  {
    key: 'lessons', name: 'Lessons', section: 'lessons', says: 'Why ideas were turned down, and what past campaigns taught.',
    tools: ['concepts_list', 'notes_list'], call: 'why ideas were turned down and what campaigns taught (concepts_list for the reasons, notes_list for the lessons)',
    read: (reads, ws) => {
      const turned = mine(reads, 'concept', ws).filter((c) => c.data.status === 'rejected' && c.data.rejectReason.trim());
      const notes = liveNotes(reads, ws).filter(isLesson);
      const items = [...turned.map((c) => item(c, `“${c.data.title}”`, `Turned down: ${c.data.rejectReason}`)), ...notes.map(noteItem)];
      return { items, summary: items.length ? [turned.length ? counted(turned.length, 'reason') : '', notes.length ? counted(notes.length, 'lesson') : ''].filter(Boolean).join(', ') : 'Nothing learned yet' };
    },
  },
  {
    key: 'notes', name: 'General notes', section: 'notes', says: 'Facts, taste, process and anything else the AI should know.',
    tools: ['notes_list'], call: 'the team notes (notes_list)',
    read: (reads, ws) => {
      const all = liveNotes(reads, ws).filter((n) => GENERAL_TOPICS.includes(n.data.topic) && !isLesson(n));
      return { items: all.map(noteItem), summary: all.length ? counted(all.length, 'note') : 'No notes yet' };
    },
  },
  {
    key: 'never-cite', name: 'Never cite', section: 'prefs', says: 'Competitors and creators you removed. Research never reads, cites or adds them again.',
    tools: ['workspace_overview'], call: 'the competitors and creators they removed (workspace_overview: droppedPeers)',
    read: (reads, ws) => {
      const w = workspaceOf(reads, ws);
      const dropped = w?.data.droppedPeers ?? [];
      return { items: w && dropped.length ? [item(w, dropped.map((d) => d.name).join(', '), 'Research never reads, cites or adds them again.')] : [], summary: dropped.length ? counted(dropped.length, 'removed account') : 'Nobody removed' };
    },
  },
  {
    key: 'preferences', name: 'Preferences', section: 'prefs', says: 'The spending limit, who schedules and who checks finished work.',
    tools: ['workspace_overview'], call: 'how they like the studio to work (workspace_overview: budget and scheduling)',
    read: (reads, ws) => {
      const w = workspaceOf(reads, ws);
      if (!w) return { items: [], summary: '' };
      const spend = w.data.budget.monthlyLimit ? `Spend up to ${w.data.budget.monthlyLimit} ${w.data.budget.unit} a month` : 'No monthly spending limit';
      const who = w.data.scheduling === 'agent' ? 'Agents propose a schedule' : 'Agents ask before scheduling';
      const checks = !w.data.checkBy ? 'Checks are done by the agent that made the work, until you choose' : w.data.checkBy === 'same' ? 'Checks are done by the agent that made the work' : `Checks go to a second agent (${w.data.checkBy})`;
      return { items: [item(w, spend, `${spend}. ${who}. ${checks}.`)], summary: `${spend}. ${who}. ${checks}.` };
    },
  },
];

export const KNOWLEDGE_KEYS = KNOWLEDGE.map((k) => k.key);
export const knowledge = (key: string): KnowledgeKind | undefined => KNOWLEDGE.find((k) => k.key === key);
export const isKnowledge = (key: string) => KNOWLEDGE.some((k) => k.key === key);

/** What every `{brand.key}` in a step's words is filled with. */
export const knowledgeCalls = (): Record<string, string> => Object.fromEntries(KNOWLEDGE.map((k) => [`brand.${k.key}`, k.call]));

/** The knowledge keys a text calls as `{brand.key}`, in the order they first appear. */
export function calledIn(text: string): string[] {
  return [...new Set([...text.matchAll(/\{brand\.([a-z-]+)\}/g)].map((m) => m[1]!))].filter(isKnowledge);
}

export type UsedBy = { workflow: string; workflowTitle: string; stepId: string; stepTitle: string };

/** The steps, in the workflows in force, that call one kind of knowledge. */
export function usedBy(key: string, workflows: Array<Pick<Workflow, 'key' | 'title' | 'steps'>>): UsedBy[] {
  return workflows.flatMap((w) => w.steps.filter((s) => readsOf(s).includes(key)).map((s) => ({ workflow: w.key, workflowTitle: w.title, stepId: s.id, stepTitle: s.title })));
}

/** What a step reads from Brand: what it lists, and anything its words call that it forgot to list. */
export function readsOf(step: { reads?: string[]; instructions?: string }): string[] {
  return [...new Set([...(step.reads ?? []), ...calledIn(step.instructions ?? '')])].filter(isKnowledge);
}

/** The knowledge kinds that live in one section of the Brand page. */
export const kindsIn = (section: BrandSection) => KNOWLEDGE.filter((k) => k.section === section);

/** How much of the brand is filled in, part by part: the meter at the top of Brand. */
export function brandParts(reads: Reads, workspaceId: string): Array<{ section: BrandSection; name: string; state: 'full' | 'half' | 'empty' | 'ask'; missing: string }> {
  const w = workspaceOf(reads, workspaceId);
  const count = (key: string) => knowledge(key)!.read(reads, workspaceId).items.length;
  const waiting = mine(reads, 'note', workspaceId).filter((n) => n.data.proposed);
  const strategies = mine(reads, 'strategy', workspaceId);
  const assets = mine(reads, 'libraryItem', workspaceId);
  const asks = (topics: ReadonlyArray<string>) => waiting.some((n) => topics.includes(n.data.topic));
  const part = (section: BrandSection, state: 'full' | 'half' | 'empty' | 'ask', missing = '') => ({ section, name: SECTION_NAME[section], state, missing });
  const some = (section: BrandSection, n: number, want: number, missing: string, ask = false) => part(section, ask ? 'ask' : n >= want ? 'full' : n > 0 ? 'half' : 'empty', n >= want ? '' : missing);
  return [
    part('basics', w?.data.website.trim() && w.data.about.trim() ? 'full' : w?.data.website.trim() || w?.data.about.trim() ? 'half' : 'empty', 'what it sells, and to whom'),
    some('accounts', count('accounts'), 1, 'no account that posts yet'),
    part('strategy', lockedStrategy(strategies) ? 'full' : strategies.length ? 'ask' : 'empty', strategies.length ? 'the strategy is not locked yet' : 'no strategy yet'),
    some('voice', count('voice'), 3, 'fewer than three voice notes', asks(['voice'])),
    // Colors and type both read is a full look; a note on the look they like does it too.
    some('look', count('look') + (w?.data.look.palette.length && w.data.look.type ? 1 : 0), 2, count('look') ? 'colors or type still to read' : 'no colors, type or look notes yet', asks(LOOK_TOPICS)),
    part('assets', assets.some((a) => !a.data.named || a.data.check) ? 'ask' : assets.some((a) => a.data.kind === 'character') && assets.some((a) => a.data.kind === 'product') ? 'full' : assets.length ? 'half' : 'empty',
      !assets.length ? 'no assets yet' : !assets.some((a) => a.data.kind === 'character') ? 'nobody to put on camera yet' : !assets.some((a) => a.data.kind === 'product') ? 'no product sheet yet' : ''),
    some('competitors', count('competitors'), 3, 'fewer than three competitors'),
    some('creators', count('creators'), 1, 'no creator to emulate yet'),
    some('formats', count('formats') + (count('types') ? 1 : 0), 2, count('types') ? 'no format learned yet' : 'no content types picked yet'),
    some('sources', count('sources'), 3, 'fewer than three posts read'),
    part('lessons', count('lessons') ? 'full' : 'half', ''),
    some('notes', count('notes'), 1, 'no notes yet', asks(GENERAL_TOPICS)),
    part('prefs', 'full'),
  ];
}

// ---- Where a piece of knowledge came from -----------------------------------------------------------------------

const AGENTS = new Set(['claude', 'codex', 'antigravity']);
const hostOf = (url: string) => { try { return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, ''); } catch { return ''; } };

/**
 * A record's source. One saved since sources were kept carries it. An older one is read from what it already
 * holds: who created it, the thread it was saved from, and whether an agent had been reading the web.
 */
export function originOf(doc: Doc): Origin {
  const data = doc.data as { origin?: Origin; threadId?: string | null; fromWeb?: boolean; proposed?: boolean; conceptId?: string | null; source?: string; url?: string; method?: string; check?: boolean };
  if (data.origin) return { at: doc.createdAt, ...data.origin };
  const at = doc.createdAt;
  const byAgent = AGENTS.has(doc.createdBy) || Boolean(data.threadId && doc.createdBy !== 'you');
  if (doc.kind === 'note' && data.conceptId) return { by: 'you', how: 'declined-idea', at };
  if (doc.kind === 'capture') {
    if (data.method === 'user-upload') return { by: 'you', how: 'file', at };
    return byAgent ? { by: 'agent', how: 'workflow', url: data.url, model: doc.createdBy, at } : { by: 'you', how: 'link', url: data.url, at };
  }
  if (byAgent) {
    const web = Boolean(data.fromWeb || data.proposed || data.check || doc.kind === 'peer');
    return { by: 'agent', how: web ? 'website' : doc.kind === 'note' ? 'feedback' : 'workflow', model: doc.createdBy, at, ...(data.url ? { url: data.url } : {}) };
  }
  if (doc.createdBy === 'studio') return { by: 'studio', how: 'workflow', at };
  return { by: 'you', how: 'typed', at };
}

/** A source in words: one line for a row, and a second for the drawer. */
export function originWords(origin: Origin): { icon: 'user' | 'web' | 'flow' | 'link' | 'file' | 'spark'; line: string; detail: string } {
  const who = origin.model ? origin.model.replace(/^./, (c) => c.toUpperCase()) : 'an agent';
  const host = origin.url ? hostOf(origin.url) : '';
  const where = origin.workflow ? `the workflow ${origin.workflow}` : '';
  const step = origin.step ? `Step: ${origin.step}. ` : '';
  const ran = origin.by === 'agent' ? `Run by ${who}.` : '';
  if (origin.how === 'declined-idea') return { icon: 'spark', line: 'Learned from an idea you turned down', detail: 'Saved in the Backlog when you gave the reason.' };
  if (origin.by === 'you') {
    if (origin.how === 'link') return { icon: 'link', line: 'You pasted a link', detail: host };
    if (origin.how === 'file') return { icon: 'file', line: 'You added the file', detail: '' };
    return { icon: 'user', line: 'You typed it', detail: '' };
  }
  if (origin.by === 'studio') return { icon: 'flow', line: where ? `Saved by ${where}` : 'Saved by the studio', detail: step.trim() };
  if (origin.how === 'feedback') return { icon: 'spark', line: 'Saved by an agent from your feedback', detail: `${step}${ran}`.trim() };
  if (origin.how === 'website' || origin.how === 'link') return { icon: 'web', line: `Read from ${host || 'the web'} by ${who}${where ? `, in ${where}` : ''}`, detail: `${step}It read the web, so it waited for your OK.`.trim() };
  if (origin.how === 'file') return { icon: 'file', line: `Read from a file by ${who}${where ? `, in ${where}` : ''}`, detail: step.trim() };
  return { icon: 'flow', line: where ? `Found by ${where}` : `Saved by ${who}`, detail: `${step}${ran}`.trim() };
}

// ---- A version in words, so two versions can be compared ---------------------------------------------------------

const lines = (...parts: Array<string | false | null | undefined>) => parts.filter((p): p is string => Boolean(p && p.trim())).join('\n');

/** The fields of a workspace each part of Brand is kept in, so its history and restore touch nothing else. */
export const WORKSPACE_FIELDS: Record<string, string[]> = {
  basics: ['name', 'kind', 'website', 'about', 'address', 'phone', 'timezone'],
  look: ['look'],
  types: ['postTypes', 'typeAsks'],
  'never-cite': ['droppedPeers'],
  preferences: ['budget', 'scheduling', 'checkBy'],
};

/**
 * What one version of a record says, as plain lines. History compares these, so a save that changed nothing a
 * person can read does not show as a version. `fields` narrows a workspace to one part of Brand.
 */
export function wordsOf(kind: Kind, data: unknown, fields?: string[]): string {
  const d = data as Record<string, any>;
  if (!d) return '';
  switch (kind) {
    case 'note': return lines(d.title, d.text, d.active === false && 'Turned off');
    case 'peer': return lines(d.name, [d.platform ? PLATFORM_LABEL[d.platform as keyof typeof PLATFORM_LABEL] : '', d.handle, d.audience != null ? `${d.audience} followers` : '', d.perWeek != null ? `${d.perWeek} posts a week` : ''].filter(Boolean).join(', '),
      d.summary, d.style && `Style: ${d.style}`, d.fit && `Why: ${d.fit}`, ...(d.worksForThem ?? []).map((w: string) => `Works: ${w}`), d.inUse && 'In use', d.active === false && 'Turned off');
    case 'recipe': return lines(d.name, d.summary, ...(d.skeleton ?? []).map((s: { when: string; what: string }) => `${s.when}: ${s.what}`), ...(d.fixed ?? []).map((f: string) => `Always: ${f}`),
      ...(d.variable ?? []).map((f: string) => `Changes: ${f}`), d.whyItWorks, d.contrast && `Ordinary posts: ${d.contrast}`, ...(d.avoid ?? []).map((f: string) => `Avoid: ${f}`), `${(d.captureIds ?? []).length} examples`, d.active === false && 'Turned off');
    case 'libraryItem': return lines(d.name, d.description, d.promptText && `Prompt words: ${d.promptText}`, ...(d.specs ?? []).map((s: { name: string; value: string }) => `${s.name}: ${s.value}`),
      `${(d.media ?? []).length} pictures`, d.approved ? 'Approved' : 'A draft', d.named === false && 'Not named yet');
    case 'account': return lines(d.name, d.role, ...(d.platforms ?? []).map((p: { platform: keyof typeof PLATFORM_LABEL; handle: string; audience: number | null; unit: string }) => `${PLATFORM_LABEL[p.platform]} ${p.handle}${p.audience != null ? `, ${p.audience} ${p.unit}` : ''}`.trim()), d.voice);
    case 'strategy': return lines(`Goal: ${d.goal}`, ...(d.pillars ?? []).map((p: { name: string; share: number; note: string }) => `${p.name} ${p.share}%${p.note ? `: ${p.note}` : ''}`),
      ...(d.cadence ?? []).map((c: { platform: keyof typeof PLATFORM_LABEL; perWeek: number }) => `${PLATFORM_LABEL[c.platform]}: ${c.perWeek} a week`), d.locked ? 'Locked' : 'A draft');
    case 'capture': return lines(d.title || d.url, d.account, d.analysis?.hook, d.analysis?.whyItWorks);
    case 'concept': return lines(d.title, d.hook, d.rejectReason && `Turned down: ${d.rejectReason}`);
    case 'workspace': {
      const all: Record<string, string> = {
        name: `Name: ${d.name}`, kind: d.kind === 'client' ? 'A client' : 'A brand', website: `Website: ${d.website || 'none'}`, about: `About: ${d.about || 'nothing yet'}`, address: `Address: ${d.address || 'none'}`, phone: `Phone: ${d.phone || 'none'}`,
        timezone: `Time zone: ${d.timezone || 'not set'}`,
        look: lines(`Colors: ${(d.look?.palette ?? []).map((c: { name: string; hex: string }) => `${c.name ? `${c.name} ` : ''}${c.hex}`).join(', ') || 'none'}`, `Type: ${d.look?.type || 'not set'}`, d.look?.notes),
        postTypes: `Types wanted: ${(d.postTypes ?? []).map((t: keyof typeof FORMAT_LABEL) => FORMAT_LABEL[t]).join(', ') || 'whatever fits'}`,
        typeAsks: Object.entries(d.typeAsks ?? {}).map(([t, a]) => `${FORMAT_LABEL[t as keyof typeof FORMAT_LABEL] ?? t}: ${(a as { count: number }).count} a run${(a as { note: string }).note ? `, ${(a as { note: string }).note}` : ''}`).join('\n'),
        droppedPeers: `Never cite: ${(d.droppedPeers ?? []).map((p: { name: string }) => p.name).join(', ') || 'nobody'}`,
        budget: d.budget?.monthlyLimit ? `Spend up to ${d.budget.monthlyLimit} ${d.budget.unit} a month` : 'No monthly spending limit',
        scheduling: d.scheduling === 'ask' ? 'Agents ask before scheduling' : 'Agents propose a schedule',
      };
      return lines(...(fields ?? Object.keys(all)).map((f) => all[f]));
    }
    case 'playbook': return lines(d.title, d.purpose, d.body);
    case 'workflow': return lines(d.title, d.purpose, ...(d.steps ?? []).map((s: Record<string, any>, i: number) => lines(
      `${i + 1}. ${s.title} (${s.kind})`, s.says, s.instructions, s.ask?.asks && `Asks: ${s.ask.asks}`,
      (s.reads ?? []).length > 0 && `Reads: ${s.reads.join(', ')}`, (s.playbooks ?? s.uses ?? []).length > 0 && `Playbooks: ${(s.playbooks ?? s.uses).join(', ')}`,
      s.model && `Model: ${s.model === 'other-agent' ? 'the agent chosen for checks' : [s.model.provider, s.model.model, s.model.effort].filter(Boolean).join(' ')}`,
      ...(s.writes ?? []).map((w: { what: string; to: string }) => `Adds: ${w.what} (${w.to})`), s.workflow && `Runs: ${s.workflow}`, s.backTo && `Sends back to: ${s.backTo}`,
    )));
    default: return JSON.stringify(d, null, 1);
  }
}

export type Version = { rev: number; at: string; by: string; data: unknown };
/** The versions worth showing, newest first: each one that reads differently from the one before it. */
export function versionsOf(kind: Kind, history: Version[], fields?: string[]): Array<Version & { words: string; before: string }> {
  const old = [...history].sort((a, b) => a.rev - b.rev);
  const out: Array<Version & { words: string; before: string }> = [];
  let last: string | null = null;
  for (const v of old) {
    const words = wordsOf(kind, v.data, fields);
    if (words === last) continue;
    out.push({ ...v, words, before: last ?? '' });
    last = words;
  }
  return out.reverse();
}
