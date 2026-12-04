// Codex, through `codex app-server` on the user's ChatGPT sign-in, using T3 Code's protocol client (MIT).
// How the thread is configured and approvals are answered follows T3 Code's Codex adapter.
import os from 'node:os';
import path from 'node:path';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as Scope from 'effect/Scope';
import * as ChildProcess from 'effect/process/ChildProcess';
import * as ChildProcessSpawner from 'effect/process/ChildProcessSpawner';
import * as NodeServices from '@effect/platform-node/NodeServices';
import * as CodexClient from 'effect-codex-app-server/client';

import type { ProviderModel } from '@studio/shared/protocol';
import { resolveCommand } from '../util/proc.js';
import { redact } from '../util/redact.js';
import { commandVersion } from './util.ts';
import { toolCost, unclearAsk } from './paid.ts';
import { failureKind, outputText, type AgentDriver, type AgentEvent, type AgentSession, type Attachment, type ProbeResult, type SessionSpec, type TurnResult } from './types.ts';

const REMOVED_ENV = ['OPENAI_API_KEY', 'CODEX_API_KEY'];
// Plugins and account apps are not part of the studio, and they add a long fixed prompt to every turn.
const LAUNCH = ['app-server', '--disable', 'apps', '--disable', 'plugins'];
const REQUEST_MS = 60_000;

type Client = CodexClient.CodexAppServerClient['Service'];
type Running = { client: Client; run: <A, E>(effect: Effect.Effect<A, E>) => Promise<A>; close: () => Promise<void>; terminated: Promise<string> };

function environment(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !REMOVED_ENV.includes(key.toUpperCase())) env[key] = value;
  return env;
}

const withDeadline = <A, E>(effect: Effect.Effect<A, E>, what: string) =>
  effect.pipe(Effect.timeoutOrElse({ duration: REQUEST_MS, orElse: () => Effect.die(new Error(`Codex did not answer ${what}.`)) }));

async function start(cwd: string): Promise<Running> {
  const command = resolveCommand(process.env.STUDIO_CODEX_PATH ?? 'codex');
  if (!command) throw new Error('Codex is not installed.');
  const scope = Effect.runSync(Scope.make());
  const build = Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const handle = yield* spawner.spawn(ChildProcess.make(command.file, [...command.prefixArgs, ...LAUNCH], { cwd, env: environment(), extendEnv: false }));
    const context = yield* Layer.build(CodexClient.layerChildProcess(handle));
    return Context.get(context, CodexClient.CodexAppServerClient);
  });
  const services = await Effect.runPromise(Layer.buildWithScope(NodeServices.layer, scope));
  const client = await Effect.runPromise(build.pipe(Scope.provide(scope), Effect.provide(services)) as Effect.Effect<Client>);
  const run = <A, E>(effect: Effect.Effect<A, E>) => Effect.runPromise(effect);
  const close = () => Effect.runPromise(Scope.close(scope, Exit.void)).catch(() => {});
  const terminated = Effect.runPromise(client.awaitTermination.pipe(Effect.flip)).then((e) => redact(String((e as Error).message ?? e)));
  try {
    await run(withDeadline(client.request('initialize', { clientInfo: { name: 'content-studio', title: 'Content Studio', version: '0.1.0' }, capabilities: { experimentalApi: true } }), 'initialize'));
    await run(client.notify('initialized', undefined as never));
  } catch (error) {
    await close();
    throw error;
  }
  return { client, run, close, terminated };
}

async function ownServers(codex: Running, cwd: string): Promise<string[]> {
  try {
    const read = await codex.run(withDeadline(codex.client.request('config/read', { cwd } as never), 'config/read')) as { config?: { mcp_servers?: Record<string, unknown> } };
    return Object.keys(read.config?.mcp_servers ?? {});
  } catch {
    return [];
  }
}

