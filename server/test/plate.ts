// A stand-in for what a video model hands back when asked to turn a screen green: a phone or laptop seen
// through a moving, handheld camera, in perspective, with rounded corners, a finger that crosses the
// screen, and a stretch where the green is lost. The true screen corners are known, so following the
// screen can be measured, not just looked at.
import type { Picture, Quad } from '../src/media/screen.ts';

export type PlateOptions = {
  w: number;
  h: number;
  frames: number;
  device?: 'phone' | 'laptop';
  /** Frames [first, last] where the screen stops being green. */
  lost?: [number, number] | null;
  finger?: boolean;
  /** A photo the size of the frame to put behind the device. */
  backdrop?: Uint8Array | null;
  samples?: number;
  /** Moves the camera's aim by this many pixels at frame i, for example to slide the screen off the picture. */
  shift?: (i: number) => { x: number; y: number };
  /** How far (0–1) a hand from below covers the screen at frame i: its bottom edge and lower right corner. */
  cover?: (i: number) => number;
  /** Colour behind the device instead of the warm room. */
  room?: [number, number, number];
};

type M = number[];
function solve(src: Array<[number, number]>, dst: Array<[number, number]>): M {
  // Direct linear solve of the 8 unknowns of a plane-to-plane map.
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i]!, [u, v] = dst[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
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

const apply = (m: M, x: number, y: number): [number, number] => {
  const d = m[6]! * x + m[7]! * y + m[8]!;
  return [(m[0]! * x + m[1]! * y + m[2]!) / d, (m[3]! * x + m[4]! * y + m[5]!) / d];
};

const inv = (m: M): M => {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
};

/** Signed distance to a rounded rectangle centred on 0, negative inside. */
const box = (x: number, y: number, hw: number, hh: number, r: number) => {
  const qx = Math.abs(x) - hw + r, qy = Math.abs(y) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};

const hash = (x: number, y: number, t: number) => {
  let n = (x * 374761393 + y * 668265263 + t * 2147483647) >>> 0;
  n = ((n ^ (n >>> 13)) * 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) & 0xffff) / 0xffff;
};

