// What changed between two versions of a piece of writing, line by line.
export type Line = { type: 'same' | 'add' | 'del' | 'gap'; text: string };

export function lineDiff(before: string, after: string): Line[] {
  const a = before.split('\n');
  const b = after.split('\n');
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
