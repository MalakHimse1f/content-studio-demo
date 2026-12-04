// What travels between the server and the web app besides docs.
import type { Doc, MediaInfo } from './domain.ts';

export type Actor =
  | { type: 'user' }
  | { type: 'agent'; provider: string; model: string; threadId: string | null }
  | { type: 'outside'; name: string }
  | { type: 'system' };

export const actorName = (actor: Actor): string =>
  actor.type === 'user' ? 'you'
  : actor.type === 'agent' ? actor.provider
  : actor.type === 'outside' ? actor.name
  : 'studio';

export type Change =
  | { type: 'put'; doc: Doc }
  | { type: 'delete'; id: string; kind: Doc['kind']; workspaceId: string | null };

export type ProviderModel = { id: string; label: string; efforts: string[]; defaultEffort: string };

export type ProviderInfo = {
  id: 'claude' | 'codex' | 'antigravity';
  label: string;
  state: 'checking' | 'ready' | 'sign_in' | 'missing' | 'error';
  detail: string;
  version: string;
  models: ProviderModel[];
  defaultModel: string;
  abilities: string[];
  /** The agent's own extra tool servers, and whether the user lets it use them in the studio. */
  connectors: Array<{ name: string; on: boolean }>;
};

/** Which agent new conversations start with, and the model and effort chosen for each. */
export type AgentPrefs = {
  provider: ProviderInfo['id'] | '';
  choice: Partial<Record<ProviderInfo['id'], { model: string; effort: string }>>;
};

/** Live only: what an agent is doing right now. Drives the typing indicator. */
export type Activity = {
  threadId: string;
  requestId?: string;
  /** Only `thinking` and `writing` come from the model itself; those are the ones that show typing dots. */
  state: 'starting' | 'thinking' | 'writing' | 'tool' | 'working' | 'waiting' | 'idle';
  label: string;
  since: number;
  /** The last time anything was heard from the agent. */
  heardAt: number;
};

export type ServerEvent =
  | { type: 'hello'; seq: number }
  | { type: 'changes'; seq: number; actor: Actor; changes: Change[]; summary: string }
  | { type: 'activity'; activity: Activity }
  | { type: 'media'; media: MediaInfo }
  | { type: 'delta'; threadId: string; messageId: string; part: number; text: string }
  | { type: 'providers'; providers: ProviderInfo[]; prefs: AgentPrefs }
  | { type: 'outside'; name: string; at: number; tool: string };

export type Snapshot = {
  seq: number;
  docs: Doc[];
  media: MediaInfo[];
  providers: ProviderInfo[];
  prefs: AgentPrefs;
  outside: { name: string; at: number } | null;
  activity: Activity[];
};
