// Short notices. Changes made by agents outside the app are announced, since nothing else on screen says who did them.
import { useEffect, useSyncExternalStore } from 'react';

import { AGENT_OPS, reportTrouble } from '../agent/trouble.tsx';
import type { OpError } from '../lib/api.ts';
import { onChanges } from '../lib/store.ts';

type Toast = { id: number; text: string; act?: { label: string; run: () => void }; out?: boolean };
let toasts: Toast[] = [];
let next = 1;
const listeners = new Set<() => void>();
const set = (value: Toast[]) => {
  toasts = value;
  for (const l of listeners) l();
};

export function toast(text: string, act?: Toast['act']): void {
  const id = next++;
  set([...toasts.slice(-2), { id, text, act }]);
  setTimeout(() => set(toasts.map((t) => (t.id === id ? { ...t, out: true } : t))), act ? 5600 : 3200);
  setTimeout(() => set(toasts.filter((t) => t.id !== id)), (act ? 5600 : 3200) + 400);
}

/** Says an error. When the action handed work to an agent, the agent says it in the popover, with what to do. */
export const failed = (error: unknown) => {
  const { op, message } = (error ?? {}) as OpError;
  if (op && AGENT_OPS.has(op)) return reportTrouble(op, message);
  toast(message || 'That did not work.');
};

export function useOutsideChanges(): void {
  useEffect(() => onChanges((e) => {
    if (e.actor.type === 'outside') toast(`${e.actor.name.charAt(0).toUpperCase()}${e.actor.name.slice(1)}: ${e.summary.charAt(0).toLowerCase()}${e.summary.slice(1)}`);
  }), []);
}

export function Toasts() {
  const list = useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={`toast${t.out ? ' out' : ''}${t.act ? ' act' : ''}`}>
          <span>{t.text}</span>
          {t.act && <button onClick={t.act.run}>{t.act.label}</button>}
        </div>
      ))}
    </div>
  );
}
