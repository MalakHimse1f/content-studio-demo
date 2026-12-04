// Sums about sources that the app and the server must agree on.
import type { Data, Doc } from './domain.ts';
import { typeOf } from './posts.ts';

/** How a post did against what is usual for its account: 4.2 means 4.2 times the usual views (or reactions, where views aren't shown). */
export function timesUsual(capture: Data<'capture'>): number | null {
  const figure = capture.baseline?.measure === 'reactions' ? capture.stats.likes : capture.stats.views;
  const usual = capture.baseline?.medianViews ?? 0;
  return figure !== null && usual > 0 ? Math.round((figure / usual) * 10) / 10 : null;
}

/** A post that is words, read from the page rather than watched. */
export const isTextPost = (capture: Data<'capture'>) => capture.kind === 'post' && !capture.video && !capture.transcript.length && Boolean(capture.caption.trim());

/** Words the person pasted in and said an account of theirs wrote. Only the person can say that of pasted words. */
export const theirOwn = (capture: Data<'capture'>) => capture.method === 'user-upload' && capture.ownBy !== null;

export const wasRead = (capture: Data<'capture'>) => capture.status === 'read' || capture.status === 'partial';

/** Who made it, so two posts by one account don't count as two proofs. */
export function maker(capture: Data<'capture'>): string {
  if (capture.account) return capture.account.toLowerCase();
  try {
    return new URL(capture.url).hostname.replace(/^www\./, '');
  } catch {
    return capture.url;
  }
}

/** What a format still lacks before new ideas can rest on it, or '' when it holds up. */
export function formatGap(format: Data<'recipe'>, find: (id: string) => Data<'capture'> | null | undefined): string {
  const read = (ids: string[]) => ids.map(find).filter((c): c is Data<'capture'> => Boolean(c) && wasRead(c!));
  const examples = read(format.captureIds);
  if (examples.length < 3) return 'needs at least three examples that worked';
  if (new Set(examples.map(maker)).size < 2) return 'needs an example from a second account';
  if (!read(format.contrastIds).length) return 'needs an ordinary post to compare against';
  return '';
}

/** How far a run has got with each type it was asked for: ideas saved against the number wanted. */
export function progressOf(run: Data<'run'>, ideas: Array<{ data: Pick<Data<'concept'>, 'format'> }>) {
  const asks = run.asks.length ? run.asks : run.formats.map((type) => ({ type, note: '', count: 0 }));
  return asks.map((a) => ({ type: typeOf(a.type), count: a.count, made: ideas.filter((c) => typeOf(c.data.format) === typeOf(a.type)).length }));
}

const NOUN: Record<string, [string, string]> = {
  text_post: ['text post', 'text posts'], image_post: ['image', 'images'], carousel: ['carousel', 'carousels'],
  short_video: ['short form video', 'short form videos'], long_video: ['long form video', 'long form videos'],
};
/** Progress as a person says it: "1 of 2 text posts, 0 of 1 carousel". */
export const progressInWords = (progress: ReturnType<typeof progressOf>) =>
  progress.map((p) => { const n = p.count || p.made; const [one, many] = NOUN[p.type] ?? [p.type, p.type]; return `${p.count ? `${p.made} of ${p.count}` : p.made} ${n === 1 ? one : many}`; }).join(', ');

/** One address, written however it was pasted: no www, no trailing slash, no #part. */
export function sameAddress(a: string, b: string): boolean {
  const plain = (s: string) => {
    try {
      const u = new URL(s.trim());
      return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
    } catch {
      return s.trim().toLowerCase();
    }
  };
  return plain(a) === plain(b);
}

// ponytail: matched by address only; a link the site redirects elsewhere reads as unread. Compare final URLs if captures start keeping the one asked for.
/** The links a run was pointed at that no source was read from. */
export const unreadLinks = (links: string[], captures: Data<'capture'>[]) => links.filter((l) => !captures.some((c) => wasRead(c) && sameAddress(c.url, l)));

/** The deck's order: the newest run's ideas first, then each earlier run's, then the rest; oldest first within each. */
export function deckOrder<T extends { createdAt: string; data: { runId?: string | null } }>(ideas: T[], runs: Array<{ id: string; data: { startedAt: string } }>): T[] {
  const rank = new Map([...runs].sort((a, b) => b.data.startedAt.localeCompare(a.data.startedAt)).map((r, i) => [r.id, i]));
  const of = (c: T) => rank.get(c.data.runId ?? '') ?? rank.size;
  return [...ideas].sort((a, b) => of(a) - of(b) || a.createdAt.localeCompare(b.createdAt));
}

type Source = { name: string; handle?: string; platform?: string | null };
const plain = (s = '') => s.trim().replace(/^@/, '').toLowerCase();
/** One account, however its name or handle was written. */
export const sameSource = (a: Source, b: Source) =>
  (plain(a.name) !== '' && plain(a.name) === plain(b.name))
  || Boolean(plain(a.handle) && plain(a.handle) === plain(b.handle) && (!a.platform || !b.platform || a.platform === b.platform));
/** The removed source a read post came from, if any. */
export const droppedSource = (dropped: Source[], capture: { account: string; platform: string }) =>
  capture.account ? dropped.find((d) => sameSource(d, { name: capture.account, handle: capture.account, platform: capture.platform })) : undefined;

/** The agent's closing report, split at its "## " headings; anything before the first one is "What happened". */
export function reportSections(text: string): Array<{ title: string; body: string }> {
  const out: Array<{ title: string; body: string }> = [];
  let at = { title: 'What happened', body: '' };
  for (const line of text.split('\n')) {
    const head = /^#{1,4}\s+(.+?)\s*#*$/.exec(line.trim());
    if (head) { if (at.body.trim()) out.push(at); at = { title: head[1]!.replace(/[*_`]/g, ''), body: '' }; }
    else at.body += `${line}\n`;
  }
  if (at.body.trim()) out.push(at);
  return out.map((s) => ({ ...s, body: s.body.trim() }));
}

/** A report as one plain line for a card: no markdown marks, the first sentence, cut short with "…". */
export function gist(text: string, most = 140): string {
  const plainText = text.replace(/^#{1,6}\s+.*$/gm, '').replace(/^\s*(?:[-*+>]|\d+[.)])\s+/gm, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
  const first = /^.+?[.!?](?=\s|$)/.exec(plainText)?.[0] ?? plainText;
  return first.length > most ? `${first.slice(0, most - 1).replace(/\s+\S*$/, '')}…` : first;
}
