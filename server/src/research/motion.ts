// How the picture moves, measured from the video file: how much changes, what the camera does and how much moves
// inside the frame. Read from small grey frames, so it describes movement, never what the things moving are.
import fs from 'node:fs';
import path from 'node:path';

import { runProcess } from '../util/proc.js';
import { ffmpeg, need } from './tools.ts';

/** The frames are squeezed to a square; shifts are then fractions of the width and height whatever the shape. */
export const SIDE = 160;
/** Seconds per reading in what is saved. */
export const STEP = 0.5;
const MOST_FRAMES = 2400;

export type Move = { from: number; to: number; camera: string };
export type Shot = { from: number; to: number; camera: string; inside: 'still' | 'some' | 'lots'; change: number; moves: Move[] };
export type Motion = { step: number; change: number[]; shots: Shot[] };

/** Between two frames: how the whole picture shifted and scaled, and what moved beyond that. */
export type Pair = { t: number; change: number; dx: number; dy: number; zoom: number; rest: number };

function sad(a: Uint8Array, b: Uint8Array, side: number, dx: number, dy: number, margin: number): number {
  let total = 0;
  let n = 0;
  for (let y = margin; y < side - margin; y++) {
    const ay = y - dy;
    for (let x = margin; x < side - margin; x++) {
      total += Math.abs(b[y * side + x]! - a[ay * side + (x - dx)]!);
      n++;
    }
  }
  return total / n;
}

/** b compared with a grown by `scale` about the middle: below 1 is a pull out, above 1 a push in. */
function sadScaled(a: Uint8Array, b: Uint8Array, side: number, scale: number, margin: number): number {
  const c = (side - 1) / 2;
  let total = 0;
  let n = 0;
  for (let y = margin; y < side - margin; y++) {
    const sy = c + (y - c) / scale;
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    for (let x = margin; x < side - margin; x++) {
      const sx = c + (x - c) / scale;
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      const i = y0 * side + x0;
      const v = (a[i]! * (1 - fx) + a[i + 1]! * fx) * (1 - fy) + (a[i + side]! * (1 - fx) + a[i + side + 1]! * fx) * fy;
      total += Math.abs(b[y * side + x]! - v);
      n++;
    }
  }
  return total / n;
}

function half(a: Uint8Array, side: number): Uint8Array {
  const h = side >> 1;
  const out = new Uint8Array(h * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) {
    const i = 2 * y * side + 2 * x;
    out[y * h + x] = (a[i]! + a[i + 1]! + a[i + side]! + a[i + side + 1]!) >> 2;
  }
  return out;
}

/** One step of the picture: found coarse on half-size frames, then refined. Shifts are in fractions of the side. */
export function comparePair(a: Uint8Array, b: Uint8Array, side = SIDE): Omit<Pair, 't'> {
  const h = side >> 1;
  const ha = half(a, side);
  const hb = half(b, side);
  let best = { dx: 0, dy: 0, err: sad(ha, hb, h, 0, 0, 6) };
  for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
    const err = sad(ha, hb, h, dx, dy, 6);
    if (err < best.err - 1e-9) best = { dx, dy, err };
  }
  const margin = 12;
  let fine = { dx: best.dx * 2, dy: best.dy * 2, err: sad(a, b, side, best.dx * 2, best.dy * 2, margin) };
  for (let dy = fine.dy - 1; dy <= fine.dy + 1; dy++) for (let dx = fine.dx - 1; dx <= fine.dx + 1; dx++) {
    const err = sad(a, b, side, dx, dy, margin);
    if (err < fine.err - 1e-9) fine = { dx, dy, err };
  }
  // Between pixels: the bottom of a parabola through the error on either side.
  const between = (minus: number, mid: number, plus: number) => {
    const bend = minus - 2 * mid + plus;
    return bend > 1e-9 ? Math.max(-0.5, Math.min(0.5, (minus - plus) / (2 * bend))) : 0;
  };
  const subX = between(sad(a, b, side, fine.dx - 1, fine.dy, margin), fine.err, sad(a, b, side, fine.dx + 1, fine.dy, margin));
  const subY = between(sad(a, b, side, fine.dx, fine.dy - 1, margin), fine.err, sad(a, b, side, fine.dx, fine.dy + 1, margin));
  const still = sad(a, b, side, 0, 0, margin);
  let zoom = 1;
  let rest = fine.err;
  for (const scale of [1.03, 1 / 1.03, 1.06, 1 / 1.06]) {
    const err = sadScaled(a, b, side, scale, margin);
    // A zoom has to explain the change clearly better than a shift does.
    if (err < rest * 0.85) {
      rest = err;
      zoom = scale;
    }
  }
  let dx = fine.dx + subX;
  let dy = fine.dy + subY;
  // A shift that explains almost none of the change is something moving across, not the camera.
  if (zoom !== 1 || fine.err > still * 0.97) {
    dx = 0;
    dy = 0;
  }
  return { change: still, dx: dx / side, dy: dy / side, zoom, rest: zoom === 1 ? Math.min(fine.err, still) : rest };
}

