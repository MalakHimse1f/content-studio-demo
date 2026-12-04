// Asking a scripted stand-in for an agent, which reaches the studio's tools the way a real one does.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';

import type { AgentDriver, AgentEvent, AgentSession, SessionSpec, TurnResult } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

type Script = (turn: { text: string; spec: SessionSpec; emit: (e: AgentEvent) => void; stopped: Promise<void> }) => Promise<TurnResult | void>;
let script: Script = async () => {};
const opened: SessionSpec[] = [];
const prompts: string[] = [];

function fake(id: 'claude' | 'codex'): AgentDriver {
  return {
    id,
    label: id === 'claude' ? 'Claude' : 'Codex',
    probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }], defaultModel: 'm1', abilities: [], connectors: ['Paid Art'] }),
    async open(spec): Promise<AgentSession> {
      opened.push(spec);
      let stop = () => {};
      return {
        alive: true,
        resumed: Boolean(spec.resume),
        async turn(input, emit) {
          prompts.push(input.text);
          const stopped = new Promise<void>((resolve) => (stop = resolve));
          emit({ type: 'resume', token: `${id}-session` });
          return (await script({ text: input.text, spec, emit, stopped })) ?? { reason: 'done' };
        },
        interrupt: async () => stop(),
        configure: async () => true,
        close: async () => {},
      };
    },
  };
}

let studio: Studio;
let base: string;
let home: string;
let ws: string;
const events: any[] = [];
let socket: WebSocket;

const cookie = () => `studio_${studio.port()}=${studio.config.webToken}`;
const op = async (name: string, input: unknown, workspaceId?: string) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: cookie(), 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const send = async (text: string, extra: Record<string, unknown> = {}) => (await op('agent_ask', { text, place: 'backlog', ...extra }, ws)).result as { threadId: string; messageId: string };
const texts = (threadId: string) => messages(threadId).flatMap((m) => m.data.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])));
const messages = (threadId: string) => studio.store.list('message').filter((m) => m.data.threadId === threadId);
const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(check(), `timed out waiting for ${what}`);
};
const mcp = async (spec: SessionSpec) => {
  const client = new Client({ name: 'fake', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(spec.mcp.url), { requestInit: { headers: { authorization: `Bearer ${spec.mcp.key}` } } }));
  return client;
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [fake('claude'), fake('codex')] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await op('workspace_create', { name: 'Fernway' })).result.id;
  socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie: cookie() } });
  await new Promise<void>((resolve) => socket.once('message', () => resolve()));
  socket.on('message', (m) => events.push(JSON.parse(m.toString())));
});
after(async () => {
  socket.close();
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a reply streams in, and the activity only says thinking or writing when the model is', async () => {
  await op('note_save', { text: 'Keep captions short.' }, ws);
  script = async ({ emit }) => {
    emit({ type: 'thinking' });
    emit({ type: 'tool', callId: 'c1', name: 'mcp__studio__notes_list', title: '', state: 'running' });
    emit({ type: 'tool', callId: 'c1', name: 'mcp__studio__notes_list', title: '', state: 'done' });
    emit({ type: 'text', block: 'a', delta: 'Hello ' });
    emit({ type: 'text', block: 'a', delta: 'there.' });
  };
  events.length = 0;
  const { threadId } = await send('Hi');
  await studio.agents.settled(threadId);
  const reply = messages(threadId).find((m) => m.data.role === 'agent')!;
  assert.deepEqual(reply.data.parts.map((p) => p.type), ['tool', 'text']);
  assert.equal((reply.data.parts[1] as { text: string }).text, 'Hello there.');
  assert.equal((reply.data.parts[0] as { title: string }).title, 'Read the team notes');
  const states = events.filter((e) => e.type === 'activity').map((e) => e.activity.state);
  assert.deepEqual([...new Set(states)], ['starting', 'thinking', 'tool', 'working', 'writing', 'idle']);
  assert.ok(events.some((e) => e.type === 'delta' && e.text === 'there.'));
  assert.match(opened.at(-1)!.instructions, /Keep captions short/);
  assert.equal(studio.store.get('thread', threadId).data.resume, 'claude-session');
});

