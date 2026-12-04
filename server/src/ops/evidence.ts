// What a claim about "what works" rests on. Strength follows the sources, not the agent's confidence.
import type { Data, Doc } from '@studio/shared/domain';
import { maker, timesUsual, wasRead } from '@studio/shared/research';
import { StoreError, type Writer } from '../store/store.ts';
import type { OpContext } from './registry.ts';

export type Strength = Data<'concept'>['strength'];
const RANK: Record<Strength, number> = { thin: 0, promising: 1, strong: 2 };

const readable = (c: Doc<'capture'>) => wasRead(c.data);

/** A post counts as proof, for calling an idea strong, when it did at least this many times what is usual for its account. It is a label, never a bar to pitch from. */
export const PROOF = 2;
/** Under this share of its account's usual, a post clearly did badly. */
export const CLEARLY_BAD = 0.5;

/** The most that can be claimed for something resting on these sources. */
export function strongestFor(sources: Array<Doc<'capture'> | null>): Strength {
  const read = sources.filter((c): c is Doc<'capture'> => c !== null && readable(c));
  if (!read.length) return 'thin';
  const proof = read.filter((c) => c.data.analysis && (timesUsual(c.data) ?? 0) >= PROOF);
  return new Set(proof.map((c) => maker(c.data))).size >= 2 ? 'strong' : 'promising';
}

export const capped = (strength: Strength, limit: Strength): Strength => (RANK[strength] > RANK[limit] ? limit : strength);

/** A source an agent is about to lean on: it must be this workspace's, read, and for a video, broken down. */
export function citable(ctx: OpContext, workspaceId: string, captureId: string): Doc<'capture'> {
  const source = ctx.store.get('capture', captureId);
  if (source.workspaceId !== workspaceId) throw new StoreError('invalid', `${captureId} belongs to another workspace.`);
  if (!readable(source)) throw new StoreError('invalid', `Nothing has been read from ${captureId}, so it can't be what this borrows from.`);
  if (source.data.kind === 'video' && !source.data.analysis?.beats.length) {
    throw new StoreError('invalid', `Look at ${captureId} before citing it: capture_frames, then save a breakdown with timed beats using capture_analyze.`);
  }
  return source;
}

/** After a source goes, nothing keeps claiming more than what is left supports. */
export function weaken(w: Writer, workspaceId: string, removed: string): void {
  for (const idea of w.list('concept', workspaceId)) {
    if (!idea.data.inspiredBy.some((i) => i.captureId === removed)) continue;
    const left = idea.data.inspiredBy.map((i) => (i.captureId === removed ? null : (w.list('capture', workspaceId).find((c) => c.id === i.captureId) ?? null)));
    const strength = capped(idea.data.strength, strongestFor(left));
    if (strength !== idea.data.strength) w.update('concept', idea.id, { strength });
  }
}
