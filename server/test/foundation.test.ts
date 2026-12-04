import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';

import { createStudio, type Studio } from '../src/app.ts';

let studio: Studio;
let base: string;
let home: string;

const cookie = () => `studio_${studio.port()}=${studio.config.webToken}`;
const op = async (name: string, input: unknown, workspaceId?: string) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: cookie(), 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return { status: response.status, ...(await response.json() as { ok: boolean; result?: any; error?: string }) };
};
const agent = async (workspace?: string) => {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp?agent=Claude%20Code${workspace ? `&workspace=${workspace}` : ''}`), { requestInit: { headers: { authorization: `Bearer ${studio.config.agentToken}` } } }));
  return client;
};
const text = (r: any) => r.content.find((c: any) => c.type === 'text').text as string;

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('strangers get nothing', async () => {
  assert.equal((await fetch(`${base}/api/snapshot`)).status, 401);
  assert.equal((await fetch(`${base}/mcp`, { method: 'POST', body: '{}' })).status, 401);
  const foreign = await fetch(`${base}/api/op/workspaces_list`, { method: 'POST', headers: { cookie: cookie(), 'x-studio': '1', origin: 'http://evil.example' }, body: '{}' });
  assert.equal(foreign.status, 403);
  const noHeader = await fetch(`${base}/api/op/workspaces_list`, { method: 'POST', headers: { cookie: cookie() }, body: '{}' });
  assert.equal(noHeader.status, 403);
});

test('an outside agent changes the studio and an open window hears it at once', async () => {
  const events: any[] = [];
  const socket = new WebSocket(`${base.replace('http', 'ws')}/ws`, { headers: { cookie: cookie() } });
  await new Promise<void>((resolve, reject) => { socket.once('message', () => resolve()); socket.once('error', reject); });
  socket.on('message', (m) => events.push(JSON.parse(m.toString())));

  const client = await agent();
  const tools = (await client.listTools()).tools.map((t) => t.name);
  assert.ok(tools.includes('workspace_create'));
  assert.ok(tools.includes('note_save'));
  const made = JSON.parse(text(await client.callTool({ name: 'workspace_create', arguments: { name: 'Fernway', kind: 'client' } })));
  await new Promise((r) => setTimeout(r, 150));
  const change = events.find((e) => e.type === 'changes');
  assert.equal(change.changes[0].doc.id, made.id);
  assert.equal(change.actor.name, 'Claude Code');

  const snapshot = await (await fetch(`${base}/api/snapshot`, { headers: { cookie: cookie() } })).json() as any;
  assert.ok(snapshot.docs.some((d: any) => d.id === made.id && d.createdBy === 'Claude Code'));
  socket.close();
  await client.close();
});

test('notes, history and restore work for both the person and agents', async () => {
  const ws = (await op('workspace_create', { name: 'Notes co' })).result.id;
  const note = (await op('note_save', { text: 'Never use stock handshakes.', original: 'no handshakes pls' }, ws)).result;
  await op('note_save', { id: note.id, text: 'No stock handshake photos.' }, ws);
  const client = await agent(ws);
  const seen = JSON.parse(text(await client.callTool({ name: 'notes_list', arguments: {} })));
  assert.equal(seen[0].text, 'No stock handshake photos.');
  await client.callTool({ name: 'restore', arguments: { id: note.id, rev: 1 } });
  assert.equal((await op('read', { id: note.id })).result.text, 'Never use stock handshakes.');
  const bad = await client.callTool({ name: 'note_save', arguments: { text: 'x' } });
  assert.equal(bad.isError, true);
  await client.close();
});

test('a stale write is refused and bad input is explained', async () => {
  const ws = (await op('workspace_create', { name: 'Conflicts' })).result.id;
  assert.throws(() => studio.store.write({ type: 'user' }, 'x', (w) => w.update('workspace', ws, { name: 'B' }, { rev: 99 })), /changed by/);
  const missing = await op('workspace_update', { id: 'ws_none', patch: { name: 'x' } });
  assert.equal(missing.status, 404);
});

test('an older saved video edit receives new nested defaults without rewriting the record', async () => {
  const workspaceId = (await op('workspace_create', { name: 'Older studio' })).result.id;
  const version = studio.store.write({ type: 'user' }, 'Saved a cut', (w) => w.create('version', {
    projectId: 'pc_older_video', label: 'A1', edit: { musicVolume: 0.4 },
  }, { workspaceId }));
  const { captions, cues, takes, ...edit } = version.data.edit;
  const legacy = JSON.stringify({ ...version.data, edit });
  studio.store.db.prepare('UPDATE docs SET data = ? WHERE id = ?').run(legacy, version.id);

  const snapshot = await (await fetch(`${base}/api/snapshot`, { headers: { cookie: cookie() } })).json() as { docs: Array<{ id: string; data: typeof version.data }> };
  const restored = snapshot.docs.find((doc) => doc.id === version.id)!;
  assert.deepEqual(restored.data.edit, { ...edit, captions: [], cues: [], takes: {} });
  assert.equal(studio.store.db.prepare('SELECT data FROM docs WHERE id = ?').get(version.id)?.data, legacy);
});

test('files are stored once and typed by their bytes', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const a = await studio.media.add(png, 'one.png');
  const b = await studio.media.add(png, 'two.jpg');
  assert.equal(a.id, b.id);
  assert.equal(a.mime, 'image/png');
  assert.equal(a.width, 1);
  await assert.rejects(studio.media.add(Buffer.from('MZ\x90\x00binary'), 'x.png'), /only images/);
  const served = await fetch(`${base}/media/${a.id}`, { headers: { cookie: cookie(), range: 'bytes=0-3' } });
  assert.equal(served.status, 206);
});
