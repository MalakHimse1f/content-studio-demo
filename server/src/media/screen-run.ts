// Runs on its own, away from the studio's server, so a long overlay never stalls the app:
//   node screen-run.ts plan.json
// Reads the green-screen clip twice (once small to find the screen, once full size to paint it), and writes
// the finished clip and a report. Progress goes to stdout as one JSON object a line.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { spawnCommand, type Command } from '../util/proc.js';
import { autoTurn, fitRecording, look, mipsOf, paint, stretches, track, type FrameLook, type PaintScratch, type Picture, type Quad, type ScreenSettings } from './screen.ts';

const run = promisify(execFile);

export type ScreenPlan = {
  ffmpeg: Command;
  ffprobe: string;
  plate: string;
  recording: string;
  out: string;
  report: string;
  settings: ScreenSettings;
  /** Only a phone's recording is turned by itself. */
  device?: 'phone' | 'laptop' | 'desktop';
};

export type ScreenReport = {
  width: number;
  height: number;
  fps: number;
  frames: number;
  seconds: number;
  turn: 0 | 1 | 2 | 3;
  /** Stretches, in seconds into the clip, where the clip didn't keep the screen green. */
  lost: Array<{ from: number; to: number }>;
  /** Frames found out of line with the rest and filled in. */
  mended: number;
  /** Frames where the screen runs off the picture. */
  offEdge: number;
  /** Stretches, in seconds into the clip, where the screen runs off the picture: its shape is kept and the picture cuts it off. */
  edges: Array<{ from: number; to: number }>;
  /** Frames where part of the screen's edge was covered and kept where the track put it. */
  held: number;
  /** Lost stretches at the very start or end, where the screen was carried on from how it was moving. */
  guessed: Array<{ from: number; to: number }>;
  /** How the recording fills the screen: stretched over a near match, or fitted inside with bars. */
  fit: 'stretch' | 'bars';
  /** How much the found corners wobbled before smoothing, in pixels of the clip. */
  jitter: number;
  /** Share of the screen that was green, middle of the clip. */
  green: number;
  /** The recording ran out this many seconds into the clip, and its last frame held. */
  recordingEnds: number | null;
};

const say = (o: object) => process.stdout.write(`${JSON.stringify(o)}\n`);
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

