// Makes stand-in green-screen clips, the kind a video model returns when asked to turn a screen green,
// to prove the overlay on without paying for a generation. Nothing here is used by the app.
//
//   node tools/screen-plates.ts phone <out.mp4> [backdrop.jpg]
//   node tools/screen-plates.ts photo <out.mp4> <photo.jpg> <x0,y0,x1,y1,x2,y2,x3,y3>
//   node tools/screen-plates.ts recording <out.mp4> <w> <h> <seconds> [picture.png]
//
// "phone": a phone in a moving, handheld camera with a finger crossing its screen, 1080×1920, 4 s, with the
// green lost from 2.0 s to 2.5 s. "photo": a real photo whose screen (four corners, clockwise from top
// left, in the photo's pixels) is painted green where it is dark, then filmed with a slow handheld push-in,
// 1440×1080, 4 s, green lost from 2.6 s to 3.0 s. "recording": a scrolling screen recording, from a tall
// picture when given one.
import { execFileSync, spawn } from 'node:child_process';

import { plateFrame, recordingFrame } from '../server/test/plate.ts';

const [kind, out, ...rest] = process.argv.slice(2);
const FPS = 30;

function readPicture(file: string, w: number, h: number, fit: 'cover' | 'width' = 'cover'): Uint8Array {
  const vf = fit === 'cover' ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}` : `scale=${w}:${h}`;
  return new Uint8Array(execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', vf, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28, windowsHide: true }));
}

function encoder(w: number, h: number, crf = 21) {
  const child = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p', out!], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
  const done = new Promise<void>((resolve, reject) => child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${code}`)))));
  return {
    async put(frame: Uint8Array) { if (!child.stdin.write(frame)) await new Promise((r) => child.stdin.once('drain', r)); },
    async end() { child.stdin.end(); await done; },
  };
}

type M = number[];
function solve(src: number[][], dst: number[][]): M {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]!, [u, v] = dst[i]!;
    A.push([x!, y!, 1, 0, 0, 0, -u! * x!, -u! * y!]); b.push(u!);
    A.push([0, 0, 0, x!, y!, 1, -v! * x!, -v! * y!]); b.push(v!);
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    [A[c], A[p]] = [A[p]!, A[c]!]; [b[c], b[p]] = [b[p]!, b[c]!];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r]![c]! / A[c]![c]!;
      for (let k = c; k < 8; k++) A[r]![k]! -= f * A[c]![k]!;
      b[r]! -= f * b[c]!;
    }
  }
  return [...Array.from({ length: 8 }, (_, i) => b[i]! / A[i]![i]!), 1];
}

async function phone() {
  const [backdrop] = rest;
  const w = 1080, h = 1920, frames = 4 * FPS;
  const back = backdrop ? readPicture(backdrop, w, h) : null;
  const enc = encoder(w, h);
  for (let i = 0; i < frames; i++) {
    await enc.put(plateFrame(i, { w, h, frames, lost: [60, 74], backdrop: back, samples: 2 }).picture.data);
    if (i % 10 === 0) process.stdout.write(`${i} `);
  }
  await enc.end();
}

