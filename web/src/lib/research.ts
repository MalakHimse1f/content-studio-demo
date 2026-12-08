// Starting research and knowing where it stands, the same from every button.
import type { Data, Doc } from '@studio/shared/domain';
import { useChoice, useTask } from './ask.ts';
import { op } from './api.ts';
import { useDocs } from './store.ts';
import { failed } from '../shell/Toasts.tsx';

/** What a run is asked for: the types and numbers (the brand's when left out) and this run's steering. */
export type Asked = { asks?: Data<'run'>['asks']; prompt?: string; links?: string[]; images?: string[]; chain?: boolean };

export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export function useResearch(workspaceId: string) {
  const runs = useDocs('run', workspaceId).filter((r) => r.workspaceId === workspaceId).sort((a, b) => b.data.startedAt.localeCompare(a.data.startedAt));
  const [choice, choose] = useChoice(workspaceId, 'backlog');
  const task = useTask(workspaceId, 'backlog');
  const running: Doc<'run'> | null = runs.find((r) => r.data.status === 'running') ?? null;
  return {
    runs,
    running,
    ready: Boolean(choice.provider),
    /** Who does the research, and changing it. */
    choice,
    choose,
    busy: task.busy || running !== null,
    start: (ask: Asked = {}, trigger: 'button' | 'ask' | 'setup' = 'button') =>
      op<{ id: string; runId?: string }>('research_start', { workspaceId, ...ask, trigger, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, workspaceId),
    /** The same types and steering as a run that ended. */
    again: (run: Doc<'run'>) => void op('research_start', {
      workspaceId, asks: run.data.asks.length ? run.data.asks : undefined, prompt: run.data.prompt, links: run.data.links, images: run.data.images,
      trigger: run.data.trigger === 'agent' ? 'button' : run.data.trigger, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined,
    }, workspaceId).catch(failed),
    stop: () => running?.data.threadId && op('agent_stop', { threadId: running.data.threadId }, workspaceId).catch(failed),
  };
}

/** The one pattern the deck is narrowed to, if the person picked one on the way in. */
let narrowed = '';
export const narrowDeck = (trendId: string) => void (narrowed = trendId);
export const deckTrend = () => narrowed;
