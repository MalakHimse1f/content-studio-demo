// Sheets keep things the same from picture to picture; playbooks change by asking and can always be taken back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { changes } from '@studio/shared/diff';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

const opened: SessionSpec[] = [];
const prompts: string[] = [];
const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec) {
    opened.push(spec);
    return { alive: true, resumed: false, turn: async (input) => (prompts.push(input.text), { reason: 'done' }), interrupt: async () => {}, configure: async () => true, close: async () => {} };
  },
};

let studio: Studio;
let base: string;
let home: string;
let ws: string;
const clients: Client[] = [];

const cookie = () => `studio_${studio.port()}=${studio.config.webToken}`;
const op = async (name: string, input: unknown, workspaceId: string | null = ws) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: cookie(), 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const picture = async (shade: number) => {
  const bytes = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010802000000', 'hex'), Buffer.from([shade, 0, 0, 0])]);
  const response = await fetch(`${base}/api/upload?name=shade-${shade}.png`, { method: 'POST', headers: { cookie: cookie(), 'x-studio': '1' }, body: bytes });
  return (await response.json() as { result: { id: string } }).result.id;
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
const ask = async (text: string, place: string) => {
  const { threadId } = (await op('agent_ask', { text, place })).result;
  await studio.agents.settled(threadId);
  return threadId as string;
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await op('workspace_create', { name: 'Fernway' }, null)).result.id;
});
after(async () => {
  for (const client of clients) await client.close();
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a sheet shows which views are missing, and a new picture under a view takes its place', async () => {
  assert.equal((await op('library_save', { item: { name: 'Mara' } })).ok, false);
  const made = (await op('library_save', { item: { kind: 'character', name: 'Mara', isAi: true } })).result;
  assert.deepEqual(made.missingViews, ['Front', 'Three-quarter', 'Profile', 'Full body']);
  const words = (await op('library_save', { id: made.id, item: { promptText: 'Short dark curls, faded olive apron.' } })).result;
  assert.deepEqual([words.name, words.isAi, words.check], ['Mara', true, false]);
  const [first, second, spare] = [await picture(1), await picture(2), await picture(3)];
  await op('library_picture', { id: made.id, media: first, view: 'front' });
  await op('library_picture', { id: made.id, media: spare });
  const replaced = (await op('library_picture', { id: made.id, media: second, view: 'Front' })).result;
  assert.deepEqual(replaced.media.map((m: any) => [m.media, m.view]), [[spare, ''], [second, 'Front']]);
  assert.deepEqual(replaced.missingViews, ['Three-quarter', 'Profile', 'Full body']);
  const off = (await op('library_picture', { id: made.id, media: spare, remove: true })).result;
  assert.equal(off.media.length, 1);
});

test('what an agent wrote after reading the web is marked, and what it would remove waits', async () => {
  const bag = (await op('library_save', { item: { kind: 'product', name: 'House blend' } })).result;
  const use = await connect(studio.config.agentToken);
  const calm = await use('library_save', { id: bag.id, item: { labelText: 'HOUSE BLEND 340 g' } });
  assert.equal(calm.result.check, false);
  await use('captures_list', { workspaceId: ws });
  const [front, other] = [await picture(7), await picture(8)];
  await op('library_picture', { id: bag.id, media: front, view: 'Front' });
  const swap = await use('library_picture', { id: bag.id, media: other, view: 'front' });
  assert.equal(swap.result.waiting, true);
  assert.match(studio.store.get('suggestion', swap.result.suggestionId).data.summary, /Change the front picture/);
  assert.equal(studio.store.get('libraryItem', bag.id).data.media[0]!.media, front);
  assert.equal((await use('library_picture', { id: bag.id, media: other, view: 'Side' })).result.check, true);
  const wrote = await use('library_save', { id: bag.id, item: { description: 'Grown at 2,100 m.' } });
  assert.equal(wrote.result.check, true);
  assert.match(wrote.result.warning, /not yet checked/);
  const over = await use('library_save', { id: bag.id, item: { labelText: 'DECAF 1 kg' } });
  assert.equal(over.result.waiting, true);
  assert.equal(studio.store.get('libraryItem', bag.id).data.labelText, 'HOUSE BLEND 340 g');
  assert.equal((await use('library_approve', { id: bag.id, rev: wrote.result.rev, approved: true })).ok, false);
  assert.equal((await op('library_approve', { id: bag.id, rev: wrote.result.rev - 1, approved: true })).ok, false);
  assert.ok((await op('library_approve', { id: bag.id, rev: wrote.result.rev, approved: true })).ok);
  const sheet = () => studio.store.get('libraryItem', bag.id).data;
  assert.deepEqual([sheet().approved, sheet().check], [true, false]);
  const removal = await use('library_remove', { id: bag.id });
  assert.equal(removal.result.waiting, true);
  assert.ok(studio.store.find('libraryItem', bag.id));
  assert.ok((await op('suggestion_decide', { id: removal.result.suggestionId, allow: true })).ok);
  assert.equal(studio.store.find('libraryItem', bag.id), null);
});

