// Asking an agent about the thing on screen. The studio keeps a thread behind each thing so the
// agent remembers it; the person never sees or picks one.
import { useMemo, useSyncExternalStore } from 'react';

import type { Doc } from '@studio/shared/domain';
import { onScreen } from '../agent/seeing.ts';
import { choiceFor, type Choice } from './agents.ts';
import { op } from './api.ts';
import { checkerOf } from '@studio/shared/workflows';
import { useDoc, useDocs, useStudio } from './store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { go } from './route.ts';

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

/** Who takes a fresh look: what was picked here, else the agent the person chose for this brand's checks, else the one that answers for the thing. */
export function useReader(workspaceId: string, place: string): [Choice, (c: Choice) => void] {
  const key = `${workspaceId}/${place}#look`;
  const picked = useSyncExternalStore(subscribe, () => picks.get(key));
  const [maker] = useChoice(workspaceId, place);
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const checkBy = useDoc('workspace', workspaceId)?.data.checkBy;
  const choice = useMemo(() => {
    if (picked && providers.some((p) => p.id === picked.provider && p.state === 'ready')) return picked;
    const id = checkerOf(checkBy, maker.provider ?? '', providers.filter((p) => p.state === 'ready').map((p) => p.id));
    const other = providers.find((p) => p.id === id);
    return other ? choiceFor(other, prefs.choice[other.id]) : maker;
  }, [picked, maker, prefs, providers, checkBy]);
  return [choice, (c) => pick(key, c)];
}

type Ask = { text: string; label?: string; attachments?: string[]; looking?: { versionId: string; shotId: string; t: number }; workflow?: { key: string; inputs: Record<string, unknown> } };

/** Every ask carries what is on screen, so “this” means what the person is looking at. A button with a workflow starts it, and the studio runs its steps. */
export const send = (workspaceId: string, place: string, choice: Choice, { workflow, ...ask }: Ask) => {
  const who = { provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined };
  if (workflow) {
    // The run is its own page: the toast opens it, and the Research page lists it.
    return op<{ threadId: string; id: string; title: string }>('run_start', { workspaceId, key: workflow.key, inputs: workflow.inputs, place, label: ask.label, attachments: ask.attachments ?? [], ...who }, workspaceId)
      .then((run) => (toast(`Started “${run.title}”.`, { label: 'See the run', run: () => go('run', run.id) }), run));
  }
  return op<{ threadId: string }>('agent_ask', { workspaceId, place, ...ask, seeing: onScreen() ?? undefined, ...who }, workspaceId);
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
    run: (task: string | Ask & { label: string }, text = '') => send(workspaceId, place, choice, typeof task === 'string' ? { label: task, text } : task).catch(failed),
  };
}

/** The places in a workspace where an agent is working right now. */
export function useBusyPlaces(workspaceId: string): ReadonlySet<string> {
  const threads = useDocs('thread', workspaceId);
  const activity = useStudio((s) => s.activity);
  return useMemo(() => new Set(threads.filter((t) => t.workspaceId === workspaceId && activity.has(t.id)).map((t) => t.data.place)), [threads, activity, workspaceId]);
}
