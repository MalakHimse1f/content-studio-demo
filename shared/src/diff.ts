// What changed between two versions of a piece of writing, line by line.
export type Line = { type: 'same' | 'add' | 'del' | 'gap'; text: string };

/** Past this many cells, comparing line by line costs more than it tells. */
const MOST = 1_500_000;

export function lineDiff(before: string, after: string): Line[] {
  const x = before.split('\n');
  const y = after.split('\n');
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) head++;
  let tail = 0;
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  const same = (text: string): Line => ({ type: 'same', text });
  return [...x.slice(0, head).map(same), ...middle(x.slice(head, x.length - tail), y.slice(head, y.length - tail)), ...x.slice(x.length - tail).map(same)];
}

function middle(a: string[], b: string[]): Line[] {
  if (a.length * b.length > MOST) {
    const [old, next] = [new Set(a), new Set(b)];
    return [...a.filter((l) => !next.has(l)).map((text): Line => ({ type: 'del', text })), ...b.map((text): Line => ({ type: old.has(text) ? 'same' : 'add', text }))];
  }
  // The longest run of lines both keep, counted from the end.
  const keep = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) keep[i]![j] = a[i] === b[j] ? keep[i + 1]![j + 1]! + 1 : Math.max(keep[i + 1]![j]!, keep[i]![j + 1]!);
  }
  const out: Line[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) out.push({ type: 'same', text: a[i++]! }), j++;
    else if (i < a.length && (j >= b.length || keep[i + 1]![j]! >= keep[i]![j + 1]!)) out.push({ type: 'del', text: a[i++]! });
    else out.push({ type: 'add', text: b[j++]! });
  }
  return out;
}

/** Only what changed, with the heading it sits under, so a long text shows a short change. */
export function changes(before: string, after: string): Line[] {
  const lines = lineDiff(before, after);
  const shown = new Set<number>();
  let heading = -1;
  lines.forEach((line, i) => {
    if (line.type === 'same') {
      if (line.text.startsWith('#')) heading = i;
      return;
    }
    if (!line.text.trim()) return;
    // A change that brings its own heading doesn't sit under the one before.
    if (line.text.startsWith('#')) heading = -1;
    if (heading >= 0) shown.add(heading);
    shown.add(i);
  });
  const out: Line[] = [];
  let last = -1;
  for (const i of [...shown].sort((x, y) => x - y)) {
    if (last >= 0 && lines.slice(last + 1, i).some((l) => l.text.trim())) out.push({ type: 'gap', text: '' });
    out.push(lines[i]!);
    last = i;
  }
  return out;
}
