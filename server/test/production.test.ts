import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { cutState, slotOf } from '@studio/shared/media';
import { productionTimingIssues } from '@studio/shared/production';
import { disclosureTell } from '@studio/shared/tells';
import { createStudio } from '../src/app.ts';
import { released } from '../src/backup/release.ts';
import { inFormat } from './inFormat.ts';

const ff = (args: string[]) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { windowsHide: true });
const probe = (file: string) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file], { windowsHide: true }).toString()).streams;

test('a shot requests proven media, keeps alternate takes and joins timed captions, a whoosh and music', { timeout: 120_000 }, async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-r4-test-'));
  const studio = await createStudio({ home, port: 0, drivers: [] });
  const port = await studio.listen();
  const headers = { cookie: `studio_${port}=${studio.config.webToken}`, 'x-studio': '1' };
  let workspaceId: string | null = null;
  async function call(name: string, input: unknown) {
    const response = await fetch(`http://127.0.0.1:${port}/api/op/${name}`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ workspaceId, input }),
    });
    return response.json() as Promise<{ ok: boolean; result?: any; error?: string }>;
  }
  async function op(name: string, input: unknown) {
    const reply = await call(name, input);
    assert.ok(reply.ok, `${name}: ${reply.error}`);
    return reply.result;
  }
  async function upload(file: string) {
    const response = await fetch(`http://127.0.0.1:${port}/api/upload?name=${encodeURIComponent(path.basename(file))}`, {
      method: 'POST', headers, body: new Uint8Array(fs.readFileSync(file)),
    });
    const reply = await response.json() as { ok: boolean; result: { id: string }; error?: string };
    assert.ok(reply.ok, reply.error);
    return reply.result.id;
  }
  try {
    workspaceId = (await op('workspace_create', { name: 'Recording test' })).id;
    const idea = await op('concept_save', inFormat({ idea: {
      title: 'How the latch closes', platform: 'instagram', format: 'short_video', angle: 'Show how it closes.', hook: 'Listen for the click.',
      recordingReason: 'The real click tells you the latch is shut.', sketch: { kind: 'shots', lines: [{ text: 'Show the latch click.' }] },
    } }));
    await op('concept_decide', { id: idea.id, decision: 'keep' });
    const projectId = studio.store.list('project', workspaceId).find((p) => p.data.conceptId === idea.id)!.id;
    const draft = await op('draft_save', { projectId, draft: {
      caption: 'Listen for the click.', video: { aspect: '1:1', durationSec: 2, continuity: {}, shots: [{
        part: 'Latch', from: 0, to: 2, sees: 'A close view of the latch.',
        recording: { kind: 'camera', needsSound: true, direction: 'Film the latch closing. Keep the microphone on.', why: 'The click is the cue.', seconds: 2 },
      }] },
    } });
    const shotId = draft.video.shots[0].id;
    const version = await op('version_start', { draftId: draft.id });
    const source = path.join(home, 'test-camera.mov');
    ff(['-f', 'lavfi', '-i', 'color=c=0x143343:s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=290:duration=2',
      '-c:v', 'libx265', '-threads', '2', '-x265-params', 'pools=1:log-level=error', '-tag:v', 'hvc1', '-c:a', 'aac', '-shortest', source]);
    const turned = path.join(home, 'phone.mov');
    ff(['-display_rotation', '90', '-i', source, '-c', 'copy', turned]);
    const silent = path.join(home, 'silent.mov');
    ff(['-i', turned, '-an', '-c', 'copy', silent]);
    const original = await upload(turned);
    const quiet = await upload(silent);
    assert.equal(probe(studio.media.file(original))[0].codec_name, 'hevc');
    assert.match((await call('recording_add', { draftId: draft.id, shotId, media: quiet })).error!, /needs a recording with an audio track/);
    const take = await op('recording_add', { draftId: draft.id, shotId, media: original });
    assert.equal((await op('recording_add', { draftId: draft.id, shotId, media: original })).id, take.id);
    assert.deepEqual(studio.media.get(take.data.playable).sources, [original]);
    const [picture] = probe(studio.media.file(take.data.playable));
    assert.deepEqual([picture.codec_name, picture.width, picture.height], ['h264', 180, 320]);
    assert.deepEqual(fs.readFileSync(studio.media.file(original)), fs.readFileSync(turned));
    assert.equal(slotOf(studio.store.get('version', version.id).data, shotId)?.media, null);

    const still = path.join(home, 'stand-in.png');
    ff(['-f', 'lavfi', '-i', 'color=c=black:s=96x96', '-frames:v', '1', still]);
    await op('version_put', { versionId: version.id, place: shotId, media: await upload(still) });
    assert.match((await call('video_join', { versionId: version.id })).error!, /Choose a recording take/);
    await op('draft_save', { id: draft.id, draft: { video: { ...draft.video, shots: draft.video.shots.map(({ recording, ...s }: any) => s) } } });
    assert.equal(studio.store.get('draft', draft.id).data.video?.shots[0]?.recording?.kind, 'camera');

    for (const [file, frequency, duration] of [['effect.wav', 820, 0.4], ['bed.wav', 125, 2]]) {
      ff(['-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=${duration}`, path.join(home, String(file))]);
    }
    const effect = await op('sound_asset_save', { original: await upload(path.join(home, 'effect.wav')), sound: { name: 'Test whoosh', source: 'Test oscillator', role: 'meme' } });
    const bed = await op('sound_asset_save', { original: await upload(path.join(home, 'bed.wav')), sound: {
      name: 'Test music', source: 'Test oscillator', role: 'music', rights: 'cleared', licence: 'Made for this test',
    } });
    await op('video_preset', { draftId: draft.id, key: 'ad-reel' });
    const cue = { shotId, at: 1.15, media: effect.data.media };
    assert.match((await call('video_cue', { versionId: version.id, cue })).error!, /light whoosh/);
    await op('sound_asset_save', { id: effect.id, sound: { ...effect.data, role: 'light_whoosh' } });
    await op('video_cue', { versionId: version.id, cue });
    await op('video_caption', { versionId: version.id, caption: { shotId, at: 0.4, seconds: 1, words: 'Listen for the click', motion: 'pop' } });
    assert.notEqual(bed.data.original, bed.data.media);
    await op('video_edit', { versionId: version.id, music: bed.data.original, shot: { id: shotId, zoomIn: true } });
    await op('recording_use', { versionId: version.id, takeId: take.id });
    const job = studio.store.list('job', workspaceId).find((j) => j.data.kind === 'video');
    assert.ok(job);
    const finished = await studio.services.making.wait(job.id, 90_000);
    assert.equal(finished.data.status, 'done', finished.data.error);
    const joined = studio.store.get('version', version.id).data;
    const latestDraft = studio.store.get('draft', draft.id).data;
    assert.equal(cutState(latestDraft, joined), 'current');
    const result = studio.media.get(finished.data.result!);
    assert.deepEqual(new Set(result.sources), new Set([take.data.playable, effect.data.media, bed.data.original]));
    assert.ok(probe(studio.media.file(result.id)).some((s: { codec_name: string }) => s.codec_name === 'aac'));
    const frame = (at: string) => ff(['-ss', at, '-i', studio.media.file(result.id), '-frames:v', '1', '-vf', 'crop=600:180:240:735,format=gray', '-f', 'rawvideo', '-']);
    const white = (input: Buffer) => input.reduce((n, px) => n + Number(px > 215), 0);
    assert.equal(white(frame('0.2')), 0);
    assert.ok(white(frame('0.9')) > 150, 'the caption has bright glyphs');
    assert.equal(white(frame('1.7')), 0);

    const answer = disclosureTell(latestDraft, joined)!.key;
    await op('version_disclose', { versionId: version.id, nobody: true, key: answer });
    await op('sound_asset_save', { id: bed.id, sound: { ...bed.data, rights: 'restricted' } });
    assert.match((await call('video_edit', { versionId: version.id, music: bed.data.original })).error!, /marked restricted/);
    assert.match((await call('video_join', { versionId: version.id })).error!, /marked restricted/);
    assert.match((await call('version_final', { projectId, versionId: version.id })).error!, /marked restricted/);
    await op('sound_asset_save', { id: bed.id, sound: bed.data });

    const caption = joined.edit.captions[0]!;
    await op('video_caption', { versionId: version.id, id: caption.id, caption: { ...caption, words: 'Wait for the click' } });
    const updated = studio.store.get('version', version.id).data;
    assert.equal(cutState(latestDraft, updated), 'behind');
    assert.equal(disclosureTell(latestDraft, updated)!.key, answer, 'changing words keeps the audio and footage answer');
    const later = await op('version_start', { draftId: draft.id, from: version.id });
    assert.deepEqual(later.edit, updated.edit, 'a version can carry forward its take and cut settings');

    const uneven = path.join(home, 'phone-with-audio-tail.mp4');
    ff(['-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=30:d=1', '-f', 'lavfi', '-i', 'sine=frequency=290:duration=2',
      '-c:v', 'libx264', '-threads', '2', '-c:a', 'aac', uneven]);
    const shortTake = await op('recording_add', { draftId: draft.id, shotId, media: await upload(uneven) });
    assert.equal(shortTake.data.seconds, 1);
    assert.ok(studio.media.get(shortTake.data.playable).durationSec! > 1.9, 'the container is longer than its picture');
    await op('recording_use', { versionId: version.id, takeId: shortTake.id });
    await op('video_edit', { versionId: version.id, voice: bed.data.media });
    await op('video_caption', { versionId: version.id, caption: { shotId, at: 1.25, seconds: 0.2, words: 'Read the latch', motion: 'hold' } });
    const shorter = await op('video_join', { versionId: version.id });
    const newJoin = await studio.services.making.wait(shorter.jobId, 90_000);
    assert.equal(newJoin.data.status, 'done', newJoin.data.error);
    const final = studio.store.get('version', version.id).data;
    assert.deepEqual(final.edit.joined?.shotLengths, [1]);
    const lastAnswer = disclosureTell(latestDraft, final)!.key;
    await op('version_disclose', { versionId: version.id, nobody: true, key: lastAnswer });
    const warnings = productionTimingIssues(latestDraft, final, (id) => studio.media.find(id));
    assert.deepEqual(warnings.map(({ message }) => message), [
      'Caption “Wait for the click” ends early.',
      'Caption “Read the latch” falls outside the cut.',
      'The video uses 1.0 s of 2.0 s of voice.',
    ]);
    const legacy = { ...final, edit: { ...final.edit, joined: { media: final.edit.joined!.media, from: final.edit.joined!.from } } };
    assert.deepEqual(productionTimingIssues(latestDraft, legacy, (id) => studio.media.find(id)).map(({ message }) => message), warnings.map(({ message }) => message));
    const shot = latestDraft.video!.shots[0]!;
    const voiceDraft = { ...latestDraft, video: { ...latestDraft.video!, shots: [{ ...shot, recording: { ...shot.recording!, kind: 'voice' as const } }] } };
    const voiceCut = { ...final, edit: { ...final.edit, shots: { [shotId]: { seconds: 1 } },
      takes: { [shotId]: { ...final.edit.takes[shotId]!, kind: 'voice' as const, media: bed.data.media, from: 0.25 } } } };
    assert.ok(productionTimingIssues(voiceDraft, voiceCut, (id) => studio.media.find(id)).some(({ message }) => /Latch uses 1\.0 s of 1\.8 s of voice/.test(message)));
    assert.match((await call('version_final', { projectId, versionId: version.id })).error!, /Check the cut captions and voice/);
    assert.match((await call('version_final', { projectId, versionId: version.id, timingReviewed: joined.edit.joined?.from })).error!, /Check the cut captions and voice/);
    await op('version_final', { projectId, versionId: version.id, timingReviewed: final.edit.joined?.from });

    const doc = studio.store.get('project', projectId);
    const fakePosted = { ...doc, data: { ...doc.data, stage: 'done' as const, record: 'posted' as const } };
    const docs = studio.store.all().map((d) => d.id === projectId ? fakePosted : d);
    const eligible = released(docs, (m) => studio.media.sources(m));
    assert.ok(eligible.has(original), 'originals of posted takes follow the project backup policy');
    assert.ok(!eligible.has(effect.data.original), 'reusable library originals stay local');
  } finally {
    await studio.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('custom video presets are reusable in one workspace and pin their Library revision', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-custom-preset-'));
  const studio = await createStudio({ home, drivers: [] });
  const actor = { type: 'user' } as const;
  const op = (name: string, input: object, workspaceId: string | null = null) =>
    studio.registry.call(name, input, { ...studio.services, actor, workspaceId, threadId: null }) as Promise<any>;
  try {
    const makeDraft = async (workspace: string) => {
      const project = studio.store.write(actor, 'Started a video', (w) => w.create('project', {
        title: 'A question from the shop', format: 'short_video', platform: 'instagram',
      }, { workspaceId: workspace }));
      return op('draft_save', { projectId: project.id, draft: { video: { durationSec: 3, continuity: {},
        shots: [{ part: 'Answer', from: 0, to: 3, sees: 'A close view of the product.' }],
      } } }, workspace);
    };
    const a = (await op('workspace_create', { name: 'The workshop' })).id;
    const b = (await op('workspace_create', { name: 'Another brand' })).id;
    const first = await makeDraft(a);
    const next = await makeDraft(a);
    const elsewhere = await makeDraft(b);
    const key = 'question-from-the-shop';
    const body = 'Start from a question customers actually asked. Film the answer over one real demonstration.';
    const saved = await op('playbook_save', { key, title: 'Question from the shop', purpose: 'A repeatable quick product demo', body, changeNote: 'Saved this format', scope: 'workspace' }, a);
    const pin = async (draft: string, workspace: string) => {
      await op('video_preset', { draftId: draft, key }, workspace);
      return studio.store.get('draft', draft).data.preset;
    };
    assert.equal((await pin(first.id, a))?.body, body);
    await assert.rejects(pin(elsewhere.id, b), /unavailable in this workspace/);
    const revised = body + ' End on a detail that proves your answer.';
    await op('playbook_save', { key, body: revised, changeNote: 'Added the closing beat' }, a);
    assert.equal(studio.store.get('draft', first.id).data.preset?.body, body);
    assert.equal((await pin(next.id, a))?.body, revised);
    await assert.rejects(op('playbook_reset', { id: saved.id }, a), /playbook_remove/);
    await op('playbook_remove', { key }, a);
    await assert.rejects(pin(first.id, a), /unavailable in this workspace/);
    assert.equal(studio.store.get('draft', first.id).data.preset?.body, body);
    await op('video_preset', { draftId: first.id, key: null }, a);
    assert.equal(studio.store.get('draft', first.id).data.preset, null);
  } finally {
    await studio.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
