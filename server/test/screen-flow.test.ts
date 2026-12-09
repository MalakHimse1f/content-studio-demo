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
import { inputsOf, leadIn, recordingWarning, screenNext, screenStep } from '@studio/shared/screen';
import { aiPerson } from '@studio/shared/tells';
import type { AgentDriver } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { lay } from '../src/media/screen-run.ts';
import { tellsFor } from '../src/ops/review.ts';
import { plateFrame, recordingFrame } from './plate.ts';
import { inFormat } from './inFormat.ts';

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

test('another device counts as a change, so the old overlay isn’t taken for the new one', () => {
  const phone = { plate: 'm_plate', recording: 'm_rec', device: 'phone', settings: {} } as never;
  const laptop = { plate: 'm_plate', recording: 'm_rec', device: 'laptop', settings: {} } as never;
  assert.notEqual(inputsOf(phone), inputsOf(laptop));
});

test('a recording of the wrong shape for the device is pointed out', () => {
  assert.equal(recordingWarning('phone', { width: 1170, height: 2532 }), null);
  assert.equal(recordingWarning('phone', { width: 886, height: 1920 }), null);
  assert.match(recordingWarning('phone', { width: 1920, height: 1080 })!, /isn’t the shape of an upright phone/);
  assert.match(recordingWarning('phone', { width: 1080, height: 1350 })!, /isn’t the shape/);
  assert.match(recordingWarning('phone', { width: 390, height: 844 })!, /only 390 px wide/);
  assert.equal(recordingWarning('laptop', { width: 1440, height: 900 }), null);
  assert.match(recordingWarning('desktop', { width: 1170, height: 2532 })!, /desktop screen is wide/);
  assert.equal(recordingWarning('phone', null), null);
});

