// What can be measured from a video file itself: where it cuts, what it looks like, what it sounds like.
import fs from 'node:fs';
import path from 'node:path';

import { runProcess } from '../util/proc.js';
import { ffmpeg, need } from './tools.ts';

export const MIN_FRAMES = 12;
export const MAX_FRAMES = 24;

async function run(args: string[], cwd: string, signal: AbortSignal, onLine?: (line: string) => void) {
  const result = await runProcess({ command: need(ffmpeg(), 'ffmpeg'), args: ['-hide_banner', '-nostdin', '-v', 'error', ...args], cwd, signal, onLine });
  signal.throwIfAborted();
  return result;
}

/** The moments the picture changes sharply, in seconds. */
export async function findCuts(file: string, cwd: string, signal: AbortSignal): Promise<number[]> {
  const cuts: number[] = [];
  await run(['-i', file, '-vf', "select='gt(scene,0.3)',metadata=print:file=-", '-an', '-f', 'null', '-'], cwd, signal, (line) => {
    const at = /pts_time:([\d.]+)/.exec(line)?.[1];
    if (at) cuts.push(Math.round(Number(at) * 100) / 100);
  });
  return cuts.slice(0, 400);
}

/**
 * Which moments to look at: the opening closely, each new shot, the ending, and then whatever
 * stretch has gone longest without a look. Longer and busier videos get more pictures.
 */
export function frameTimes(duration: number, cuts: number[], limit = Math.min(MAX_FRAMES, Math.max(MIN_FRAMES, cuts.length + 8, Math.round(duration / 4)))): number[] {
  const end = Math.max(duration - 0.1, 0);
  const chosen: number[] = [];
  const add = (t: number) => {
    const at = Math.round(Math.min(Math.max(t, 0), end) * 100) / 100;
    if (chosen.length < limit && !chosen.some((c) => Math.abs(c - at) < 0.4)) chosen.push(at);
  };
  for (const t of [0, 0.5, 1, 2, 3, end - 0.3]) add(t);
  // Every new shot when they fit, otherwise shots taken evenly from first to last. Room is left to fill long takes.
  const shots = cuts.filter((c) => c > 3.2 && c < end);
  const room = Math.max(limit - chosen.length - 2, 1);
  const wanted = Math.min(shots.length, room);
  for (let i = 0; i < wanted; i++) add(shots[wanted === 1 ? 0 : Math.round((i * (shots.length - 1)) / (wanted - 1))]! + 0.15);
  const gaps = () => {
    const seen = [...chosen].sort((a, b) => a - b);
    return seen.slice(1).map((to, i) => ({ from: seen[i]!, length: to - seen[i]!, parts: 1 }));
  };
  // Share what is left among the longest stretches, evenly within each.
  const open = gaps();
  for (let left = limit - chosen.length; left > 0 && open.length; left--) {
    const widest = open.reduce((a, b) => (b.length / b.parts > a.length / a.parts ? b : a));
    if (widest.length / (widest.parts + 1) < 0.5) break;
    widest.parts++;
  }
  for (const gap of open) for (let i = 1; i < gap.parts; i++) add(gap.from + (gap.length * i) / gap.parts);
  return chosen.sort((a, b) => a - b);
}

export async function frameAt(file: string, at: number, out: string, signal: AbortSignal): Promise<boolean> {
  await run(['-y', '-ss', String(at), '-i', file, '-frames:v', '1', '-vf', "scale='min(720,iw)':-2", '-q:v', '4', out], path.dirname(out), signal);
  return fs.existsSync(out);
}

/** One picture of all the frames, in order, left to right and top to bottom. */
export async function contactSheet(dir: string, frames: string[], signal: AbortSignal): Promise<string | null> {
  if (frames.length < 2) return null;
  const list = path.join(dir, 'sheet.txt');
  fs.writeFileSync(list, frames.map((f) => `file '${path.basename(f)}'\nduration 1\n`).join(''));
  const out = path.join(dir, 'sheet.jpg');
  const columns = frames.length <= 4 ? frames.length : frames.length <= 16 ? 4 : 6;
  const rows = Math.ceil(frames.length / columns);
  await run(['-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `scale=360:-2,tile=${columns}x${rows}:padding=6:color=white`, '-frames:v', '1', '-q:v', '4', out], dir, signal);
  return fs.existsSync(out) ? out : null;
}

/** The sound on its own, ready for speech-to-text. Null when the video is silent. */
export async function soundOf(file: string, dir: string, signal: AbortSignal): Promise<string | null> {
  const out = path.join(dir, 'sound.wav');
  await run(['-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', out], dir, signal);
  return fs.existsSync(out) && fs.statSync(out).size > 4000 ? out : null;
}
