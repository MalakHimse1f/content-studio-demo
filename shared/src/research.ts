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
