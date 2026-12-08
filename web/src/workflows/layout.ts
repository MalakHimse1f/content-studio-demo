// Where things go on a workflow's canvas: steps stand in one column, top to bottom, and each check draws a loop
// around the steps it can send the run back through. Pure, so it can be tested without a page.
import type { Step, StepKind } from '@studio/shared/domain';

type Box = { x: number; y: number; w: number; h: number };

/** What each kind of step is called on its node, and what it means in a word or two. */
export const KINDS: Record<StepKind, { name: string; means: string }> = {
  agent: { name: 'Agent', means: 'An agent does this step.' },
  studio: { name: 'Studio', means: 'The studio does this itself.' },
  you: { name: 'You', means: 'The run waits for you.' },
  check: { name: 'Check', means: 'An agent checks the work, and can send it back.' },
  workflow: { name: 'Workflow', means: 'Runs another workflow.' },
};

/** A check's loop: the steps from the one it sends back to, through the check itself. Nested loops sit further out. */
export type Loop = { check: string; from: number; to: number; tries: number; depth: number };

export function loopsOf(steps: Array<Pick<Step, 'id' | 'kind' | 'backTo' | 'tries'>>): Loop[] {
  const loops: Loop[] = steps.flatMap((s, to) => {
    if (s.kind !== 'check' || !s.backTo) return [];
    const from = steps.findIndex((x) => x.id === s.backTo);
    return from >= 0 && from < to ? [{ check: s.id, from, to, tries: s.tries ?? 1, depth: 0 }] : [];
  });
  // The shortest go in first; one that overlaps any already placed goes a step further out than all of them.
  const placed: Loop[] = [];
  for (const loop of [...loops].sort((a, b) => a.to - a.from - (b.to - b.from) || a.from - b.from)) {
    const under = placed.filter((p) => p.from <= loop.to && loop.from <= p.to);
    loop.depth = 1 + Math.max(0, ...under.map((p) => p.depth));
    placed.push(loop);
  }
  return loops;
}

/** Room around the loops: how far out each level goes on the left and right, and the label row above and below. */
export const LOOP = { left: 26, right: 74, label: 30, foot: 14, gap: 44 };

/** How much room each step needs above it, for the labels of the loops that start there, and below it, for those that end. */
export function roomOf(count: number, loops: Loop[]): Array<{ above: number; below: number }> {
  return Array.from({ length: count }, (_, i) => ({
    above: (i === 0 ? 0 : LOOP.gap) + loops.filter((l) => l.from === i).length * LOOP.label,
    below: loops.filter((l) => l.to === i).length * LOOP.foot,
  }));
}

/** How far out the widest loop reaches on each side. */
export const reachOf = (loops: Loop[]) => {
  const depth = Math.max(0, ...loops.map((l) => l.depth));
  return { left: depth * LOOP.left, right: depth * LOOP.right };
};

/** The box a loop draws, around the measured nodes. Outer loops start higher and end lower than inner ones that share a step. */
export function loopBox(loop: Loop, loops: Loop[], nodes: Box[]): Box {
  const first = nodes[loop.from]!;
  const last = nodes[loop.to]!;
  const startsWith = loops.filter((l) => l.from === loop.from && l.depth <= loop.depth).length;
  const endsWith = loops.filter((l) => l.to === loop.to && l.depth <= loop.depth).length;
  const x = Math.min(...nodes.slice(loop.from, loop.to + 1).map((n) => n.x)) - loop.depth * LOOP.left;
  const right = Math.max(...nodes.slice(loop.from, loop.to + 1).map((n) => n.x + n.w)) + loop.depth * LOOP.right;
  const y = first.y - startsWith * LOOP.label + 2;
  return { x, y, w: right - x, h: last.y + last.h + endsWith * LOOP.foot + 6 - y };
}

/** Where a check's send-back line runs: from the check's right side up to the right side of the step it returns to. */
export function backLine(loop: Loop, nodes: Box[]): { from: [number, number]; to: [number, number] } {
  const check = nodes[loop.to]!;
  const target = nodes[loop.from]!;
  const x = Math.max(...nodes.slice(loop.from, loop.to + 1).map((n) => n.x + n.w)) + (loop.depth - 1) * LOOP.right + 6;
  return { from: [x, check.y + check.h / 2], to: [x, target.y + target.h / 2] };
}

export const triesLabel = (tries: number) => `up to ${tries} ${tries === 1 ? 'try' : 'tries'}`;
