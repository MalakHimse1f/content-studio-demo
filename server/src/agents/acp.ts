// Antigravity (Gemini) over the Agent Client Protocol, using T3 Code's ACP client (MIT).
// Session setup, options and permissions follow T3 Code's Antigravity adapter.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Scope from 'effect/Scope';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as AcpClient from 'effect-acp/client';

import type { ProviderModel } from '@studio/shared/protocol';
import { inside } from '../util/paths.ts';
import { redact } from '../util/redact.js';
import { antigravityInstall } from './antigravity-install.js';
import { toolCost, unclearAsk } from './paid.ts';
import { failureKind, outputText, type AgentDriver, type AgentEvent, type AgentSession, type Attachment, type ProbeResult, type SessionSpec, type TurnResult } from './types.ts';

const BRIDGE = fileURLToPath(new URL('../mcp/bridge.ts', import.meta.url));
const REQUEST_MS = 90_000;
const SIGN_IN = /__STUDIO_AUTH_URL__|authenticate the ACP server|sign.?in required|no browser is available/i;

type Client = AcpClient.AcpClient['Service'];
type Running = { client: Client; run: <A, E>(effect: Effect.Effect<A, E>) => Promise<A>; close: () => Promise<void>; init: any };

/** The process can hold the folder for a moment after it is told to stop. */
const discard = (dir: string) => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => {});

const withDeadline = <A, E>(effect: Effect.Effect<A, E>, what: string, ms = REQUEST_MS) =>
  effect.pipe(Effect.timeoutOrElse({ duration: ms, orElse: () => Effect.die(new Error(`Antigravity did not answer ${what}.`)) }));

function explain(error: unknown): string {
  const e = error as { message?: string; errorMessage?: string; data?: unknown; detail?: string };
  const text = [e?.errorMessage ?? e?.message ?? String(error), e?.detail, typeof e?.data === 'string' ? e.data : ''].filter(Boolean).join(' ');
  return redact(text);
}

async function start(cwd: string): Promise<Running> {
  const install = antigravityInstall();
  if (!install.command) throw new Error('Antigravity is not installed.');
  const command = install.command;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-agy-'));
  // Antigravity writes anywhere under the temp folder without asking, so it gets an empty one of its own.
  const env = { ...install.baseEnv, ...install.env, TEMP: temp, TMP: temp, TMPDIR: temp };
  const scope = Effect.runSync(Scope.make());
  const close = async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void)).catch(() => {});
    await discard(temp);
  };
  try {
    const services = await Effect.runPromise(Layer.buildWithScope(NodeServices.layer, scope));
    const build = Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const handle = yield* spawner.spawn(ChildProcess.make(command.file, [...command.prefixArgs, ...install.args], { cwd, env, extendEnv: false }));
      const context = yield* Layer.build(AcpClient.layerChildProcess(handle));
      return Context.get(context, AcpClient.AcpClient);
    });
    const client = await Effect.runPromise(build.pipe(Scope.provide(scope), Effect.provide(services)) as Effect.Effect<Client>);
    const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
    const init = await run(withDeadline(client.agent.initialize({ protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'content-studio', version: '0.1.0' } } as never), 'initialize'));
    await run(withDeadline(client.agent.authenticate({ methodId: install.authMethod } as never), 'sign-in', 30_000));
    return { client, run, close, init };
  } catch (error) {
    await close();
    throw error;
  }
}

type Option = { id: string; category?: string; currentValue?: string; options?: Array<{ value?: string; name?: string; options?: Array<{ value: string; name: string }> }> };
const choices = (option?: Option) => (option?.options ?? []).flatMap((o) => o.options ?? [o as { value: string; name: string }]);
const optionNamed = (options: Option[], id: string) => options.find((o) => o.id === id || o.category === id);

const toolKind: Record<string, string> = { read: 'Read', edit: 'Edit', delete: 'Edit', move: 'Edit', search: 'Grep', execute: 'Bash', fetch: 'WebFetch', think: 'Think' };

