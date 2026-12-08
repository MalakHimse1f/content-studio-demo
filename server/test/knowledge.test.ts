import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { originOf } from '@studio/shared/knowledge';
import { createStudio, type Studio } from '../src/app.ts';

let studio: Studio;
let base: string;
let home: string;
let ws: string;

const op = async (name: string, input: unknown, workspaceId?: string) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-knowledge-'));
  studio = await createStudio({ home, port: 0, drivers: [] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await op('workspace_create', { name: 'Fernway Coffee', website: 'fernway.example' })).result.id;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('what the person saves carries where it came from', async () => {
  const note = (await op('note_save', { topic: 'facts', text: 'We do not run discounts.' }, ws)).result;
  assert.deepEqual({ by: studio.store.get('note', note.id).data.origin?.by, how: studio.store.get('note', note.id).data.origin?.how }, { by: 'you', how: 'typed' });
  const peer = (await op('peer_save', { peer: { kind: 'competitor', name: 'Kiln and Kettle', url: 'https://tiktok.com/@kilnandkettle' } }, ws)).result;
  const origin = originOf(studio.store.get('peer', peer.id));
  assert.equal(origin.how, 'link');
  assert.equal(origin.url, 'https://tiktok.com/@kilnandkettle');
});

test('the basics take an address, a phone and a look, and remember who said each', async () => {
  const saved = await op('workspace_update', { id: ws, patch: { address: '214 Alder St, Portland, OR', phone: '(503) 555 0142', look: { palette: [{ name: 'Forest', hex: '#2F4A3A' }], type: 'Recoleta for headlines', notes: '' } } }, ws);
  assert.ok(saved.ok, saved.error);
  const data = studio.store.get('workspace', ws).data;
  assert.equal(data.address, '214 Alder St, Portland, OR');
  assert.equal(data.look.palette[0]!.hex, '#2F4A3A');
  assert.deepEqual(Object.keys(data.origins).sort(), ['address', 'look', 'phone']);
  assert.equal(data.origins.address!.by, 'you');
});

test('a past version is read with who and when, and restored as a new version', async () => {
  const made = (await op('note_save', { topic: 'voice', voiceKind: 'rule', text: 'Say the temperature.' }, ws)).result;
  await op('note_save', { id: made.id, text: 'Say 94 °C, 15 g, 30 seconds.' }, ws);
  const history = (await op('doc_history', { id: made.id }, ws)).result;
  assert.equal(history.kind, 'note');
  assert.deepEqual(history.versions.map((v: { rev: number; by: string }) => [v.rev, v.by]), [[2, 'you'], [1, 'you']]);
  assert.equal(history.versions[1].data.text, 'Say the temperature.');
  const restored = await op('doc_restore', { id: made.id, rev: 1 }, ws);
  assert.ok(restored.ok, restored.error);
  const now = studio.store.get('note', made.id);
  assert.equal(now.rev, 3);
  assert.equal(now.data.text, 'Say the temperature.');
  assert.equal(studio.store.history(made.id).length, 3);
  assert.equal((await op('doc_restore', { id: made.id, rev: 9 }, ws)).ok, false);
});

test('a competitor or a format can be turned off and stays', async () => {
  const peer = (await op('peer_save', { peer: { kind: 'creator', name: 'Ethan Rode' } }, ws)).result;
  const off = await op('peer_save', { id: peer.id, peer: { active: false } }, ws);
  assert.ok(off.ok, off.error);
  assert.equal(studio.store.get('peer', peer.id).data.active, false);
});