test('a permission question waits for the person, and agents cannot answer it', async () => {
  let allowed: boolean | null = null;
  script = async ({ spec }) => {
    allowed = await spec.ask({ title: 'Run a command', detail: 'dir' });
  };
  const { threadId } = await send('Do it');
  await until(() => studio.store.get('thread', threadId).data.status === 'waiting', 'the question');
  const ask = messages(threadId).flatMap((m) => m.data.parts).find((p) => p.type === 'ask') as { askId: string };
  const outside = new Client({ name: 'x', version: '1' });
  await outside.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${studio.config.agentToken}` } } }));
  const names = (await outside.listTools()).tools.map((t) => t.name);
  for (const hidden of ['agent_answer', 'agent_ask', 'estimate_decide', 'agents_prefs']) assert.ok(!names.includes(hidden), hidden);
  await outside.close();
  assert.equal(allowed, null);
  assert.ok((await op('agent_answer', { askId: ask.askId, allow: true })).ok);
  await studio.agents.settled(threadId);
  assert.equal(allowed, true);
  assert.equal(studio.store.get('thread', threadId).data.status, 'idle');
});

test('messages sent while it works wait their turn, and stop hands the unread ones back', async () => {
  script = async ({ stopped }) => {
    await stopped;
    return { reason: 'stopped' };
  };
  const picture = await studio.media.add(Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'), 'mug.png');
  const { threadId } = await send('First', { place: 'queue' });
  await until(() => studio.hub.activity().length > 0, 'work to start');
  await send('Second', { place: 'queue', attachments: [picture.id] });
  assert.equal(messages(threadId).at(-1)!.data.queued, true);
  const stopped = await op('agent_stop', { threadId });
  assert.deepEqual(stopped.result, { unsent: 'Second', attachments: [picture.id] });
  await studio.agents.settled(threadId);
  assert.deepEqual(messages(threadId).map((m) => m.data.role), ['user', 'event']);
  assert.equal(studio.hub.activity().length, 0);
});

test('each queued request keeps the agent and effort chosen for it', async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const asked: string[] = [];
  script = async ({ text, spec }) => {
    asked.push(`${text.split('\n').at(-1)}:${spec.effort}`);
    if (text.endsWith('One')) await held;
  };
  const first = opened.length;
  const { threadId } = await send('One', { place: 'choices', effort: 'low' });
  await until(() => asked.length === 1, 'work to start');
  await send('Two', { place: 'choices', provider: 'codex', effort: 'high' });
  await send('Three', { place: 'choices', provider: 'claude', effort: 'medium' });
  assert.equal(studio.store.get('thread', threadId).data.provider, 'claude');
  release();
  await studio.agents.settled(threadId);
  assert.deepEqual(asked, ['One:low', 'Two:high', 'Three:medium']);
  assert.equal(opened.length - first, 3);
  assert.equal(opened.at(-2)!.resume, '');
});

test('changing agents hands the history across', async () => {
  script = async ({ emit }) => emit({ type: 'text', block: 'a', delta: 'The teal one.' });
  const { threadId } = await send('Which mug?', { place: 'mugs' });
  await studio.agents.settled(threadId);
  const second = await send('And why?', { place: 'mugs', provider: 'codex' });
  assert.equal(second.threadId, threadId, 'one thread stays behind each thing on screen');
  await studio.agents.settled(threadId);
  assert.match(prompts.at(-1)!, /Which mug\?/);
  assert.match(prompts.at(-1)!, /Claude: The teal one\./);
  assert.equal(opened.at(-1)!.resume, '');
});

test('paid tools only run against an estimate the person approved, and only as often as it says', async () => {
  const gate: boolean[] = [];
  let estimateId = '';
  const others: boolean[] = [];
  script = async ({ text, spec }) => {
    if (text.includes('Approved:')) {
      others.push((await spec.allowPaidTool('claude.ai Paid Art', 'generate_video')).ok, (await spec.allowPaidTool('claude.ai Paid Art', 'generate_batch')).ok, (await spec.allowPaidTool('Other', 'generate_image')).ok);
      for (let i = 0; i < 4; i++) gate.push((await spec.allowPaidTool('claude.ai Paid Art', 'generate_image')).ok);
      return;
    }
    gate.push((await spec.allowPaidTool('claude.ai Paid Art', 'generate_image')).ok);
    const client = await mcp(spec);
    const result: any = await client.callTool({ name: 'estimate_propose', arguments: { title: 'Two stills', tool: 'Paid Art', uses: ['generate_image'], items: [{ label: 'Still', count: 2, unitCost: 40 }], retries: 1 } });
    estimateId = JSON.parse(result.content[0].text).estimateId;
    const forbidden: any = await client.callTool({ name: 'workspace_update', arguments: { id: ws, patch: { budget: { monthlyLimit: 0, unit: 'credits' } } } });
    assert.ok(forbidden.isError);
    await client.close();
  };
  const { threadId } = await send('Make two stills', { place: 'stills' });
  await studio.agents.settled(threadId);
  assert.equal(studio.store.get('estimate', estimateId).data.ceiling, 120);
  assert.ok(messages(threadId).flatMap((m) => m.data.parts).some((p) => p.type === 'estimate'));
  assert.ok((await op('estimate_decide', { estimateId, approve: true })).ok);
  await studio.agents.settled(threadId);
  assert.deepEqual(gate, [false, true, true, true, false]);
  assert.deepEqual(others, [false, false, false]);
  const approval = messages(threadId).find((m) => m.data.role === 'event' && m.data.prompt)!;
  assert.deepEqual(approval.data.parts, [{ type: 'text', text: 'You approved up to 120 credits for “Two stills”.' }]);
  assert.ok(!texts(threadId).some((t) => t.includes('estimate_report')), 'the instruction to the agent is not shown');
});

test('a monthly limit refuses what it cannot count or fit', async () => {
  const client = (await op('workspace_create', { name: 'Capped', kind: 'client' })).result.id;
  assert.ok((await op('workspace_update', { id: client, patch: { budget: { monthlyLimit: 100, unit: 'credits' } } })).ok);
  const proposals: any[] = [];
  script = async ({ spec }) => {
    const tools = await mcp(spec);
    const propose = (extra: Record<string, unknown>) => tools.callTool({ name: 'estimate_propose', arguments: { title: 'Stills', tool: 'Paid Art', uses: ['generate_image'], items: [{ label: 'Still', count: 3, unitCost: 40 }], ...extra } });
    proposals.push(await propose({ unit: 'USD' }), await propose({ items: [{ label: 'Still', count: 1, unitCost: null }] }), await propose({}));
    await tools.close();
  };
  const sent = (await op('agent_ask', { text: 'Make stills', place: 'backlog' }, client)).result;
  await studio.agents.settled(sent.threadId);
  assert.deepEqual(proposals.map((p) => Boolean(p.isError)), [true, true, false]);
  const refused = await op('estimate_decide', { estimateId: JSON.parse(proposals[2].content[0].text).estimateId, approve: true });
  assert.match(refused.error!, /month's limit of 100 credits/);
});

test('a note that is taken back is withdrawn from an agent already working on this', async () => {
  script = async () => {};
  const note = (await op('note_save', { text: 'Always say howdy.' }, ws)).result;
  const { threadId } = await send('Hello', { place: 'notes' });
  await studio.agents.settled(threadId);
  await op('note_remove', { id: note.id }, ws);
  await send('Again', { place: 'notes' });
  await studio.agents.settled(threadId);
  assert.match(prompts.at(-1)!, /withdrawn[^]*Always say howdy/);
});

test('typing stops being claimed when the words stop', async () => {
  script = async ({ emit }) => {
    emit({ type: 'text', block: 'a', delta: 'Done.' });
    emit({ type: 'text-end', block: 'a', text: 'Done.' });
    emit({ type: 'thinking' });
  };
  events.length = 0;
  const { threadId } = await send('Quick one', { place: 'typing' });
  await studio.agents.settled(threadId);
  const states = events.filter((e) => e.type === 'activity' && e.activity.threadId === threadId).map((e) => e.activity.state);
  assert.deepEqual(states.slice(-4), ['writing', 'working', 'thinking', 'idle']);
});

test('what is on screen goes with the message, named from the store and only from this brand', async () => {
  script = async () => {};
  const note = (await op('note_save', { text: 'Warm light, never flash.' }, ws)).result;
  const other = (await op('workspace_create', { name: 'Elsewhere' })).result.id as string;
  const theirs = (await op('note_save', { text: 'Their secret plan.' }, other)).result;
  const { threadId, messageId } = await send('Make this shorter', { place: 'seeing', seeing: { page: 'knowledge', step: 'board', open: [note.id], selected: [theirs.id, 'no-such-thing'] } });
  await studio.agents.settled(threadId);
  const prompt = prompts.at(-1)!;
  assert.match(prompt, /On screen when they wrote this: the What agents know page, Board step, brand “Fernway” \(workspace /);
  assert.match(prompt, new RegExp(`Open: note “[^”]+” \\(id ${note.id}\\)\\. “This”, “it” and “here” mean what is open`));
  assert.doesNotMatch(prompt, /secret|no-such-thing|Selected:/);
  assert.match(studio.store.get('message', messageId).data.looking, /What agents know page/, 'kept with the message');

  // Without it, nothing is claimed about the screen.
  await send('And again', { place: 'seeing' });
  await studio.agents.settled(threadId);
  assert.doesNotMatch(prompts.at(-1)!, /On screen when they wrote this/);
});