test('a playbook changes by exact edits, one client at a time, and every version can come back', async () => {
  const shipped = (await op('playbook_get', { key: 'video' })).result;
  assert.equal(shipped.from, 'studio');
  const rule = 'Light every shot from one low window, warm side, soft shadows.';
  const change = (extra: Record<string, unknown>) => op('playbook_save', { key: 'video', changeNote: 'Low window light', ...extra });
  assert.match((await change({ edits: [{ find: 'nowhere in it', replace: rule }] })).error!, /exactly once/);
  const first = (await change({ edits: [{ find: '', replace: rule }] })).result;
  assert.equal(first.scope, 'workspace');
  const mine = (await op('playbook_get', { key: 'video' })).result;
  assert.ok(mine.body.endsWith(rule));
  assert.equal(mine.from, 'workspace');
  assert.deepEqual(changes(shipped.body, mine.body).filter((l) => l.type === 'add').map((l) => l.text).filter(Boolean), [rule]);
  const other = (await op('workspace_create', { name: 'Harbor' }, null)).result.id;
  assert.equal((await op('playbook_get', { key: 'video' }, other)).result.from, 'studio');
  assert.match((await change({ edits: [{ find: rule, replace: 'Harder light.' }], version: shipped.version })).error!, /changed in the meantime/);
  assert.ok((await change({ edits: [{ find: rule, replace: 'Harder light.' }], version: mine.version })).ok);
  const versions = (await op('history', { id: mine.id })).result;
  assert.deepEqual(versions.map((v: any) => v.data.body.includes(rule)), [false, true]);
  const use = await connect(studio.config.agentToken);
  assert.match((await use('playbook_save', { workspaceId: ws, key: 'video', body: 'Make it nice. Make it nice. Make it nice. Make it nice.', changeNote: 'Shorter' })).text, /drop much of the style/);
  assert.match((await op('playbook_save', { key: 'podcasts', changeNote: 'New', body: 'x'.repeat(80) })).error!, /needs a title/);
  assert.ok((await op('playbook_reset', { id: mine.id })).ok);
  assert.equal((await op('playbook_get', { key: 'video' })).result.body, shipped.body);
  // Dropped, not lost.
  assert.ok((await op('history', { id: mine.id })).result.some((v: any) => v.data.body.includes('Harder light.')));
  assert.ok((await op('playbook_save', { key: 'video', changeNote: 'Back', version: shipped.version, body: mine.body })).ok);
  assert.equal((await op('playbook_get', { key: 'video' })).result.body, mine.body);
  // A change asked for on one client stays there, even where everyone's version is in force.
  const shared = (await op('playbook_save', { key: 'motion', scope: 'everyone', changeNote: 'Slower', edits: [{ find: '', replace: 'Slow every ease down.' }] })).result;
  const local = (await op('playbook_save', { key: 'motion', changeNote: 'Faster here', edits: [{ find: '', replace: 'Here, keep it brisk.' }] })).result;
  assert.equal(local.scope, 'workspace');
  assert.doesNotMatch(studio.store.get('playbook', shared.id).data.body, /brisk/);
  assert.match((await use('playbook_save', { key: 'motion', changeNote: 'Which?', edits: [{ find: '', replace: 'Anything at all here.' }] })).text, /which brand/);
  // Standing on a client with its own version, everyone's can still be read and changed against.
  const all = (await op('playbook_get', { key: 'motion', scope: 'everyone' })).result;
  assert.doesNotMatch(all.body, /brisk/);
  assert.ok((await op('playbook_save', { key: 'motion', scope: 'everyone', version: all.version, changeNote: 'Slower still', edits: [{ find: '', replace: 'Hold the last frame.' }] })).ok);
});

