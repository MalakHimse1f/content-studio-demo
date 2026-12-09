// A shipped format the breakdown itself says fits ("Likely format: Talking head, one point"). Before a new format is
// drafted, the person is offered that one instead, so a near-copy of a shipped format is made only when they choose.
import type { Breakdown } from '@studio/shared/domain';

type Named = { key: string; name: string; shipped: boolean; active: boolean };

const plain = (text: string) => ` ${text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
/** Words on the canvas that say which format this is, not just what is in it. */
const SAYS_FORMAT = /\b(likely|looks like|same as|closest|matches|fits)\b[^.]*\bformat\b|\bformat\b\s*[:(-]/i;

/** The shipped format the breakdown names where it says what format this is, if any. The longest name wins. */
export function shippedFit<F extends Named>(b: Pick<Breakdown, 'summary' | 'items'>, formats: F[]): F | undefined {
  const lines = [b.summary, ...b.items.map((i) => `${i.title}. ${i.text}`)].filter((t) => SAYS_FORMAT.test(t)).map(plain);
  if (!lines.length) return undefined;
  return formats
    .filter((f) => f.shipped && f.active && plain(f.name).trim().length > 2)
    .sort((x, y) => y.name.length - x.name.length)
    .find((f) => lines.some((l) => l.includes(plain(f.name))));
}