/** Antigravity's own tools, under the names the rest of the studio uses. */
const builtIn: Record<string, string> = {
  run_command: 'Bash', view_file: 'Read', list_dir: 'Read', grep_search: 'Grep', find_by_name: 'Glob',
  write_to_file: 'Edit', replace_file_content: 'Edit', multi_replace_file_content: 'Edit',
  search_web: 'WebSearch', read_url_content: 'WebFetch', generate_image: 'image_generation',
};

/** It calls a tool server's tool `mcp_<server>_<tool>`; the studio's names may themselves contain underscores. */
export function toolName(call: { name?: string; title?: string | null; kind?: string }): string | null {
  const raw = call.name ?? /\bmcp_[A-Za-z0-9_-]+/.exec(call.title ?? '')?.[0] ?? '';
  const mcp = /^mcp_(studio|content-studio)_(.+)$/.exec(raw) ?? /^mcp_([^_]+)_(.+)$/.exec(raw);
  if (mcp) return `mcp__${mcp[1]}__${mcp[2]}`;
  return builtIn[raw] ?? (raw || toolKind[call.kind ?? ''] || null);
}

class AcpSession implements AgentSession {
  alive = true;
  resumed = false;
  #agy: Running;
  #spec: SessionSpec;
  #session = '';
  #options: Option[] = [];
  #emit: ((event: AgentEvent) => void) | null = null;
  #block = 0;
  #sinceTool = false;
  #stopping = false;
  #tools = new Map<string, { name: string; title: string }>();
  #primed = false;
  #appends: boolean;

  constructor(agy: Running, spec: SessionSpec) {
    this.#agy = agy;
    this.#spec = spec;
    this.#appends = agy.init?.agentCapabilities?._meta?.antigravity?.systemPrompt?.append === true
      || agy.init?.capabilities?._meta?.antigravity?.systemPrompt?.append === true
      || agy.init?._meta?.antigravity?.systemPrompt?.append === true;
  }

