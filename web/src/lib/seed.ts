// Lets any screen put words in the message box, ready to read and send.
import { useSyncExternalStore } from 'react';

let pending: { text: string } | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

const set = (value: typeof pending) => {
  pending = value;
  for (const l of listeners) l();
};

export const plant = (text: string) => set({ text });
export const taken = () => set(null);
export const useSeed = () => useSyncExternalStore(subscribe, () => pending);
