import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { noteRev } from '@studio/shared/domain';
import { asTitle, titlesIn } from '../src/agents/titles.ts';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

let studio: Studio;
let base: string;
let home: string;
let reply: (asked: string) => string;
const opened: SessionSpec[] = [];

const driver: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'One', efforts: ['low', 'medium'], defaultEffort: 'medium' }], defaultModel: 'm1', abilities: [], connectors: ['canva'] }),
  open: async (spec) => {
    opened.push(spec);
    return {
      alive: true, resumed: false,
      turn: async (input, emit) => { emit({ type: 'text-end', block: 'a', text: reply(input.text) }); return { reason: 'done' }; },
      interrupt: async () => {}, configure: async () => true, close: async () => {},
    };
  },
};

const op = async (name: string, input: unknown, workspaceId?: string) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const outside = async (workspace: string, name: string) => {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp?agent=${name}&workspace=${workspace}`), { requestInit: { headers: { authorization: `Bearer ${studio.config.agentToken}` } } }));
  const use = async (tool: string, args: Record<string, unknown>) => {
    const got = await client.callTool({ name: tool, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
    return { ok: !got.isError, text: got.content[0]?.text ?? '' };
  };
  return { client, use };
};
const note = (id: string) => studio.store.get('note', id);
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(done());
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-notes-'));
  studio = await createStudio({ home, port: 0, drivers: [driver] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  await op('agents_probe', {});
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a title is read out of whatever was said around it, and only if it is one', () => {
  assert.deepEqual(titlesIn('Here you go:\n```json\n{"n1":"Leave the oven open"}\n```'), { n1: 'Leave the oven open' });
  assert.deepEqual(titlesIn('I cannot.'), {});
  assert.equal(asTitle('  Leave the\noven temperature open. '), 'Leave the oven temperature open');
  assert.equal(asTitle('Oven'), '');
  assert.equal(asTitle('x '.repeat(30)), '');
  assert.equal(asTitle(7), '');
});

test('a missing title is written by one run that can only answer, and the words keep their version', async () => {
  const ws = (await op('workspace_create', { name: 'Titles co' })).result.id;
  const saved = (await op('note_save', { text: 'Refresh slices in a hot oven; every kitchen differs.' }, ws)).result;
  reply = () => '{"n1":"Leave the oven temperature open."}';
  opened.length = 0;
  assert.deepEqual((await op('notes_title_start', { ids: [saved.id] }, ws)).result, { queued: 1 });
  await until(() => note(saved.id).data.title !== '');
  assert.equal(note(saved.id).data.title, 'Leave the oven temperature open');
  assert.equal(note(saved.id).data.titleOrigin, 'agent');
  assert.equal(note(saved.id).data.titling, '');
  assert.equal(noteRev(note(saved.id)), saved.rev);
  const [spec] = opened;
  assert.equal(spec!.bare, true);
  assert.deepEqual(spec!.connectors, []);
  assert.equal(spec!.mcp.key, '');
  assert.equal(spec!.effort, 'low');
  // An edit made against the words as they were still goes through, and moves the version on.
  assert.ok((await op('note_save', { id: saved.id, text: 'Refresh slices in a hot oven.', ifRev: saved.rev }, ws)).ok);
  assert.match((await op('note_save', { id: saved.id, text: 'Late.', ifRev: saved.rev }, ws)).error!, /changed while you were editing/);
  assert.match((await op('note_remove', { id: saved.id, ifRev: saved.rev }, ws)).error!, /changed/);
  assert.ok((await op('note_remove', { id: saved.id, ifRev: noteRev(note(saved.id)) }, ws)).ok);
});

test('titles are kept even while the agent’s process still holds its folder', async () => {
  const ws = (await op('workspace_create', { name: 'Held folder co' })).result.id;
  const saved = (await op('note_save', { text: 'The side door sticks in wet weather.' }, ws)).result;
  reply = () => '{"n1":"The side door sticks when wet"}';
  const open = driver.open;
  let child: ReturnType<typeof spawn> | undefined;
  driver.open = async (spec) => {
    // A real agent's process is still in the folder for a moment after it is told to close.
    child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { cwd: spec.cwd, stdio: 'ignore' });
    return open(spec);
  };
  try {
    await op('notes_title_start', { ids: [saved.id] }, ws);
    await until(() => note(saved.id).data.title !== '');
    assert.equal(note(saved.id).data.titling, '');
  } finally {
    driver.open = open;
    child?.kill();
  }
});

test('a reply that streams in and then closes with nothing is still read', async () => {
  const ws = (await op('workspace_create', { name: 'Streaming co' })).result.id;
  const saved = (await op('note_save', { text: 'Deliveries go to the back gate.' }, ws)).result;
  const open = driver.open;
  driver.open = async (spec) => ({
    ...(await open(spec)),
    turn: async (_input, emit) => {
      emit({ type: 'text', block: 'a', delta: '{"n1":"Send deliveries ' });
      emit({ type: 'text', block: 'a', delta: 'to the back gate"}' });
      emit({ type: 'text-end', block: 'a', text: '' });
      return { reason: 'done' };
    },
  });
  try {
    await op('notes_title_start', { ids: [saved.id] }, ws);
    await until(() => note(saved.id).data.title !== '');
    assert.equal(note(saved.id).data.title, 'Send deliveries to the back gate');
  } finally {
    driver.open = open;
  }
});

test('an answer that is no title leaves it untitled, to be asked again', async () => {
  const ws = (await op('workspace_create', { name: 'No title co' })).result.id;
  const saved = (await op('note_save', { text: 'Pickup is Wednesday.' }, ws)).result;
  reply = () => 'I would rather not.';
  await op('notes_title_start', { ids: [saved.id] }, ws);
  await until(() => note(saved.id).data.titling === 'failed');
  assert.equal(note(saved.id).data.title, '');
  reply = () => '{"n1":"Pickup happens on Wednesday"}';
  await op('notes_title_start', { ids: [saved.id] }, ws);
  await until(() => note(saved.id).data.title !== '');
});

test('the person’s name for a note wins, and an agent’s goes when the words under it are rewritten', async () => {
  const ws = (await op('workspace_create', { name: 'Names co' })).result.id;
  const mine = (await op('note_save', { text: 'Never use stock smiles.', title: 'No stock smiles' }, ws)).result;
  const { client, use } = await outside(ws, 'Codex');
  assert.ok((await use('note_save', { id: mine.id, title: 'Another name for it' })).ok);
  assert.equal(note(mine.id).data.title, 'No stock smiles');
  const theirs = JSON.parse((await use('note_save', { text: 'Shoot on the bench.', title: 'Shoot where the work is' })).text);
  await use('note_save', { id: theirs.id, text: 'Shoot at the oven.' });
  assert.equal(note(theirs.id).data.title, '');
  assert.equal((await use('notes_title_start', { ids: [theirs.id] })).ok, false);
  await client.close();
});

test('naming a note in the background doesn’t make a waiting change to it look stale', async () => {
  const ws = (await op('workspace_create', { name: 'Proposals co' })).result.id;
  const saved = (await op('note_save', { text: 'Sells rye on Fridays.' }, ws)).result;
  const { client, use } = await outside(ws, 'Gemini');
  await use('captures_list', {});
  const offered = JSON.parse((await use('note_save', { id: saved.id, text: 'Sells rye on Saturdays.', title: 'Rye moved to Saturdays' })).text);
  reply = () => '{"n1":"Rye is sold on Fridays"}';
  await op('notes_title_start', { ids: [saved.id] }, ws);
  await until(() => note(saved.id).data.title !== '');
  const kept = await op('note_decide', { id: offered.id, rev: noteRev(note(offered.id)), keep: true }, ws);
  assert.ok(kept.ok, kept.error);
  assert.equal(note(saved.id).data.text, 'Sells rye on Saturdays.');
  assert.equal(note(saved.id).data.title, 'Rye moved to Saturdays');
  await client.close();
});

test('in the running studio a note an agent leaves unnamed is named without being asked, and the person’s isn’t', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-naming-'));
  const running = await createStudio({ home: dir, port: 0, drivers: [driver], nameNotes: true });
  const was = [studio, base] as const;
  studio = running;
  base = `http://127.0.0.1:${await running.listen()}`;
  try {
    await op('agents_probe', {});
    const ws = (await op('workspace_create', { name: 'Naming co' })).result.id;
    reply = () => '{"n1":"Pickup happens on Wednesday"}';
    const mine = (await op('note_save', { text: 'My own words stay untitled until I ask.' }, ws)).result;
    const helper = await outside(ws, 'helper');
    const saved = await helper.use('note_save', { workspaceId: ws, text: 'Pickup is on Wednesday.' });
    assert.ok(saved.ok, saved.text);
    const id = JSON.parse(saved.text).id as string;
    for (let i = 0; i < 400 && !note(id).data.title; i++) await new Promise((r) => setTimeout(r, 25));
    assert.equal(note(id).data.title, 'Pickup happens on Wednesday');
    assert.equal(note(mine.id).data.title, '');
    await helper.client.close();
  } finally {
    await running.close();
    [studio, base] = was;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
