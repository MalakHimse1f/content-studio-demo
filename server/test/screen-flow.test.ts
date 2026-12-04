// A shot made from a real screen recording on a device someone is using, through the app's own actions:
// the device, the recording, the start photo and its licence, the green-screen clip, the free overlay,
// where the green was lost, and laying it again. Real ffmpeg, a stand-in agent, nothing paid.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { slotOf } from '@studio/shared/media';
import { screenStep } from '@studio/shared/screen';
import type { AgentDriver } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { tellsFor } from '../src/ops/review.ts';
import { plateFrame, recordingFrame } from './plate.ts';

const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open() {
    return { alive: true, resumed: false, turn: async () => ({ reason: 'done' }), interrupt: async () => {}, configure: async () => true, close: async () => {} };
  },
};

let studio: Studio;
let base: string;
let home: string;
let files: string;

const op = async (name: string, input: unknown, workspaceId: string | null) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const must = async (name: string, input: unknown, workspaceId: string | null) => {
  const reply = await op(name, input, workspaceId);
  assert.ok(reply.ok, `${name}: ${reply.error}`);
  return reply.result;
};
const upload = async (file: string) => {
  const response = await fetch(`${base}/api/upload?name=${path.basename(file)}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1' }, body: new Uint8Array(fs.readFileSync(file)) });
  const reply = await response.json() as { ok: boolean; result: { id: string }; error?: string };
  assert.ok(reply.ok, reply.error);
  return reply.result.id;
};
/** Frames written straight into an MP4. */
const film = async (name: string, w: number, h: number, frames: Uint8Array[]) => {
  const out = path.join(files, name);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-framerate', '30', '-i', '-', '-c:v', 'libx264', '-crf', '18', '-pix_fmt', 'yuv420p', out], { input: Buffer.concat(frames), windowsHide: true });
  return upload(out);
};
const finished = async (id: string) => {
  const job = await studio.services.making.wait(id, 120_000);
  assert.equal(job.data.status, 'done', job.data.error);
  return job;
};
const setup = (id: string) => studio.store.get('screenDemo', id);

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-screen-'));
  files = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-screen-files-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});

after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(files, { recursive: true, force: true });
});

test('a screen-recording shot is set up, laid for free, says where the green was lost, and can be laid again', { timeout: 240_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Apps' }, null)).id as string;
  const idea = await must('concept_save', { idea: { platform: 'tiktok', format: 'short_video', title: 'The app nobody told you about', topic: 'apps', hook: 'Why did nobody tell me about this?', angle: 'Show it working.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'Phone in hand' }] } } }, ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { caption: 'Found it.', video: { durationSec: 3, style: 'ugc', continuity: {}, shots: [
    { part: 'Hook', from: 0, to: 1, sees: 'A phone in hand, scrolling the app', screen: 'phone', onScreen: 'why did nobody tell me' },
    { part: 'After', from: 1, to: 3, sees: 'The result' },
  ] } } }, ws);
  const shot = draft.video.shots[0].id as string;
  assert.equal(draft.video.shots[0].screen, 'phone', 'a draft can mark a shot as a screen recording on a device');
  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;

  // The device first; then the steps it needs say themselves.
  const first = await must('screen_set', { draftId: draft.id, shotId: shot }, ws);
  assert.equal(first.device, 'phone', 'the device comes from the draft');
  assert.match(first.next, /screen recording/);

  // The person's recording.
  const W = 270, H = 480, N = 30;
  const recording = await film('recording.mp4', 180, 390, Array.from({ length: 45 }, (_, i) => recordingFrame(i, 180, 390).data));
  const after1 = await must('screen_set', { draftId: draft.id, shotId: shot, recording }, ws);
  assert.match(after1.next, /photo of someone using a phone/);

  // The start photo: no face, and where it came from.
  const still = path.join(files, 'photo.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', still], { input: Buffer.from(plateFrame(0, { w: W, h: H, frames: N, finger: false }).picture.data), windowsHide: true });
  const photoMedia = await upload(still);
  assert.match((await op('start_photo_save', { media: photoMedia, use: 'screen', device: 'phone', reuse: 'free', faces: 'some', url: 'https://example.com/p', licence: 'Unsplash License' }, ws)).error!, /face/);
  assert.match((await op('start_photo_save', { media: photoMedia, use: 'screen', device: 'phone', reuse: 'free' }, ws)).error!, /where it came from/);
  assert.match((await op('start_photo_save', { media: recording, use: 'screen', reuse: 'own' }, ws)).error!, /has to be a photo/);
  const photo = await must('start_photo_save', { media: photoMedia, use: 'screen', device: 'phone', reuse: 'free', url: 'https://unsplash.com/photos/abc', site: 'Unsplash', author: 'A. Photographer', licence: 'Unsplash License', licenceUrl: 'https://unsplash.com/license', scene: 'A hand holding a phone' }, ws);
  assert.equal(photo.mayUse, 'Free to reuse and change');
  const person = await must('start_photo_save', { media: photoMedia, use: 'person', reuse: 'ask', url: 'https://example.com/q', licence: 'not stated' }, ws);
  assert.match((await op('screen_set', { draftId: draft.id, shotId: shot, photoId: person.id }, ws)).error!, /swapping in a character/);
  const after2 = await must('screen_set', { draftId: draft.id, shotId: shot, photoId: photo.id }, ws);
  assert.match(after2.next, /costs money/);
  assert.equal(after2.laying, undefined, 'nothing is laid before the green-screen clip is there');

  // The green-screen clip: the studio lays the recording over it by itself.
  const plate = await film('plate.mp4', W, H, Array.from({ length: N }, (_, i) => plateFrame(i, { w: W, h: H, frames: N, lost: [18, 22] }).picture.data));
  const laid = await must('screen_set', { draftId: draft.id, shotId: shot, plate }, ws);
  assert.ok(laid.laying, 'both halves in: it is laid at once');
  const job = await finished(laid.laying);
  const done = setup(laid.id);
  assert.equal(done.data.status, 'done');
  assert.equal(done.data.plateBy, 'you');
  assert.equal(done.data.report!.lost.length, 1, JSON.stringify(done.data.report));
  assert.ok(Math.abs(done.data.report!.lost[0]!.from - 0.6) < 0.05 && Math.abs(done.data.report!.lost[0]!.to - 0.77) < 0.05, JSON.stringify(done.data.report!.lost));
  assert.match(job.data.issues.join(' '), /lost its green from 0\.6 s/);
  assert.equal(done.data.looks.length, 2, 'frames across the clip, and frames around the lost stretch');
  assert.equal(screenStep(done.data, { job: job.data }), 'done');
  // It is in the shot, with the photo it started from kept beside it.
  const item = slotOf(studio.store.get('version', v).data, shot)!;
  assert.equal(item.media, done.data.result);
  assert.equal(item.start, photo.id);
  assert.equal(item.own, false, 'laid by the studio, so an agent may still remake it');
  const info = studio.media.get(done.data.result!);
  assert.deepEqual([info.width, info.height], [W, H]);
  assert.ok(Math.abs((info.durationSec ?? 0) - 1) < 0.1);
  // No green is left in a good frame.
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', '0.3', '-i', studio.media.file(done.data.result!), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true, maxBuffer: 1 << 24 });
  let green = 0;
  for (let p = 0; p < raw.length; p += 3) if (raw[p + 1]! - Math.max(raw[p]!, raw[p + 2]!) > 40) green++;
  assert.ok(green < 30, `${green} green pixels`);

  // Adjusting it and laying it again is free; the earlier one is kept.
  assert.equal((await op('screen_set', { draftId: draft.id, shotId: shot, plate }, ws)).result?.laying, undefined, 'nothing changed, nothing laid');
  const again = await must('screen_lay', { draftId: draft.id, shotId: shot, settings: { grain: 0, light: 0.2 } }, ws);
  await finished(again.jobId);
  const second = slotOf(studio.store.get('version', v).data, shot)!;
  assert.notEqual(second.media, item.media);
  assert.ok(second.earlier.includes(item.media!));
  assert.equal(setup(laid.id).data.settings.light, 0.2);

  // The start photo shows up in the checks when it may not be reused, and a swapped-in person must be disclosed.
  await must('version_put', { versionId: v, place: draft.video.shots[1].id, media: photoMedia, start: person.id }, ws);
  const tells = tellsFor({ ...studio.services, actor: { type: 'user' }, workspaceId: ws, threadId: null }, studio.store.get('project', project), studio.store.get('draft', draft.id), studio.store.get('version', v));
  assert.ok(tells.some((t) => t.key === `photo:${person.id}`), 'a photo whose licence is unclear is flagged');
  assert.ok(tells.some((t) => t.key === `disclose:${person.id}`), 'a person put there with AI needs a disclosure');
  assert.ok(!tells.some((t) => t.key === `photo:${photo.id}`), 'a photo free to reuse is not');

  // An ordinary shot again.
  await must('screen_set', { draftId: draft.id, shotId: shot, off: true }, ws);
  assert.equal(studio.store.get('draft', draft.id).data.video!.shots[0]!.screen, '');
  assert.equal(studio.store.list('screenDemo', ws).length, 0);
});
