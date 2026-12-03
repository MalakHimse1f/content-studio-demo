// Asking an agent about the thing on screen. The studio keeps a thread behind each thing so the
// agent remembers it; the person never sees or picks one.
import { useMemo, useSyncExternalStore } from 'react';

import type { Doc } from '@studio/shared/domain';
import { choiceFor, type Choice } from './agents.ts';
import { op } from './api.ts';
import { useDocs, useStudio } from './store.ts';
import { failed } from '../shell/Toasts.tsx';

/** What the person picked for a thing, kept while the studio is open. */
let picks: ReadonlyMap<string, Choice> = new Map();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const pick = (key: string, choice: Choice) => {
  picks = new Map(picks).set(key, choice);
  for (const l of listeners) l();
};

export function useThread(workspaceId: string, place: string): Doc<'thread'> | null {
  const threads = useDocs('thread', workspaceId);
  return useMemo(
    () => threads.filter((t) => t.workspaceId === workspaceId && t.data.place === place && !t.data.aside).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null,
    [threads, workspaceId, place],
  );
}

/** Who answers for this thing: what was picked, else who answered last, else the default. */
export function useChoice(workspaceId: string, place: string): [Choice, (c: Choice) => void] {
  const key = `${workspaceId}/${place}`;
  const picked = useSyncExternalStore(subscribe, () => picks.get(key));
  const thread = useThread(workspaceId, place);
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const choice = useMemo(() => {
    if (picked && providers.some((p) => p.id === picked.provider && p.state === 'ready')) return picked;
    const wanted = thread?.data.provider ?? prefs.provider;
    const provider = providers.find((p) => p.id === wanted && p.state === 'ready') ?? providers.find((p) => p.state === 'ready');
    return choiceFor(provider, thread && provider?.id === thread.data.provider ? thread.data : provider ? prefs.choice[provider.id] : undefined);
  }, [picked, thread, prefs, providers]);
  return [choice, (c) => pick(key, c)];
}

/** Who takes a fresh look: what was picked, else an agent other than the one that answers for the thing, when there is one. */
export function useReader(workspaceId: string, place: string): [Choice, (c: Choice) => void] {
  const key = `${workspaceId}/${place}#look`;
  const picked = useSyncExternalStore(subscribe, () => picks.get(key));
  const [maker] = useChoice(workspaceId, place);
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const choice = useMemo(() => {
    if (picked && providers.some((p) => p.id === picked.provider && p.state === 'ready')) return picked;
    const other = providers.find((p) => p.state === 'ready' && p.id !== maker.provider);
    return other ? choiceFor(other, prefs.choice[other.id]) : maker;
  }, [picked, maker, prefs, providers]);
  return [choice, (c) => pick(key, c)];
}

export const send = (workspaceId: string, place: string, choice: Choice, ask: { text: string; label?: string; attachments?: string[]; looking?: { versionId: string; shotId: string; t: number } }) => {
  // In a narrow window the pane sits under the page, so bring it up to where the answer will appear.
  if (matchMedia('(max-width: 760px)').matches) document.querySelector('.ctxpane')?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  return op<{ threadId: string }>('agent_ask', { workspaceId, place, ...ask, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, workspaceId);
};

/** For a button that has the agent do something: `label` is what the person sees they asked for. */
export function useTask(workspaceId: string, place: string) {
  const [choice] = useChoice(workspaceId, place);
  const thread = useThread(workspaceId, place);
  const busy = useStudio((s) => Boolean(thread && s.activity.get(thread.id)));
  const messages = useDocs('message', workspaceId);
  const last = thread ? messages.filter((m) => m.data.threadId === thread.id && m.data.role === 'user' && !m.data.queued).at(-1) : undefined;
  const words = last?.data.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ') ?? '';
  return {
    ready: Boolean(choice.provider),
    busy,
    /** What was asked, while it is being worked on. */
    asked: busy ? words : '',
    /** Whether the request being worked on is this button's, not something typed or another button. */
    doing: (label: string) => busy && Boolean(last?.data.parts.some((p) => p.type === 'text' && p.text === label)),
    run: (label: string, text: string) => send(workspaceId, place, choice, { label, text }).catch(failed),
  };
}

/** The places in a workspace where an agent is working right now. */
export function useBusyPlaces(workspaceId: string): ReadonlySet<string> {
  const threads = useDocs('thread', workspaceId);
  const activity = useStudio((s) => s.activity);
  return useMemo(() => new Set(threads.filter((t) => t.workspaceId === workspaceId && activity.has(t.id)).map((t) => t.data.place)), [threads, activity, workspaceId]);
}
