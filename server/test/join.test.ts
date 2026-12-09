// Joining shots into one video, with the real ffmpeg and the real drawing browser.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { disclosureTell } from '@studio/shared/tells';
import { draft as draftSchema, version as versionSchema, type Data } from '@studio/shared/domain';
import { cutMark, cutSettings, cutState, gapsIn, postedGaps, screenWords, shotTimes, slotOf, stillShots, wordsHtml } from '@studio/shared/media';
import type { AgentDriver } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { confirmRoles, inFormat } from './inFormat.ts';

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
const make = async (name: string, args: string[]) => {
  const out = path.join(files, name);
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...args, out], { windowsHide: true });
  return upload(out);
};
const version = (id: string) => studio.store.get('version', id);
const draftOf = (id: string) => studio.store.get('draft', id);
const joins = () => studio.store.list('job').filter((j) => j.data.kind === 'video').sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const finished = async (id: string) => {
  const job = await studio.services.making.wait(id, 90_000);
  assert.equal(job.data.status, 'done', job.data.error);
  return job;
};
const probe = (media: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', studio.media.file(media)], { windowsHide: true }).toString());
/** The brightest and the reddest of a band across one frame. */
const band = (media: string, at: number, top: number, height: number) => {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', studio.media.file(media), '-frames:v', '1', '-vf', `crop=1080:${height}:0:${top},scale=270:-2,format=rgb24`, '-f', 'rawvideo', '-'], { windowsHide: true, maxBuffer: 1 << 24 });
  let white = 0;
  let red = 0;
  for (let i = 0; i < raw.length; i += 3) {
    if (raw[i]! > 225 && raw[i + 1]! > 225 && raw[i + 2]! > 225) white++;
    if (raw[i]! > 150 && raw[i + 1]! < 80) red++;
  }
  return { white, red, pixels: raw.length / 3 };
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-join-'));
  files = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-join-files-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});

after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(files, { recursive: true, force: true });
});