test('an approval ends when an agent changes the sheet, and an AI label is only taken off by the person', async () => {
  const host = (await op('library_save', { item: { kind: 'character', name: 'Ines', isAi: true } })).result;
  await op('library_approve', { id: host.id, rev: host.rev, approved: true });
  const agent = await connect(studio.config.agentToken);
  const denied = await agent('library_save', { id: host.id, item: { isAi: false } });
  assert.equal(denied.result.waiting, true);
  assert.equal(studio.store.get('libraryItem', host.id).data.isAi, true);
  await agent('library_save', { id: host.id, item: { promptText: 'Grey bob, round glasses.' } });
  assert.equal(studio.store.get('libraryItem', host.id).data.approved, false);
  // Going back to before the label was set doesn't take it off, or bring an approval back.
  await op('library_approve', { id: host.id, rev: studio.store.get('libraryItem', host.id).rev, approved: true });
  const plain = (await op('library_save', { item: { kind: 'character', name: 'Ola' } })).result;
  await op('library_save', { id: plain.id, item: { isAi: true } });
  await ask('Tidy these up.', `library:${plain.id}`);
  const inside = await connect(opened.at(-1)!.mcp.key);
  assert.ok((await inside('restore', { id: plain.id, rev: 1 })).ok);
  assert.deepEqual([studio.store.get('libraryItem', plain.id).data.isAi, studio.store.get('libraryItem', plain.id).rev], [true, 3]);
  assert.ok((await inside('restore', { id: host.id, rev: 2 })).ok);
  assert.equal(studio.store.get('libraryItem', host.id).data.approved, false);
  // After reading the web, moving the front picture elsewhere waits too.
  const face = await picture(9);
  await op('library_picture', { id: plain.id, media: face, view: 'Front' });
  await agent('captures_list', { workspaceId: ws });
  assert.equal((await agent('library_picture', { id: plain.id, media: face, view: 'Profile' })).result.waiting, true);
});

test('a long rewrite is compared without running out of room', () => {
  const lines = (tag: string) => Array.from({ length: 15000 }, (_, i) => (i % 2 ? '' : `${tag}${i % 7}`)).join('\n');
  assert.ok(changes(lines('a'), lines('b')).some((l) => l.type === 'add'));
});

test('the agent is told what changed, and a change it wants after reading the web is shown before it counts', async () => {
  const bag = (await op('library_save', { item: { kind: 'product', name: 'Dark roast' } })).result;
  const first = await ask('Make our video light warmer.', 'style:video');
  assert.match(prompts.at(-1)!, /has the playbook "[^"]+" open \(key video, a style of video\)/);
  assert.match(opened.at(-1)!.instructions, /- video: /);
  await op('playbook_save', { key: 'images', changeNote: 'No gradients', edits: [{ find: '', replace: 'Never put a gradient behind a product.' }] });
  assert.equal(await ask('Try again.', 'style:video'), first);
  assert.match(prompts.at(-1)!, /images/);
  const threadId = await ask('And now this sheet.', `library:${bag.id}`);
  assert.match(prompts.at(-1)!, /product sheet "Dark roast" open/);
  const use = await connect(opened.at(-1)!.mcp.key);
  await use('captures_list', {});
  const before = (await op('playbook_get', { key: 'video' })).result.body;
  const wanted = await use('playbook_save', { key: 'video', edits: [{ find: '', replace: 'Warm the shadows, keep skin natural.' }], changeNote: 'Warmer light, as asked' });
  assert.equal(wanted.result.waiting, true);
  assert.equal((await op('playbook_get', { key: 'video' })).result.body, before);
  const asked = studio.store.get('suggestion', wanted.result.suggestionId);
  assert.equal(asked.data.threadId, threadId);
  const late = await use('playbook_save', { key: 'writing', edits: [{ find: '', replace: 'Say the price out loud.' }], changeNote: 'Say prices' });
  await op('playbook_save', { key: 'writing', changeNote: 'Mine first', edits: [{ find: '', replace: 'Never mention price.' }] });
  assert.match((await op('suggestion_decide', { id: late.result.suggestionId, allow: true })).error!, /changed in the meantime/);
  assert.ok((await op('suggestion_decide', { id: asked.id, allow: true })).ok);
  const after = (await op('playbook_get', { key: 'video' })).result;
  assert.equal(after.from, 'workspace');
  assert.ok(after.body.endsWith('Warm the shadows, keep skin natural.'));
});