function threadConfig(spec: SessionSpec, own: string[]): Record<string, any> {
  const config: Record<string, any> = {
    ...(spec.bare ? {} : { 'mcp_servers.studio': { url: spec.mcp.url, http_headers: { Authorization: `Bearer ${spec.mcp.key}` }, default_tools_approval_mode: 'approve', tool_timeout_sec: 1200 } }),
    web_search: spec.bare ? 'disabled' : 'live',
    ...(process.platform === 'win32' ? { 'windows.sandbox': 'unelevated' } : {}),
  };
  for (const name of own) {
    if (name === 'studio' || name.includes('.')) continue;
    if (spec.connectors.includes(name)) config[`mcp_servers.${name}.default_tools_approval_mode`] = 'prompt';
    else config[`mcp_servers.${name}.enabled`] = false;
  }
  return config;
}

type Item = { type: string; id: string; [key: string]: any };

/** OpenAI's plan codes ("prolite") as people know them. */
const planName = (code = '') => code.replace(/lite$/i, ' Lite').replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim();

function toolOf(item: Item): { name: string; title: string } | null {
  if (item.type === 'mcpToolCall') return { name: `mcp__${item.server}__${item.tool}`, title: '' };
  if (item.type === 'commandExecution') return { name: 'Bash', title: String(item.command ?? '').slice(0, 300) };
  if (item.type === 'fileChange') return { name: 'Edit', title: (item.changes ?? []).map((c: { path: string }) => path.basename(c.path)).join(', ').slice(0, 300) };
  if (item.type === 'webSearch') return { name: 'WebSearch', title: String(item.query ?? '').slice(0, 300) };
  if (item.type === 'imageGeneration') return { name: 'image_generation', title: String(item.revisedPrompt ?? '').slice(0, 300) };
  if (item.type === 'imageView') return { name: 'Read', title: String(item.path ?? '') };
  return null;
}

class CodexSession implements AgentSession {
  alive = true;
  resumed = false;
  #codex: Running;
  #spec: SessionSpec;
  #thread = '';
  #turn = '';
  #emit: ((event: AgentEvent) => void) | null = null;
  #finish: ((result: TurnResult) => void) | null = null;
  #stopping = false;
  #lastError = '';
  #calls = new Map<string, { id: string; server: string; tool: string; input: unknown }>();

  constructor(codex: Running, spec: SessionSpec) {
    this.#codex = codex;
    this.#spec = spec;
    void codex.terminated.then((why) => {
      this.alive = false;
      this.#end({ reason: this.#stopping ? 'stopped' : 'failed', error: `Codex stopped: ${why}`, kind: failureKind(why) } as TurnResult);
    });
  }

