// Which source is being watched in place, and what it was opened from, so it can grow out of there.
import { useSyncExternalStore } from 'react';

export type Watched = { captureId: string; borrow: string; opener: HTMLElement | null; from: DOMRect | null };

let now: Watched | null = null;
const listeners = new Set<() => void>();

function set(next: Watched | null) {
  now = next;
  for (const l of listeners) l();
}

/** Opens a source over the page the person is on. */
export const watch = (captureId: string, opener: HTMLElement | null, borrow = '') => set({ captureId, borrow, opener, from: opener?.getBoundingClientRect() ?? null });
export const unwatch = () => set(null);
export const watching = () => now;
export const useWatching = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), watching);