async function photo() {
  const [file, cornersText] = rest;
  const SW = 1920, SH = 1280;
  const src = readPicture(file!, SW, SH, 'width');
  const c = cornersText!.split(',').map(Number);
  const quad = [[c[0]!, c[1]!], [c[2]!, c[3]!], [c[4]!, c[5]!], [c[6]!, c[7]!]];
  // The screen, as the model would hand it back: green where the photo's screen is dark, its own light kept.
  const toScreen = solve(quad, [[0, 0], [1, 0], [1, 1], [0, 1]]);
  const green = new Uint8Array(src);
  const lost = new Uint8Array(src);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
    const d = toScreen[6]! * x + toScreen[7]! * y + 1;
    const u = (toScreen[0]! * x + toScreen[1]! * y + toScreen[2]!) / d, v = (toScreen[3]! * x + toScreen[4]! * y + toScreen[5]!) / d;
    if (u < -0.02 || u > 1.02 || v < -0.02 || v > 1.02) continue;
    const k = (y * SW + x) * 3;
    const lum = 0.3 * src[k]! + 0.59 * src[k + 1]! + 0.11 * src[k + 2]!;
    const a = Math.min(1, Math.max(0, (70 - lum) / 35));
    if (a <= 0) continue;
    const shade = 0.8 + 0.22 * (1 - v) + 0.06 * u + (lum / 255) * 0.5;
    const g = [40 * shade, 190 * shade, 72 * shade];
    const row = Math.floor(v * 9);
    const ui = row % 2 ? [232, 230, 236] : [205, 203, 212];
    for (let ch = 0; ch < 3; ch++) {
      green[k + ch] = Math.round(src[k + ch]! * (1 - a) + g[ch]! * a);
      lost[k + ch] = Math.round(src[k + ch]! * (1 - a) + ui[ch]! * a);
    }
  }
  const w = 1440, h = 1080, frames = 4 * FPS;
  const enc = encoder(w, h);
  const out = new Uint8Array(w * h * 3);
  for (let i = 0; i < frames; i++) {
    const t = i / FPS;
    // A handheld push-in: the crop shrinks, drifts and sways, with a little keystone as the phone tilts.
    const s = 1 - 0.12 * Math.min(1, t / 4);
    const cw = 1240 * s, ch = 930 * s;
    const cx = 640 + 40 * Math.sin(t * 0.7) + 4 * Math.sin(t * 9.3), cy = 560 + 25 * Math.sin(t * 0.5 + 1) + 3 * Math.sin(t * 11.1);
    const rot = 0.03 * Math.sin(t * 0.8), key = 0.03 * Math.sin(t * 0.6);
    const corner = (dx: number, dy: number) => {
      const kx = dx * (1 + key * dy), ky = dy;
      return [cx + (kx * Math.cos(rot) - ky * Math.sin(rot)) * cw / 2, cy + (kx * Math.sin(rot) + ky * Math.cos(rot)) * ch / 2];
    };
    const m = solve([[0, 0], [w, 0], [w, h], [0, h]], [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)]);
    const from = i >= 78 && i < 90 ? lost : green;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const d = m[6]! * (x + 0.5) + m[7]! * (y + 0.5) + 1;
      const sx = (m[0]! * (x + 0.5) + m[1]! * (y + 0.5) + m[2]!) / d - 0.5, sy = (m[3]! * (x + 0.5) + m[4]! * (y + 0.5) + m[5]!) / d - 0.5;
      const x0 = Math.max(0, Math.min(SW - 2, Math.floor(sx))), y0 = Math.max(0, Math.min(SH - 2, Math.floor(sy)));
      const tx = Math.min(1, Math.max(0, sx - x0)), ty = Math.min(1, Math.max(0, sy - y0));
      const k = (y * w + x) * 3, a = (y0 * SW + x0) * 3, b = a + 3, cc = a + SW * 3, dd = cc + 3;
      for (let q = 0; q < 3; q++) {
        const top = from[a + q]! + (from[b + q]! - from[a + q]!) * tx, bot = from[cc + q]! + (from[dd + q]! - from[cc + q]!) * tx;
        out[k + q] = top + (bot - top) * ty;
      }
    }
    await enc.put(out);
    if (i % 10 === 0) process.stdout.write(`${i} `);
  }
  await enc.end();
}

async function recording() {
  const [ws, hs, secs, picture] = rest;
  const w = Number(ws), h = Number(hs), frames = Math.round(Number(secs) * FPS);
  const enc = encoder(w, h, 16);
  if (!picture) {
    for (let i = 0; i < frames; i++) await enc.put(recordingFrame(i, w, h).data);
  } else {
    // A tall picture of the app, scrolled through as if recorded: a pause, a scroll, a pause.
    const tall = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', picture], { windowsHide: true }).toString().trim().split(',').map(Number);
    const th = Math.round((tall[1]! * w) / tall[0]!);
    const src = readPicture(picture, w, th, 'width');
    for (let i = 0; i < frames; i++) {
      const p = Math.min(1, Math.max(0, (i / frames - 0.25) / 0.5));
      const top = Math.round((th - h) * Math.max(0, Math.min(1, p * p * (3 - 2 * p))) * 0.6);
      await enc.put(src.subarray(top * w * 3, (top + h) * w * 3));
    }
  }
  await enc.end();
}

await ({ phone, photo, recording } as Record<string, () => Promise<void>>)[kind!]!();
process.stdout.write('\ndone\n');
