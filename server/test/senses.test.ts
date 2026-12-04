// Movement and sound are measured, not guessed: known pictures and sounds give the readings they should.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listenTo, samplesOf } from '../src/research/hearing.ts';
import { comparePair, summarize, SIDE, type Pair } from '../src/research/motion.ts';
import { videoFrom } from '../src/research/ytdlp.ts';

/** A smooth pattern with detail at every scale, seen through a window that starts at (ox, oy) and is `scale` times closer. */
function scene(ox: number, oy: number, scale = 1): Uint8Array {
  const out = new Uint8Array(SIDE * SIDE);
  const c = SIDE / 2;
  for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
    const u = (x - c) / scale + c + ox;
    const v = (y - c) / scale + c + oy;
    out[y * SIDE + x] = Math.round(128 + 50 * Math.sin(u / 5.3) * Math.cos(v / 7.1) + 40 * Math.sin((u + 2 * v) / 11.7) + 25 * Math.cos((u * 0.7 - v) / 3.9));
  }
  return out;
}

const pairs = (frames: Uint8Array[], fps: number): Pair[] => frames.slice(1).map((b, i) => ({ t: (i + 0.5) / fps, ...comparePair(frames[i]!, b) }));

test('a picture sliding left reads as the camera panning right, and a held one as still', () => {
  const fps = 8;
  const panning = Array.from({ length: 24 }, (_, i) => scene(i * 2, 0));
  const read = summarize(pairs(panning, fps), fps, [], 3);
  assert.equal(read.shots.length, 1);
  assert.match(read.shots[0]!.camera, /pans right/);
  assert.ok(read.shots[0]!.moves.some((m) => m.camera.includes('pans right')));

  const held = Array.from({ length: 24 }, () => scene(0, 0));
  const still = summarize(pairs(held, fps), fps, [], 3);
  assert.equal(still.shots[0]!.camera, 'still');
  assert.equal(still.shots[0]!.inside, 'still');
  assert.ok(still.change.every((v) => v === 0));

  const tilting = Array.from({ length: 24 }, (_, i) => scene(0, i * 2));
  assert.match(summarize(pairs(tilting, fps), fps, [], 3).shots[0]!.camera, /tilts down/);
});

test('a picture growing from the middle reads as a push in', () => {
  const fps = 8;
  const frames = Array.from({ length: 16 }, (_, i) => scene(0, 0, 1.04 ** i));
  assert.match(summarize(pairs(frames, fps), fps, [], 2).shots[0]!.camera, /pushes in/);
});

test('each shot is read on its own, and the jump at a cut is not counted as movement', () => {
  const fps = 8;
  const frames = [...Array.from({ length: 16 }, () => scene(0, 0)), ...Array.from({ length: 16 }, () => scene(300, 120))];
  const read = summarize(pairs(frames, fps), fps, [2], 4);
  assert.deepEqual(read.shots.map((s) => [s.from, s.to, s.camera]), [[0, 2, 'still'], [2, 4, 'still']]);
  assert.ok(read.change.every((v) => v === 0), read.change.join(' '));
});

const RATE = 16000;

/** Short bright clicks on a beat over a quiet hum, then silence. */
function clicks(bpm: number, seconds: number, quietFrom: number): Float32Array {
  const samples = new Float32Array(RATE * seconds);
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < samples.length; i++) if (i < quietFrom * RATE) samples[i] = 0.02 * Math.sin((2 * Math.PI * 110 * i) / RATE);
  for (let t = 0.5; t < quietFrom; t += 60 / bpm) {
    const at = Math.round(t * RATE);
    for (let k = 0; k < 400; k++) samples[at + k]! += 0.6 * noise() * Math.exp(-k / 80);
  }
  return samples;
}

test('a steady beat is found with its tempo, its hits land where they were, and silence is marked quiet', () => {
  const read = listenTo(clicks(120, 16, 12), RATE, [2.5, 4.02, 7.3], 16);
  assert.ok(read.pulse, 'a beat');
  assert.ok(Math.abs(read.pulse!.bpm - 120) <= 3, `bpm ${read.pulse!.bpm}`);
  const clear = read.hits.filter((h) => h.strength >= 40);
  assert.ok(clear.length >= 20 && clear.length <= 24, `${clear.length} hits`);
  assert.ok(clear.every((h) => Math.abs(((h.t - 0.5) % 0.5 + 0.5) % 0.5) < 0.05 || Math.abs(((h.t - 0.5) % 0.5) - 0.5) < 0.05), 'on the beat');
  assert.ok(clear.every((h) => h.pitch !== 'low'), 'clicks are not low');
  assert.deepEqual(read.cutsOnHits, { on: 2, of: 3 });
  assert.equal(read.loudness.length, 32);
  assert.ok(read.quiet.some((q) => q.from <= 12.5 && q.to === 16), JSON.stringify(read.quiet));
});

test('talking or a hum with no beat has no tempo', () => {
  const samples = new Float32Array(RATE * 10);
  // Irregular bursts, the way syllables come.
  const starts = [0.3, 0.71, 1.4, 1.62, 2.5, 2.93, 3.1, 4.4, 4.58, 5.9, 6.2, 7.75, 8.05, 8.9, 9.3];
  for (const s of starts) for (let k = 0; k < 2400; k++) samples[Math.round(s * RATE) + k] = 0.3 * Math.sin((2 * Math.PI * 180 * k) / RATE) * Math.sin((Math.PI * k) / 2400);
  assert.equal(listenTo(samples, RATE, [], 10).pulse, null);
});

test('a WAV file is read as numbers', () => {
  const data = Buffer.alloc(8);
  data.writeInt16LE(16384, 0);
  data.writeInt16LE(-32768, 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(RATE, 24);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  const { samples, rate } = samplesOf(Buffer.concat([header, data]));
  assert.equal(rate, RATE);
  assert.deepEqual([...samples.slice(0, 2)], [0.5, -1]);
});

test('the sound a platform names is kept as it says it', () => {
  assert.deepEqual(videoFrom({ track: 'original sound', artists: ['Someone'] }).track, { title: 'original sound', artist: 'Someone' });
  assert.deepEqual(videoFrom({ track: 'Song', artist: 'Band' }).track, { title: 'Song', artist: 'Band' });
  assert.equal(videoFrom({}).track, null);
});