  async register(): Promise<void> {
    const { client, run } = this.#agy;
    await run(client.handleSessionUpdate((n: any) => Effect.sync(() => this.#update(n))));
    await run(client.handleRequestPermission((request: any) => Effect.promise(() => this.#permission(request)) as never));
  }

  #update(notification: { sessionId: string; update: any }) {
    if (notification.sessionId !== this.#session || !this.#emit) return;
    const update = notification.update;
    if (update.sessionUpdate === 'agent_message_chunk' && update.content?.type === 'text') {
      if (this.#sinceTool) this.#block++;
      this.#sinceTool = false;
      this.#emit({ type: 'text', block: `t${this.#block}`, delta: update.content.text });
    } else if (update.sessionUpdate === 'agent_thought_chunk') this.#emit({ type: 'thinking' });
    else if (update.sessionUpdate === 'tool_call' || update.sessionUpdate === 'tool_call_update') {
      const known = this.#tools.get(update.toolCallId);
      const name = toolName(update) ?? known?.name ?? 'tool';
      const title = String(update.rawInput?.toolSummary ?? update.rawInput?.CommandLine ?? update.title ?? known?.title ?? '');
      this.#tools.set(update.toolCallId, { name, title });
      this.#sinceTool = true;
      const state = update.status === 'completed' ? 'done' : update.status === 'failed' ? 'failed' : 'running';
      const output = state !== 'running' && /^mcp__(?!studio__)/.test(name) ? { output: outputText(update.rawOutput ?? update.content) } : {};
      this.#emit({ type: 'tool', callId: update.toolCallId, name, title, state, ...output });
    }
  }

  async #permission(request: { toolCall?: any; options?: Array<{ optionId: string; kind: string }> }) {
    const call = { ...this.#tools.get(request.toolCall?.toolCallId), ...request.toolCall };
    const name: string = toolName(call) ?? this.#tools.get(call.toolCallId)?.name ?? 'tool';
    const paths: string[] = (call.locations ?? []).map((l: { path: string }) => l.path);
    const within = paths.length > 0 && paths.every((p) => path.resolve(p) === path.resolve(this.#spec.cwd) || inside(this.#spec.cwd, p));
    let allow: boolean;
    const mcp = /^mcp__(.+?)__(.+)$/.exec(name);
    // A bare session is here to answer, and reaches for nothing: not the web, not a file.
    if (this.#spec.bare) allow = false;
    else if (mcp?.[1] === 'studio') allow = true;
    else if (mcp) {
      if (!this.#spec.connectors.includes(mcp[1]!)) allow = false;
      else {
        const cost = toolCost(mcp[2]!);
        allow = cost === 'free' || (cost === 'paid' ? (await this.#spec.allowPaidTool(mcp[1]!, mcp[2]!, { id: call.toolCallId ?? '', input: call.rawInput })).ok : await this.#spec.ask(unclearAsk(mcp[1]!, mcp[2]!)));
      }
    } else if (((call.kind === 'read' || call.kind === 'search' || call.kind === 'edit') && within)
      || ((call.kind === 'read' || call.kind === 'search') && paths.length > 0 && paths.every((p) => this.#spec.readable.some((root) => inside(root, path.resolve(p)))))) allow = true;
    else if (call.kind === 'fetch' || call.kind === 'think' || name === 'WebSearch' || name === 'WebFetch' || name === 'image_generation') allow = true;
    else {
      const command = call.kind === 'execute' || name === 'Bash';
      const detail = String(call.rawInput?.CommandLine ?? call.rawInput?.command ?? (paths.join(', ') || call.title) ?? '');
      allow = await this.#spec.ask({ title: command ? 'Run a command on this computer' : 'Antigravity wants to act outside its working folder', detail });
    }
    const option = (request.options ?? []).find((o) => o.kind === (allow ? 'allow_once' : 'reject_once'));
    return { outcome: option ? { outcome: 'selected', optionId: option.optionId } : { outcome: 'cancelled' } };
  }

  async openSession(): Promise<void> {
    const { client, run } = this.#agy;
    const server = {
      name: 'studio',
      command: process.execPath,
      args: [BRIDGE],
      env: [{ name: 'STUDIO_MCP_URL', value: this.#spec.mcp.url }, { name: 'STUDIO_MCP_KEY', value: this.#spec.mcp.key }],
    };
    const request = { cwd: this.#spec.cwd, mcpServers: this.#spec.bare ? [] : [server], ...(this.#appends ? { _meta: { antigravity: { systemPrompt: { append: this.#spec.instructions } } } } : {}) };
    let opened: any = null;
    if (this.#spec.resume) {
      opened = await run(withDeadline(client.agent.resumeSession({ sessionId: this.#spec.resume, ...request } as never), 'resume')).catch(() => null);
      if (opened) {
        opened = { ...opened, sessionId: this.#spec.resume };
        this.#primed = true;
        this.resumed = true;
      }
    }
    opened ??= await run(withDeadline(client.agent.createSession(request as never), 'the request to start'));
    this.#session = opened.sessionId;
    this.#options = opened.configOptions ?? [];
    // A saved auto-approve mode would let it act without asking.
    const modes = opened.modes;
    if (modes && modes.currentModeId !== 'default' && modes.availableModes?.some((m: { id: string }) => m.id === 'default')) {
      await run(withDeadline(client.agent.setSessionMode({ sessionId: this.#session, modeId: 'default' } as never), 'mode'));
    }
    await this.configure(this.#spec.model, this.#spec.effort);
  }

  async configure(model: string, effort: string): Promise<boolean> {
    const { client, run } = this.#agy;
    for (const [category, value] of [['model', model], ['thought_level', effort]] as const) {
      const option = optionNamed(this.#options, category);
      if (!value || !option || option.currentValue === value || !choices(option).some((c) => c.value === value)) continue;
      const reply = await run(withDeadline(client.agent.setSessionConfigOption({ sessionId: this.#session, configId: option.id, value } as never), category)) as unknown as { configOptions?: Option[] };
      this.#options = reply.configOptions ?? this.#options;
    }
    this.#spec = { ...this.#spec, model, effort };
    return true;
  }

  async turn(input: { text: string; attachments: Attachment[] }, emit: (event: AgentEvent) => void): Promise<TurnResult> {
    if (!this.alive) return { reason: 'failed', error: 'The Antigravity session has ended.', kind: 'other' };
    this.#emit = emit;
    this.#stopping = false;
    this.#block++;
    emit({ type: 'resume', token: this.#session });
    const text = !this.#appends && !this.#primed ? `# Your instructions\n\n${this.#spec.instructions}\n\n# The user\n\n${input.text}` : input.text;
    this.#primed = true;
    const prompt: unknown[] = [{ type: 'text', text }];
    for (const a of input.attachments) {
      if (a.mime.startsWith('image/')) prompt.push({ type: 'image', mimeType: a.mime, data: (await fs.promises.readFile(a.path)).toString('base64') });
    }
    try {
      const result = await this.#agy.run(this.#agy.client.agent.prompt({ sessionId: this.#session, prompt } as never)) as { stopReason?: string };
      if (this.#stopping || result.stopReason === 'cancelled') return { reason: 'stopped' };
      if (result.stopReason && result.stopReason !== 'end_turn') return { reason: 'failed', error: `Antigravity stopped early (${result.stopReason}).`, kind: 'other' };
      return { reason: 'done' };
    } catch (error) {
      if (this.#stopping) return { reason: 'stopped' };
      const detail = explain(error);
      if (/exit|terminat|closed/i.test(detail)) this.alive = false;
      return { reason: 'failed', error: detail, kind: SIGN_IN.test(detail) ? 'sign_in' : failureKind(detail) };
    } finally {
      this.#emit = null;
    }
  }

  async interrupt(): Promise<void> {
    this.#stopping = true;
    await this.#agy.run(this.#agy.client.agent.cancel({ sessionId: this.#session } as never)).catch(() => {});
  }

  async close(): Promise<void> {
    this.alive = false;
    this.#stopping = true;
    await this.#agy.close();
  }
}

export const antigravityDriver: AgentDriver = {
  id: 'antigravity',
  label: 'Antigravity',
  async probe(): Promise<ProbeResult> {
    const base: ProbeResult = { state: 'missing', detail: '', version: '', models: [], defaultModel: '', abilities: [], connectors: [] };
    const install = antigravityInstall();
    if (!install.command) return { ...base, detail: 'Install Antigravity and sign in with Google.' };
    base.version = install.version ?? '';
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-probe-'));
    let agy: Running | null = null;
    try {
      agy = await start(dir);
      const session = await agy.run(withDeadline(agy.client.agent.createSession({ cwd: dir, mcpServers: [] } as never), 'the request to start')) as unknown as { configOptions?: Option[] };
      const options = session.configOptions ?? [];
      const effort = optionNamed(options, 'thought_level');
      const model = optionNamed(options, 'model');
      const models: ProviderModel[] = choices(model).map((c) => ({ id: c.value, label: c.name, efforts: choices(effort).map((e) => e.value), defaultEffort: effort?.currentValue ?? '' }));
      return {
        ...base,
        version: base.version || String((agy.init?.agentInfo ?? agy.init?.info)?.version ?? ''),
        state: 'ready',
        detail: 'Signed in with Google',
        models,
        defaultModel: model?.currentValue ?? models[0]?.id ?? '',
        abilities: ['Web search', 'Sees images', 'Makes images'],
      };
    } catch (error) {
      const detail = explain(error);
      const signIn = SIGN_IN.test(detail) || failureKind(detail) === 'sign_in';
      return { ...base, state: signIn ? 'sign_in' : 'error', detail: signIn ? install.signInHint : detail.slice(0, 300) };
    } finally {
      await agy?.close();
      await discard(dir);
    }
  },
  async open(spec: SessionSpec): Promise<AgentSession> {
    const agy = await start(spec.cwd);
    const session = new AcpSession(agy, spec);
    try {
      await session.register();
      await session.openSession();
    } catch (error) {
      await session.close();
      throw error;
    }
    return session;
  },
};
