import { useMemo, useSyncExternalStore } from 'react';

import { useDocs } from './store.ts';

const KEY = 'studio.workspace';
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const saved = () => {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};

export function chooseWorkspace(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // a private window keeps it for this visit only
  }
  for (const l of listeners) l();
}

export function useWorkspace() {
  const all = useDocs('workspace');
  const chosen = useSyncExternalStore(subscribe, saved);
  return useMemo(() => {
    const active = all.filter((w) => w.data.status === 'active');
    return { all, current: all.find((w) => w.id === chosen) ?? active[0] ?? null };
  }, [all, chosen]);
}
