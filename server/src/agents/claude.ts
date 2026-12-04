// Claude, through the Claude Agent SDK driving the user's own installed `claude` and its sign-in.
// Query setup follows T3 Code's Claude adapter (MIT); CLI discovery and env cleaning come from Playout.
import os from 'node:os';
import path from 'node:path';
import { query, type CanUseTool, type Options, type Query, type SDKMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import fs from 'node:fs';

import type { ProviderModel } from '@studio/shared/protocol';
import { resolveCommand } from '../util/proc.js';
import { inside } from '../util/paths.ts';
import { redact } from '../util/redact.js';
import { commandVersion, Queue } from './util.ts';
import { failureKind, outputText, type AgentDriver, type AgentEvent, type AgentSession, type Attachment, type ProbeResult, type SessionSpec, type TurnResult } from './types.ts';
import { toolCost, unclearAsk } from './paid.ts';

// API keys would bill an account instead of the subscription; the rest belongs to a Claude Code
// session the studio may itself have been started from.
const REMOVED_ENV = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_CHILD_NOTES_DIR', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_EXECPATH', 'CLAUDE_CODE_EFFORT_LEVEL', 'CLAUDE_AGENT_SDK_VERSION', 'CLAUDE_EFFORT', 'CLAUDE_PID',
];
const BUILT_IN = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash', 'WebSearch', 'WebFetch', 'ToolSearch', 'TodoWrite'];
const PROBE_MS = 45_000;

function environment(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !REMOVED_ENV.includes(key.toUpperCase())) env[key] = value;
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';
  return env;
}

/** The program behind the `claude` on PATH. npm shims are unwrapped so it runs without cmd.exe. */
export function claudeExecutable(): string | null {
  const found = resolveCommand(process.env.STUDIO_CLAUDE_PATH ?? 'claude');
  if (!found) return null;
  const target = found.prefixArgs[0] ?? found.file;
  return /\.(exe|[cm]?js)$/i.test(target) || process.platform !== 'win32' ? target : null;
}

/** A connector's tools are named mcp__<server with odd characters replaced>__<tool>. */
export const connectorOf = (tool: string) => /^mcp__(.+?)__(.+)$/.exec(tool);
const isConnector = (tool: string) => tool.startsWith('mcp__') && !tool.startsWith('mcp__studio__');
const slug = (name: string) => name.replace(/[^A-Za-z0-9_-]/g, '_');

function describe(tool: string, input: Record<string, unknown>): string {
  const value = input.command ?? input.file_path ?? input.url ?? input.query ?? input.pattern ?? input.path ?? input.prompt ?? '';
  // The person decides on what is shown, so a command is shown whole, up to what a question holds.
  const text = String(value);
  return text.length > 3000 ? `${text.slice(0, 2900)}
… ${text.length - 2900} more characters` : text;
}

export function permission(spec: SessionSpec, signal: () => AbortSignal | undefined): CanUseTool {
  const allow = (input: Record<string, unknown>) => ({ behavior: 'allow' as const, updatedInput: input });
  const deny = (message: string) => ({ behavior: 'deny' as const, message });
  const asked = async (input: Record<string, unknown>, title: string, detail: string) =>
    (await spec.ask({ title, detail })) ? allow(input) : deny(signal()?.aborted ? 'The user stopped the turn.' : 'The user said no.');
  return async (tool, input, options) => {
    const mcp = connectorOf(tool);
    if (mcp) {
      const [, server, name] = mcp as unknown as [string, string, string];
      if (server === 'studio') return allow(input);
      if (!spec.connectors.some((c) => slug(c) === server)) return deny(`The ${server.replace(/^claude_ai_/, '')} tools are switched off for the studio. The user can switch them on under Agents.`);
      const cost = toolCost(name);
      if (cost === 'free') return allow(input);
      if (cost === 'unclear') {
        const question = unclearAsk(server, name);
        return (await spec.ask(question)) ? allow(input) : deny(signal()?.aborted ? 'The user stopped the turn.' : 'The user said no.');
      }
      const paid = await spec.allowPaidTool(server, name, { id: options?.toolUseID ?? '', input });
      return paid.ok ? allow(input) : deny(paid.reason);
    }
    if (tool === 'WebSearch' || tool === 'WebFetch' || tool === 'ToolSearch' || tool === 'TodoWrite') return allow(input);
    const target = typeof input.file_path === 'string' ? input.file_path : typeof input.path === 'string' ? input.path : null;
    const within = target !== null && (path.resolve(spec.cwd, target) === path.resolve(spec.cwd) || inside(spec.cwd, path.resolve(spec.cwd, target)));
    const reads = within || (target !== null && spec.readable.some((root) => inside(root, path.resolve(spec.cwd, target))));
    if (tool === 'Read' || tool === 'Glob' || tool === 'Grep') return reads || target === null ? allow(input) : asked(input, 'Read a file outside its working folder', describe(tool, input));
    if (tool === 'Edit' || tool === 'Write') return within ? allow(input) : asked(input, 'Change a file outside its working folder', describe(tool, input));
    if (tool === 'Bash') return asked(input, 'Run a command on this computer', describe(tool, input));
    return asked(input, `Use ${tool}`, describe(tool, input));
  };
}

