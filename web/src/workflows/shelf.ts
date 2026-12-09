// The workflows on their shelves, and the small changes a person makes to one of their own. Pure.
import type { Shelf, Step, StepKind } from '@studio/shared/domain';
import type { WorkflowInForce } from '@studio/shared/workflows';

export type Card = {
  key: string; title: string; purpose: string; shelf: Shelf; steps: number; builtIn: boolean; yours: boolean;
  from: { key: string; title: string } | null; updatesAvailable: boolean; proposal: boolean;
};

/** What a workflow's card says: how many steps, the default or this brand's version, what a copy came from, and whether that has moved on. */
export function cardOf(w: WorkflowInForce, all: WorkflowInForce[]): Card {
  const source = w.from && w.from.key !== w.key ? all.find((s) => s.key === w.from!.key) : undefined;
  return {
    key: w.key, title: w.title, purpose: w.purpose, shelf: w.shelf, steps: w.steps.length, builtIn: w.builtIn, yours: w.yours,
    from: source ? { key: source.key, title: source.title } : null,
    updatesAvailable: w.defaultUpdated || Boolean(source && source.rev !== w.from!.rev),
    proposal: Boolean(w.proposal),
  };
}

/** The five shelves of the Workflows page: four hold workflows, the last holds playbooks. */
export const SHELF_TABS = ['setup', 'making', 'research', 'upkeep', 'playbooks', 'skills'] as const;
export type ShelfTab = (typeof SHELF_TABS)[number];
/** Modes have a name and no tab: they live under New workflow. */
export const SHELF_NAME: Record<ShelfTab | 'modes', string> = { setup: 'Setup', making: 'Making', research: 'Research', upkeep: 'Upkeep', playbooks: 'Playbooks', skills: 'Skills', modes: 'Modes' };
export const SHELF_SAYS: Record<ShelfTab, string> = {
  setup: 'Onboarding. What runs when a brand or client is new, and what tops it up later.',
  making: 'The formats this brand makes things in. Each is a pair: what makes it work, and the workflow that makes it.',
  research: 'Jobs that find things out and add to what the brand knows.',
  upkeep: 'Small jobs that keep assets and notes in order. Each was a hidden prompt before.',
  playbooks: 'Shared how-to that many steps read, so it is written once.',
  skills: 'How-to from outside the studio, kept as it was read and pinned. A step follows one only after you add it.',
};

/** The four shelves of workflows, each with the brand's own after the studio's they sit beside. */
export function shelvesOf(all: WorkflowInForce[]): Array<{ shelf: Shelf; name: string; cards: Card[] }> {
  const cards = all.map((w) => cardOf(w, all));
  return (['setup', 'making', 'research', 'upkeep'] as const).map((shelf) => ({
    shelf, name: SHELF_NAME[shelf],
    cards: cards.filter((c) => c.shelf === shelf).sort((a, b) => Number(b.builtIn) - Number(a.builtIn)),
  }));
}

const slug = (words: string) => words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** A key for a new workflow from its title, not taken by any other. */
export function keyFor(title: string, taken: string[]): string {
  const words = slug(title).slice(0, 50).replace(/-+$/, '');
  const stem = words.length >= 2 ? words : `workflow${words ? `-${words}` : ''}`;
  for (let n = 1; ; n++) {
    const key = n === 1 ? stem : `${stem}-${n}`;
    if (!taken.includes(key)) return key;
  }
}

/** An id for a new step, from its title, not used by another step in the list. */
export function stepIdFor(title: string, steps: Step[]): string {
  const stem = (slug(title) || 'step').slice(0, 34).replace(/-+$/, '') || 'step';
  for (let n = 1; ; n++) {
    const id = n === 1 ? stem : `${stem}-${n}`;
    if (!steps.some((s) => s.id === id)) return id;
  }
}

/** A step as it starts out when added: an agent step, with words to replace. */
export function newStep(steps: Step[]): Step {
  return { id: stepIdFor('new step', steps), kind: 'agent', title: 'New step', says: 'Say in one line what this step does.', instructions: 'Say what the agent does in this step.', playbooks: [], reads: [] };
}

/** The same step as another kind: what only the old kind needs goes, and what the new one needs is started. */
export function withKind(step: Step, kind: StepKind, steps: Step[]): Step {
  const { action, ask, backTo, tries, workflow, instructions, uses, playbooks, reads, model, ...rest } = step;
  const next: Step = { ...rest, kind };
  if (kind === 'agent' || kind === 'check') Object.assign(next, { instructions: instructions ?? 'Say what the agent does in this step.', playbooks: playbooks ?? uses ?? [], reads: reads ?? [], ...(model ? { model } : {}) });
  if (kind === 'check') {
    const at = steps.findIndex((s) => s.id === step.id);
    Object.assign(next, { backTo: backTo ?? steps[at - 1]?.id, tries: tries ?? 2 });
  }
  if (kind === 'studio') Object.assign(next, { action: action ?? { op: 'video_join', settings: {} } });
  if (kind === 'you') Object.assign(next, { ask: ask ?? { asks: step.says, answeredBy: [] } });
  if (kind === 'workflow') Object.assign(next, { workflow });
  return next;
}

/** The list with one step moved up (-1) or down (1). */
export function moved(steps: Step[], id: string, by: -1 | 1): Step[] {
  const at = steps.findIndex((s) => s.id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= steps.length) return steps;
  const next = [...steps];
  [next[at], next[to]] = [next[to]!, next[at]!];
  return next;
}

/** The list with a step put in after another, or at the end. */
export function inserted(steps: Step[], step: Step, after?: string): Step[] {
  const at = after ? steps.findIndex((s) => s.id === after) : -1;
  return at < 0 ? [...steps, step] : [...steps.slice(0, at + 1), step, ...steps.slice(at + 1)];
}

/** The list without a step. A check that sent back to it now sends back to the step before, if there is one. */
export function without(steps: Step[], id: string): Step[] {
  const at = steps.findIndex((s) => s.id === id);
  const before = steps[at - 1]?.id;
  return steps.filter((s) => s.id !== id).map((s) => (s.backTo === id ? { ...s, backTo: before } : s));
}