export function plateFrame(i: number, o: PlateOptions): { picture: Picture; quad: Quad } {
  const { w, h } = o;
  const phone = (o.device ?? 'phone') === 'phone';
  const t = i / 30;
  // The device in its own plane, in units, centred.
  const bodyW = phone ? 1 : 1.6, bodyH = phone ? 2.05 : 1.05;
  const bezel = phone ? 0.05 : 0.04;
  const bodyR = phone ? 0.16 : 0.03, screenR = phone ? 0.12 : 0.012;
  const sw = bodyW / 2 - bezel, sh = bodyH / 2 - (phone ? bezel : bezel * 1.4);
  // A handheld camera: slow tilt and drift, a little shake, pushing in.
  const tiltX = (phone ? 0.28 : 0.12) + 0.1 * Math.sin(t * 0.8);
  const tiltY = -0.22 + 0.16 * Math.sin(t * 0.55 + 0.4);
  const roll = 0.07 * Math.sin(t * 0.9) + 0.006 * Math.sin(t * 13.1) + 0.004 * Math.sin(t * 21.7);
  const dist = 3.1 - 0.35 * Math.min(1, t / 3);
  const f = (phone ? 1.05 : 0.95) * h;
  const moved = o.shift?.(i) ?? { x: 0, y: 0 };
  const cx = w * (0.5 + 0.04 * Math.sin(t * 0.6)) + 3 * Math.sin(t * 17.3) * (w / 1080) + moved.x;
  const cy = h * (0.5 + 0.03 * Math.sin(t * 0.45)) + 3 * Math.sin(t * 14.9 + 1) * (w / 1080) + moved.y;
  const project = (X: number, Y: number): [number, number] => {
    // Rotate about x, then y, then z.
    let y1 = Y * Math.cos(tiltX), z1 = Y * Math.sin(tiltX);
    let x2 = X * Math.cos(tiltY) + z1 * Math.sin(tiltY), z2 = -X * Math.sin(tiltY) + z1 * Math.cos(tiltY);
    const x3 = x2 * Math.cos(roll) - y1 * Math.sin(roll), y3 = x2 * Math.sin(roll) + y1 * Math.cos(roll);
    x2 = x3; y1 = y3;
    return [cx + (f * x2) / (z2 + dist), cy + (f * y1) / (z2 + dist)];
  };
  const plane: Array<[number, number]> = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const toImage = solve(plane, plane.map(([x, y]) => project(x, y)));
  const toPlane = inv(toImage);
  const quad = ([[-sw, -sh], [sw, -sh], [sw, sh], [-sw, sh]] as Array<[number, number]>).map(([x, y]) => { const [u, v] = apply(toImage, x, y); return { x: u, y: v }; }) as Quad;
  const lost = o.lost ? i >= o.lost[0] && i <= o.lost[1] : false;
  // The finger comes in from the right, crosses the screen's right edge and taps near the middle.
  const reach = Math.min(1, Math.max(0, Math.sin(Math.PI * Math.min(1, i / Math.max(1, o.frames - 1)))));
  const tip = apply(toImage, sw * (1.6 - 1.75 * reach), sh * 0.15);
  const base = [w * 1.15, h * 0.85];
  const fr = 0.038 * h;
  const covered = Math.min(1, Math.max(0, o.cover?.(i) ?? 0));
  const n = o.samples ?? 2;
  const data = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let R = 0, G = 0, B = 0;
      for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
        const px = x + (sx + 0.5) / n, py = y + (sy + 0.5) / n;
        const [X, Y] = apply(toPlane, px, py);
        let r: number, g: number, b: number;
        if (o.backdrop) {
          const k = (y * w + x) * 3;
          r = o.backdrop[k]!; g = o.backdrop[k + 1]!; b = o.backdrop[k + 2]!;
        } else if (o.room) {
          [r, g, b] = o.room;
        } else {
          const v = 0.5 + 0.5 * Math.sin(px / w * 3 + py / h * 2);
          r = 150 + 60 * v; g = 120 + 40 * v; b = 100 + 30 * v;
        }
        const body = box(X, Y, bodyW / 2, bodyH / 2, bodyR);
        if (body < 0) {
          const screen = box(X, Y, sw, sh, screenR);
          if (screen < 0) {
            if (lost) {
              // The model drew an app of its own instead of keeping the green.
              const row = Math.floor((Y + sh) / (sh * 0.16));
              const stripe = row % 2 ? 236 : 210;
              r = stripe; g = stripe - 4; b = stripe + 6;
              if (Math.abs(X) < sw * 0.7 && row % 3 === 1) { r = 70; g = 90; b = 160; }
            } else {
              const shade = 0.78 + 0.25 * ((X / sw) * 0.4 + 0.5) - 0.1 * (Y / sh);
              r = 38 * shade; g = 196 * shade; b = 72 * shade;
            }
          } else {
            r = 26; g = 26; b = 30;
          }
        }
        // A hand from below, over the bottom edge and the lower right corner, in the device's own plane.
        if (covered > 0 && box(X - sw * 0.55, Y - (sh * 1.25 + 0.05), sw * 0.85, sh * 0.25 + covered * sh * 0.55, 0.2) < 0) { r = 205; g = 150; b = 122; }
        if (o.finger !== false && reach > 0.02) {
          // A soft shadow first, then the finger over it.
          const seg = (ox: number, oy: number) => {
            const ax = base[0]! + ox, ay = base[1]! + oy, bx = tip[0] + ox, by = tip[1] + oy;
            const vx = bx - ax, vy = by - ay;
            const tt = Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)));
            return Math.hypot(px - (ax + vx * tt), py - (ay + vy * tt));
          };
          const shadow = seg(-fr * 0.5, fr * 0.6);
          if (shadow < fr * 1.3) { const k = 0.75 + 0.25 * Math.min(1, Math.max(0, (shadow - fr * 0.6) / (fr * 0.7))); r *= k; g *= k; b *= k; }
          const d = seg(0, 0);
          if (d < fr) { const k = 0.85 + 0.15 * (1 - d / fr); r = 214 * k; g = 160 * k; b = 132 * k; }
        }
        R += r; G += g; B += b;
      }
      const s = n * n;
      const grain = (hash(x, y, i) - 0.5) * 6;
      const k = (y * w + x) * 3;
      data[k] = Math.max(0, Math.min(255, R / s + grain));
      data[k + 1] = Math.max(0, Math.min(255, G / s + grain));
      data[k + 2] = Math.max(0, Math.min(255, B / s + grain));
    }
  }
  return { picture: { data, w, h }, quad };
}

/** A pretend screen recording: a scrolling list with clear lettering-like bars and a coloured header. */
export function recordingFrame(i: number, w: number, h: number): Picture {
  const data = new Uint8Array(w * h * 3);
  const scroll = i * 3;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 3;
      let r = 250, g = 250, b = 252;
      if (y < h * 0.12) { r = 230; g = 60; b = 60; }
      else {
        const yy = y + scroll;
        const row = Math.floor(yy / (h * 0.08));
        const inRow = yy % Math.floor(h * 0.08);
        if (inRow > h * 0.02 && inRow < h * 0.035 && x > w * 0.08 && x < w * (0.5 + 0.3 * ((row * 37) % 10) / 10)) { r = 20; g = 20; b = 24; }
        if (inRow > h * 0.045 && inRow < h * 0.055 && x > w * 0.08 && x < w * 0.6) { r = 140; g = 140; b = 150; }
      }
      data[k] = r; data[k + 1] = g; data[k + 2] = b;
    }
  }
  return { data, w, h };
}
