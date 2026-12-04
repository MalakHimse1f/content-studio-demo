// When a post's time is not the one it was first given: what it was, and who moved it. So an earlier agent
// reply that names the old time reads as history, not as a contradiction.
import { useEffect, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { fullIn } from './when.ts';

type Slot = Doc<'slot'>;
type Rev = { rev: number; at: string; by: string; data: { at?: string; status?: string } | null; deleted: boolean };
export type Moved = { from: string; firstBy: string; by: string; when: string };

/** The one slot that stands for a piece: the posted one, else the latest time it has. */
export function pieceSlot(slots: Slot[], projectId: string): Slot | undefined {
  const mine = slots.filter((s) => s.data.projectId === projectId && s.data.status !== 'skipped');
  return mine.find((s) => s.data.status === 'posted') ?? mine.sort((a, b) => b.data.at.localeCompare(a.data.at))[0];
}

const known = new Map<string, Moved | null>();

/** Read from the slot's own history, once per change to it. */
export function useMoved(slot: Slot | undefined): Moved | null {
  const key = slot ? `${slot.id}@${slot.rev}` : '';
  const [moved, setMoved] = useState<Moved | null>(() => known.get(key) ?? null);
  useEffect(() => {
    if (!slot || slot.data.status === 'posted') return setMoved(null);
    if (known.has(key)) return setMoved(known.get(key)!);
    let live = true;
    op<Rev[]>('history', { id: slot.id }, slot.workspaceId).then((revs) => {
      const times = revs.filter((r) => !r.deleted && r.data?.at).sort((a, b) => a.rev - b.rev);
      const first = times[0];
      const now = slot.data.at;
      let result: Moved | null = null;
      if (first && first.data!.at !== now) {
        // Who last put it at the time it has now.
        const last = [...times].reverse().find((r, i, all) => r.data!.at === now && all[i + 1]?.data!.at !== now);
        result = { from: first.data!.at!, firstBy: first.by, by: last?.by ?? '', when: last?.at ?? '' };
      }
      known.set(key, result);
      if (live) setMoved(result);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [key]);
  return moved;
}

const who = (by: string) => (by === 'you' ? 'you' : by || 'someone');

/** "Moved by you from Mon, Dec 7 · 6:30 AM (set by Claude)". */
export function MovedNote({ moved, zone }: { moved: Moved | null; zone: string }) {
  if (!moved) return null;
  const first = moved.firstBy && moved.firstBy !== moved.by ? `, where ${who(moved.firstBy)} first put it` : '';
  return <p className="slot-was">Moved by {who(moved.by)} from <s>{fullIn(moved.from, zone)}</s>{first}.</p>;
}
