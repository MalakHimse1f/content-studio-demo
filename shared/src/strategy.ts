// The strategy as the app and the agents read it: which version is in force, and what a change would really change.
import type { Data, Doc } from './domain.ts';
import { FORMAT_LABEL, PLATFORM_LABEL } from './labels.ts';

export type Plan = Pick<Data<'strategy'>, 'goal' | 'pillars' | 'cadence' | 'roles'>;

/** The version in force: only a locked one is ever followed. */
export const lockedStrategy = (docs: Doc<'strategy'>[]) => docs.filter((d) => d.data.locked).sort((a, b) => b.data.version - a.data.version)[0] ?? null;
/** A first draft waiting to be locked. */
export const draftStrategy = (docs: Doc<'strategy'>[]) => (docs.some((d) => d.data.locked) ? null : docs[0] ?? null);
export const openProposal = (docs: Doc<'proposal'>[]) => docs.find((d) => d.data.status === 'open') ?? null;

/**
 * A strategy written out line by line. Changes are shown from this, so what the person approves is
 * what would really change, whatever the proposal says about itself.
 */
export function planText(plan: Plan, nameOf: (accountId: string) => string): string {
  const lines = ['## Goal', plan.goal, '## Pillars', ...plan.pillars.flatMap((p) => [`- ${p.name} ${p.share}%${p.note ? `: ${p.note}` : ''}`, ...(p.why ? [`  Why: ${p.why}`] : [])])];
  if (plan.cadence.length) {
    lines.push('## Cadence', ...plan.cadence.map((c) => `- ${nameOf(c.accountId)} on ${PLATFORM_LABEL[c.platform]}: ${c.perWeek} a week${c.formats.length ? ` (${c.formats.map((f) => FORMAT_LABEL[f].toLowerCase()).join(', ')})` : ''}${c.reason ? `. ${c.reason}` : ''}`));
  }
  if (plan.roles.length) lines.push('## Roles', ...plan.roles.map((r) => `- ${nameOf(r.accountId)}: ${r.text}`));
  return lines.join('\n');
}

/** What keeps a plan from being usable, in words. */
export function planProblem(plan: Plan, accounts: ReadonlySet<string>): string {
  if (!plan.goal.trim()) return 'Give the goal in a sentence.';
  if (!plan.pillars.length || plan.pillars.length > 6) return 'Name between one and six pillars.';
  const names = plan.pillars.map((p) => p.name.trim().toLowerCase());
  if (names.some((n) => !n) || new Set(names).size !== names.length) return 'Each pillar needs its own name.';
  const total = plan.pillars.reduce((sum, p) => sum + p.share, 0);
  if (Math.abs(total - 100) > 1) return `Pillar shares must add to 100. These add to ${total}.`;
  if ([...plan.cadence, ...plan.roles].some((c) => !accounts.has(c.accountId))) return 'Cadence and roles must name accounts that exist here (see the workspace overview). Add a missing one with account_save first.';
  const slots = plan.cadence.map((c) => `${c.accountId}/${c.platform}`);
  if (new Set(slots).size !== slots.length) return 'Give each account one cadence line per platform.';
  return '';
}
