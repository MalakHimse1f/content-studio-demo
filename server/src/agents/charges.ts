// Every paid call the studio lets through is written down, so an interrupted one is not quietly
// paid for a second time, and a service that charges more than it quoted is caught.
import { createHash } from 'node:crypto';

import type { Data, Doc } from '@studio/shared/domain';
import { dearest } from '@studio/shared/spending';
import type { Store, Writer } from '../store/store.ts';
import { redact } from '../util/redact.js';

type Charge = Doc<'charge'>;

/** After this long an old request is history, not something about to be paid twice. */
const FRESH_MS = 14 * 24 * 60 * 60_000;
/** Fields that differ between two sendings of the same request. */
const PER_SENDING = /^(client_?)?(request|idempotency)_?(id|key)$|^nonce$/i;
/** A failure that says nothing about whether the service took the request. */
export const UNSURE = /time[sd]?[ _-]?out|abort|interrupt|cancell?ed|connection|closed|network|socket|fetch failed|ECONN|EPIPE|\b50[234]\b/i;

const ordered = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(ordered);
  if (typeof value === 'string') return value.trim();
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().filter((k) => !PER_SENDING.test(k)).map((k) => [k, ordered((value as Record<string, unknown>)[k])]));
};

const plain = (name: string) => name.toLowerCase().replace(/^(claude[ _.]?ai|plugin)[ _]/, '').replace(/[^a-z0-9]/g, '');

/** A fingerprint of exactly what was asked for, the same however its fields are ordered. */
export const askedKey = (server: string, tool: string, input: unknown) =>
  createHash('sha256').update(JSON.stringify([plain(server), plain(tool), ordered(input)])).digest('hex').slice(0, 32);

/** The request in the words a person would know it by. */
export function inWords(input: unknown): string {
  const found = (value: unknown, depth: number): string => {
    if (!value || typeof value !== 'object' || depth > 3) return '';
    const fields = value as Record<string, unknown>;
    for (const key of ['prompt', 'text', 'script', 'description', 'title']) if (typeof fields[key] === 'string' && fields[key]) return fields[key] as string;
    for (const inner of Object.values(fields)) {
      const words = found(inner, depth + 1);
      if (words) return words;
    }
    return '';
  };
  return redact(found(input, 0) || JSON.stringify(input ?? {})).replace(/\s+/g, ' ').slice(0, 300);
}