  async register(): Promise<void> {
    const { client, run } = this.#codex;
    const on = (method: string, handler: (payload: any) => void) => run(client.handleServerNotification(method as never, ((p: unknown) => Effect.sync(() => handler(p))) as never));
    const mine = (p: { threadId?: string }) => !p.threadId || p.threadId === this.#thread;
    await on('item/agentMessage/delta', (p) => mine(p) && this.#emit?.({ type: 'text', block: p.itemId, delta: p.delta }));
    await on('item/reasoning/summaryTextDelta', (p) => mine(p) && this.#emit?.({ type: 'thinking' }));
    await on('item/reasoning/textDelta', (p) => mine(p) && this.#emit?.({ type: 'thinking' }));
    await on('turn/started', (p) => {
      if (!mine(p)) return;
      this.#turn = p.turn?.id ?? this.#turn;
      this.#emit?.({ type: 'thinking' });
    });
    await on('item/started', (p) => {
      if (!mine(p)) return;
      if (p.item.type === 'reasoning') return this.#emit?.({ type: 'thinking' });
      if (p.item.type === 'mcpToolCall') this.#calls.set(p.item.id, { id: p.item.id, server: p.item.server, tool: p.item.tool, input: p.item.arguments });
      const tool = toolOf(p.item);
      if (tool) this.#emit?.({ type: 'tool', callId: p.item.id, ...tool, state: 'running' });
    });
    await on('item/completed', (p) => {
      if (!mine(p)) return;
      if (p.item.type === 'agentMessage') return this.#emit?.({ type: 'text-end', block: p.item.id, text: p.item.text ?? '' });
      this.#calls.delete(p.item.id);
      const tool = toolOf(p.item);
      const output = p.item.type === 'mcpToolCall' && p.item.server !== 'studio' ? { output: outputText(p.item.error ?? p.item.result?.content ?? p.item.result) } : {};
      if (tool) this.#emit?.({ type: 'tool', callId: p.item.id, ...tool, state: p.item.status === 'failed' || p.item.error ? 'failed' : 'done', ...output });
    });
    await on('error', (p) => mine(p) && (this.#lastError = String(p.error?.message ?? p.message ?? '')));
    await on('turn/completed', (p) => {
      if (!mine(p)) return;
      const status = p.turn?.status;
      if (this.#stopping || status === 'interrupted') return this.#end({ reason: 'stopped' });
      if (status === 'failed') {
        const detail = redact(p.turn?.error?.message ?? this.#lastError ?? 'The turn failed.');
        return this.#end({ reason: 'failed', error: detail, kind: failureKind(detail) });
      }
      this.#end({ reason: 'done' });
    });

    const request = (method: string, handler: (payload: any) => Promise<unknown>) =>
      run(client.handleServerRequest(method as never, ((p: unknown) => Effect.promise(() => handler(p))) as never));
    const decision = async (title: string, detail: string) => ({ decision: !this.#spec.bare && (await this.#spec.ask({ title, detail })) ? 'accept' : 'decline' });
    await request('item/commandExecution/requestApproval', (p) => decision('Run a command on this computer', String(p.command ?? p.reason ?? '')));
    await request('item/fileChange/requestApproval', (p) => decision('Change files outside its working folder', String(p.grantRoot ?? p.reason ?? '')));
    await request('item/permissions/requestApproval', async () => ({ permissions: {}, scope: 'turn' }));
    await request('item/tool/requestUserInput', async () => ({ answers: {} }));
    await request('mcpServer/elicitation/request', async (p) => {
      if (this.#spec.bare) return { action: 'decline' };
      if (p.serverName === 'studio') return { action: 'accept', content: {} };
      if (p.mode === 'url') return { action: 'cancel' };
      // Codex doesn't say which call it is asking about. Only a lone call in flight can be priced by name.
      const running = [...this.#calls.values()].filter((c) => c.server === p.serverName);
      const call = running.length === 1 ? running[0] : running.every((c) => toolCost(c.tool) === 'free') ? running[0] : undefined;
      if (call) {
        const cost = toolCost(call.tool);
        const allowed = cost === 'free' || (cost === 'paid' ? (await this.#spec.allowPaidTool(p.serverName, call.tool, { id: call.id, input: call.input })).ok : await this.#spec.ask(unclearAsk(p.serverName, call.tool)));
        return allowed ? { action: 'accept', content: {} } : { action: 'decline' };
      }
      return { action: (await this.#spec.ask({ title: `${p.serverName} is asking`, detail: String(p.message ?? '') })) ? 'accept' : 'decline', content: {} };
    });
  }

  async openThread(): Promise<void> {
    const { client, run } = this.#codex;
    const own = await ownServers(this.#codex, this.#spec.cwd);
    const params = {
      cwd: this.#spec.cwd,
      ...(this.#spec.model ? { model: this.#spec.model } : {}),
      approvalPolicy: 'on-request',
      sandbox: this.#spec.lookOnly ? 'read-only' : 'workspace-write',
      developerInstructions: this.#spec.instructions,
      config: threadConfig(this.#spec, own),
    };
    let opened: { thread: { id: string } } | null = null;
    if (this.#spec.resume) {
      opened = await run(withDeadline(client.request('thread/resume', { threadId: this.#spec.resume, ...params } as never), 'thread/resume')).catch(() => null) as typeof opened;
      this.resumed = opened !== null;
    }
    opened ??= await run(withDeadline(client.request('thread/start', params as never), 'thread/start')) as { thread: { id: string } };
    this.#thread = opened.thread.id;
  }

  async turn(input: { text: string; attachments: Attachment[] }, emit: (event: AgentEvent) => void): Promise<TurnResult> {
    if (!this.alive) return { reason: 'failed', error: 'The Codex session has ended.', kind: 'other' };
    this.#emit = emit;
    this.#stopping = false;
    this.#lastError = '';
    this.#calls.clear();
    emit({ type: 'resume', token: this.#thread });
    const done = new Promise<TurnResult>((resolve) => (this.#finish = resolve));
    const parts = [
      { type: 'text', text: input.text },
      ...input.attachments.filter((a) => a.mime.startsWith('image/')).map((a) => ({ type: 'localImage', path: a.path })),
    ];
    try {
      const started = await this.#codex.run(withDeadline(this.#codex.client.request('turn/start', {
        threadId: this.#thread,
        input: parts,
        ...(this.#spec.model ? { model: this.#spec.model } : {}),
        ...(this.#spec.effort ? { effort: this.#spec.effort } : {}),
        summary: 'auto',
      } as never), 'turn/start')) as { turn?: { id?: string } };
      this.#turn = started.turn?.id ?? this.#turn;
    } catch (error) {
      const detail = redact(String((error as Error).message ?? error));
      this.#end({ reason: 'failed', error: detail, kind: failureKind(detail) });
    }
    return done;
  }

  #end(result: TurnResult) {
    const finish = this.#finish;
    this.#finish = null;
    this.#emit = null;
    finish?.(result);
  }

  async interrupt(): Promise<void> {
    if (!this.#finish) return;
    this.#stopping = true;
    await this.#codex.run(withDeadline(this.#codex.client.request('turn/interrupt', { threadId: this.#thread, turnId: this.#turn } as never), 'turn/interrupt'))
      .catch(() => this.#end({ reason: 'stopped' }));
    setTimeout(() => this.#stopping && this.#end({ reason: 'stopped' }), 8000).unref();
  }

  async configure(model: string, effort: string): Promise<boolean> {
    // Both apply per turn.
    this.#spec = { ...this.#spec, model, effort };
    return true;
  }

  async close(): Promise<void> {
    this.alive = false;
    this.#stopping = true;
    this.#end({ reason: 'stopped' });
    await this.#codex.close();
  }
}

export const codexDriver: AgentDriver = {
  id: 'codex',
  label: 'Codex',
  async probe(): Promise<ProbeResult> {
    const base: ProbeResult = { state: 'missing', detail: '', version: '', models: [], defaultModel: '', abilities: [], connectors: [] };
    if (!resolveCommand(process.env.STUDIO_CODEX_PATH ?? 'codex')) return { ...base, detail: 'Install Codex and run `codex login`: https://developers.openai.com/codex' };
    base.version = await commandVersion('codex');
    let codex: Running | null = null;
    try {
      codex = await start(os.tmpdir());
      const account = await codex.run(withDeadline(codex.client.request('account/read', {} as never), 'account/read')) as { account?: { type?: string; planType?: string } | null; requiresOpenaiAuth?: boolean };
      const listed = await codex.run(withDeadline(codex.client.request('model/list', {} as never), 'model/list')) as unknown as { data: Array<{ model: string; displayName?: string; hidden?: boolean; isDefault?: boolean; defaultReasoningEffort?: string; supportedReasoningEfforts?: Array<{ reasoningEffort: string }> }> };
      const models: ProviderModel[] = listed.data.filter((m) => !m.hidden).map((m) => ({
        id: m.model,
        label: m.displayName ?? m.model,
        efforts: m.supportedReasoningEfforts?.map((e) => e.reasoningEffort) ?? [],
        defaultEffort: m.defaultReasoningEffort ?? 'medium',
      }));
      const signedIn = Boolean(account.account) || account.requiresOpenaiAuth === false;
      const connectors = (await ownServers(codex, os.tmpdir())).filter((n) => n !== 'studio');
      return {
        ...base,
        state: signedIn ? 'ready' : 'sign_in',
        detail: signedIn ? `ChatGPT ${planName(account.account?.planType)}`.trim() : 'Run `codex login` in a terminal.',
        models,
        defaultModel: listed.data.find((m) => m.isDefault)?.model ?? models[0]?.id ?? '',
        abilities: ['Web search', 'Sees images', 'Makes images'],
        connectors,
      };
    } catch (error) {
      const message = redact(String((error as Error).message ?? error));
      return { ...base, state: failureKind(message) === 'sign_in' ? 'sign_in' : 'error', detail: message.slice(0, 300) };
    } finally {
      await codex?.close();
    }
  },
  async open(spec: SessionSpec): Promise<AgentSession> {
    const codex = await start(spec.cwd);
    const session = new CodexSession(codex, spec);
    try {
      await session.register();
      await session.openThread();
    } catch (error) {
      await session.close();
      throw error;
    }
    return session;
  },
};
