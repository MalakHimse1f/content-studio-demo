// The app's copy of the studio. The server pushes every change, so nothing here is ever reloaded by hand.
import { useMemo, useSyncExternalStore } from 'react';

import type { Doc, Kind, MediaInfo } from '@studio/shared/domain';
import type { Activity, AgentPrefs, ProviderInfo, ServerEvent, Snapshot } from '@studio/shared/protocol';

export type State = {
  ready: boolean;
  connected: boolean;
  problem: string;
  docs: ReadonlyMap<string, Doc>;
  media: ReadonlyMap<string, MediaInfo>;
  providers: ProviderInfo[];
  prefs: AgentPrefs;
  activity: ReadonlyMap<string, Activity>;
  outside: { name: string; at: number } | null;
};

let state: State = { ready: false, connected: false, problem: '', docs: new Map(), media: new Map(), providers: [], prefs: { provider: '', choice: {} }, activity: new Map(), outside: null };
const listeners = new Set<() => void>();
const changeListeners = new Set<(event: Extract<ServerEvent, { type: 'changes' }>) => void>();

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

export const getState = () => state;
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));
export const useStudio = <T>(select: (s: State) => T): T => useSyncExternalStore(subscribe, () => select(state));

export function useDocs<K extends Kind>(kind: K, workspaceId?: string | null): Doc<K>[] {
  const docs = useStudio((s) => s.docs);
  return useMemo(() => {
    const found: Doc<K>[] = [];
    for (const doc of docs.values()) if (doc.kind === kind && (workspaceId === undefined || doc.workspaceId === workspaceId || doc.workspaceId === null)) found.push(doc as Doc<K>);
    return found;
  }, [docs, kind, workspaceId]);
}

export const useDoc = <K extends Kind>(kind: K, id: string | null | undefined) =>
  useStudio((s) => {
    const doc = id ? s.docs.get(id) : undefined;
    return doc?.kind === kind ? (doc as Doc<K>) : null;
  });

export const onChanges = (listener: (event: Extract<ServerEvent, { type: 'changes' }>) => void) => (changeListeners.add(listener), () => void changeListeners.delete(listener));

/** Resolves once the server's push has brought a document just made, or after a few seconds without it. */
export const arrived = (id: string) => new Promise<Doc | null>((resolve) => {
  const found = state.docs.get(id);
  if (found) return resolve(found);
  const done = (doc: Doc | null) => { stop(); clearTimeout(timer); resolve(doc); };
  const stop = onChanges(() => { const doc = state.docs.get(id); if (doc) done(doc); });
  const timer = setTimeout(() => done(null), 4000);
});

function apply(event: ServerEvent) {
  if (event.type === 'changes') {
    const docs = new Map(state.docs);
    for (const change of event.changes) {
      if (change.type === 'delete') docs.delete(change.id);
      else if ((docs.get(change.doc.id)?.rev ?? 0) <= change.doc.rev) docs.set(change.doc.id, change.doc);
    }
    set({ docs });
    for (const listener of changeListeners) listener(event);
  } else if (event.type === 'delta') {
    const doc = state.docs.get(event.messageId) as Doc<'message'> | undefined;
    const part = doc?.data.parts[event.part];
    if (!doc || part?.type !== 'text') return;
    const parts = doc.data.parts.slice();
    parts[event.part] = { ...part, text: part.text + event.text };
    set({ docs: new Map(state.docs).set(doc.id, { ...doc, data: { ...doc.data, parts } }) });
  } else if (event.type === 'activity') {
    const activity = new Map(state.activity);
    if (event.activity.state === 'idle') activity.delete(event.activity.threadId);
    else activity.set(event.activity.threadId, event.activity);
    set({ activity });
  } else if (event.type === 'media') set({ media: new Map(state.media).set(event.media.id, event.media) });
  else if (event.type === 'providers') set({ providers: event.providers, prefs: event.prefs });
  else if (event.type === 'outside') set({ outside: { name: event.name, at: event.at } });
}

async function load() {
  const response = await fetch('/api/snapshot');
  if (!response.ok) throw new Error(response.status === 401 ? 'This page is out of date. Reload it.' : `The studio answered ${response.status}.`);
  const snapshot = (await response.json()) as Snapshot;
  set({
    ready: true,
    problem: '',
    docs: new Map(snapshot.docs.map((d) => [d.id, d])),
    media: new Map(snapshot.media.map((m) => [m.id, m])),
    providers: snapshot.providers,
    prefs: snapshot.prefs,
    outside: snapshot.outside,
    activity: new Map(snapshot.activity.map((a) => [a.threadId, a])),
  });
}

/** Listens first and reads second, so nothing that happens in between is lost. */
export function connect(): void {
  let wait = 500;
  const open = () => {
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    let held: ServerEvent[] | null = [];
    socket.onmessage = (message) => {
      const event = JSON.parse(message.data as string) as ServerEvent;
      if (event.type === 'hello') {
        load().then(() => {
          for (const early of held ?? []) if (early.type !== 'delta') apply(early);
          held = null;
          wait = 500;
          set({ connected: true });
        }).catch((error: Error) => {
          set({ problem: error.message });
          socket.close();
        });
      } else if (held) held.push(event);
      else apply(event);
    };
    socket.onclose = () => {
      // Nothing can be claimed about an agent while nothing is being heard from the studio.
      set({ connected: false, activity: new Map() });
      // The studio may have restarted with a new key; loading the page again picks it up.
      if (state.ready) void fetch('/api/snapshot').then((r) => r.status === 401 && location.reload()).catch(() => {});
      else void load().catch((error: Error) => set({ problem: error.message }));
      setTimeout(open, wait);
      wait = Math.min(wait * 2, 5000);
    };
  };
  open();
}
