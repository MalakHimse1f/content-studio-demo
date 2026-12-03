// Which source is being watched in place, and what it was opened from, so it can grow out of there.
import { useSyncExternalStore } from 'react';

export type Watched = {
  captureId: string;
  borrow: string;
  /** Gets the focus back. */
  opener: HTMLElement | null;
  /** What it grows out of, and where that was. */
  origin: Element | null;
  from: DOMRect | null;
  /** The shape it will have, when the picture pressed already says; and how far its video had played. */
  ratio: number | null;
  at: number;
};

let now: Watched | null = null;
const listeners = new Set<() => void>();

function set(next: Watched | null) {
  now = next;
  for (const l of listeners) l();
}

/** Opens a source over the page the person is on. */
export function watch(captureId: string, opener: HTMLElement | null, borrow = '', origin: Element | null = opener) {
  const picture = origin?.querySelector('img');
  set({
    captureId, borrow, opener, origin, from: origin?.getBoundingClientRect() ?? null,
    ratio: picture?.naturalWidth ? picture.naturalWidth / picture.naturalHeight : null,
    at: origin?.querySelector('video')?.currentTime ?? 0,
  });
}
export const unwatch = () => set(null);
export const watching = () => now;
export const useWatching = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), watching);
