// What a claim about "what works" rests on. Strength follows the sources, not the agent's confidence.
import type { Data, Doc } from '@studio/shared/domain';
import { StoreError, type Writer } from '../store/store.ts';
import type { OpContext } from './registry.ts';

export type Strength = Data<'concept'>['strength'];
const RANK: Record<Strength, number> = { thin: 0, promising: 1, strong: 2 };

const readable = (c: Doc<'capture'>) => c.data.status === 'read' || c.data.status === 'partial';

/** Who made it, so two posts by one account don't count as two proofs. */
export function maker(c: Doc<'capture'>): string {
  if (c.data.account) return c.data.account.toLowerCase();
  try {
    return new URL(c.data.url).hostname.replace(/^www\./, '');
  } catch {
    return c.id;
  }
}

/** The most that can be claimed for something resting on these sources. */
export function strongestFor(sources: Array<Doc<'capture'> | null>): Strength {
  const read = sources.filter((c): c is Doc<'capture'> => c !== null && readable(c));
  if (!read.length) return 'thin';
  const studied = new Map(read.filter((c) => c.data.analysis).map((c) => [c.id, maker(c)]));
  return studied.size >= 2 && new Set(studied.values()).size >= 2 ? 'strong' : 'promising';
}

export const capped = (strength: Strength, limit: Strength): Strength => (RANK[strength] > RANK[limit] ? limit : strength);

/** A source an agent is about to lean on: it must be this workspace's, read, and for a video, broken down. */
export function citable(ctx: OpContext, workspaceId: string, captureId: string): Doc<'capture'> {
  const source = ctx.store.get('capture', captureId);
  if (source.workspaceId !== workspaceId) throw new StoreError('invalid', `${captureId} belongs to another workspace.`);
  if (!readable(source)) throw new StoreError('invalid', `Nothing has been read from ${captureId}, so it can't be what this borrows from.`);
  if (source.data.kind === 'video' && (!source.data.analysis || (source.data.video && !source.data.analysis.beats.length))) {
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
