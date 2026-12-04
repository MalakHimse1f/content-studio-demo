// What the sound does, measured from the video's sound track: how loud it is over time, where something hits,
// whether there is a steady beat and where it goes quiet. Numbers about the sound, never what makes it.
import fs from 'node:fs';
import path from 'node:path';

import { runProcess } from '../util/proc.js';
import { ffmpeg, need } from './tools.ts';

export const STEP = 0.5;
const N = 512;
const HOP_SECONDS = 0.01;

export type Hit = { t: number; strength: number; pitch: 'low' | 'mid' | 'high' };
export type Hearing = {
  step: number;
  /** Loudness in dB below full scale, one per step. */
  loudness: number[];
  hits: Hit[];
  pulse: { bpm: number; steadiness: number } | null;
  quiet: Array<{ from: number; to: number }>;
  /** How many of the cuts land within a tenth of a second of a clear hit. */
  cutsOnHits: { on: number; of: number } | null;
};

/** The samples of a 16-bit mono WAV file as numbers from -1 to 1. */
export function samplesOf(wav: Buffer): { samples: Float32Array; rate: number } {
  let at = 12;
  let rate = 16000;
  while (at + 8 <= wav.length) {
    const id = wav.toString('ascii', at, at + 4);
    const size = wav.readUInt32LE(at + 4);
    if (id === 'fmt ') rate = wav.readUInt32LE(at + 12);
    if (id === 'data') {
      const end = Math.min(wav.length, at + 8 + size);
      const samples = new Float32Array(Math.floor((end - at - 8) / 2));
      for (let i = 0; i < samples.length; i++) samples[i] = wav.readInt16LE(at + 8 + i * 2) / 32768;
      return { samples, rate };
    }
    at += 8 + size + (size % 2);
  }
  return { samples: new Float32Array(0), rate };
}

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const next = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = next;
      }
    }
  }
}

const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

function percentile(values: ArrayLike<number>, p: number): number {
  const sorted = Float64Array.from(values).sort();
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]! : 0;
}

/** The tempo the hits keep, when they keep one. Steadiness is how strongly the sound repeats at that spacing, 0 to 1. */
export function pulseOf(envelope: Float64Array, perSecond: number): Hearing['pulse'] {
  // Against the sound around each moment, so getting louder or going quiet doesn't pass for a beat.
  const reach = Math.round(perSecond / 2);
  const sums = new Float64Array(envelope.length + 1);
  envelope.forEach((v, i) => (sums[i + 1] = sums[i]! + v));
  const e = envelope.map((v, i) => {
    const from = Math.max(0, i - reach);
    const to = Math.min(envelope.length, i + reach + 1);
    return v - (sums[to]! - sums[from]!) / (to - from);
  });
  const at = (lag: number) => {
    let total = 0;
    for (let i = lag; i < e.length; i++) total += e[i]! * e[i - lag]!;
    return total / (e.length - lag);
  };
  const zero = at(0);
  if (zero <= 0 || e.length < perSecond * 6) return null;
  // 70 to 180 beats a minute.
  let best = { lag: 0, value: -Infinity };
  for (let lag = Math.round((perSecond * 60) / 180); lag <= Math.round((perSecond * 60) / 70); lag++) {
    // A beat repeats at twice its spacing too; speech and noise rarely do.
    const value = at(lag) + 0.5 * at(lag * 2);
    if (value > best.value) best = { lag, value };
  }
  const steadiness = Math.max(0, Math.min(1, best.value / 1.5 / zero));
  if (steadiness < 0.12) return null;
  // A slow pulse whose half-spacing repeats nearly as strongly is the same beat counted twice as fast.
  let lag = best.lag;
  while ((perSecond * 60) / lag < 90 && at(Math.round(lag / 2)) > 0.6 * at(lag)) lag = Math.round(lag / 2);
  return { bpm: Math.round((perSecond * 60) / lag), steadiness: round(steadiness) };
}