test('shots are joined with their words and one soundtrack, and a later change shows', { timeout: 180_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Joins' }, null)).id as string;
  const idea = await must('concept_save', inFormat({ idea: { platform: 'instagram', format: 'short_video', title: 'Mending a split gunwale', topic: 'repairs', hook: 'That crack is not the end of it.', angle: 'Show the repair.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'The crack' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { caption: 'Mended.', video: { durationSec: 6, style: 'brand', continuity: {}, shots: [
    { part: 'Hook', from: 0, to: 2, sees: 'The crack', onScreen: 'Is it ruined?' },
    { part: 'Work', from: 2, to: 4, sees: 'The clamp' },
    { part: 'Payoff', from: 4, to: 6, sees: 'Back on the water', onScreen: 'Mended' },
  ] } } }, ws);
  const [a, b, c] = draft.video.shots.map((s: { id: string }) => s.id) as [string, string, string];

  const tall = await make('tall.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
  const short = await make('wide.mp4', ['-f', 'lavfi', '-i', 'color=c=blue:size=1280x720:rate=24:duration=1.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  const still = await make('red.png', ['-f', 'lavfi', '-i', 'color=c=red:size=800x800', '-frames:v', '1']);
  const voice = await make('voice.wav', ['-f', 'lavfi', '-i', 'sine=frequency=220:duration=1']);
  const music = await make('music.wav', ['-f', 'lavfi', '-i', 'sine=frequency=110:duration=2']);

  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  assert.match((await op('video_join', { versionId: v }, ws)).error!, /Shots 1, 2, 3 are still empty/);
  await must('version_put', { versionId: v, place: a, media: tall }, ws);
  await must('version_put', { versionId: v, place: b, media: short }, ws);
  assert.equal(joins().length, 0, 'nothing to join while a shot is empty');
  await must('version_put', { versionId: v, place: c, media: still }, ws);
  assert.equal(joins().length, 1, 'the last shot in starts a first cut');
  const first = await finished(joins()[0]!.id);
  assert.match(first.data.issues.join(' '), /Shot 2 runs 1\.5s, not 2\.0s/);
  assert.equal(first.data.looks.length, 1, 'three shots fit one sheet of rows');
  const cut = slotOf(version(v).data, 'cut')!.media!;
  assert.equal(cut, first.data.result);
  assert.deepEqual(studio.media.get(cut).sources, [tall, short, still]);
  assert.deepEqual(studio.media.get(first.data.looks[0]!).sources, [cut]);
  const info = probe(cut);
  assert.deepEqual([info.streams[0].width, info.streams[0].height], [1080, 1920]);
  assert.ok(Math.abs(Number(info.format.duration) - 5.5) < 0.2, info.format.duration);
  assert.ok(info.streams.some((s: { codec_type: string }) => s.codec_type === 'audio'));
  assert.equal(cutState(draftOf(draft.id).data, version(v).data), 'current');
  assert.deepEqual(stillShots(draftOf(draft.id).data, version(v).data, (m) => studio.media.get(m).mime), [{ id: c, number: 3 }]);
  // The still fills the frame and its words are laid over it, low down and clear of the app's own buttons.
  const middle = band(cut, 4.8, 700, 400);
  assert.ok(middle.red > middle.pixels * 0.9 && middle.white === 0, JSON.stringify(middle));
  const words = band(cut, 4.8, 1300, 180);
  assert.ok(words.white > 60, JSON.stringify(words));

  // Anything that goes into it shows as a change, and joining again keeps the cut before.
  assert.match((await op('video_edit', { versionId: v, music: still }, ws)).error!, /not a sound file/);
  await must('video_edit', { versionId: v, music, voice, shot: { id: a, from: 0.5, framing: 'close' } }, ws);
  await must('video_edit', { versionId: v, shot: { id: b, framing: 'whole', sound: voice, seconds: 1 } }, ws);
  assert.deepEqual(cutSettings(draftOf(draft.id).data, version(v).data, a), { from: 0.5, seconds: 2, framing: 'close', words: 'bottom', push: true, keepSound: true, zoomIn: false, sound: null });
  assert.equal(cutState(draftOf(draft.id).data, version(v).data), 'behind');
  assert.match((await op('version_final', { projectId: project, versionId: v }, ws)).error!, /missing the latest changes/);
  const again = await finished((await must('video_join', { versionId: v }, ws)).jobId);
  assert.deepEqual(again.data.issues, []);
  const second = slotOf(version(v).data, 'cut')!;
  assert.notEqual(second.media, cut);
  assert.deepEqual(studio.media.get(second.media!).sources, [tall, short, voice, still, music]);
  assert.deepEqual(second.earlier, [cut]);
  assert.ok(Math.abs(Number(probe(second.media!).format.duration) - 5) < 0.2);
  assert.equal(cutState(draftOf(draft.id).data, version(v).data), 'current');

  // New words in the draft reach the shot, and the cut is behind them.
  const mark = cutMark(draftOf(draft.id).data, version(v).data);
  const video = draftOf(draft.id).data.video!;
  await must('draft_save', { id: draft.id, draft: { video: { ...video, shots: video.shots.map((s) => (s.id === c ? { ...s, onScreen: 'Good as new' } : s)) } } }, ws);
  assert.notEqual(cutMark(draftOf(draft.id).data, version(v).data), mark);
  assert.equal(cutState(draftOf(draft.id).data, version(v).data), 'behind');

  // A new file in a trimmed shot starts from its beginning, and the one before comes back with its trim.
  const had = slotOf(version(v).data, a)!.media!;
  await must('version_put', { versionId: v, place: a, media: short }, ws);
  assert.equal(cutSettings(draftOf(draft.id).data, version(v).data, a).from, 0);
  await must('version_put', { versionId: v, place: a, media: had }, ws);
  assert.equal(cutSettings(draftOf(draft.id).data, version(v).data, a).from, 0.5);
  await must('version_put', { versionId: v, place: a, media: short }, ws);

  // What is said from the edit arrives with what was on screen.
  const asked = await must('agent_ask', { workspaceId: ws, place: `project:${version(v).data.projectId}`, text: 'Shorter', provider: 'claude', looking: { versionId: v, shotId: b, t: 2.5 } }, ws);
  assert.match(studio.store.get('message', asked.messageId).data.looking, /Shot 2 of 3 \(“Work”\).*playhead is at 2\.5s/s);
  assert.equal(joins().length, 2, 'once there is a cut, joining again is asked for');

  // Making a shot again leaves the joined video behind in the old version.
  const next = (await must('version_start', { draftId: draft.id, from: v, remake: [a] }, ws)).id as string;
  assert.equal(slotOf(version(next).data, 'cut')!.media, null);
  assert.equal(slotOf(version(next).data, b)!.media, short);
  assert.equal(version(next).data.edit.music, music);

  // Frames for checking a clip and for starting the shot that follows it.
  const ends = await studio.services.making.frames(tall, { at: ['first', 'last'], count: 16 });
  assert.equal(ends.frames.length, 2);
  assert.deepEqual([studio.media.get(ends.frames[1]!).mime, studio.media.get(ends.frames[1]!).width], ['image/png', 720]);
  assert.deepEqual((await studio.services.making.frames(still, { count: 16 })).frames, [still], 'a still is looked at as it is');
  const spread = await studio.services.making.frames(tall, { count: 20 });
  assert.equal(spread.frames.length, 2, 'sixteen to a sheet');
  assert.equal(spread.moments.length, 20);
});

test('the good part of a clip is kept and only the rest replaced', { timeout: 180_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Patches' }, null)).id as string;
  const red = await make('good-start.mp4', ['-f', 'lavfi', '-i', 'color=c=red:size=720x1280:rate=24:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest']);
  const blue = await make('new-rest.mp4', ['-f', 'lavfi', '-i', 'color=c=blue:size=360x640:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  const still = await make('not-a-clip.png', ['-f', 'lavfi', '-i', 'color=c=green:size=64x64', '-frames:v', '1']);

  assert.match((await op('clip_splice', { parts: [{ media: red, to: 9 }, { media: blue }] }, ws)).error!, /only 4\.\d+s long/);
  assert.match((await op('clip_splice', { parts: [{ media: red, to: 2 }, { media: still }] }, ws)).error!, /not a video/);
  const done = await must('clip_splice', { parts: [{ media: red, from: 0.5, to: 2 }, { media: blue }] }, ws);
  assert.deepEqual(done.seams, [1.5]);
  assert.ok(Math.abs(done.seconds - 3.5) < 0.05, String(done.seconds));
  const info = probe(done.media);
  assert.deepEqual([info.streams[0].width, info.streams[0].height], [720, 1280]);
  assert.ok(Math.abs(Number(info.format.duration) - 3.5) < 0.1, info.format.duration);
  assert.match(done.notes.join(' '), /Part 2 is smaller/);
  assert.match(done.notes.join(' '), /Part 2 has no sound/);
  // A phone's portrait clip, stored on its side, stays upright; and a sliver of a last part still gets its seam picture.
  const flat = path.join(files, 'flat.mp4');
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:size=640x360:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', flat], { windowsHide: true });
  const phone = await make('phone.mp4', ['-display_rotation', '90', '-i', flat, '-c', 'copy']);
  const upright = await must('clip_splice', { parts: [{ media: phone, to: 1.5 }, { media: blue, to: 0.12 }] }, ws);
  assert.deepEqual([probe(upright.media).streams[0].width, probe(upright.media).streams[0].height], [360, 640]);
  const colour = (at: number) => [...execFileSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', studio.media.file(done.media), '-frames:v', '1', '-vf', 'scale=1:1,format=rgb24', '-f', 'rawvideo', '-'], { windowsHide: true })];
  assert.ok(colour(1.4)[0]! > 180 && colour(1.4)[2]! < 80, 'the old footage right up to the seam');
  assert.ok(colour(1.52)[2]! > 180 && colour(1.52)[0]! < 80, 'the new footage right after it');
  assert.ok(studio.media.get(done.check).mime.startsWith('image/'));

  // The person marks where it goes wrong: a new version keeps the clip and asks for only what is missing.
  const idea = await must('concept_save', inFormat({ idea: { platform: 'tiktok', format: 'short_video', title: 'Pour', topic: 'brew', hook: 'Watch the bloom.', angle: 'One pour.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'The pour' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { video: { durationSec: 4, style: 'ugc', continuity: {}, shots: [{ part: 'Pour', from: 0, to: 4, sees: 'The pour' }] } } }, ws);
  const shot = draft.video.shots[0].id as string;
  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  assert.match((await op('version_patch', { versionId: v, shotId: shot, at: 2 }, ws)).error!, /Only a moving clip/);
  await must('version_put', { versionId: v, place: shot, media: red }, ws);
  await finished(joins().at(-1)!.id);
  assert.match((await op('version_patch', { versionId: v, shotId: shot, at: 0.1 }, ws)).error!, /Ask for a new take/);
  assert.match((await op('version_patch', { versionId: v, shotId: shot, at: 4 }, ws)).error!, /Nothing of the shot comes after/);
  const next = await must('version_patch', { versionId: v, shotId: shot, at: 2.4, note: 'The hand melts.' }, ws);
  assert.notEqual(next.id, v);
  assert.equal(slotOf(version(next.id).data, shot)!.media, red, 'the clip is carried over, not cleared');
  assert.deepEqual([slotOf(version(v).data, shot)!.own, slotOf(version(next.id).data, shot)!.own], [true, false], 'their own clip may be replaced in the new version only');
  const asked = studio.store.get('message', next.messageId).data;
  assert.match(asked.prompt ?? JSON.stringify(asked.parts), /remake only the other 1\.6s/);
  assert.match(asked.prompt ?? JSON.stringify(asked.parts), /The hand melts/);

  // A clip mended from the one there keeps how that footage was made; an unrelated file starts clean.
  await must('version_put', { versionId: next.id, place: shot, prompt: 'One pour, window light.', tool: 'Camera' }, ws);
  const mended = (await must('clip_splice', { parts: [{ media: red, to: 2.4 }, { media: blue }] }, ws)).media as string;
  const swapped = await must('version_put', { versionId: next.id, place: shot, media: mended }, ws);
  assert.deepEqual([swapped.prompt, swapped.tool, swapped.own], ['One pour, window light.', 'Camera', false], 'cutting a made clip doesn’t make it theirs');
  assert.equal((await must('version_put', { versionId: next.id, place: shot, media: blue }, ws)).prompt, '');
  await must('version_put', { versionId: next.id, place: shot, media: red }, ws);

  // However a shot comes to be remade, its clip stays until another replaces it; only “everything again” clears it.
  const finish = async (id: string) => { await studio.agents.settled(next.threadId); studio.store.write({ type: 'system' }, 'Done', (w) => w.update('version', id, { making: false })); };
  await finish(next.id);
  const opened = await must('version_start', { draftId: draft.id, from: v, remake: [shot] }, ws);
  assert.equal(slotOf(version(opened.id).data, shot)!.media, red, 'a version opened to remake the shot keeps its clip');
  assert.equal(slotOf(version(opened.id).data, shot)!.own, false);
  assert.match(opened.clipsKept, /clip_splice/);
  confirmRoles(studio.store as never);
  const asking = await must('media_make', { draftId: draft.id, from: opened.id, places: [shot], instruction: 'Warmer light.' }, ws);
  const kept = studio.store.list('version', ws).filter((x) => x.data.draftId === draft.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
  assert.equal(slotOf(kept.data, shot)!.media, red, 'so does a remake with something to say');
  await finish(kept.id);
  await must('media_make', { draftId: draft.id, from: opened.id }, ws);
  const anew = studio.store.list('version', ws).filter((x) => x.data.draftId === draft.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)!;
  assert.equal(slotOf(anew.data, shot)!.media, null, 'made again with nothing said');
  assert.ok(asking.threadId);
});

test('footage made for one shot stays made, with who it shows, wherever it is cut or moved to', { timeout: 180_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Provenance' }, null)).id as string;
  const mine = await make('my-own.mp4', ['-f', 'lavfi', '-i', 'color=c=green:size=360x640:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  const theirs = await make('made-with-bea.mp4', ['-f', 'lavfi', '-i', 'color=c=yellow:size=360x640:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  const bea = (await must('library_save', { workspaceId: ws, item: { kind: 'character', name: 'Bea', isAi: true } }, ws)).id as string;
  const idea = await must('concept_save', inFormat({ idea: { platform: 'tiktok', format: 'short_video', title: 'Two shots', topic: 'brew', hook: 'Look.', angle: 'Two shots.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'Pour' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { video: { durationSec: 4, style: 'ugc', continuity: {}, shots: [{ part: 'Me', from: 0, to: 2, sees: 'Me' }, { part: 'Bea', from: 2, to: 4, sees: 'Bea' }] } } }, ws);
  const [a, b] = draft.video.shots.map((s: { id: string }) => s.id) as [string, string];
  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  await must('version_put', { versionId: v, place: a, media: mine }, ws);
  await must('version_put', { versionId: v, place: b, media: theirs, refIds: [bea], tool: 'Kling' }, ws);
  await finished(joins().at(-1)!.id);
  studio.store.write({ type: 'system' }, 'An agent made it', (w) => w.update('version', v, { items: version(v).data.items.map((i) => (i.frameId === b ? { ...i, own: false } : i)) }));

  // Cut together with their own clip and put into the other shot: still made, still Bea.
  const mixed = (await must('clip_splice', { parts: [{ media: mine, to: 1 }, { media: theirs, to: 1 }] }, ws)).media as string;
  const swapped = await must('version_put', { versionId: v, place: a, media: mixed }, ws);
  assert.deepEqual([swapped.own, swapped.refIds, swapped.tool], [false, [bea], 'Kling']);
  // Cut again from that cut, in a fresh version that never held either: the same.
  const again = (await must('clip_splice', { parts: [{ media: mixed, from: 0.5 }, { media: mine, to: 0.5 }] }, ws)).media as string;
  const fresh = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  assert.deepEqual([(await must('version_put', { versionId: fresh, place: a, media: again }, ws)).refIds], [[bea]]);
  // Moved as it is: the same. Their own clip moved stays theirs.
  assert.equal((await must('version_put', { versionId: fresh, place: b, media: theirs }, ws)).own, false);
  const other = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  assert.deepEqual([(await must('version_put', { versionId: other, place: b, media: mine }, ws)).own], [true]);
});

test('a joined clip asks again after trimming or replacing footage and keeps the answer after a word edit', { timeout: 180_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Answers' }, null)).id as string;
  const clip = (colour: string) => make(`${colour}.mp4`, ['-f', 'lavfi', '-i', `color=c=${colour}:size=360x640:rate=30:duration=2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  const idea = await must('concept_save', inFormat({ idea: { platform: 'tiktok', format: 'short_video', title: 'One shot', topic: 'brew', hook: 'Look.', angle: 'One shot.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'Pour' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { video: { durationSec: 2, style: 'ugc', continuity: {}, shots: [{ part: 'Pour', from: 0, to: 2, sees: 'A pour' }] } } }, ws);
  const shot = draft.video.shots[0].id as string;
  const made = async (media: string) => {
    const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
    await must('version_put', { versionId: v, place: shot, media }, ws);
    // The last shot in joins the video by itself.
    await finished(joins().at(-1)!.id);
    studio.store.write({ type: 'system' }, 'An agent made it', (w) => w.update('version', v, { items: version(v).data.items.map((i) => (i.frameId === shot ? { ...i, own: false, tool: 'Kling' } : i)) }));
    return v;
  };
  const asked = (v: string) => disclosureTell(draftOf(draft.id).data, version(v).data)!;
  const first = await made(await clip('navy'));
  const approve = (v: string) => op('version_final', { projectId: project, versionId: v }, ws);
  assert.match((await approve(first)).error!, /whether anyone here is made with AI/);
  await must('version_disclose', { versionId: first, key: asked(first).key, nobody: true }, ws);
  assert.equal(version(first).data.aiAnswer, asked(first).key);
  assert.equal(version(first).data.aiLine, '');
  const done = await approve(first);
  assert.ok(done.ok, done.error);
  await must('version_final', { projectId: project, versionId: null }, ws);

  const oldKey = asked(first).key;
  const line = 'The person in this video was made with AI.';
  await must('version_disclose', { versionId: first, key: oldKey, line }, ws);
  assert.equal(version(first).data.aiLine, line);
  const video = draftOf(draft.id).data.video!;
  await must('draft_save', { id: draft.id, draft: { caption: 'Fresh today.', video: { ...video, shots: video.shots.map((s) => ({ ...s, onScreen: 'Fresh today' })) } } }, ws);
  await finished((await must('video_join', { versionId: first }, ws)).jobId);
  assert.equal(asked(first).key, oldKey);
  assert.ok((await approve(first)).ok);
  await must('version_final', { projectId: project, versionId: null }, ws);

  await must('video_edit', { versionId: first, shot: { id: shot, from: 0.5 } }, ws);
  assert.match((await op('version_disclose', { versionId: first, line }, ws)).error!, /Join the video again first/);
  await finished((await must('video_join', { versionId: first }, ws)).jobId);
  assert.notEqual(asked(first).key, oldKey);
  assert.equal(version(first).data.aiLine, line);
  assert.match((await approve(first)).error!, /whether anyone here is made with AI/);

  const second = await made(await clip('maroon'));
  assert.notEqual(asked(second).key, asked(first).key);
  assert.match((await approve(second)).error!, /whether anyone here is made with AI/);
  await must('version_disclose', { versionId: second, line: 'The person in this video was made with AI.' }, ws);
  assert.ok((await approve(second)).ok);
});

test('joined footage and its extracted frames keep a known AI person when reused', { timeout: 120_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Reused footage' }, null)).id as string;
  const video = await make('cast.mp4', ['-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=30:duration=2', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=2', '-c:v', 'libx264', '-c:a', 'aac', '-shortest']);
  const { project, still } = studio.store.write({ type: 'system' }, 'Pieces', (w) => ({
    project: w.create('project', { title: 'The first clip', platform: 'instagram', format: 'short_video' }, { workspaceId: ws }).id,
    still: w.create('project', { title: 'A picture from it', platform: 'instagram', format: 'image_post' }, { workspaceId: ws }).id,
  }));
  const draft = await must('draft_save', { projectId: project, draft: { video: { durationSec: 1, style: 'ugc', continuity: {}, shots: [{ part: 'Meet Bea', from: 0, to: 1, sees: 'The baker' }] } } }, ws);
  const cast = await must('library_save', { workspaceId: ws, item: { kind: 'character', name: 'Bea', isAi: true } }, ws);
  const first = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  await studio.registry.call('version_put', { versionId: first, place: draft.video.shots[0].id, media: video, tool: 'Kling', refIds: [cast.id] }, {
    ...studio.services, actor: { type: 'agent', provider: 'claude', model: 'm1', threadId: null }, workspaceId: ws, threadId: null,
  });
  const cut = (await finished((await must('video_join', { versionId: first }, ws)).jobId)).data.result!;
  const { media: splice, check } = await must('clip_splice', { parts: [{ media: cut, to: 0.5 }, { media: cut, from: 0.5 }] }, ws);
  assert.deepEqual(studio.media.get(splice).sources, [cut]);
  assert.deepEqual(studio.media.get(check).sources, [splice]);
  const maker = studio.services.making;
  const [frame] = (await maker.frames(cut, { at: ['first'], count: 4 })).frames;
  const [sheet] = (await maker.frames(cut, { count: 4 })).frames;
  for (const id of [frame!, sheet!]) {
    assert.deepEqual(studio.media.get(id).sources, [cut]);
    assert.ok(studio.media.showsAiPerson(id));
  }

  await must('version_remove', { id: first }, ws);
  assert.ok(studio.media.showsAiPerson(cut));
  const picture = await must('draft_save', { projectId: still, draft: { frames: [{ headline: 'Meet Bea' }] } }, ws);
  const whole = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  const print = (await must('version_start', { draftId: picture.id }, ws)).id as string;
  await must('version_put', { versionId: whole, place: 'cut', media: cut }, ws);
  await must('version_put', { versionId: print, place: picture.frames[0].id, media: frame }, ws);
  for (const v of [whole, print]) {
    const target = version(v).data.projectId;
    assert.match((await op('version_disclose', { versionId: v, nobody: true }, ws)).error!, /shows a person made with AI/);
    assert.match((await op('version_final', { projectId: target, versionId: v }, ws)).error!, /Write the line that says so/);
    await must('version_disclose', { versionId: v, line: 'Bea was made with AI.' }, ws);
    await must('version_final', { projectId: target, versionId: v }, ws);
  }

  const { id } = await must('capture_import', { media: video }, ws);
  const audio = await make('research.wav', ['-f', 'lavfi', '-i', 'sine=frequency=880:duration=2']);
  const sound = await must('capture_import', { media: audio }, ws);
  const expires = Date.now() + 30_000;
  while (studio.research.busy() && Date.now() < expires) await new Promise((resolve) => setTimeout(resolve, 50));
  const audioImage = studio.store.get('capture', sound.id).data.sound?.picture;
  assert.ok(audioImage);
  assert.deepEqual(studio.media.get(audioImage).sources, [audio]);
  const capture = studio.store.get('capture', id).data;
  assert.ok(capture.status === 'read' || capture.status === 'partial', capture.problem);
  assert.ok(capture.frames.length && capture.sheet && capture.motion?.trails && capture.sound?.picture);
  const exact = await must('capture_frames', { id, at: [0.4] }, ws);
  assert.equal(exact.images.length, 1);
  for (const derived of [...capture.frames.map((f) => f.media), capture.sheet, capture.motion.trails, capture.sound.picture, ...exact.images]) {
    assert.ok(studio.media.sources(derived).has(video));
  }
});

test('a whole finished video is asked about on its own and unused AI shots are ignored', { timeout: 120_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Whole' }, null)).id as string;
  const idea = await must('concept_save', inFormat({ idea: { platform: 'instagram', format: 'short_video', title: 'In one', topic: 'brew', hook: 'Meet us.', angle: 'One take.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'Hello' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { video: { durationSec: 2, style: 'brand', continuity: {}, shots: [{ part: 'Hello', from: 0, to: 2, sees: 'A presenter' }] } } }, ws);
  const whole = await make('whole.mp4', ['-f', 'lavfi', '-i', 'color=c=olive:size=360x640:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  await must('version_put', { versionId: v, place: 'cut', media: whole }, ws);
  const approve = () => op('version_final', { projectId: project, versionId: v }, ws);
  assert.equal(slotOf(version(v).data, 'cut')!.own, true);
  assert.match((await approve()).error!, /whether anyone here is made with AI/);
  const question = () => disclosureTell(draftOf(draft.id).data, version(v).data)!;
  const { key } = question();
  await must('version_disclose', { versionId: v, key, nobody: true }, ws);

  const cast = await must('library_save', { workspaceId: ws, item: { kind: 'character', name: 'Bea', isAi: true } }, ws);
  const shot = draft.video.shots[0].id as string;
  const unused = await make('unused.mp4', ['-f', 'lavfi', '-i', 'color=c=purple:size=360x640:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  await must('version_put', { versionId: v, place: shot, media: unused, headline: 'Visit [the market]', refIds: [cast.id] }, ws);
  studio.store.write({ type: 'system' }, 'An agent made the shot and brought the finished cut', (w) => {
    w.update('version', v, { items: version(v).data.items.map((i) => ({ ...i, own: false, tool: 'Kling' })) });
  });
  await must('video_edit', { versionId: v, shot: { id: shot, from: 0.5, seconds: 1 } }, ws);
  assert.equal(question().key, key);
  assert.ok((await approve()).ok);

  await must('version_final', { projectId: project, versionId: null }, ws);
  const replacement = await make('replacement.mp4', ['-f', 'lavfi', '-i', 'color=c=teal:size=360x640:rate=30:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
  await must('version_put', { versionId: v, place: 'cut', media: replacement }, ws);
  assert.notEqual(question().key, key);
  assert.match((await approve()).error!, /whether anyone here is made with AI/);
});

test('the answer for a joined video follows its shot order, framing and sound settings', () => {
  const draft = draftSchema.parse({
    projectId: 'project', label: 'A', video: { style: 'ugc', aspect: '9:16', durationSec: 6, continuity: {}, shots: [
      { id: 'a', part: 'Open', from: 0, to: 3, sees: 'First' },
      { id: 'b', part: 'Close', from: 3, to: 6, sees: 'Second' },
    ] },
  });
  const version = versionSchema.parse({
    projectId: 'project', label: 'A1', items: [
      { frameId: 'a', media: 'm_open' }, { frameId: 'b', media: 'm_close' }, { frameId: 'cut', media: 'm_joined' },
    ], edit: { music: 'm_music', joined: { media: 'm_joined', from: 'previous' } },
  });
  const key = disclosureTell(draft, version)!.key;
  const checkEdit = (change: Partial<Data<'version'>['edit']>) => disclosureTell(draft, { ...version, edit: { ...version.edit, ...change } })!.key;
  for (const shot of [{ from: 0.5 }, { seconds: 2 }, { framing: 'close' }, { push: true }, { keepSound: false }, { sound: 'm_effect' }] satisfies Data<'version'>['edit']['shots'][string][]) {
    assert.notEqual(checkEdit({ shots: { a: shot } }), key, JSON.stringify(shot));
  }
  for (const change of [{ voice: 'm_voice' }, { music: 'm_other' }, { musicVolume: 0.5 }, { musicFrom: 1 }]) {
    assert.notEqual(checkEdit(change), key, JSON.stringify(change));
  }
  assert.equal(checkEdit({ shots: { a: { from: 0, words: 'off' } } }), key);
  assert.notEqual(disclosureTell({ ...draft, video: { ...draft.video!, aspect: '4:5' } }, version)!.key, key);
  assert.notEqual(disclosureTell({ ...draft, video: { ...draft.video!, shots: [...draft.video!.shots].reverse() } }, version)!.key, key);
});

test('words over a shot are escaped, and drawn on nothing', () => {
  const draft = { video: { aspect: '9:16' as const, style: 'ugc' as const, durationSec: 3, music: '', continuity: { characters: '', products: '', places: '', light: '', wardrobe: '', voice: '' }, shots: [] } };
  const page = wordsHtml(draft, 'Fish & <chips>', 'top', 1080, 1920);
  assert.match(page, /Fish &amp; &lt;chips&gt;/);
  assert.match(page, /cutw ugc at-top/);
  assert.match(page, /background:transparent/);
});

test('only the words a viewer reads go on a shot, and unfilled blanks are known', () => {
  assert.equal(screenWords('Two bakers · One bake week (white text, dark outline)'), 'Two bakers · One bake week');
  assert.equal(screenWords('Pickup today (lower third, fades in)'), 'Pickup today');
  // Parentheses that are part of what is said stay.
  for (const said of ['Day 4 loaf (baked Monday)', 'Questions? (text us)', 'Black coffee (white if you must)']) assert.equal(screenWords(said), said);
  assert.deepEqual(gapsIn('[oven temp] · [weekly loaf count] loaves', '[oven temp]'), ['[oven temp]', '[weekly loaf count]']);
  const shot = (id: string) => ({ id, part: '', from: 0, to: 2, sees: 'x', camera: '', onScreen: '', voice: '', recording: null, startFrame: '', endFrame: '', chain: false, screen: '' as const, refIds: [] });
  const item = (frameId: string, headline: string) => ({ frameId, media: null, composed: null, typeset: false, headline, sub: '', prompt: '', tool: '', note: '', refIds: [], own: false, start: null, earlier: [], kept: {} });
  const draft = { body: '', frames: [], video: { aspect: '9:16' as const, style: 'brand' as const, durationSec: 4, music: '', continuity: { characters: '', products: '', places: '', light: '', wardrobe: '', voice: '' }, shots: [shot('a'), shot('b')] } };
  const made = { items: [item('a', '[price] a loaf'), item('b', 'Sold at [market]')], caption: 'Find us [day]', hashtags: [], edit: { shots: { b: { words: 'off' as const } }, voice: null, music: null, musicVolume: 0.3, musicFrom: 0, yours: { voice: false, music: false }, joined: null, takes: {}, cues: [], captions: [], excerpts: {} } };
  const found = postedGaps(draft, made);
  const whole = { ...made, items: [...made.items, { ...item('cut', ''), media: 'whole' }] };
  assert.deepEqual(postedGaps(draft, whole), { shots: [], all: ['[day]'] });
  assert.deepEqual(found.shots.map((s) => s.number), [1]);
  assert.deepEqual(found.all, ['[price]', '[day]'], 'hidden words are not posted');
});

test('a length is counted in whole frames, as the join cuts it', () => {
  const shot = { id: 'a', part: '', from: 0, to: 2.55, sees: 'x', camera: '', onScreen: '', voice: '', recording: null, startFrame: '', endFrame: '', chain: false, screen: '' as const, refIds: [] };
  const draft = { video: { aspect: '9:16' as const, style: 'brand' as const, durationSec: 5.1, music: '', continuity: { characters: '', products: '', places: '', light: '', wardrobe: '', voice: '' }, shots: [shot, { ...shot, id: 'b', from: 2.55, to: 5.1 }] } };
  const times = shotTimes(draft, { items: [], edit: { shots: { a: { seconds: 2.55 } }, voice: null, music: null, musicVolume: 0.3, musicFrom: 0, yours: { voice: false, music: false }, joined: null, takes: {}, cues: [], captions: [], excerpts: {} } }, () => null);
  assert.equal(times[1]!.start, 76 / 30);
});

test('a reaction exports the original source range with a separately timed host take and one clip audible', { timeout: 120_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Reaction export' }, null)).id as string;
  const idea = await must('concept_save', inFormat({ idea: { platform: 'instagram', format: 'short_video', title: 'What the repair clip shows',
    angle: 'Explain the repair over the replay.', hook: 'Watch the edge.', sketch: { kind: 'shots', lines: [{ text: 'Show the edge, then explain it.' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { video: {
    durationSec: 2.4, aspect: '9:16', continuity: {}, shots: [
      { part: 'Source setup', from: 0, to: 0.8, sees: 'Source runs full frame.', excerpt: 'source' },
      { part: 'Host answer', from: 0.8, to: 2.4, sees: 'Source above the host.', excerpt: 'stacked',
        recording: { kind: 'camera', direction: 'Use a chest-up take.', why: 'This is the host’s answer.', seconds: 2, needsSound: true } },
    ],
  } } }, ws);
  const [setup, answer] = draft.video.shots.map((s: { id: string }) => s.id) as [string, string];
  assert.equal(draftOf(draft.id).data.video!.shots[1]!.excerpt, 'stacked');
  await must('video_preset', { draftId: draft.id, key: 'reaction' }, ws);
  assert.ok(draftOf(draft.id).data.preset?.revision);
  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  const source = await make('reaction-source.mp4', [
    '-f', 'lavfi', '-i', 'color=c=red:size=320x180:rate=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=920:duration=3',
    '-vf', "drawbox=c=lime:t=fill:enable='gte(t,1)'", '-c:v', 'libx264', '-threads', '2', '-c:a', 'aac', '-shortest',
  ]);
  const host = await make('reaction-host.mp4', [
    '-f', 'lavfi', '-i', 'color=c=blue:size=180x320:rate=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=360:duration=3',
    '-vf', "drawbox=c=yellow:t=fill:enable='gte(t,1)'", '-af', "volume=0:enable='lt(t,0.8)'",
    '-c:v', 'libx264', '-threads', '2', '-c:a', 'aac', '-shortest',
  ]);
  const capture = studio.store.write({ type: 'user' }, 'Saved a synthetic source', (w) => w.create('capture', {
    account: 'Test creator', title: 'Synthetic colour test', url: 'https://example.test/source', kind: 'video',
    platform: 'web', method: 'user-upload', status: 'read', capturedAt: new Date().toISOString(), video: source,
  }, { workspaceId: ws }));
  const savedSource = { captureId: capture.id };
  const credit = { creator: 'Test creator', reference: 'https://example.test/source', rights: 'unreviewed' };
  const sourceBeat = { ...credit, from: 0.2, to: 1, layout: 'source', audio: 'source' };
  const hostBeat = { ...credit, from: 1.1, to: 2.7, layout: 'stacked', audio: 'host' };
  const excerpt = (shotId: string, settings: unknown, source?: { captureId: string }) =>
    must('video_excerpt', { versionId: v, shotId, excerpt: settings, source }, ws);
  await excerpt(setup, sourceBeat, savedSource);
  assert.match((await op('video_join', { versionId: v }, ws)).error!, /Attach the requested source excerpt/);
  assert.match((await op('video_excerpt', { versionId: v, shotId: answer, source: savedSource, excerpt: { ...hostBeat, to: 4 } }, ws)).error!, /within the 3.000 s source/);
  const take = await must('recording_add', { draftId: draft.id, shotId: answer, media: host }, ws);
  await must('recording_use', { versionId: v, takeId: take.id }, ws);
  await must('video_edit', { versionId: v, shot: { id: answer, from: 0.4 } }, ws);
  await excerpt(answer, hostBeat, savedSource);
  const beforeReview = version(v).rev;
  const { jobId } = await must('video_join', { versionId: v }, ws);
  await excerpt(setup, { ...sourceBeat, rights: 'cleared', permission: 'Created for this test' });
  assert.match((await op('video_excerpt', { versionId: v, shotId: setup, rev: beforeReview, excerpt: sourceBeat }, ws)).error!, /edit changed/i);
  const result = (await finished(jobId)).data.result!;
  const rendered = studio.media.file(result);
  const saved = version(v).data;
  const picture = (at: number, x: number, y: number) => execFileSync('ffmpeg', [
    '-v', 'error', '-ss', String(at), '-i', rendered, '-frames:v', '1', '-vf', `crop=2:2:${x}:${y},format=rgb24`, '-f', 'rawvideo', '-',
  ], { windowsHide: true });
  assert.ok(picture(0.4, 540, 480)[0]! > 200, 'the source-only shot starts in the red section');
  assert.ok(picture(0.95, 540, 480)[1]! > 200, 'the stack starts at the green section of the source');
  assert.ok(picture(0.95, 540, 1440)[2]! > 200, 'the host begins on blue underneath the source');
  const yellow = picture(1.52, 540, 1440);
  assert.ok(yellow[0]! > 200 && yellow[1]! > 200 && yellow[2]! < 50, 'the host colour changes at its own trim time');
  assert.deepEqual(saved.edit.joined?.shotLengths, [0.8, 1.6]);
  assert.equal(saved.edit.joined?.excerpts?.[setup]?.rights, 'cleared', 'the export keeps the decision recorded during its join');
  const info = probe(result);
  assert.deepEqual(info.streams.map((s: { codec_type: string }) => s.codec_type), ['video', 'audio']);
  assert.deepEqual([info.streams[0].width, info.streams[0].height], [1080, 1920]);
  assert.ok(Math.abs(Number(info.format.duration) - 2.4) < 0.04);
  const tone = (at: number, hz: number) => {
    const samples = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(at), '-i', rendered, '-t', '0.12',
      '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { windowsHide: true });
    let cos = 0;
    let sin = 0;
    for (let i = 0; i < samples.length / 2; i++) {
      const sample = samples.readInt16LE(i * 2) / 32768;
      cos += sample * Math.cos(2 * Math.PI * hz * i / 8000);
      sin += sample * Math.sin(2 * Math.PI * hz * i / 8000);
    }
    return Math.hypot(cos, sin) / (samples.length / 4);
  };
  assert.ok(tone(0.25, 920) > 0.04, 'source audio is heard in the full-frame source shot');
  assert.ok(tone(0.90, 360) < 0.005, 'host audio waits until the corresponding place in the trimmed take');
  assert.ok(tone(1.36, 360) > 0.04, 'host audio comes in after its initial silence');
  assert.ok(tone(1.36, 920) < 0.005, 'the source and host voices never compete in the stack');
  assert.ok(studio.media.sources(result).has(source) && studio.media.sources(result).has(host));
  assert.equal(saved.edit.excerpts[answer]!.captureId, capture.id);

  const approve = () => op('version_final', { projectId: project, versionId: v }, ws);
  assert.match((await approve()).error!, /Review reuse/);
  await excerpt(answer, { ...hostBeat, rights: 'cleared', permission: 'Created for this test' });
  assert.equal(cutState(draftOf(draft.id).data, version(v).data), 'current', 'credit can be corrected without rendering again');
  await must('version_disclose', { versionId: v, nobody: true, key: disclosureTell(draftOf(draft.id).data, version(v).data)!.key }, ws);
  assert.ok((await approve()).ok);
  assert.match((await op('video_excerpt', { versionId: v, shotId: answer, excerpt: null }, ws)).error!, /Reopen the piece/);
  const later = (await must('version_start', { draftId: draft.id, from: v }, ws)).id as string;
  assert.deepEqual(version(later).data.edit.excerpts, version(v).data.edit.excerpts);
  await must('video_excerpt', { versionId: later, shotId: answer, excerpt: { ...version(later).data.edit.excerpts[answer], audio: 'source' } }, ws);
  assert.equal(cutState(draftOf(draft.id).data, version(later).data), 'behind');
  const replacement = await must('video_join', { versionId: later }, ws);
  await finished(replacement.jobId);
  await must('version_put', { versionId: later, place: 'cut', media: result }, ws);
  const restored = version(later).data;
  assert.equal(restored.edit.joined?.excerpts?.[answer]?.audio, 'host');
  assert.equal(restored.edit.joined?.excerpts?.[answer]?.rights, 'cleared');
  assert.equal(cutState(draftOf(draft.id).data, restored), 'behind', 'restoring the old export keeps its source history and its stale status');

  const fit = await make('reaction-host-exact.mp4', [
    '-f', 'lavfi', '-i', 'color=c=blue:size=180x320:rate=30:d=3', '-f', 'lavfi', '-i', 'sine=frequency=360:duration=1.8',
    '-frames:v', '70', '-c:v', 'libx264', '-threads', '2', '-c:a', 'aac',
  ]);
  const fitTake = await must('recording_add', { draftId: draft.id, shotId: answer, media: fit }, ws);
  assert.equal(studio.media.get(fitTake.data.playable).durationSec, 2.33);
  await must('recording_use', { versionId: later, takeId: fitTake.id }, ws);
  await must('video_edit', { versionId: later, shot: { id: answer, from: 0 } }, ws);
  await must('video_excerpt', { versionId: later, shotId: answer, excerpt: {
    ...restored.edit.excerpts[answer], from: 0, to: 2.333,
  } }, ws);
  const exact = await must('video_join', { versionId: later }, ws);
  assert.equal((await finished(exact.jobId)).data.status, 'done');
  assert.equal(version(later).data.edit.joined?.shotLengths?.[1], 70 / 30);
});

test('a captioned silent meme joins and can be approved without any recordings', { timeout: 60_000 }, async () => {
  const ws = (await must('workspace_create', { name: 'Silent meme export' }, null)).id as string;
  const idea = await must('concept_save', inFormat({ idea: { platform: 'instagram', format: 'short_video', title: 'Waiting for the kettle',
    angle: 'A held picture with a late punchline.', hook: 'Any minute now.', sketch: { kind: 'shots', lines: [{ text: 'Wait for the punchline.' }] } } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { video: {
    durationSec: 3, continuity: {}, shots: [{ part: 'Hold', from: 0, to: 3, sees: 'A black card.' }],
  } } }, ws);
  await must('video_preset', { draftId: draft.id, key: 'text-and-sound' }, ws);
  const shot = draft.video.shots[0].id as string;
  const v = (await must('version_start', { draftId: draft.id }, ws)).id as string;
  await must('video_caption', { versionId: v, caption: { shotId: shot, at: 1.2, seconds: 1, words: 'Any minute now.', motion: 'hold' } }, ws);
  const still = await make('meme-black.png', ['-f', 'lavfi', '-i', 'color=c=black:size=180x320', '-frames:v', '1']);
  await must('version_put', { versionId: v, place: shot, media: still }, ws);
  const job = studio.store.list('job', ws).find((item) => item.data.kind === 'video');
  assert.ok(job);
  const result = (await finished(job.id)).data.result!;
  assert.equal(band(result, 0.5, 1450, 240).white, 0);
  assert.ok(band(result, 1.5, 1450, 240).white > 40, 'the caption appears at the punchline');
  const pcm = execFileSync('ffmpeg', ['-v', 'error', '-i', studio.media.file(result), '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { windowsHide: true });
  assert.ok(pcm.length > 0 && pcm.every((byte) => byte === 0), 'the export is silent');
  await must('version_disclose', { versionId: v, nobody: true, key: disclosureTell(draftOf(draft.id).data, version(v).data)!.key }, ws);
  await must('version_final', { projectId: project, versionId: v }, ws);
});