function options(spec: SessionSpec, signal: () => AbortSignal | undefined, executable: string): Options {
  return {
    cwd: spec.cwd,
    env: environment(),
    pathToClaudeCodeExecutable: executable,
    ...(spec.model ? { model: spec.model } : {}),
    ...(spec.effort ? { effort: spec.effort as Options['effort'] } : {}),
    ...(spec.resume ? { resume: spec.resume } : {}),
    systemPrompt: { type: 'preset', preset: 'claude_code', append: spec.instructions, excludeDynamicSections: true },
    tools: spec.bare ? [] : BUILT_IN,
    settingSources: [],
    strictMcpConfig: spec.connectors.length === 0,
    mcpServers: spec.bare ? {} : { studio: { type: 'http', url: spec.mcp.url, headers: { Authorization: `Bearer ${spec.mcp.key}` } } },
    permissionMode: 'default',
    canUseTool: permission(spec, signal),
    includePartialMessages: true,
    thinking: { type: 'adaptive', display: 'summarized' },
  };
}

class ClaudeSession implements AgentSession {
  alive = true;
  readonly resumed: boolean;
  #inbox = new Queue<SDKUserMessage>();
  #query: Query;
  #spec: SessionSpec;
  #emit: ((event: AgentEvent) => void) | null = null;
  #finish: ((result: TurnResult) => void) | null = null;
  #abort: AbortController | null = null;
  #message = '';
  #streamed = new Set<string>();
  /** Blocks of words still arriving, by position in the message. */
  #wording = new Set<number>();
  #tools = new Map<string, { name: string; title: string }>();
  #stderr = '';

  constructor(spec: SessionSpec, executable: string) {
    this.#spec = spec;
    this.resumed = Boolean(spec.resume);
    this.#query = query({
      prompt: this.#inbox,
      options: { ...options(spec, () => this.#abort?.signal, executable), stderr: (line: string) => (this.#stderr = (this.#stderr + line).slice(-4000)) },
    });
    void this.#read();
  }

  async #read() {
    let problem = 'Claude stopped unexpectedly.';
    try {
      for await (const message of this.#query) this.#receive(message);
    } catch (error) {
      problem = (error as Error).message;
    }
    this.alive = false;
    const detail = redact([problem, this.#stderr.trim().slice(-800)].filter(Boolean).join('\n'));
    this.#end(this.#abort?.signal.aborted ? { reason: 'stopped' } : { reason: 'failed', error: detail, kind: failureKind(detail) });
  }

  #receive(message: SDKMessage) {
    if (message.type === 'system' && message.subtype === 'init') {
      this.#emit?.({ type: 'resume', token: message.session_id });
      return;
    }
    // Work a subagent does inside the turn shows as the one tool call that started it.
    if ('parent_tool_use_id' in message && message.parent_tool_use_id) return;
    if (message.type === 'stream_event') {
      const event = message.event;
      if (event.type === 'message_start') {
        // The model has the request and is producing its answer; what kind shows with the first block.
        this.#message = event.message.id;
        this.#wording.clear();
        this.#emit?.({ type: 'thinking' });
      }
      else if (event.type === 'content_block_start') {
        const block = event.content_block;
        if (block.type === 'thinking') this.#emit?.({ type: 'thinking' });
        if (block.type === 'tool_use') this.#tool(block.id, block.name, {});
        if (block.type === 'text') this.#wording.add(event.index);
      } else if (event.type === 'content_block_stop') {
        if (this.#wording.delete(event.index)) this.#emit?.({ type: 'text-end', block: `${this.#message}:${event.index}`, text: '' });
      } else if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') {
          this.#streamed.add(this.#message);
          this.#emit?.({ type: 'text', block: `${this.#message}:${event.index}`, delta: event.delta.text });
        } else if (event.delta.type === 'thinking_delta') this.#emit?.({ type: 'thinking' });
      }
      return;
    }
    if (message.type === 'assistant') {
      message.message.content.forEach((block, index) => {
        if (block.type === 'tool_use') this.#tool(block.id, block.name, block.input as Record<string, unknown>);
        else if (block.type === 'text' && !this.#streamed.has(message.message.id)) this.#emit?.({ type: 'text', block: `${message.message.id}:${index}`, delta: block.text });
      });
      return;
    }
    if (message.type === 'user' && Array.isArray(message.message.content)) {
      for (const block of message.message.content) {
        if (block.type !== 'tool_result') continue;
        const call = this.#tools.get(block.tool_use_id);
        if (call) this.#emit?.({ type: 'tool', callId: block.tool_use_id, ...call, state: block.is_error ? 'failed' : 'done', ...(isConnector(call.name) ? { output: outputText(block.content) } : {}) });
      }
      return;
    }
    if (message.type === 'result') {
      if (this.#abort?.signal.aborted) return this.#end({ reason: 'stopped' });
      if (message.subtype === 'success' && !message.is_error) return this.#end({ reason: 'done' });
      const detail = redact(message.subtype === 'success' ? message.result : [message.subtype, ...(message.errors ?? [])].join('\n'));
      return this.#end({ reason: 'failed', error: detail, kind: failureKind(detail) });
    }
  }

  #tool(callId: string, name: string, input: Record<string, unknown>) {
    const title = describe(name, input) || this.#tools.get(callId)?.title || '';
    this.#tools.set(callId, { name, title });
    this.#emit?.({ type: 'tool', callId, name, title, state: 'running' });
  }

  #end(result: TurnResult) {
    const finish = this.#finish;
    this.#finish = null;
    this.#emit = null;
    finish?.(result);
  }

