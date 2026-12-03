// Whether two ideas are really the same one, so nothing is pitched twice.

const COMMON = new Set('a an the and or but of to in on for with your you our we they their is are was be it its this that these how why what when who from at as by one into about not no do does make made'.split(' '));

export function stems(text: string): Set<string> {
  return new Set(text.toLowerCase().normalize('NFKD').replace(/\p{M}+/gu, '').split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2 && !COMMON.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ers|er|ed|es|s)$/, '') : w.replace(/s$/, ''))));
}

export function likeness(a: string, b: string): number {
  const [x, y] = [stems(a), stems(b)];
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const word of x) if (y.has(word)) shared++;
  return shared / (x.size + y.size - shared);
}

type Idea = { title: string; topic?: string; hook?: string; angle?: string };
const whole = (i: Idea) => `${i.title} ${i.hook ?? ''} ${i.angle ?? ''}`;

const words = (text = '') => [...stems(text)].sort().join(' ');
const equal = (a?: string, b?: string) => words(a) !== '' && words(a) === words(b);

const TURNS = /\b(no|not|never|don['\u2019]?t|doesn['\u2019]?t|stop|avoid|without)\b/i;

/** Whether a sentence is the person\u2019s own words handed back: nearly all theirs, and nothing turned around. */
export function ownWords(text: string, said: string): boolean {
  const mine = [...stems(text)];
  if (mine.length < 3) return false;
  const theirs = stems(said);
  if (mine.filter((w) => theirs.has(w)).length / mine.length < 0.8) return false;
  if ((text.match(/\d+/g) ?? []).some((n) => !new RegExp(`(?<!\\d)${n}(?!\\d)`).test(said))) return false;
  return TURNS.test(text) === TURNS.test(said);
}

/** The same title or the same opening, whatever the order of the words. */
export const sameIdea = (a: Idea, b: Idea) => equal(a.title, b.title) || equal(a.hook, b.hook);

export const tooClose = (a: Idea, b: Idea) => sameIdea(a, b) || likeness(a.title, b.title) >= 0.6 || likeness(whole(a), whole(b)) >= 0.45
  || likeness(a.topic ?? '', b.topic ?? '') >= 0.6;
