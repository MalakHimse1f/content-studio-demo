// CS-020: Knowledge belongs to one brand, and How things get made is a library of styles, several to a type.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { BUILTIN } from '@studio/shared/playbooks';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { Store } from '../src/store/store.ts';

const opened: SessionSpec[] = [];
const prompts: string[] = [];
/** Runs inside the next turn, while the agent is still working, with that session's tool key. */
let during: ((key: string) => Promise<void>) | null = null;
const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec) {
    opened.push(spec);
    return {
      alive: true, resumed: false,
      turn: async (input, emit) => {
        prompts.push(input.text);
        const run = during;
        during = null;
        await run?.(spec.mcp.key);
        emit({ type: 'text-end', block: 'a', text: 'Done.' });
        return { reason: 'done' };
      },
      interrupt: async () => {}, configure: async () => true, close: async () => {},
    };
  },
};

let studio: Studio;
let base: string;
let home: string;
let a: string;
let b: string;
let shared: string;
const clients: Client[] = [];

const cookie = () => `studio_${studio.port()}=${studio.config.webToken}`;
const op = async (name: string, input: unknown, workspaceId: string | null = a) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: cookie(), 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const connect = async (key: string) => {
  const client = new Client({ name: `agent-${clients.length}`, version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  clients.push(client);
  return async (name: string, args: Record<string, unknown>) => {
    const reply = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
    const text = reply.content[0]?.text ?? '';
    return { ok: !reply.isError, text, result: reply.isError ? null : JSON.parse(text) };
  };
};
const ask = async (text: string, place: string, workspaceId = a) => {
  const { threadId } = (await op('agent_ask', { text, place }, workspaceId)).result;
  await studio.agents.settled(threadId);
  return threadId as string;
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-styles-'));
  // A studio from before: one note for every brand, saved the way it was then.
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  a = (await op('workspace_create', { name: 'Fernway' }, null)).result.id;
  b = (await op('workspace_create', { name: 'Harbor' }, null)).result.id;
  await studio.close();
  const old = new Store(path.join(home, 'studio.db'));
  shared = 'note_0000000shared';
  const at = new Date().toISOString();
  old.db.prepare('INSERT INTO docs (id, kind, workspace_id, rev, data, created_at, updated_at, created_by, updated_by) VALUES (?, ?, NULL, 1, ?, ?, ?, ?, ?)')
    .run(shared, 'note', JSON.stringify({ scope: 'everyone', topic: 'taste', text: 'Never use stock-photo smiles.' }), at, at, 'you', 'you');
  old.db.close();
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  for (const client of clients) await client.close();
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a note once shared by every brand is gone, its history kept, and each brand reads only its own', async () => {
  assert.equal(studio.store.find('note', shared), null);
  assert.ok(studio.store.history(shared).length > 0, 'removed the usual way, so its history stays');
  await op('note_save', { text: 'Fernway pours slowly.', topic: 'facts' }, a);
  await op('note_save', { text: 'Harbor ropes are tarred.', topic: 'facts', scope: 'everyone' }, b);
  assert.deepEqual((await op('notes_list', {}, a)).result.map((n: any) => n.text), ['Fernway pours slowly.']);
  assert.deepEqual((await op('notes_list', {}, b)).result.map((n: any) => n.text), ['Harbor ropes are tarred.']);
  assert.equal(studio.store.list('note').filter((n) => n.workspaceId === null).length, 0, 'asking for everyone keeps it with the brand');
  await ask('Hello', 'backlog', a);
  const told = opened.at(-1)!.instructions;
  assert.match(told, /Fernway pours slowly/);
  assert.doesNotMatch(told, /Harbor ropes|stock-photo smiles/);
});

test('every shipped style is still there, with a brand’s saved change in force', async () => {
  const edit = { key: 'video', changeNote: 'Low window light', edits: [{ find: '', replace: 'Light every shot from one low window.' }] };
  assert.ok((await op('playbook_save', edit, a)).ok);
  const types = (await op('playbooks_list', {}, a)).result;
  const keys = types.flatMap((t: any) => t.styles.map((s: any) => s.key));
  for (const shipped of BUILTIN) assert.ok(keys.includes(shipped.key), shipped.key);
  assert.match((await op('playbook_get', { key: 'video' }, a)).result.body, /one low window/);
  assert.doesNotMatch((await op('playbook_get', { key: 'video' }, b)).result.body, /one low window/);
  assert.match((await op('playbook_remove', { key: 'video' }, a)).error!, /studio ships this style/);
});

test('a type holds several styles, shared by every brand unless one is for this brand only', async () => {
  const body = 'Stand at a whiteboard. Draw the idea in three strokes while explaining it, then turn to camera for the payoff.';
  const crafted = (await op('playbook_save', { key: 'camera-demo-whiteboard', type: 'camera-demo', title: 'Whiteboard walk-through', purpose: 'A demo to camera drawn as it is explained.', body, changeNote: 'Crafted from an example' }, a)).result;
  assert.deepEqual([crafted.type, crafted.scope], ['camera-demo', 'everyone']);
  const local = (await op('playbook_save', { key: 'camera-demo-counter', type: 'camera-demo', title: 'Behind the counter', purpose: 'Demo to camera from behind the bar.', body: body.replace('whiteboard', 'counter'), changeNote: 'Ours only', scope: 'workspace' }, a)).result;
  assert.equal(local.scope, 'workspace');
  const [here] = (await op('playbooks_list', { type: 'camera-demo' }, a)).result;
  assert.equal(here.name, 'Demo to camera');
  assert.deepEqual(here.styles.map((s: any) => [s.key, s.forBrands]), [['camera-demo', 'every brand'], ['camera-demo-whiteboard', 'every brand'], ['camera-demo-counter', 'this brand only']]);
  const [there] = (await op('playbooks_list', { type: 'camera-demo' }, b)).result;
  assert.deepEqual(there.styles.map((s: any) => s.key), ['camera-demo', 'camera-demo-whiteboard']);
  assert.equal((await op('playbook_get', { key: 'camera-demo-counter' }, b)).ok, false);
  assert.match((await op('playbook_save', { key: 'camera-demo', type: 'reaction', changeNote: 'Move it', edits: [{ find: '', replace: 'More.' }] }, a)).error!, /studio's own style/);
  // The agent is told the styles by type.
  await ask('What styles are there?', 'how', a);
  assert.match(opened.at(-1)!.instructions, /- camera-demo-counter \(Demo to camera\): Behind the counter\..*\(this brand only\)/);
  assert.match(prompts.at(-1)!, /How things get made, the library of styles/);
  // A crafted style is removed, not reset, and can be brought back.
  assert.match((await op('playbook_reset', { id: local.id }, a)).error!, /playbook_remove/);
  assert.ok((await op('playbook_remove', { key: 'camera-demo-counter' }, a)).ok);
  assert.deepEqual((await op('playbooks_list', { type: 'camera-demo' }, a)).result[0].styles.length, 2);
});

test('when two styles fit, the agent asks, the thread waits, and the pick goes back to it', async () => {
  let asked: { ok: boolean; text: string; result: any } | null = null;
  during = async (key) => {
    const use = await connect(key);
    asked = await use('playbook_ask', { type: 'camera-demo', options: [{ key: 'camera-demo', why: 'Plain and quick' }, { key: 'camera-demo-whiteboard', why: 'The idea is easier drawn' }] });
  };
  const threadId = await ask('Make a demo to camera about our grinder.', 'backlog', a);
  assert.ok(asked!.ok, asked!.text);
  assert.equal(studio.store.get('thread', threadId).data.status, 'waiting');
  const message = studio.store.list('message', a).find((m) => m.data.threadId === threadId && m.data.parts.some((p) => p.type === 'choice'))!;
  const choice = message.data.parts.find((p) => p.type === 'choice')!;
  assert.equal(choice.type === 'choice' && choice.options.length, 2);
  const askId = choice.type === 'choice' ? choice.askId : '';
  assert.match((await op('playbook_pick', { messageId: message.id, askId, key: 'ugc' }, a)).error!, /not one of the choices/);
  assert.ok((await op('playbook_pick', { messageId: message.id, askId, key: 'camera-demo-whiteboard' }, a)).ok);
  await studio.agents.settled(threadId);
  assert.match(prompts.at(-1)!, /Use the style “Whiteboard walk-through” \(playbook_get camera-demo-whiteboard\)/);
  const picked = studio.store.get('message', message.id).data.parts.find((p) => p.type === 'choice')!;
  assert.equal(picked.type === 'choice' && picked.picked, 'camera-demo-whiteboard');
  assert.equal(studio.store.get('thread', threadId).data.status, 'idle');
  assert.match((await op('playbook_pick', { messageId: message.id, askId, key: 'camera-demo' }, a)).error!, /already been answered/);
  // From outside the app there is nowhere to show the question.
  const outside = await connect(studio.config.agentToken);
  assert.match((await outside('playbook_ask', { workspaceId: a, type: 'camera-demo', options: [{ key: 'camera-demo', why: 'a' }, { key: 'camera-demo-whiteboard', why: 'b' }] })).text, /in your reply/);
});

test('a style made from an example of words is studied the way a format template is written, and keeps the topic out', async () => {
  const { styleFromExample } = await import('../../web/src/lib/tasks.ts');
  const task = styleFromExample({ data: { name: 'Fernway' } } as never, { links: ['https://www.linkedin.com/posts/x-activity-1'], files: 0, type: '', typeName: '', note: '', brandOnly: false });
  for (const step of ['text_shape', 'Measure before you read', 'a [slot]', 'writing sample for its shape', 'Keep the topic out']) assert.ok(task.text.includes(step), step);
  assert.doesNotMatch(task.text, /[—–]/);
});