/** What a service says it took, when its answer says so in credits. */
export function chargedIn(output: string): number | null {
  const found = /(?:credits?_?(?:charged|used|spent|deducted|cost)|charged_?credits|cost_?(?:in_?)?credits)\\*["']?\s*[:=]\s*\\*["']?(\d+(?:\.\d+)?)/i.exec(output);
  return found ? Number(found[1]) : null;
}

/** The service answered that it wants a yes first, so nothing was made. */
export const nothingMade = (output: string) => /\\*"status\\*"\s*:\s*\\*"confirmation_required/i.test(output);

const recent = (c: Charge) => Date.now() - Date.parse(c.createdAt) < FRESH_MS;

/** Earlier sendings of the same request whose money may already be gone with nothing to show for it. */
export function sentBefore(store: Store, workspaceId: string | null, asked: string, messageId: string): Charge[] {
  return store.list('charge', workspaceId).filter((c) => c.data.asked === asked && !c.data.repeated && recent(c)
    && (c.data.status === 'unknown' || (c.data.messageId !== messageId && (c.data.status === 'sent' || (c.data.status === 'answered' && !c.data.settled)))));
}

const service = (c: Charge) => c.data.server.replace(/^claude_ai_/, '').replace(/_/g, ' ');
/** In this computer's own time, which is the person's: the studio runs here. */
const when = (c: Charge) => new Date(c.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function repeatQuestion(c: Charge) {
  return {
    plain: true,
    title: 'Send the same paid request again?',
    detail: c.data.status === 'answered'
      ? `“${c.data.what}” was already made by ${service(c)} (${when(c)}), but the work stopped before it was saved. Sending it again pays again.`
      : `“${c.data.what}” was sent to ${service(c)} (${when(c)}) and no answer came back. It may already be made and charged. Sending it again could pay twice.`,
  };
}

export const repeatRefusal = (c: Charge) =>
  `The user did not agree to send this again: the identical request went to ${service(c)} on ${when(c)}${c.data.answer ? ` and was answered: ${c.data.answer.slice(0, 600)}` : ' and no answer was seen, so it may still have been made'}. Look for it with the service's free tools and use what is there. If it truly does not exist, tell the user.`;

/** What the next agent about this thing is told, so it uses what was bought before buying more. */
export function unusedNote(charges: Charge[]): string {
  const lines = charges.slice(-12).map((c) => `- ${c.data.tool} on ${service(c)}, ${when(c)}, “${c.data.what}”: ${c.data.status === 'answered' ? `answered, but the work stopped before it may have been saved: ${c.data.answer.slice(0, 400)}` : c.data.status === 'failed' ? 'failed' : 'no answer was seen; it may still have been made and charged'}`);
  return `Paid requests made earlier about this that may never have been used. Before paying for anything again, look for these with the service's free tools (status, list or history) and use what is there:\n${lines.join('\n')}`;
}

/** Paid requests about the same thing on screen that nobody has seen through. */
export function unused(store: Store, thread: Doc<'thread'>, messageId: string): Charge[] {
  const here = new Set(store.list('thread', thread.workspaceId).filter((t) => t.data.place === thread.data.place).map((t) => t.id));
  return store.list('charge', thread.workspaceId).filter((c) => here.has(c.data.threadId) && c.data.messageId !== messageId && !c.data.settled && c.data.status !== 'failed' && recent(c))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Writes down what came back. Returns a line for the person when the service charged over its quote. */
export function answered(w: Writer, store: Store, charge: Charge, failed: boolean, output: string, stopping: boolean): string {
  const nothing = nothingMade(output);
  const status: Data<'charge'>['status'] = nothing ? 'failed' : !failed ? 'answered' : stopping || !output || UNSURE.test(output) ? 'unknown' : 'failed';
  const charged = nothing ? null : chargedIn(output);
  w.update('charge', charge.id, { status, answer: redact(output).slice(0, 1500), charged });
  const estimate = store.find('estimate', charge.data.estimateId);
  if (!estimate) return '';
  // Nothing was made, so the call it was counted as is given back.
  if (nothing) return w.update('estimate', estimate.id, { calls: Math.max(0, estimate.data.calls - 1) }), '';
  if (charged === null || !/credit/i.test(estimate.data.unit)) return '';
  const total = store.list('charge', estimate.workspaceId)
    .filter((c) => c.data.estimateId === estimate.id && c.id !== charge.id)
    .reduce((sum, c) => sum + (c.data.charged ?? 0), charged);
  const quoted = dearest(estimate.data.items);
  const over = charged > quoted + 0.001 ? `One call charged ${charged} ${estimate.data.unit}, more than the ${quoted} quoted.` : '';
  w.update('estimate', estimate.id, { spent: Math.max(estimate.data.spent, Math.round(total * 1000) / 1000), ...(over ? { over } : {}) });
  return over && !estimate.data.over ? `${over} Nothing more will be spent under that approval.` : '';
}

/**
 * A turn ended. What had no answer stays in doubt; after a turn that ran to its end, what was
 * answered, and what it had been told about from before, counts as seen through.
 */
export function turnEnded(w: Writer, store: Store, thread: Doc<'thread'>, messageId: string, done: boolean): void {
  for (const c of unused(store, thread, messageId)) if (done && c.data.status !== 'sent') w.update('charge', c.id, { settled: true });
  for (const c of store.list('charge', thread.workspaceId)) {
    if (c.data.threadId !== thread.id || c.data.messageId !== messageId) continue;
    if (c.data.status === 'sent') w.update('charge', c.id, { status: 'unknown' });
    else if (done && c.data.status !== 'unknown' && !c.data.settled) w.update('charge', c.id, { settled: true });
  }
}
