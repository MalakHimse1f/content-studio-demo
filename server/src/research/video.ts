// What can be measured from a video file itself: where it cuts, what it looks like, what it sounds like.
import fs from 'node:fs';
import path from 'node:path';

import { runProcess } from '../util/proc.js';
import { ffmpeg, need } from './tools.ts';

export const MAX_FRAMES = 12;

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

/** Which moments to look at: the opening closely, then each new shot, then an even spread. */
export function frameTimes(duration: number, cuts: number[], limit = MAX_FRAMES): number[] {
  const end = Math.max(duration - 0.1, 0);
  const chosen: number[] = [];
  const add = (t: number) => {
    const at = Math.round(Math.min(Math.max(t, 0), end) * 100) / 100;
    if (chosen.length < limit && !chosen.some((c) => Math.abs(c - at) < 0.4)) chosen.push(at);
  };
  for (const t of [0, 1, 2.5]) add(t);
  const shots = cuts.filter((c) => c > 3);
  const room = limit - chosen.length - 2;
  const step = Math.max(shots.length / Math.max(room, 1), 1);
  for (let i = 0; i < shots.length && chosen.length < limit - 2; i += step) add(shots[Math.floor(i)]! + 0.15);
  add(end - 0.3);
  for (let i = 1; chosen.length < limit && i < limit * 2; i++) add((duration * i) / (limit * 2));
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
  const columns = frames.length <= 4 ? frames.length : 4;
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
