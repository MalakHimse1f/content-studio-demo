// An agent's proposed change to a workflow, as the person reads it: the new steps in their order, with the ones it
// takes out still shown where they were, each marked added, changed, moved, removed or the same.
import type { Step } from '@studio/shared/domain';

export type Mark = 'added' | 'changed' | 'moved' | 'removed' | 'same';
export type Marked = { step: Step; mark: Mark; /** What the step was before, for a changed or removed one. */ was?: Step };

export const MARK_LABEL: Record<Exclude<Mark, 'same'>, string> = { added: 'Added', changed: 'Changed', moved: 'Moved', removed: 'Removed' };

const same = (a: Step, b: Step) => JSON.stringify(a) === JSON.stringify(b);

export function proposalView(before: Step[], after: Step[]): Marked[] {
  const was = new Map(before.map((s) => [s.id, s]));
  const kept = new Set(after.map((s) => s.id));
  // The steps both lists have, in each order: one that stands somewhere else among them has moved.
  const oldOrder = before.filter((s) => kept.has(s.id)).map((s) => s.id);
  const newOrder = after.filter((s) => was.has(s.id)).map((s) => s.id);
  const out: Marked[] = after.map((step) => {
    const old = was.get(step.id);
    if (!old) return { step, mark: 'added' };
    if (!same(old, step)) return { step, mark: 'changed', was: old };
    return { step, mark: oldOrder.indexOf(step.id) === newOrder.indexOf(step.id) ? 'same' : 'moved' };
  });
  // A removed step goes back in just after the step that came before it, if that one is still there.
  before.forEach((step, i) => {
    if (kept.has(step.id)) return;
    const prior = before.slice(0, i).reverse().find((s) => out.some((m) => m.step.id === s.id));
    let at = prior ? out.findIndex((m) => m.step.id === prior.id) + 1 : 0;
    while (at < out.length && out[at]!.mark === 'removed') at++;
    out.splice(at, 0, { step, mark: 'removed', was: step });
  });
  return out;
}

const FIELDS: Array<[keyof Step, string]> = [
  ['kind', 'kind'], ['title', 'title'], ['says', 'what it says'], ['instructions', 'instructions'], ['uses', 'the styles it uses'],
  ['action', 'what the studio does'], ['ask', 'what you are asked'], ['backTo', 'where it sends back to'], ['tries', 'tries'],
  ['workflow', 'the workflow it runs'], ['stage', 'stage'], ['keep', 'whether its result is kept'],
];

/** What changed in a step, in words: "title and instructions". */
export function changedFields(was: Step, now: Step): string[] {
  return FIELDS.filter(([key]) => JSON.stringify(was[key] ?? null) !== JSON.stringify(now[key] ?? null)).map(([, name]) => name);
}

/** Lists words the way the studio writes them: "a", "a and b", "a, b and c". */
export const joined = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