test('a screen-recording shot is set up, laid for free, says where the green was lost, and can be laid again', { timeout: 240_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Apps' }, null)).id as string;
  const idea = await must('concept_save', inFormat({ idea: { platform: 'tiktok', format: 'short_video', title: 'The app nobody told you about', topic: 'apps', hook: 'Why did nobody tell me about this?', angle: 'Show it working.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'Phone in hand' }] } } }), ws);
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
  assert.match(after1.recordingWarning, /only 180 px wide/, 'a window narrowed to phone width is pointed out');
  assert.match(after1.next, /photo of someone using a phone/);

  // The start photo: no face, and where it came from.
  const still = path.join(files, 'photo.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', still], { input: Buffer.from(plateFrame(0, { w: W, h: H, frames: N, finger: false }).picture.data), windowsHide: true });
  const photoMedia = await upload(still);
  assert.match((await op('start_photo_save', { media: photoMedia, use: 'screen', device: 'phone', reuse: 'free', faces: 'some', url: 'https://example.com/p', licence: 'Unsplash License' }, ws)).error!, /face/);
  assert.match((await op('start_photo_save', { media: photoMedia, use: 'screen', device: 'phone', reuse: 'free' }, ws)).error!, /where it came from/);
  assert.match((await op('start_photo_save', { media: recording, use: 'screen', reuse: 'own' }, ws)).error!, /has to be a photo/);
  const keep = { media: photoMedia, use: 'screen', device: 'phone', reuse: 'free', url: 'https://unsplash.com/photos/abc', site: 'Unsplash', author: 'A. Photographer', licence: 'Unsplash License', licenceUrl: 'https://unsplash.com/license', scene: 'A hand holding a phone' };
  assert.match((await op('start_photo_save', keep, ws)).error!, /face shows/, 'whether a face shows has no default');
  const photo = await must('start_photo_save', { ...keep, faces: 'none' }, ws);
  // Changing something else keeps what was said about faces.
  assert.equal((await must('start_photo_save', { ...keep, id: photo.id, scene: 'A hand holding a phone, close' }, ws)).faces, 'none');
  assert.equal(photo.mayUse, 'Free to reuse and change');
  const person = await must('start_photo_save', { media: photoMedia, use: 'person', reuse: 'ask', url: 'https://example.com/q', licence: 'not stated', faces: 'some' }, ws);
  assert.equal((await must('start_photo_save', { media: photoMedia, use: 'person', reuse: 'ask', url: 'https://example.com/q', licence: 'not stated', id: person.id, note: 'kept' }, ws)).faces, 'some', 'an edit doesn’t reset faces to none');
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
  assert.deepEqual(studio.media.get(done.data.result!).sources, [plate, recording]);
  for (const look of done.data.looks) assert.deepEqual(studio.media.get(look).sources, [done.data.result]);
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
  const shot2 = draft.video.shots[1].id;
  await must('version_put', { versionId: v, place: shot2, media: photoMedia, start: person.id }, ws);
  const heldDraft = studio.store.get('draft', draft.id);
  const heldVersion = studio.store.get('version', v);
  const tells = tellsFor({ ...studio.services, actor: { type: 'user' }, workspaceId: ws, threadId: null }, studio.store.get('project', project), heldDraft, heldVersion);
  assert.equal(aiPerson(heldDraft.data, heldVersion.data, studio.store.list('startPhoto', ws), [])?.place, shot2);
  assert.ok(tells.some((t) => t.key === `photo:${person.id}`), 'a photo whose licence is unclear is flagged');
  assert.ok(tells.some((t) => t.key.startsWith('disclose:media:')), 'a person put there with AI needs a disclosure');
  assert.ok(!tells.some((t) => t.key === `photo:${photo.id}`), 'a photo free to reuse is not');

  // A new recording that never got laid (the job failed or was stopped) leaves the old one in the shot: no approval.
  const real = setup(laid.id).data.recording;
  studio.store.write({ type: 'system' }, 'Done', (w) => w.update('version', v, { making: false }));
  for (const job of studio.store.list('job').filter((j) => j.data.status === 'running')) await studio.services.making.wait(job.id, 60_000);
  studio.store.write({ type: 'system' }, 'A replacement that never laid', (w) => w.update('screenDemo', laid.id, { recording: photoMedia }));
  assert.match((await op('version_final', { projectId: project, versionId: v }, ws)).error!, /Shot 1 still shows the screen overlay from before your latest change/);
  const whole = (await must('version_start', { draftId: draft.id, from: v }, ws)).id as string;
  await must('version_put', { versionId: whole, place: 'cut', media: plate }, ws);
  await must('version_disclose', { versionId: whole, nobody: true }, ws);
  await must('version_final', { projectId: project, versionId: whole }, ws);
  await must('version_final', { projectId: project, versionId: null }, ws);
  studio.store.write({ type: 'system' }, 'Put back', (w) => w.update('screenDemo', laid.id, { recording: real }));
  assert.doesNotMatch((await op('version_final', { projectId: project, versionId: v }, ws)).error ?? '', /screen overlay/);

  // An ordinary shot again.
  await must('screen_set', { draftId: draft.id, shotId: shot, off: true }, ws);
  assert.equal(studio.store.get('draft', draft.id).data.video!.shots[0]!.screen, '');
  assert.equal(studio.store.list('screenDemo', ws).length, 0);
});

test('laying again keeps the trim, never lays over a clip put there by hand, remakes on the green-screen clip, and keeps photos tied to what was made from them', { timeout: 300_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Apps again' }, null)).id as string;
  const idea = await must('concept_save', inFormat({ idea: { platform: 'tiktok', format: 'short_video', title: 'One more app', topic: 'apps', hook: 'Look at this.', angle: 'Show it.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'Phone' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { caption: 'It.', video: { durationSec: 1, style: 'ugc', continuity: {}, shots: [{ part: 'Hook', from: 0, to: 1, sees: 'A phone in hand', screen: 'phone' }] } } }, ws);
  const shot = draft.video.shots[0].id as string;
  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  const asAgent = (name: string, input: unknown) => studio.registry.call(name, input, { ...studio.services, actor: { type: 'agent', provider: 'claude', model: 'm1', threadId: null }, workspaceId: ws, threadId: null }) as Promise<any>;
  const W = 270, H = 480, N = 30;
  const recording = await film('recording2.mp4', 180, 390, Array.from({ length: 45 }, (_, i) => recordingFrame(i, 180, 390).data));
  const still = path.join(files, 'photo2.png');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-i', '-', still], { input: Buffer.from(plateFrame(0, { w: W, h: H, frames: N, finger: false }).picture.data), windowsHide: true });
  const photoMedia = await upload(still);
  const save = (url: string) => must('start_photo_save', { media: photoMedia, use: 'screen', device: 'phone', reuse: 'ask', url, licence: 'not stated', faces: 'none' }, ws);
  const first = await save('https://example.com/first');
  const second = await save('https://example.com/second');
  await must('screen_set', { draftId: draft.id, shotId: shot, recording, photoId: first.id }, ws);

  // The model kept the photo's own screen for the first frames: lost only at the start.
  const plate = await film('plate2.mp4', W, H, Array.from({ length: N }, (_, i) => plateFrame(i, { w: W, h: H, frames: N, lost: [0, 5] }).picture.data));
  const laid = await must('screen_set', { draftId: draft.id, shotId: shot, plate }, ws);
  const job = await finished(laid.laying);
  let d = setup(laid.id).data;
  assert.equal(d.plateFrom, first.id, 'the clip remembers the photo it was made from');
  assert.equal(slotOf(studio.store.get('version', v).data, shot)!.start, first.id);
  assert.ok(leadIn(d.report) !== null && Math.abs(leadIn(d.report)! - 0.2) < 0.05, JSON.stringify(d.report));
  assert.deepEqual(d.report!.guessed, d.report!.lost, 'lost at the start, the screen there was carried on from how it moved');
  assert.match(job.data.issues.join(' '), /at the start\. There the screen follows how the phone moved/);
  assert.match(screenNext(d, { job: job.data }), /Start the shot there \(video_edit from 0\.2/);
  const seen = (await must('screen_get', { draftId: draft.id, shotId: shot }, ws))[0];
  assert.match(seen.greenLost[0], /at the start/, 'the agent reads the same words as the job and the screen');
  assert.match(seen.keepTheGoodPart, /green-screen clip \(the plate, not the laid clip\)/);

  // Trimmed past the lead-in, then laid again with other settings: the trim stays.
  await must('video_edit', { versionId: v, shot: { id: shot, from: 0.2, seconds: 0.8 } }, ws);
  await finished((await must('screen_lay', { draftId: draft.id, shotId: shot, settings: { grain: 0 } }, ws)).jobId);
  d = setup(laid.id).data;
  let version = studio.store.get('version', v).data;
  assert.equal(slotOf(version, shot)!.media, d.result);
  assert.equal(version.edit.shots[shot]?.from, 0.2, 'same clip and recording: the trim is kept');
  // Starting the recording elsewhere changes what the trim was set against: it goes.
  await finished((await must('screen_lay', { draftId: draft.id, shotId: shot, settings: { from: 0.3 } }, ws)).jobId);
  assert.equal(studio.store.get('version', v).data.edit.shots[shot]?.from, undefined, 'a different starting second drops the trim');
  await must('video_edit', { versionId: v, shot: { id: shot, from: 0.2, seconds: 0.8 } }, ws);
  await must('screen_set', { draftId: draft.id, shotId: shot, settings: { from: 0 } }, ws);
  await finished(setup(laid.id).data.jobId!);

  // The result goes to the version it was started for, whatever is on the canvas when it finishes.
  const beside = (await must('version_start', { draftId: draft.id, from: v }, ws)).id as string;
  const untouched = slotOf(studio.store.get('version', beside).data, shot)?.media;
  await must('version_show', { draftId: draft.id, versionId: v }, ws);
  const running = await must('screen_lay', { draftId: draft.id, shotId: shot, settings: { grain: 2 } }, ws);
  await must('version_show', { draftId: draft.id, versionId: beside }, ws);
  await finished(running.jobId);
  assert.equal(slotOf(studio.store.get('version', v).data, shot)!.media, setup(laid.id).data.result);
  assert.equal(slotOf(studio.store.get('version', beside).data, shot)?.media, untouched);
  await must('version_show', { draftId: draft.id, versionId: v }, ws);

  // A clip put in the shot by hand (spliced, trimmed, their own) is never laid over: the lay waits aside.
  const byHand = (await must('clip_splice', { parts: [{ media: setup(laid.id).data.result, from: 0, to: 0.5 }, { media: setup(laid.id).data.result, from: 0.5 }] }, ws)).media as string;
  await must('version_put', { versionId: v, place: shot, media: byHand }, ws);
  await finished((await must('screen_lay', { draftId: draft.id, shotId: shot, settings: { grain: 1 } }, ws)).jobId);
  d = setup(laid.id).data;
  assert.equal(slotOf(studio.store.get('version', v).data, shot)!.media, byHand, 'the clip put there by hand stays');
  assert.equal(d.versionId, null);
  assert.match((await must('screen_get', { draftId: draft.id, shotId: shot }, ws))[0].notInShot, /kept this lay aside/);
  await must('version_put', { versionId: v, place: shot, media: d.result, start: d.plateFrom }, ws);
  await must('video_edit', { versionId: v, shot: { id: shot, from: 0.2, seconds: 0.8 } }, ws);

  // Remaking the rest of a screen shot works on the green-screen clip, never the laid one.
  const next = await must('version_patch', { versionId: v, shotId: shot, at: 0.6, note: 'The thumb slips.', provider: 'claude' }, ws);
  const asked = studio.store.get('message', next.messageId).data;
  const text = asked.prompt ?? JSON.stringify(asked.parts);
  assert.match(text, new RegExp(`clip_splice \\[\\{"media": "${plate}", "from": 0`), 'the plate is cut and spliced');
  assert.match(text, /screen_set with draftId .* keeps your cut/);
  assert.match(text, /Never continue the laid clip/);
  assert.doesNotMatch(text, new RegExp(`"media": "${d.result}"`), 'the laid clip is not what gets spliced');
  await studio.agents.settled(next.threadId);
  // What the agent then does: the plate up to the cut, then a new rest (here the plate again), with keeps.
  const spliced = (await must('clip_splice', { parts: [{ media: plate, from: 0, to: 0.6 }, { media: plate, from: 0.6 }] }, ws)).media as string;
  const relaid = await asAgent('screen_set', { draftId: draft.id, shotId: shot, plate: spliced, keeps: 0.6 });
  await finished(relaid.laying);
  d = setup(laid.id).data;
  version = studio.store.get('version', next.id).data;
  assert.equal(slotOf(version, shot)!.media, d.result, 'laid again by itself into the new version');
  assert.equal(version.edit.shots[shot]?.from, 0.2, 'the start kept is before the cut, so the shot keeps its trim');
  assert.equal(d.plateKeeps, 0.6);
  studio.store.write({ type: 'system' }, 'Done', (w) => w.update('version', next.id, { making: false }));

  // The photo stays tied to the clip: an agent can't swap it under the clip; the person's swap clears the clip.
  await assert.rejects(asAgent('screen_set', { draftId: draft.id, shotId: shot, photoId: second.id }), /made from the photo there now/);
  const swapped = await must('screen_set', { draftId: draft.id, shotId: shot, photoId: second.id }, ws);
  assert.equal(swapped.plate, null, 'a different photo means a different clip');
  assert.equal(swapped.plateFrom, null);
  assert.equal(slotOf(studio.store.get('version', next.id).data, shot)!.start, first.id, 'the shot still says which photo its clip came from');

  // Removing a photo something was made from puts it away: its licence warning stays with the shot.
  // Switched off while it is being laid: the result is not put in.
  const held = slotOf(studio.store.get('version', next.id).data, shot)!.media;
  const late = await must('screen_set', { draftId: draft.id, shotId: shot, plate }, ws);
  await must('screen_set', { draftId: draft.id, shotId: shot, off: true }, ws);
  await finished(late.laying);
  assert.equal(slotOf(studio.store.get('version', next.id).data, shot)!.media, held);
  const removed = await must('start_photo_remove', { id: first.id }, ws);
  assert.equal(removed.archived, first.id);
  assert.equal(studio.store.get('startPhoto', first.id).data.archived, true);
  assert.ok(!(await must('start_photos_list', {}, ws)).some((p: { id: string }) => p.id === first.id), 'no longer offered');
  const tells = tellsFor({ ...studio.services, actor: { type: 'user' }, workspaceId: ws, threadId: null }, studio.store.get('project', project), studio.store.get('draft', draft.id), studio.store.get('version', next.id));
  assert.ok(tells.some((t) => t.key === `photo:${first.id}`), 'its unclear licence is still flagged');
  const unused = await save('https://example.com/unused');
  assert.equal((await must('start_photo_remove', { id: unused.id }, ws)).removed, unused.id, 'a photo nothing was made from is removed');
});

test('a clip with an odd width or height is laid and written at the nearest even size', { timeout: 120_000 }, async () => {
  const W = 271, H = 481, N = 12;
  const plate = path.join(files, 'odd.mkv');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-framerate', '30', '-i', '-', '-c:v', 'ffv1', plate], { input: Buffer.concat(Array.from({ length: N }, (_, i) => plateFrame(i, { w: W, h: H, frames: N, finger: false }).picture.data)), windowsHide: true });
  const recording = path.join(files, 'odd-rec.mp4');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '180x390', '-framerate', '30', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', recording], { input: Buffer.concat(Array.from({ length: N }, (_, i) => recordingFrame(i, 180, 390).data)), windowsHide: true });
  const out = path.join(files, 'odd-out.mp4');
  const report = await lay({ ffmpeg: { file: 'ffmpeg', prefixArgs: [] }, ffprobe: 'ffprobe', plate, recording, out, report: `${out}.json`, device: 'phone', settings: { key: 0.5, grow: 1, light: 0.5, soft: 0.3, grain: 0, turn: null, from: 0 } });
  assert.equal(report.frames, N);
  const size = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', out], { windowsHide: true }).toString().trim();
  assert.equal(size, '272,482');
});