export function listenTo(samples: Float32Array, rate: number, cuts: number[], duration: number): Hearing {
  const hop = Math.round(rate * HOP_SECONDS);
  const frames = Math.max(0, Math.floor((samples.length - N) / hop));
  const window = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const binHz = rate / N;
  const low = Math.ceil(250 / binHz);
  const high = Math.floor(2500 / binHz);
  const flux = new Float64Array(frames);
  const level = new Float64Array(frames);
  const bands = Array.from({ length: frames }, () => [0, 0, 0]);
  let previous = new Float64Array(N / 2);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    let power = 0;
    for (let i = 0; i < N; i++) {
      const v = samples[f * hop + i]!;
      power += v * v;
      re[i] = v * window[i]!;
      im[i] = 0;
    }
    level[f] = 10 * Math.log10(power / N + 1e-12);
    fft(re, im);
    const now = new Float64Array(N / 2);
    let total = 0;
    for (let k = 1; k < N / 2; k++) {
      now[k] = Math.log1p(100 * Math.hypot(re[k]!, im[k]!));
      const rise = Math.max(0, now[k]! - previous[k]!);
      total += rise;
      bands[f]![k < low ? 0 : k < high ? 1 : 2]! += rise;
    }
    flux[f] = f ? total : 0;
    previous = now;
  }

  // A hit stands well above the sound around it and is the peak of its moment.
  const perSecond = 1 / HOP_SECONDS;
  // Hits are looked for only where there is sound to hear: near-silence is all noise.
  const floor = Math.max(-50, percentile(level, 0.9) - 30);
  for (let f = 0; f < frames; f++) if (level[f]! < floor) flux[f] = 0;
  const typical = percentile(flux.filter((v) => v > 0), 0.99) || 1;
  const hits: Hit[] = [];
  const reach = Math.round(perSecond * 0.5);
  for (let f = 2; f < frames - 2; f++) {
    const v = flux[f]!;
    if (v < 0.25 * typical) continue;
    let peak = true;
    for (let g = Math.max(0, f - 5); g <= Math.min(frames - 1, f + 5); g++) if (g !== f && flux[g]! > v) peak = false;
    if (!peak) continue;
    const around = flux.subarray(Math.max(0, f - reach), Math.min(frames, f + reach));
    if (v < percentile(around, 0.5) * 2 + 0.05 * typical) continue;
    const t = round((f * hop + N / 2) / rate);
    if (hits.length && t - hits.at(-1)!.t < 0.1) continue;
    const [l, m, h] = bands[f]!;
    // Weighted by how many bins each range has, so a deep thump isn't drowned by the many high bins.
    const share = [l! / low, m! / (high - low), h! / (N / 2 - high)];
    const pitch = share[0]! >= share[1]! && share[0]! >= share[2]! ? 'low' : share[2]! > share[1]! ? 'high' : 'mid';
    hits.push({ t, strength: Math.min(100, Math.round((v / typical) * 100)), pitch });
  }

  const steps = Math.max(1, Math.ceil(duration / STEP));
  const loudness = Array.from({ length: steps }, (_, i) => {
    const from = Math.floor(i * STEP * rate);
    const to = Math.min(samples.length, Math.floor((i + 1) * STEP * rate));
    let total = 0;
    for (let s = from; s < to; s++) total += samples[s]! * samples[s]!;
    const rms = to > from ? Math.sqrt(total / (to - from)) : 0;
    return Math.max(-90, Math.round(20 * Math.log10(rms || 1e-6)));
  });

  const quiet: Hearing['quiet'] = [];
  let start = -1;
  loudness.forEach((db, i) => {
    if (db <= -45 && start < 0) start = i;
    if ((db > -45 || i === loudness.length - 1) && start >= 0) {
      const end = db > -45 ? i : i + 1;
      if (end - start >= 2) quiet.push({ from: round(start * STEP), to: round(Math.min(end * STEP, duration)) });
      start = -1;
    }
  });

  const clear = hits.filter((h) => h.strength >= 40);
  const inside = cuts.filter((c) => c > 0.2 && c < duration - 0.2);
  const cutsOnHits = inside.length ? { on: inside.filter((c) => clear.some((h) => Math.abs(h.t - c) <= 0.1)).length, of: inside.length } : null;

  return { step: STEP, loudness: loudness.slice(0, 4000), hits: hits.slice(0, 600), pulse: pulseOf(flux, perSecond), quiet: quiet.slice(0, 200), cutsOnHits };
}

export function readHearing(wav: string, cuts: number[], duration: number): Hearing {
  const { samples, rate } = samplesOf(fs.readFileSync(wav));
  return listenTo(samples, rate, cuts, duration || samples.length / rate);
}

/** A picture of the sound: time left to right, pitch low to high, brightness how loud. */
export async function soundPicture(file: string, dir: string, signal: AbortSignal): Promise<string | null> {
  const out = path.join(dir, 'sound.png');
  await runProcess({
    command: need(ffmpeg(), 'ffmpeg'),
    args: ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', file, '-vn', '-lavfi', 'showspectrumpic=s=960x240:legend=1:fscale=log:scale=log:stop=8000', out],
    cwd: dir,
    signal,
  });
  signal.throwIfAborted();
  return fs.existsSync(out) ? out : null;
}
