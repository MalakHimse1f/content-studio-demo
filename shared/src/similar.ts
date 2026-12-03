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

type Idea = { title: string; hook?: string; angle?: string };
const whole = (i: Idea) => `${i.title} ${i.hook ?? ''} ${i.angle ?? ''}`;

export const tooClose = (a: Idea, b: Idea) => likeness(a.title, b.title) >= 0.6 || likeness(whole(a), whole(b)) >= 0.45;
