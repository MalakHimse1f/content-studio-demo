// The person's real asset in place of a made one, and the role slots a piece is made from.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { cutInputs, isYours, slotOf, yoursSound } from '@studio/shared/media';
import { castNext, slotState, type Cast, type Role } from '@studio/shared/roles';
import { createStudio, type Studio } from '../src/app.ts';
import type { Renderer } from '../src/media/render.ts';
import { confirmRoles, inFormat } from './inFormat.ts';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let n = 0;
const picture = () => Buffer.concat([PNG, Buffer.from(`#${++n}`)]);
/** A tenth of a second of silence, as a WAV file. */
function wav(): Buffer {
  const samples = 800 + ++n;
  const b = Buffer.alloc(44 + samples * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples * 2, 40);
  return b;
}
const renderer: Renderer = { fonts: async (f) => f.slice(0, 1) as string[], still: async () => picture(), motion: async () => [], close: async () => {} };

let studio: Studio;
let base: string;
let home: string;
const op = async (name: string, input: unknown, workspaceId: string | null) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const must = async (name: string, input: unknown, workspaceId: string | null) => {
  const reply = await op(name, input, workspaceId);
  assert.ok(reply.ok, `${name}: ${reply.error}`);
  return reply.result;
};
const upload = async (bytes: Buffer, name: string) => {
  const response = await fetch(`${base}/api/upload?name=${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1' }, body: new Uint8Array(bytes) });
  return ((await response.json()) as { result: { id: string } }).result.id;
};
const asAgent = (name: string, input: unknown, ws: string) => studio.registry.call(name, input, {
  ...studio.services, actor: { type: 'agent', provider: 'claude', model: 'm1', threadId: null }, workspaceId: ws, threadId: null,
} as never) as Promise<any>;

async function piece(name: string, format: string, draft: Record<string, unknown>) {
  const ws = (await must('workspace_create', { name }, null)).id as string;
  const sketch = format.endsWith('video') ? { kind: 'shots', lines: [{ label: '0s', text: 'The claim' }] } : { kind: 'slides', lines: [{ label: '1', text: 'The crack' }] };
  const idea = await must('concept_save', inFormat({ idea: { platform: 'instagram', format, title: `${name}: mending a split gunwale`, topic: 'repairs', hook: 'That crack is not the end of it.', angle: 'Show the repair.', sketch } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const saved = await must('draft_save', { projectId: project, draft }, ws);
  confirmRoles(studio.store as never);
  return { ws, project, draft: saved };
}

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-replace-'));
  studio = await createStudio({ home, port: 0, drivers: [], renderer });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a slot is open until it is filled, and the Board says how many are left before making', () => {
  const role = (key: string, required: boolean): Role => ({ key, name: key, kind: 'character', required, count: 1, for: '' } as Role);
  const roles = [role('presenter', true), role('product', true), role('setting', false)];
  const none: Cast = { picks: {}, confirmedAt: '' };
  assert.deepEqual(roles.map((r) => slotState(r, none)), ['open', 'open', 'empty']);
  assert.equal(castNext(roles, none).missing, '2 assets picked');
  const agent: Cast = { picks: { presenter: { assetIds: ['a1'], make: '', skipped: false, why: 'She is on the brand.', by: 'agent' } }, confirmedAt: '' };
  assert.equal(slotState(roles[0]!, agent), 'suggested', 'an agent pick is a suggestion until the person says yes');
  assert.equal(castNext(roles, agent).missing, 'an asset picked');
  const all: Cast = { picks: { ...agent.picks, product: { assetIds: [], make: 'The new mug', skipped: false, why: '', by: 'you' }, setting: { assetIds: [], make: '', skipped: true, why: '', by: 'you' } }, confirmedAt: '' };
  assert.deepEqual(castNext(roles, all), { missing: '', confirm: true, open: [] }, 'everything filled, and still waiting for the yes');
  assert.equal(slotState(roles[2]!, all), 'skipped');
  assert.equal(castNext(roles, { ...all, confirmedAt: '2026-12-08T00:00:00.000Z' }).confirm, false);
});

test('a picture the person gives replaces a made one: kept, marked as theirs, and only theirs through an agent', async () => {
  const p = await piece('Replace a picture', 'image_post', { frames: [{ headline: 'Meet the mug' }] });
  const frame = p.draft.frames[0].id as string;
  const version = (await must('version_start', { draftId: p.draft.id }, p.ws)).id as string;
  const made = await upload(picture(), 'made.png');
  await asAgent('version_put', { versionId: version, place: frame, media: made, tool: 'Image model' }, p.ws);
  assert.equal(isYours(studio.store.get('version', version).data, frame), false);

  // From the canvas, by the person.
  const theirs = await upload(picture(), 'real-photo.png');
  const done = await must('asset_replace', { draftId: p.draft.id, place: frame, media: theirs }, p.ws);
  assert.equal(done.versionId, version, 'a picture is replaced in place');
  const slot = slotOf(studio.store.get('version', version).data, frame)!;
  assert.equal(slot.media, theirs);
  assert.ok(slot.earlier.includes(made), 'the made one is kept');
  assert.ok(isYours(studio.store.get('version', version).data, frame));
  await assert.rejects(asAgent('version_put', { versionId: version, place: frame, media: made }, p.ws), /their own file/, 'an agent does not replace theirs unasked');

  // By message: an agent may carry only a file the person attached.
  const stranger = await upload(picture(), 'found.png');
  await assert.rejects(asAgent('asset_replace', { draftId: p.draft.id, place: frame, media: stranger }, p.ws), /person attached/);
  const sent = await upload(picture(), 'newer-photo.png');
  studio.store.write({ type: 'user' }, 'Sent a message', (w) => {
    const thread = w.create('thread', { place: `project:${p.project}`, title: 'Replace it', provider: 'claude' }, { workspaceId: p.ws });
    w.create('message', { threadId: thread.id, role: 'user', parts: [{ type: 'text', text: 'Use my photo' }, { type: 'image', media: sent }] }, { workspaceId: p.ws });
  });
  await asAgent('asset_replace', { draftId: p.draft.id, place: frame, media: sent }, p.ws);
  const after = studio.store.get('version', version).data;
  assert.equal(slotOf(after, frame)!.media, sent);
  assert.ok(isYours(after, frame), 'still marked as theirs when an agent carried it');
  assert.ok(slotOf(after, frame)!.earlier.includes(theirs));
});

test('a voice the person gives goes into a new version that the next join uses, and the old version keeps the old voice', async () => {
  const p = await piece('Replace the voice', 'short_video', { caption: 'Mended.', video: { durationSec: 4, style: 'brand', continuity: {}, shots: [{ part: 'Hook', from: 0, to: 2, sees: 'The crack' }, { part: 'Fix', from: 2, to: 4, sees: 'The fix' }] } });
  const first = (await must('version_start', { draftId: p.draft.id }, p.ws)).id as string;
  const madeVoice = await upload(wav(), 'made-voice.wav');
  await asAgent('video_edit', { versionId: first, voice: madeVoice }, p.ws);
  await assert.rejects(must('asset_replace', { draftId: p.draft.id, place: 'voice', media: await upload(picture(), 'x.png') }, p.ws), /sound file/);

  const real = await upload(wav(), 'my-voice.wav');
  const done = await must('asset_replace', { draftId: p.draft.id, place: 'voice', media: real }, p.ws);
  assert.notEqual(done.versionId, first, 'a new version');
  const old = studio.store.get('version', first).data;
  const next = studio.store.get('version', done.versionId).data;
  assert.equal(old.edit.voice, madeVoice, 'the old version keeps the old voice');
  assert.equal(next.edit.voice, real);
  assert.ok(yoursSound(next, 'voice'));
  assert.equal(studio.store.get('draft', p.draft.id).data.showing, done.versionId, 'the new one is on show');
  assert.ok(cutInputs(studio.store.get('draft', p.draft.id).data, next).includes(real), 'the next join is made with it');
  await assert.rejects(asAgent('video_edit', { versionId: done.versionId, voice: madeVoice }, p.ws), /own recording/, 'an agent does not swap their voice back unasked');
  await must('video_edit', { versionId: done.versionId, voice: madeVoice }, p.ws);
  assert.equal(yoursSound(studio.store.get('version', done.versionId).data, 'voice'), false, 'the person changing it takes the mark off');
});

test('a version saved when "your own voice" was a made-with line reads with the field set, and the line gone', async () => {
  const p = await piece('Older voice', 'short_video', { caption: 'Older.', video: { durationSec: 2, style: 'brand', continuity: {}, shots: [{ part: 'Hook', from: 0, to: 2, sees: 'The crack' }] } });
  const id = (await must('version_start', { draftId: p.draft.id }, p.ws)).id as string;
  const voice = await upload(wav(), 'their-voice.wav');
  // Write it the old way, straight into the database: no `yours`, and the mark in what it was made with.
  const row = studio.store.db.prepare('select data from docs where id = ?').get(id) as { data: string };
  const data = JSON.parse(row.data);
  delete data.edit.yours;
  data.edit.voice = voice;
  data.madeWith = ['Your own voice recording', 'Drawn in code'];
  studio.store.db.prepare('update docs set data = ? where id = ?').run(JSON.stringify(data), id);
  const read = studio.store.get('version', id).data;
  assert.ok(yoursSound(read, 'voice'), 'still their voice');
  assert.equal(yoursSound(read, 'music'), false);
  assert.deepEqual(read.madeWith, ['Drawn in code'], 'the made-with list no longer carries it');
  await assert.rejects(asAgent('video_edit', { versionId: id, voice: await upload(wav(), 'made.wav') }, p.ws), /own recording/, 'and an agent still leaves it');
});