async function probe(ffprobe: string, file: string) {
  const { stdout } = await run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate,avg_frame_rate:stream_side_data=rotation:format=duration', '-of', 'json', file], { timeout: 30_000, windowsHide: true });
  const out = JSON.parse(stdout) as { streams?: Array<{ width?: number; height?: number; r_frame_rate?: string; avg_frame_rate?: string; side_data_list?: Array<{ rotation?: number }> }>; format?: { duration?: string } };
  const s = out.streams?.[0];
  if (!s?.width || !s.height) throw new Error('The video couldn’t be read.');
  const rate = (r?: string) => { const [a, b] = (r ?? '').split('/').map(Number); return a && b ? a / b : 0; };
  const fps = rate(s.avg_frame_rate) || rate(s.r_frame_rate) || 30;
  const turned = Math.abs(s.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  return { width: turned ? s.height : s.width, height: turned ? s.width : s.height, fps: Math.min(60, Math.max(1, fps)), duration: Number(out.format?.duration) || 0 };
}

/** Whole frames out of a stream of raw pictures. */
class Frames {
  #chunks: Buffer[] = [];
  #have = 0;
  #ended = false;
  #wake: (() => void) | null = null;
  readonly #stream: Readable;
  readonly size: number;
  constructor(stream: Readable, size: number) {
    this.#stream = stream;
    this.size = size;
    stream.on('data', (chunk: Buffer) => {
      this.#chunks.push(chunk);
      this.#have += chunk.length;
      if (this.#have > size * 3) stream.pause();
      this.#wake?.();
    });
    stream.on('end', () => { this.#ended = true; this.#wake?.(); });
    stream.on('error', () => { this.#ended = true; this.#wake?.(); });
  }

  async next(): Promise<Uint8Array | null> {
    while (this.#have < this.size && !this.#ended) {
      this.#stream.resume();
      await new Promise<void>((resolve) => (this.#wake = resolve));
      this.#wake = null;
    }
    if (this.#have < this.size) return null;
    const out = Buffer.allocUnsafe(this.size);
    let at = 0;
    while (at < this.size) {
      const head = this.#chunks[0]!;
      const take = Math.min(head.length, this.size - at);
      head.copy(out, at, 0, take);
      at += take;
      if (take === head.length) this.#chunks.shift();
      else this.#chunks[0] = head.subarray(take);
    }
    this.#have -= this.size;
    if (this.#have <= this.size * 3) this.#stream.resume();
    return new Uint8Array(out.buffer, out.byteOffset, out.length);
  }
}

function decode(plan: ScreenPlan, args: string[]) {
  const child = spawnCommand(plan.ffmpeg, ['-hide_banner', '-nostdin', '-v', 'error', ...args, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { cwd: process.cwd() });
  let err = '';
  child.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-2000); });
  const done = new Promise<void>((resolve, reject) => child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').slice(-2).join(' ') || `ffmpeg stopped (${code})`)))));
  done.catch(() => {});
  return { child, done };
}

async function write(stream: Writable, data: Uint8Array) {
  if (stream.write(data)) return;
  await new Promise<void>((resolve, reject) => {
    const done = (error?: Error) => { stream.off('drain', done); stream.off('error', done); if (error) reject(error); else resolve(); };
    stream.on('drain', done);
    stream.on('error', done);
  });
}

export async function lay(plan: ScreenPlan): Promise<ScreenReport> {
  const clip = await probe(plan.ffprobe, plan.plate);
  const rec = await probe(plan.ffprobe, plan.recording);
  const { width: W, height: H, fps } = clip;
  const f = Math.min(1, 720 / Math.max(W, H));
  const aw = even(W * f), ah = even(H * f);

  // 1. Find the screen in every frame, small.
  const small = decode(plan, ['-i', plan.plate, '-vf', `scale=${aw}:${ah}:flags=area`]);
  const smallFrames = new Frames(small.child.stdout, aw * ah * 3);
  const looks: FrameLook[] = [];
  const expected = Math.max(1, Math.round(clip.duration * fps));
  for (;;) {
    const frame = await smallFrames.next();
    if (!frame) break;
    looks.push(look({ data: frame, w: aw, h: ah }, plan.settings.key));
    if (looks.length % 10 === 0) say({ progress: Math.min(0.3, (0.3 * looks.length) / expected) });
  }
  await small.done;
  if (!looks.length) throw new Error('The clip has no frames.');
  const followed = track(looks);
  const sx = W / aw, sy = H / ah;
  const quads = followed.quads.map((q) => q.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad);

  // 2. Which way up the recording goes, and the size to read it at: about as big as the screen ever gets.
  const middle = quads[Math.floor(quads.length / 2)]!;
  const turn = plan.settings.turn ?? autoTurn(middle, rec.width, rec.height, plan.device ?? 'phone');
  let across = 0, down = 0, shape = 0, biggest = 0;
  for (const [i, q] of quads.entries()) {
    const a = Math.max(Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y), Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y));
    const d = Math.max(Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y), Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y));
    across = Math.max(across, a); down = Math.max(down, d);
    // The screen's shape is read where it is seen largest and clear, so perspective squashes it least.
    if (!followed.lost[i] && !followed.offEdge[i] && a * d > biggest) { biggest = a * d; shape = a / d; }
  }
  if (turn % 2) { [across, down] = [down, across]; shape = shape ? 1 / shape : 0; }
  const k = Math.min(1, Math.max(across / rec.width, down / rec.height) * 1.1);
  const fit = fitRecording(rec.width, rec.height, shape || rec.width / rec.height, rec.width * k, rec.height * k);
  const rw = fit.w, rh = fit.h;
  const shapeIt = fit.mode === 'bars' ? `scale=${fit.inner.w}:${fit.inner.h}:flags=lanczos,pad=${rw}:${rh}:(ow-iw)/2:(oh-ih)/2:color=0x0b0b0d` : `scale=${rw}:${rh}:flags=lanczos`;

  // 3. Paint every frame, full size.
  const big = decode(plan, ['-i', plan.plate]);
  const bigFrames = new Frames(big.child.stdout, W * H * 3);
  const from = Math.max(0, plan.settings.from);
  const recIn = decode(plan, ['-ss', from.toFixed(3), '-i', plan.recording, '-vf', `fps=${fps.toFixed(5)},${shapeIt}`]);
  const recFrames = new Frames(recIn.child.stdout, rw * rh * 3);
  const enc = spawnCommand(plan.ffmpeg, [
    '-hide_banner', '-nostdin', '-v', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-framerate', fps.toFixed(5), '-i', '-',
    '-i', plan.plate, '-map', '0:v', '-map', '1:a?',
    // An odd width or height can't be written as the usual video: it is scaled to the nearest even size.
    ...(W % 2 || H % 2 ? ['-vf', `scale=${W + (W % 2)}:${H + (H % 2)}:flags=bicubic`] : []),
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', plan.out,
  ], { cwd: process.cwd() });
  let encErr = '';
  enc.stderr.on('data', (d: Buffer) => { encErr = (encErr + d.toString()).slice(-2000); });
  const encoded = new Promise<void>((resolve, reject) => enc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(encErr.trim().split('\n').slice(-2).join(' ') || `ffmpeg stopped (${code})`)))));
  encoded.catch(() => {});

  let mips: Picture[] | null = null;
  let recordingEnds: number | null = null;
  let scratch: PaintScratch | undefined;
  let i = 0;
  for (;; i++) {
    const frame = await bigFrames.next();
    if (!frame) break;
    const next = recordingEnds === null ? await recFrames.next() : null;
    if (next) mips = mipsOf({ data: next, w: rw, h: rh });
    else if (recordingEnds === null) recordingEnds = Math.round((i / fps) * 100) / 100;
    if (!mips) throw new Error('The screen recording has no frames from that point.');
    const at = Math.min(i, quads.length - 1);
    scratch = paint({ data: frame, w: W, h: H }, quads[at]!, mips, { settings: plan.settings, turn, lost: followed.lost[at]!, round: followed.round, seed: i + 1 }, scratch);
    await write(enc.stdin, frame);
    if (i % 5 === 0) say({ progress: 0.3 + 0.68 * Math.min(1, i / Math.max(1, looks.length)) });
  }
  enc.stdin.end();
  // The recording may run on past the clip. Its ffmpeg is then blocked writing to a pipe nobody reads, and on
  // Mac and Linux it ignores a polite stop while blocked, keeping this process alive. Close the pipe and kill it.
  recIn.child.stdout.destroy();
  recIn.child.kill('SIGKILL');
  await big.done;
  await encoded;
  const frames = i;
  const seconds = (marks: boolean[]) => stretches(marks.slice(0, frames)).map(([a, b]) => ({ from: Math.round((a / fps) * 100) / 100, to: Math.round(((b + 1) / fps) * 100) / 100 }));
  const lost = seconds(followed.lost);
  const coverage = looks.filter((l) => l.quad).map((l) => l.coverage).sort((a, b) => a - b);
  const report: ScreenReport = {
    width: W, height: H, fps: Math.round(fps * 1000) / 1000, frames, seconds: Math.round((frames / fps) * 100) / 100, turn, lost,
    mended: followed.mended.filter(Boolean).length, offEdge: followed.offEdge.filter(Boolean).length, edges: seconds(followed.offEdge),
    held: followed.held.filter(Boolean).length, guessed: seconds(followed.guessed), fit: fit.mode,
    jitter: Math.round(followed.jitter * Math.max(sx, sy) * 100) / 100,
    green: Math.round((coverage[Math.floor(coverage.length / 2)] ?? 0) * 100) / 100,
    recordingEnds: recordingEnds !== null && recordingEnds < frames / fps - 0.05 ? recordingEnds : null,
  };
  return report;
}

const isMain = Boolean(process.argv[1]) && path.resolve(fileURLToPath(import.meta.url)) === path.resolve(process.argv[1]!);
if (isMain) {
  const plan = JSON.parse(fs.readFileSync(process.argv[2]!, 'utf8')) as ScreenPlan;
  lay(plan).then((report) => {
    fs.writeFileSync(plan.report, JSON.stringify(report));
    say({ progress: 1 });
  }).catch((error: Error) => {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  });
}