/** The camera in one shot, in plain words, from how the whole picture moved. */
export function cameraOf(pairs: Pair[], fps: number): string {
  if (!pairs.length) return 'too short to tell';
  const seconds = pairs.length / fps;
  const sum = (f: (p: Pair) => number) => pairs.reduce((total, p) => total + f(p), 0);
  const netX = sum((p) => p.dx);
  const netY = sum((p) => p.dy);
  const travel = sum((p) => Math.abs(p.dx) + Math.abs(p.dy));
  const zoom = pairs.reduce((total, p) => total * p.zoom, 1);
  const words: string[] = [];
  // Shaky: the picture keeps moving a little but goes nowhere.
  if (travel / seconds > 0.12 && Math.hypot(netX, netY) < travel * 0.35) words.push('shaky');
  if (zoom > 1.08) words.push('pushes in');
  else if (zoom < 1 / 1.08) words.push('pulls out');
  const moves: string[] = [];
  // The picture sliding right means the camera turned or moved left.
  if (Math.abs(netX) > 0.06 && Math.abs(netX) / seconds > 0.03) moves.push(netX > 0 ? 'pans left' : 'pans right');
  if (Math.abs(netY) > 0.06 && Math.abs(netY) / seconds > 0.03) moves.push(netY > 0 ? 'tilts up' : 'tilts down');
  words.push(...moves);
  if (!words.length) return travel / seconds > 0.05 ? 'drifts' : 'still';
  return words.join(', ');
}

const insideOf = (rest: number): Shot['inside'] => (rest < 3 ? 'still' : rest < 8 ? 'some' : 'lots');
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
/** 0 to 100: how much of the picture changes. A mean grey difference of 40 or more is everything changing. */
const level = (change: number) => Math.min(100, Math.round(change * 2.5));

/** Within one shot, each stretch of a second or more where the camera clearly moves. */
export function movesIn(pairs: Pair[], fps: number, from: number, to: number): Move[] {
  if (to - from < 2) return [];
  const labels: Array<{ t: number; camera: string }> = [];
  for (let t = from; t < to; t += STEP) {
    const near = pairs.filter((p) => p.t >= t - 0.5 && p.t < t + STEP + 0.5);
    const camera = near.length >= fps * 0.75 ? cameraOf(near, fps) : 'still';
    labels.push({ t, camera: camera === 'drifts' || camera === 'too short to tell' ? 'still' : camera });
  }
  const moves: Move[] = [];
  for (const { t, camera } of labels) {
    const last = moves.at(-1);
    if (last && last.camera === camera && Math.abs(last.to - t) < 1e-6) last.to = Math.min(to, t + STEP);
    else moves.push({ from: t, to: Math.min(to, t + STEP), camera });
  }
  return moves.filter((m) => m.camera !== 'still' && m.to - m.from >= 1).map((m) => ({ from: round(m.from), to: round(m.to), camera: m.camera })).slice(0, 20);
}

