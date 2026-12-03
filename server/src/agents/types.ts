// One shape for every coding agent the studio can steer. The idea of a driver per provider that
// turns its own protocol into the same events comes from T3 Code (MIT).
import type { ProviderInfo } from '@studio/shared/protocol';

export type ProviderId = ProviderInfo['id'];

export type FailureKind = 'sign_in' | 'limit' | 'other';

export type AgentEvent =
  /** The model is reasoning, or the process is busy before any words arrive. */
  | { type: 'thinking' }
  | { type: 'text'; block: string; delta: string }
  /** The final wording of a block, when the provider sends it whole. */
  | { type: 'text-end'; block: string; text: string }
  /** `output` is what a connected service answered, once the call is over. */
  | { type: 'tool'; callId: string; name: string; title: string; state: 'running' | 'done' | 'failed'; output?: string }
  /** The provider's id for this conversation, so it can be continued after a restart. */
  | { type: 'resume'; token: string };

export type TurnResult = { reason: 'done' | 'stopped' } | { reason: 'failed'; error: string; kind: FailureKind };

/** `plain` when the detail is a sentence for the person rather than a command or a path. */
export type Ask = { title: string; detail: string; plain?: boolean };

export type Attachment = { path: string; mime: string; name: string };

/** The call about to be made: the provider's id for it, and exactly what it asks for. */
export type PaidCall = { id: string; input: unknown };
export type Gate = { ok: true } | { ok: false; reason: string };

/** What a service answered, as text. */
export const outputText = (value: unknown): string => {
  const blocks = Array.isArray(value) ? value : null;
  const words = blocks?.map((b) => (typeof b?.text === 'string' ? b.text : typeof b?.content?.text === 'string' ? b.content.text : '')).join('\n').trim();
  return (words || (typeof value === 'string' ? value : value === undefined || value === null ? '' : JSON.stringify(value))).slice(0, 20_000);
};

export type SessionSpec = {
  cwd: string;
  /** Other folders it may read without asking: the studio's own media. */
  readable: string[];
  /** Added to the agent's instructions for the whole conversation. */
  instructions: string;
  model: string;
  effort: string;
  resume: string;
  mcp: { url: string; key: string };
  /** Extra tool servers of the agent's own that the user switched on for the studio. */
  connectors: string[];
  /** The session is there to look: where the provider can enforce it, nothing on disk changes. */
  lookOnly?: boolean;
  /** Words in, words out: no studio tools, none of its own, nothing from the web. `mcp` is empty. */
  bare?: boolean;
  /** Asks the user. Resolves false if they refuse or the turn is stopped. */
  ask: (ask: Ask) => Promise<boolean>;
  /** Whether a paid generation tool may run now, and why not. It may have to ask the person first. */
  allowPaidTool: (server: string, tool: string, call?: PaidCall) => Promise<Gate>;
};

export interface AgentSession {
  /** Sends one message and resolves when the agent's turn ends. Never rejects. */
  turn(input: { text: string; attachments: Attachment[] }, emit: (event: AgentEvent) => void): Promise<TurnResult>;
  interrupt(): Promise<void>;
  /** Applies a new model or effort to the next turn. False when the session must be reopened for it. */
  configure(model: string, effort: string): Promise<boolean>;
  close(): Promise<void>;
  readonly alive: boolean;
  /** True when it continued the conversation named in `resume`. Otherwise it knows nothing of earlier turns. */
  readonly resumed: boolean;
}

export type ProbeResult = Omit<ProviderInfo, 'id' | 'label' | 'connectors'> & { connectors: string[] };

export interface AgentDriver {
  readonly id: ProviderId;
  readonly label: string;
  /** Looks for the agent on this computer, whether it is signed in, and what it offers. Spends nothing. */
  probe(): Promise<ProbeResult>;
  open(spec: SessionSpec): Promise<AgentSession>;
}

export function failureKind(message: string): FailureKind {
  if (/not logged in|sign[- ]?in required|please run \/login|codex login|authentication_error|401|oauth token/i.test(message)) return 'sign_in';
  if (/usage limit|rate limit|weekly limit|hit your .*limit|quota|429|resource.?exhausted/i.test(message)) return 'limit';
  return 'other';
}