  async turn(input: { text: string; attachments: Attachment[] }, emit: (event: AgentEvent) => void): Promise<TurnResult> {
    if (!this.alive) return { reason: 'failed', error: 'The Claude session has ended.', kind: 'other' };
    this.#emit = emit;
    this.#abort = new AbortController();
    const content: Array<Record<string, unknown>> = [];
    for (const a of input.attachments) {
      if (/^image\/(png|jpeg|gif|webp)$/.test(a.mime)) content.push({ type: 'image', source: { type: 'base64', media_type: a.mime, data: (await fs.promises.readFile(a.path)).toString('base64') } });
    }
    content.push({ type: 'text', text: input.text });
    const done = new Promise<TurnResult>((resolve) => (this.#finish = resolve));
    this.#inbox.push({ type: 'user', message: { role: 'user', content: content as never }, parent_tool_use_id: null });
    return done;
  }

  async interrupt(): Promise<void> {
    this.#abort?.abort();
    await this.#query.interrupt().catch(() => {});
  }

  async configure(model: string, effort: string): Promise<boolean> {
    if (effort !== this.#spec.effort) return false;
    if (model !== this.#spec.model) {
      await this.#query.setModel(model || undefined);
      this.#spec = { ...this.#spec, model };
    }
    return true;
  }

  async close(): Promise<void> {
    this.alive = false;
    this.#abort?.abort();
    this.#inbox.close();
    this.#query.close();
    this.#end({ reason: 'stopped' });
  }
}

const EFFORT_DEFAULT = 'medium';

export const claudeDriver: AgentDriver = {
  id: 'claude',
  label: 'Claude',
  async probe(): Promise<ProbeResult> {
    const base: ProbeResult = { state: 'missing', detail: '', version: '', models: [], defaultModel: '', abilities: [], connectors: [] };
    const executable = claudeExecutable();
    if (!executable) return { ...base, detail: 'Install Claude Code and sign in: https://claude.com/claude-code' };
    base.version = await commandVersion('claude');
    const inbox = new Queue<SDKUserMessage>();
    const probe = query({ prompt: inbox, options: { cwd: os.tmpdir(), env: environment(), pathToClaudeCodeExecutable: executable, settingSources: [], strictMcpConfig: false, tools: [] } });
    const timer = setTimeout(() => probe.close(), PROBE_MS);
    try {
      void (async () => { try { for await (const _ of probe) { /* the probe sends nothing */ } } catch { /* closed */ } })();
      const [models, account] = await Promise.all([probe.supportedModels(), probe.accountInfo()]);
      const connectors = (await probe.mcpServerStatus().catch(() => [])).filter((s) => s.status === 'connected').map((s) => s.name);
      const list: ProviderModel[] = models.map((m) => ({
        id: m.value,
        label: m.displayName,
        efforts: m.supportsEffort ? [...(m.supportedEffortLevels ?? ['low', 'medium', 'high'])] : [],
        defaultEffort: m.supportsEffort ? EFFORT_DEFAULT : '',
      }));
      const signedIn = Boolean(account.email ?? account.subscriptionType ?? account.apiKeySource ?? account.tokenSource);
      return {
        ...base,
        state: signedIn ? 'ready' : 'sign_in',
        detail: signedIn ? String(account.subscriptionType ?? 'Signed in') : 'Run `claude` in a terminal and use /login.',
        models: list,
        defaultModel: list.find((m) => /sonnet/i.test(m.id + m.label))?.id ?? list[0]?.id ?? '',
        abilities: ['Web search', 'Sees images'],
        connectors,
      };
    } catch (error) {
      const message = redact((error as Error).message);
      return { ...base, state: failureKind(message) === 'sign_in' ? 'sign_in' : 'error', detail: message.slice(0, 300) };
    } finally {
      clearTimeout(timer);
      inbox.close();
      probe.close();
    }
  },
  async open(spec: SessionSpec): Promise<AgentSession> {
    const executable = claudeExecutable();
    if (!executable) throw new Error('Claude Code is not installed.');
    return new ClaudeSession(spec, executable);
  },
};