/** From the comparisons of each frame with the next, what is saved and shown. Pairs that span a cut are left out. */
export function summarize(pairs: Pair[], fps: number, cuts: number[], duration: number): Motion {
  const frame = 1 / fps;
  const spansCut = (p: Pair) => cuts.some((c) => c > p.t - frame * 0.75 && c <= p.t + frame * 0.75);
  const kept = pairs.filter((p) => !spansCut(p));
  const steps = Math.max(1, Math.ceil(duration / STEP));
  const change = Array.from({ length: steps }, (_, i) => {
    const inStep = kept.filter((p) => p.t >= i * STEP && p.t < (i + 1) * STEP);
    return inStep.length ? level(inStep.reduce((t, p) => t + p.change, 0) / inStep.length) : 0;
  });
  const bounds = [0, ...cuts.filter((c) => c > 0 && c < duration), duration];
  const shots: Shot[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const from = bounds[i]!;
    const to = bounds[i + 1]!;
    const inShot = kept.filter((p) => p.t > from && p.t < to);
    const rest = inShot.length ? inShot.reduce((t, p) => t + p.rest, 0) / inShot.length : 0;
    const moved = inShot.length ? inShot.reduce((t, p) => t + p.change, 0) / inShot.length : 0;
    shots.push({ from: round(from), to: round(to), camera: cameraOf(inShot, fps), inside: insideOf(rest), change: level(moved), moves: movesIn(inShot, fps, from, to) });
  }
  return { step: STEP, change: change.slice(0, 4000), shots: shots.slice(0, 500) };
}

/** Frames per second to compare at: eight for short videos, fewer for long ones so the work stays bounded. */
export const comparingRate = (duration: number) => Math.max(1, Math.min(8, Math.floor(MOST_FRAMES / Math.max(duration, 1))));

export async function readMotion(file: string, dir: string, duration: number, cuts: number[], signal: AbortSignal): Promise<Motion | null> {
  const fps = comparingRate(duration);
  const out = path.join(dir, 'motion.gray');
  await runProcess({
    command: need(ffmpeg(), 'ffmpeg'),
    args: ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-i', file, '-an', '-vf', `fps=${fps},scale=${SIDE}:${SIDE},format=gray`, '-frames:v', String(MOST_FRAMES), '-f', 'rawvideo', out],
    cwd: dir,
    signal,
  });
  signal.throwIfAborted();
  if (!fs.existsSync(out)) return null;
  const bytes = fs.readFileSync(out);
  fs.rmSync(out, { force: true });
  const size = SIDE * SIDE;
  const count = Math.floor(bytes.length / size);
  if (count < 2) return null;
  const pairs: Pair[] = [];
  for (let i = 1; i < count; i++) {
    if (i % 200 === 0) {
      signal.throwIfAborted();
      await new Promise((resolve) => setImmediate(resolve));
    }
    const a = bytes.subarray((i - 1) * size, i * size);
    const b = bytes.subarray(i * size, (i + 1) * size);
    pairs.push({ t: (i - 0.5) / fps, ...comparePair(a, b) });
  }
  return summarize(pairs, fps, cuts, duration || count / fps);
}

/** A still that shows movement: half a second around `at` laid over itself, so what moved leaves a trail. */
export async function trailAt(file: string, at: number, out: string, signal: AbortSignal): Promise<boolean> {
  const from = Math.max(0, at - 0.25);
  await runProcess({
    command: need(ffmpeg(), 'ffmpeg'),
    args: ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-ss', String(from), '-t', '0.6', '-i', file, '-an', '-vf', "fps=12,tmix=frames=6,scale='min(720,iw)':-2", '-update', '1', '-q:v', '4', out],
    cwd: path.dirname(out),
    signal,
  });
  signal.throwIfAborted();
  return fs.existsSync(out);
}
