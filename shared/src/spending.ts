// The arithmetic of approved spending, in one place so the card, the approval and the gate agree.
import type { Data, Doc } from './domain.ts';

type Estimate = Data<'estimate'>;
type Item = { count: number; unitCost: number };

const round = (n: number) => Math.round(n * 1000) / 1000;
export const dearest = (items: Estimate['items']) => Math.max(0, ...items.map((i) => i.unitCost ?? 0));
export const callsAllowed = (e: Estimate) => e.items.reduce((n, i) => n + i.count, 0) + e.retries;

/** The expected total, and the most it could come to: every allowed call at the dearest price. */
export function worstCase(items: Item[], retries: number): { total: number; ceiling: number } {
  const calls = items.reduce((n, i) => n + i.count, 0) + retries;
  return { total: round(items.reduce((sum, i) => sum + i.count * i.unitCost, 0)), ceiling: round(calls * Math.max(...items.map((i) => i.unitCost))) };
}

/** Whether one more call fits: the price of every call let through is set aside before it is made. */
export function roomForOneMore(e: Estimate): boolean {
  if (e.ceiling === null || e.over || e.calls >= callsAllowed(e)) return false;
  if (e.spent > 0 && e.spent >= e.ceiling) return false;
  const each = dearest(e.items);
  return round(Math.max(e.calls * each, e.spent) + each) <= e.ceiling;
}

/** Approvals belong to the month they were given in; they don't carry over. */
export const approvedThisMonth = (e: Doc<'estimate'>, now = new Date()) => (e.data.decidedAt || e.createdAt).startsWith(now.toISOString().slice(0, 7));

/** What this month's approvals have already claimed against the limit. */
export function monthCommitted(estimates: Doc<'estimate'>[], workspaceId: string, unit: string, now = new Date()): number {
  return round(estimates
    .filter((e) => e.workspaceId === workspaceId && e.data.unit.toLowerCase() === unit.toLowerCase() && approvedThisMonth(e, now))
    .reduce((sum, { data }) => {
      if (data.status === 'approved') return sum + Math.max(data.spent, data.ceiling ?? 0);
      // A finished one counts what was reported; with nothing reported, what the calls could have cost.
      if (data.status === 'finished') return sum + (data.spent || data.calls * dearest(data.items));
      return sum;
    }, 0));
}
