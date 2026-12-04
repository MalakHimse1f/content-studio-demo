// Laying a screen recording over the green screen of a clip: find the screen in every frame, follow it
// smoothly, and paint the recording into it so fingers stay in front and no green is left at the edges.
// Pure arithmetic on RGB frames, so it can be tested without video files.

export type Pt = { x: number; y: number };
/** The screen's corners, clockwise from its top left as the picture shows it. */
export type Quad = [Pt, Pt, Pt, Pt];
export type Picture = { data: Uint8Array; w: number; h: number };

export type ScreenSettings = {
  /** 0–1: how readily a pixel counts as green. Higher keys out darker or duller greens. */
  key: number;
  /** Pixels the screen is grown by at its edges, so no green line is left. */
  grow: number;
  /** 0–1: how much the screen takes on the light and shadow that fell on the green. */
  light: number;
  /** 0–2: softens the recording to match a soft or moving camera. */
  soft: number;
  /** 0–10: grain added to the recording to match the clip's. */
  grain: number;
  /** Quarter turns of the recording on the screen; null works it out. */
  turn: 0 | 1 | 2 | 3 | null;
  /** Seconds into the recording where the clip's first frame begins. */
  from: number;
};

export const SCREEN_DEFAULTS: ScreenSettings = { key: 0.5, grow: 1, light: 0.5, soft: 0.3, grain: 2, turn: null, from: 0 };

export const spillOf = (r: number, g: number, b: number) => g - (r > b ? r : b);

/** Where a pixel stops being green and starts being the screen, in spill (green over the larger of red and blue). */
export function keyRange(key: number) {
  const lo = 10 + (1 - Math.min(1, Math.max(0, key))) * 40;
  return { lo, hi: lo + 30, mid: lo + 15 };
}

const MIN_G = 40;

/** One side of the found screen: its line (outward normal, n·p = c), how much of it the green's rim backs up, and whether it is the picture's own edge. */
export type Side = { nx: number; ny: number; c: number; support: number; border: boolean };

export type FrameLook = {
  quad: Quad | null;
  /** Share of the screen's visible area that is green. Fingers take a little; a lost green screen takes most. */
  coverage: number;
  /** Green pixels found, all told. */
  green: number;
  /** The screen runs off the edge of the picture. */
  edge: boolean;
  /** How far in from each sharp corner the green begins, along the diagonal, in pixels. */
  corners: number[];
  /** The quad's sides, side i running from corner i to corner i + 1. */
  sides: Side[];
};

const NONE: FrameLook = { quad: null, coverage: 0, green: 0, edge: false, corners: [], sides: [] };

/** A polygon cut down to the part inside the picture. */
export function clipTo(q: Pt[], w: number, h: number): Pt[] {
  let poly = q;
  const edges: Array<[(p: Pt) => number, (a: Pt, b: Pt) => Pt]> = [
    [(p) => p.x, (a, b) => ({ x: 0, y: a.y + ((b.y - a.y) * (0 - a.x)) / (b.x - a.x) })],
    [(p) => w - p.x, (a, b) => ({ x: w, y: a.y + ((b.y - a.y) * (w - a.x)) / (b.x - a.x) })],
    [(p) => p.y, (a, b) => ({ x: a.x + ((b.x - a.x) * (0 - a.y)) / (b.y - a.y), y: 0 })],
    [(p) => h - p.y, (a, b) => ({ x: a.x + ((b.x - a.x) * (h - a.y)) / (b.y - a.y), y: h })],
  ];
  for (const [inside, cross] of edges) {
    const out: Pt[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const ia = inside(a) >= 0, ib = inside(b) >= 0;
      if (ia) out.push(a);
      if (ia !== ib) out.push(cross(a, b));
    }
    poly = out;
    if (!poly.length) break;
  }
  return poly;
}

function hull(xs: Float64Array, ys: Float64Array, n: number): Pt[] {
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => xs[a]! - xs[b]! || ys[a]! - ys[b]!);
  const cross = (o: number, a: number, b: number) => (xs[a]! - xs[o]!) * (ys[b]! - ys[o]!) - (ys[a]! - ys[o]!) * (xs[b]! - xs[o]!);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, i) <= 0) upper.pop();
    upper.push(i);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper].map((i) => ({ x: xs[i]!, y: ys[i]! }));
}

const tri = (a: Pt, b: Pt, c: Pt) => Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;

/** The hull pared down to its four strongest corners. */
function toFour(points: Pt[]): Pt[] | null {
  const p = points.slice();
  if (p.length < 4) return null;
  while (p.length > 4) {
    let least = Infinity;
    let at = 0;
    for (let i = 0; i < p.length; i++) {
      const a = tri(p[(i - 1 + p.length) % p.length]!, p[i]!, p[(i + 1) % p.length]!);
      if (a < least) { least = a; at = i; }
    }
    p.splice(at, 1);
  }
  return p;
}

/**
 * The four sides of a screen from its hull: rounded corners make many short edges, the sides make long
 * straight ones. Nearly straight runs are joined, the four longest kept, and where they meet are the
 * screen's sharp corners. Falls back to the hull's four strongest corners.
 */
function sides(points: Pt[], w: number, h: number): Pt[] | null {
  const n = points.length;
  if (n < 4) return null;
  const dir = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
  const turnOf = (a: number, b: number) => { let d = Math.abs(a - b) % (2 * Math.PI); if (d > Math.PI) d = 2 * Math.PI - d; return d; };
  // Begin where the direction breaks, so a run is never split by where the list happens to start.
  let start = 0, sharpest = -1;
  for (let k = 0; k < n; k++) {
    const t = turnOf(dir(points[(k - 1 + n) % n]!, points[k]!), dir(points[k]!, points[(k + 1) % n]!));
    if (t > sharpest) { sharpest = t; start = k; }
  }
  const runs: Array<{ a: Pt; b: Pt; length: number }> = [];
  for (let m = 0; m < n; m++) {
    const a = points[(start + m) % n]!, b = points[(start + m + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const last = runs[runs.length - 1];
    if (last && turnOf(dir(last.a, last.b), dir(a, b)) < 0.14 && turnOf(dir(last.a, b), dir(last.a, last.b)) < 0.07) { last.b = b; last.length += len; }
    else runs.push({ a, b, length: len });
  }
  if (runs.length < 4) return toFour(points);
  // A run along the picture's own edge is where the screen leaves the picture, not one of its sides:
  // it is used only when the screen shows no more than three real sides.
  const onBorder = (r: { a: Pt; b: Pt }) => (Math.abs(r.a.x - 0.5) < 1.5 && Math.abs(r.b.x - 0.5) < 1.5) || (Math.abs(r.a.x - w + 0.5) < 1.5 && Math.abs(r.b.x - w + 0.5) < 1.5)
    || (Math.abs(r.a.y - 0.5) < 1.5 && Math.abs(r.b.y - 0.5) < 1.5) || (Math.abs(r.a.y - h + 0.5) < 1.5 && Math.abs(r.b.y - h + 0.5) < 1.5);
  const ranked = runs.map((r, i) => ({ ...r, i, border: onBorder(r) })).sort((x, y) => y.length - x.length);
  const top = ranked.slice(0, 4);
  const rest = ranked.slice(4).filter((r) => !r.border);
  for (let k = 0; k < 4 && rest.length; k++) {
    const at = top.findIndex((r) => r.border);
    if (at < 0) break;
    const real = top.filter((r) => !r.border).map((r) => r.length).sort((a, b) => a - b);
    if (!real.length || rest[0]!.length < real[0]! * 0.35) break;
    top[at] = rest.shift()!;
  }
  const keep = top.sort((x, y) => x.i - y.i);
  const lineOf = (r: { a: Pt; b: Pt }): Line => { const nx = -(r.b.y - r.a.y), ny = r.b.x - r.a.x; const l = Math.hypot(nx, ny) || 1; return { nx: nx / l, ny: ny / l, c: (nx * r.a.x + ny * r.a.y) / l }; };
  const corners: Pt[] = [];
  for (let k = 0; k < 4; k++) {
    const p = meet(lineOf(keep[(k + 3) % 4]!), lineOf(keep[k]!));
    if (!p) return toFour(points);
    corners.push(p);
  }
  return convex(corners) ? corners : toFour(points);
}

export const area = (q: Pt[]) => {
  let s = 0;
  for (let i = 0; i < q.length; i++) { const a = q[i]!; const b = q[(i + 1) % q.length]!; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
};

const centre = (q: Pt[]) => ({ x: q.reduce((s, p) => s + p.x, 0) / q.length, y: q.reduce((s, p) => s + p.y, 0) / q.length });

/** Clockwise as the picture shows it (y runs down), starting at the top left. */
export function orient(q: Pt[]): Quad {
  const c = centre(q);
  const sorted = q.slice().sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  let start = 0;
  for (let i = 1; i < 4; i++) if (sorted[i]!.x + sorted[i]!.y < sorted[start]!.x + sorted[start]!.y) start = i;
  return [0, 1, 2, 3].map((i) => sorted[(i + start) % 4]!) as Quad;
}

/** The same corners named as close as possible to the frame before, so they don't swap places. */
export function align(prev: Quad, q: Quad): Quad {
  const best = alignShift(prev, q);
  return [0, 1, 2, 3].map((i) => q[(i + best) % 4]!) as Quad;
}

/** How many places round the quad's corners move to line up with the frame before. */
function alignShift(prev: Quad, q: Quad): number {
  let best = 0;
  let least = Infinity;
  for (let k = 0; k < 4; k++) {
    let d = 0;
    for (let i = 0; i < 4; i++) { const a = q[(i + k) % 4]!; const b = prev[i]!; d += (a.x - b.x) ** 2 + (a.y - b.y) ** 2; }
    if (d < least) { least = d; best = k; }
  }
  return best;
}

type Line = { nx: number; ny: number; c: number };
/** A line as an outward normal and offset: n·p = c on the line, positive outside. */
function fitLine(xs: number[], ys: number[], outward: Pt): Line | null {
  const n = xs.length;
  if (n < 6) return null;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]!; my += ys[i]!; }
  mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i]! - mx; const dy = ys[i]! - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  // The normal is the direction of least spread.
  const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let nx = -Math.sin(theta);
  let ny = Math.cos(theta);
  if (nx * outward.x + ny * outward.y < 0) { nx = -nx; ny = -ny; }
  return { nx, ny, c: nx * mx + ny * my };
}

const meet = (a: Line, b: Line): Pt | null => {
  const det = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(det) < 1e-9) return null;
  return { x: (a.c * b.ny - a.ny * b.c) / det, y: (a.nx * b.c - a.c * b.nx) / det };
};

const convex = (q: Pt[]) => {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!, b = q[(i + 1) % 4]!, c = q[(i + 2) % 4]!;
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-6) return false;
    if (!sign) sign = Math.sign(z);
    else if (Math.sign(z) !== sign) return false;
  }
  return true;
};

/**
 * Finds the green screen in one frame. The screen is the largest green area (and any pieces a finger cut
 * off it); its edges are fitted to the outer rim of the green, so fingers that cross an edge don't pull it in.
 */
export function look(frame: Picture, key: number): FrameLook {
  const { data, w, h } = frame;
  const { mid } = keyRange(key);
  const n = w * h;
  const green = new Uint8Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 3) {
    const r = data[p]!, g = data[p + 1]!, b = data[p + 2]!;
    if (g >= MIN_G && spillOf(r, g, b) > mid) green[i] = 1;
  }
  // Join touching green pixels into areas.
  const label = new Int32Array(n);
  const queue = new Int32Array(n);
  const comps: Array<{ area: number; x0: number; x1: number; y0: number; y1: number; sx: number; sy: number }> = [];
  for (let i = 0; i < n; i++) {
    if (!green[i] || label[i]) continue;
    const id = comps.length + 1;
    const c = { area: 0, x0: w, x1: 0, y0: h, y1: 0, sx: 0, sy: 0 };
    let head = 0, tail = 0;
    queue[tail++] = i;
    label[i] = id;
    while (head < tail) {
      const j = queue[head++]!;
      const x = j % w, y = (j - x) / w;
      c.area++; c.sx += x; c.sy += y;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (x > 0 && green[j - 1] && !label[j - 1]) { label[j - 1] = id; queue[tail++] = j - 1; }
      if (x < w - 1 && green[j + 1] && !label[j + 1]) { label[j + 1] = id; queue[tail++] = j + 1; }
      if (y > 0 && green[j - w] && !label[j - w]) { label[j - w] = id; queue[tail++] = j - w; }
      if (y < h - 1 && green[j + w] && !label[j + w]) { label[j + w] = id; queue[tail++] = j + w; }
    }
    comps.push(c);
  }
  if (!comps.length) return NONE;
  let main = 0;
  for (let i = 1; i < comps.length; i++) if (comps[i]!.area > comps[main]!.area) main = i;
  const big = comps[main]!;
  if (big.area < n * 0.002) return { ...NONE, green: big.area };
  const padX = (big.x1 - big.x0) * 0.15, padY = (big.y1 - big.y0) * 0.15;
  const keep = new Uint8Array(comps.length + 1);
  let total = 0;
  for (let i = 0; i < comps.length; i++) {
    const c = comps[i]!;
    const cx = c.sx / c.area, cy = c.sy / c.area;
    if (i === main || (c.area >= Math.max(20, big.area * 0.03) && cx >= big.x0 - padX && cx <= big.x1 + padX && cy >= big.y0 - padY && cy <= big.y1 + padY)) {
      keep[i + 1] = 1;
      total += c.area;
    }
  }
  const inside = (j: number) => keep[label[j]!] === 1;
  // The rim: kept pixels with a neighbour that isn't, at their outer edge.
  const bx: number[] = [], by: number[] = [];
  let edge = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const j = y * w + x;
      if (!label[j] || !inside(j)) continue;
      const atBorder = x === 0 || y === 0 || x === w - 1 || y === h - 1;
      if (atBorder) edge = true;
      if (atBorder || !inside(j - 1) || !inside(j + 1) || !inside(j - w) || !inside(j + w)) { bx.push(x + 0.5); by.push(y + 0.5); }
    }
  }
  const hx = Float64Array.from(bx), hy = Float64Array.from(by);
  const rough = sides(hull(hx, hy, hx.length), w, h);
  if (!rough) return { ...NONE, green: total };
  const roughQ = orient(rough);
  const c = centre(roughQ);
  // Each side refitted to the rim points near it, away from the (often rounded) corners.
  const lines: Line[] = [];
  const support: number[] = [];
  for (let s = 0; s < 4; s++) {
    const a = roughQ[s]!, b = roughQ[(s + 1) % 4]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 4) return { ...NONE, green: total };
    const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len;
    let nx = -dy, ny = dx;
    if (nx * ((a.x + b.x) / 2 - c.x) + ny * ((a.y + b.y) / 2 - c.y) < 0) { nx = -nx; ny = -ny; }
    const near = Math.max(3, len * 0.06);
    let xs: number[] = [], ys: number[] = [];
    for (let i = 0; i < bx.length; i++) {
      const px = bx[i]! - a.x, py = by[i]! - a.y;
      const t = (px * dx + py * dy) / len;
      const d = px * nx + py * ny;
      if (t > 0.12 && t < 0.88 && Math.abs(d) < near) { xs.push(bx[i]!); ys.push(by[i]!); }
    }
    let line = fitLine(xs, ys, { x: nx, y: ny });
    // Points pulled in by a finger sit inside the true edge; drop them and fit again.
    for (let round = 0; line && round < 4; round++) {
      const kx: number[] = [], ky: number[] = [];
      for (let i = 0; i < xs.length; i++) {
        const d = line.nx * xs[i]! + line.ny * ys[i]! - line.c;
        if (d > -1.2 && d < 3) { kx.push(xs[i]!); ky.push(ys[i]!); }
      }
      if (kx.length === xs.length || kx.length < 6) break;
      xs = kx; ys = ky;
      line = fitLine(xs, ys, { x: nx, y: ny }) ?? line;
    }
    // Rim pixels sit half a pixel inside the green's edge.
    lines.push(line ? { ...line, c: line.c + 0.5 } : { nx, ny, c: nx * a.x + ny * a.y + 0.5 });
    // How much of the side the clean rim backs up: a hand over the edge leaves a gap in it.
    const kept = line ? xs.length : 0;
    support.push(Math.min(1, kept / Math.max(1, 0.76 * len * (Math.abs(dx) + Math.abs(dy)))));
  }
  const corners: Pt[] = [];
  for (let s = 0; s < 4; s++) {
    const p = meet(lines[(s + 3) % 4]!, lines[s]!);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return { ...NONE, green: total };
    corners.push(p);
  }
  if (!convex(corners)) return { ...NONE, green: total };
  const quad = orient(corners);
  const a = area(quad);
  if (a < 16 || quad.some((p) => p.x < -w || p.x > 2 * w || p.y < -h || p.y > 2 * h)) return { ...NONE, green: total };
  // The sides in the quad's order. A side lying along the picture's edge is where the screen leaves it.
  const shift = corners.indexOf(quad[0]);
  const along = (p: Pt, q: Pt) => (Math.abs(p.x) < 1.5 && Math.abs(q.x) < 1.5) || (Math.abs(p.x - w) < 1.5 && Math.abs(q.x - w) < 1.5) || (Math.abs(p.y) < 1.5 && Math.abs(q.y) < 1.5) || (Math.abs(p.y - h) < 1.5 && Math.abs(q.y - h) < 1.5);
  const sideList: Side[] = [0, 1, 2, 3].map((i) => {
    const k = (i + Math.max(0, shift)) % 4;
    return { ...lines[k]!, support: support[k]!, border: along(quad[i]!, quad[(i + 1) % 4]!) };
  });
  const seen = area(clipTo(quad, w, h));
  // How round the corners are: the walk in from each sharp corner to the first green.
  const cc = centre(quad);
  const ins = quad.map((p) => {
    const L = Math.hypot(cc.x - p.x, cc.y - p.y);
    for (let t = 0; t < L * 0.5; t += 0.5) {
      const x = Math.floor(p.x + ((cc.x - p.x) * t) / L), y = Math.floor(p.y + ((cc.y - p.y) * t) / L);
      if (x >= 0 && y >= 0 && x < w && y < h && green[y * w + x] && inside(y * w + x)) return t;
    }
    return L * 0.5;
  });
  return { quad, coverage: Math.min(1, total / Math.max(16, seen)), green: total, edge, corners: ins, sides: sideList };
}

export type Track = {
  /** One quad per frame, smoothed, with lost frames filled in from the good ones around them. */
  quads: Quad[];
  /** Frames where the clip didn't keep the screen green. */
  lost: boolean[];
  /** Frames found but out of line with their neighbours, and filled in instead. */
  mended: boolean[];
  /** Frames where a side was covered (a hand over the edge) and kept where the track said it was. */
  held: boolean[];
  /** Frames where the screen runs off the picture: its shape is kept and the picture cuts it off. */
  offEdge: boolean[];
  /** Lost frames before the first or after the last good one, carried on from how the screen was moving. */
  guessed: boolean[];
  /** How much the found corners wobbled around the smoothed path, in pixels. */
  jitter: number;
  /** Corner rounding as a share of the screen's shorter side. */
  round: number;
};

const LOST_BELOW = 0.5;

const median = (v: number[]) => { const s = v.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)]! : 0; };

/** The four sides of a quad as lines with outward normals, side i running from corner i to corner i + 1. */
function linesOf(q: Quad): Line[] {
  const c = centre(q);
  return [0, 1, 2, 3].map((s) => {
    const a = q[s]!, b = q[(s + 1) % 4]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    if (nx * ((a.x + b.x) / 2 - c.x) + ny * ((a.y + b.y) / 2 - c.y) < 0) { nx = -nx; ny = -ny; }
    return { nx, ny, c: nx * a.x + ny * a.y };
  });
}

function quadOf(lines: Line[]): Quad | null {
  const out: Pt[] = [];
  for (let s = 0; s < 4; s++) {
    const p = meet(lines[(s + 3) % 4]!, lines[s]!);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    out.push(p);
  }
  return convex(out) ? (out as Quad) : null;
}

const sideLength = (q: Quad, s: number) => Math.hypot(q[(s + 1) % 4]!.x - q[s]!.x, q[(s + 1) % 4]!.y - q[s]!.y);

/**
 * Where a side is not to be believed this frame, it stays where the track says it is: a side along the
 * picture's edge (the screen goes on past it), or one that moved inward with little clean rim behind it
 * (a hand over the edge). The screen never shrinks faster than it plausibly can, unless every side
 * agrees it did (the device moving away).
 */
export function holdSides(pred: Quad, found: Quad, sides: Side[]): { quad: Quad; held: boolean; border: boolean } {
  if (sides.length !== 4) return { quad: found, held: false, border: false };
  const predicted = linesOf(pred);
  const short = Math.min(sideLength(pred, 0), sideLength(pred, 1), sideLength(pred, 2), sideLength(pred, 3));
  const tol = Math.max(1.5, short * 0.015);
  const inward = sides.map((s, i) => Math.max(s.nx * pred[i]!.x + s.ny * pred[i]!.y - s.c, s.nx * pred[(i + 1) % 4]!.x + s.ny * pred[(i + 1) % 4]!.y - s.c));
  const together = sides.every((s, i) => !s.border && inward[i]! > tol && s.support > 0.6);
  const blocked = sides.map((s, i) => s.border || (!together && inward[i]! > tol && s.support < 0.85));
  // A held side moves with the sides still seen: the shift that best explains them, applied to it.
  const build = () => {
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0, seen = 0;
    for (let i = 0; i < 4; i++) {
      if (blocked[i]) continue;
      const s = sides[i]!, mx = (pred[i]!.x + pred[(i + 1) % 4]!.x) / 2, my = (pred[i]!.y + pred[(i + 1) % 4]!.y) / 2;
      const out = s.c - (s.nx * mx + s.ny * my);
      a11 += s.nx * s.nx; a12 += s.nx * s.ny; a22 += s.ny * s.ny; b1 += s.nx * out; b2 += s.ny * out; seen++;
    }
    let tx = 0, ty = 0;
    const det = a11 * a22 - a12 * a12;
    if (seen && det > 0.2) { tx = (a22 * b1 - a12 * b2) / det; ty = (a11 * b2 - a12 * b1) / det; }
    // Only parallel sides seen: the shift across them.
    else if (seen) { tx = b1 / (a11 + a22); ty = b2 / (a11 + a22); }
    return quadOf(sides.map((s, i) => (blocked[i] ? { ...predicted[i]!, c: predicted[i]!.c + predicted[i]!.nx * tx + predicted[i]!.ny * ty } : s)));
  };
  let quad = blocked.some(Boolean) ? build() : found;
  if (quad && !together && area(quad) < area(pred) * 0.94) {
    let more = false;
    for (let i = 0; i < 4; i++) if (!blocked[i] && inward[i]! > tol * 0.5 && sides[i]!.support < 0.97) { blocked[i] = true; more = true; }
    if (more) quad = build() ?? quad;
  }
  if (!quad) return { quad: found, held: false, border: sides.some((s) => s.border) };
  return { quad, held: blocked.some(Boolean), border: sides.some((s) => s.border) };
}

/** Moves a quad on in time by `steps` frames at `velocity` per frame, slowing by `damp` each frame. */
function carry(q: Quad, velocity: Pt[], steps: number, damp = 0.95): Quad {
  const k = damp === 1 ? steps : (damp * (1 - damp ** steps)) / (1 - damp);
  return q.map((p, c) => ({ x: p.x + velocity[c]!.x * k, y: p.y + velocity[c]!.y * k })) as Quad;
}

/** Each corner's movement per frame, fitted over the given frames. */
function velocityOf(frames: Array<[number, Quad]>): Pt[] {
  if (frames.length < 2) return [0, 1, 2, 3].map(() => ({ x: 0, y: 0 }));
  const mt = frames.reduce((s, [t]) => s + t, 0) / frames.length;
  const den = frames.reduce((s, [t]) => s + (t - mt) ** 2, 0) || 1;
  return [0, 1, 2, 3].map((c) => {
    const mx = frames.reduce((s, [, q]) => s + q[c]!.x, 0) / frames.length, my = frames.reduce((s, [, q]) => s + q[c]!.y, 0) / frames.length;
    return {
      x: frames.reduce((s, [t, q]) => s + (t - mt) * (q[c]!.x - mx), 0) / den,
      y: frames.reduce((s, [t, q]) => s + (t - mt) * (q[c]!.y - my), 0) / den,
    };
  });
}

/** Follows the screen across every frame, smoothing out jitter without lagging behind real movement. */
export function track(looks: FrameLook[], smooth = 0.7): Track {
  const n = looks.length;
  const lost = looks.map((l) => !l.quad || l.coverage < LOST_BELOW);
  const raw: Array<Quad | null> = [];
  const sidesAt: Side[][] = [];
  let prev: Quad | null = null;
  for (let i = 0; i < n; i++) {
    const q = lost[i] ? null : looks[i]!.quad;
    if (!q) { raw.push(null); sidesAt.push([]); continue; }
    const k = prev ? alignShift(prev, q) : 0;
    const named = [0, 1, 2, 3].map((c) => q[(c + k) % 4]!) as Quad;
    const s = looks[i]!.sides;
    sidesAt.push(s.length === 4 ? [0, 1, 2, 3].map((c) => s[(c + k) % 4]!) : []);
    raw.push(named);
    prev = named;
  }
  if (!raw.some(Boolean)) throw new Error('No green screen could be found in the clip.');
  // Covered sides and sides off the picture keep the track's shape: forward from the clearest frame, then back.
  const held = new Array<boolean>(n).fill(false);
  const offEdge = looks.map((l, i) => !lost[i] && (l.edge || l.sides.some((s) => s.border)));
  const clearness = (i: number) => (raw[i] && sidesAt[i]!.length === 4 && !offEdge[i] ? Math.min(...sidesAt[i]!.map((s) => s.support)) : -1);
  let anchor = -1;
  for (let i = 0; i < n; i++) if (raw[i] && (anchor < 0 || clearness(i) > clearness(anchor) + 0.02)) anchor = i;
  const pass = (step: 1 | -1) => {
    let last: Quad | null = raw[anchor]!, before: Quad | null = null, gap = 0;
    for (let i = anchor + step; i >= 0 && i < n; i += step) {
      const q = raw[i];
      if (!q) { gap++; if (gap > 3) { last = null; before = null; } continue; }
      if (last && sidesAt[i]!.length === 4) {
        const pred = before && gap === 0 ? carry(last, last.map((p, c) => ({ x: (p.x - before![c]!.x) * 0.5, y: (p.y - before![c]!.y) * 0.5 })), 1, 1) : last;
        const kept = holdSides(pred, q, sidesAt[i]!);
        raw[i] = kept.quad;
        if (kept.held) held[i] = true;
      }
      before = gap === 0 ? last : null;
      last = raw[i]!;
      gap = 0;
    }
  };
  pass(1);
  pass(-1);
  const mended = new Array<boolean>(n).fill(false);
  const areas = raw.map((q) => (q ? area(q) : 0));
  const good = raw.map((q, i) => i).filter((i) => raw[i]);
  for (const [k, i] of good.entries()) {
    const around = good.slice(Math.max(0, k - 6), k + 7).filter((j) => j !== i).map((j) => areas[j]!);
    const m = median(around);
    if (around.length >= 3 && (areas[i]! / m < 0.6 || areas[i]! / m > 1.6)) mended[i] = true;
  }
  for (let i = 1; i < n - 1; i++) {
    const a = raw[i - 1], q = raw[i], b = raw[i + 1];
    if (!a || !q || !b || mended[i - 1] || mended[i + 1]) continue;
    const diag = Math.hypot(q[2].x - q[0].x, q[2].y - q[0].y);
    let off = 0, apart = 0;
    for (let c = 0; c < 4; c++) {
      off = Math.max(off, Math.hypot(q[c]!.x - (a[c]!.x + b[c]!.x) / 2, q[c]!.y - (a[c]!.y + b[c]!.y) / 2));
      apart = Math.max(apart, Math.hypot(a[c]!.x - b[c]!.x, a[c]!.y - b[c]!.y));
    }
    if (off > diag * 0.08 && apart < diag * 0.05) mended[i] = true;
  }
  const usable = raw.map((q, i) => (q && !mended[i] ? q : null));
  if (!usable.some(Boolean)) throw new Error('No steady green screen could be found in the clip.');
  // Fill the gaps in a straight line between the good frames either side. Before the first good frame
  // and after the last, carry the screen on the way it was moving, slowing, rather than pinning it.
  const firstGood = usable.findIndex(Boolean);
  let lastGood = n - 1;
  while (!usable[lastGood]) lastGood--;
  const near = (from: number, step: 1 | -1) => {
    const out: Array<[number, Quad]> = [];
    for (let j = from; j >= 0 && j < n && out.length < 6; j += step) if (usable[j]) out.push([j, usable[j]!]);
    return out;
  };
  const vStart = velocityOf(near(firstGood, 1));
  const vEnd = velocityOf(near(lastGood, -1));
  const guessed = new Array<boolean>(n).fill(false);
  const filled: Quad[] = [];
  for (let i = 0; i < n; i++) {
    if (usable[i]) { filled.push(usable[i]!); continue; }
    if (i < firstGood) { filled.push(carry(usable[firstGood]!, vStart.map((v) => ({ x: -v.x, y: -v.y })), firstGood - i)); guessed[i] = lost[i]!; continue; }
    if (i > lastGood) { filled.push(carry(usable[lastGood]!, vEnd, i - lastGood)); guessed[i] = lost[i]!; continue; }
    let a = i - 1; while (a >= 0 && !usable[a]) a--;
    let b = i + 1; while (b < n && !usable[b]) b++;
    const qa = usable[a]!, qb = usable[b]!;
    const t = (i - a) / (b - a);
    filled.push(qa.map((p, c) => ({ x: p.x + (qb[c]!.x - p.x) * t, y: p.y + (qb[c]!.y - p.y) * t })) as Quad);
  }
  // Smoothed both ways at once, so it neither lags nor leads.
  const sigma = Math.max(0, smooth);
  const reach = Math.ceil(sigma * 3);
  const weights = Array.from({ length: 2 * reach + 1 }, (_, k) => (sigma ? Math.exp(-((k - reach) ** 2) / (2 * sigma * sigma)) : k === reach ? 1 : 0));
  const quads: Quad[] = [];
  for (let i = 0; i < n; i++) {
    const q = [0, 1, 2, 3].map((c) => {
      let x = 0, y = 0, wsum = 0;
      for (let k = -reach; k <= reach; k++) {
        const j = i + k;
        const wgt = weights[k + reach]!;
        // Past either end, carry the movement on in a straight line rather than folding it back.
        let px: number, py: number;
        if (j < 0) { const m = Math.min(n - 1, -j); px = 2 * filled[0]![c]!.x - filled[m]![c]!.x; py = 2 * filled[0]![c]!.y - filled[m]![c]!.y; }
        else if (j >= n) { const m = Math.max(0, 2 * (n - 1) - j); px = 2 * filled[n - 1]![c]!.x - filled[m]![c]!.x; py = 2 * filled[n - 1]![c]!.y - filled[m]![c]!.y; }
        else { px = filled[j]![c]!.x; py = filled[j]![c]!.y; }
        x += px * wgt; y += py * wgt; wsum += wgt;
      }
      return { x: x / wsum, y: y / wsum };
    }) as Quad;
    quads.push(q);
  }
  let sq = 0, cnt = 0;
  for (let i = 0; i < n; i++) {
    if (!usable[i]) continue;
    for (let c = 0; c < 4; c++) { sq += (usable[i]![c]!.x - quads[i]![c]!.x) ** 2 + (usable[i]![c]!.y - quads[i]![c]!.y) ** 2; cnt++; }
  }
  const rounds: number[] = [];
  for (let i = 0; i < n; i++) {
    const l = looks[i]!;
    if (!usable[i] || offEdge[i] || l.corners.length !== 4) continue;
    const q = usable[i]!;
    const short = Math.min(Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y), Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y));
    // Along the diagonal, a corner of radius r starts r(√2 − 1) in.
    rounds.push(median(l.corners) / (Math.SQRT2 - 1) / Math.max(1, short));
  }
  return { quads, lost, mended, held, offEdge, guessed, jitter: cnt ? Math.sqrt(sq / cnt) : 0, round: Math.min(0.25, median(rounds)) };
}

/** Stretches of frames, as [first, last] pairs, where `marks` is true, joined across gaps of up to `bridge`. */
export function stretches(marks: boolean[], bridge = 2): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < marks.length; i++) {
    if (!marks[i]) continue;
    const last = out[out.length - 1];
    if (last && i - last[1] - 1 <= bridge) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}

/**
 * Which way the recording sits on the screen. Only a phone is turned by itself: held sideways, its screen
 * is wider than tall while the recording is tall (or the reverse). The phone's top is then on the side its
 * long edge rises towards; held level, the usual counter-clockwise turn is assumed (its top on the left).
 * A laptop or desktop never turns; a recording of another shape fits inside it instead.
 */
export function autoTurn(q: Quad, recW: number, recH: number, device: 'phone' | 'laptop' | 'desktop' = 'phone'): 0 | 1 | 3 {
  if (device !== 'phone') return 0;
  const across = (Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y) + Math.hypot(q[2].x - q[3].x, q[2].y - q[3].y)) / 2;
  const down = (Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y) + Math.hypot(q[2].x - q[1].x, q[2].y - q[1].y)) / 2;
  if ((recH > recW) === (down > across)) return 0;
  // The screen's long edges, as the picture shows them, and which way they rise.
  const long = across > down ? [[q[0], q[1]], [q[3], q[2]]] : [[q[0], q[3]], [q[1], q[2]]];
  let rise = 0;
  for (const [a, b] of long) { const left = a!.x <= b!.x ? a! : b!, right = a!.x <= b!.x ? b! : a!; rise += (left.y - right.y) / Math.max(1, Math.hypot(right.x - left.x, right.y - left.y)); }
  if (across > down) return rise > 0.05 ? 1 : 3;
  // A tall screen with a wide recording: the recording's top goes where the phone's top is, the higher end.
  return rise > 0.05 ? 3 : 1;
}

export type Fit = { mode: 'stretch' | 'bars'; w: number; h: number; inner: { w: number; h: number } };

/**
 * How the recording fills a screen of another shape. A small difference is stretched over (the screen's
 * measured shape is only as good as its perspective); a large one is fitted inside with dark bars,
 * never stretched. `aspect` is the screen's width over height, after any turn of the recording.
 */
export function fitRecording(recW: number, recH: number, aspect: number, maxW: number, maxH: number): Fit {
  const rec = recW / recH;
  const off = Math.max(rec / aspect, aspect / rec);
  const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
  if (off <= 1.25) { const w = even(maxW), h = even(maxH); return { mode: 'stretch', w, h, inner: { w, h } }; }
  // The frame takes the screen's shape; the recording sits in the middle of it at its own shape.
  const k = Math.min(maxW / recW, maxH / recH, 1) || 1;
  const innerW = even(recW * k), innerH = even(recH * k);
  return aspect > rec
    ? { mode: 'bars', w: even(innerH * aspect), h: innerH, inner: { w: innerW, h: innerH } }
    : { mode: 'bars', w: innerW, h: even(innerW / aspect), inner: { w: innerW, h: innerH } };
}

/** Moves every edge of the quad outward by `by` pixels. */
export function grow(q: Quad, by: number): Quad {
  if (!by) return q;
  const c = centre(q);
  const lines: Line[] = [];
  for (let s = 0; s < 4; s++) {
    const a = q[s]!, b = q[(s + 1) % 4]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    if (nx * ((a.x + b.x) / 2 - c.x) + ny * ((a.y + b.y) / 2 - c.y) < 0) { nx = -nx; ny = -ny; }
    lines.push({ nx, ny, c: nx * a.x + ny * a.y + by });
  }
  return [0, 1, 2, 3].map((s) => meet(lines[(s + 3) % 4]!, lines[s]!) ?? q[s]!) as Quad;
}

/** A 3×3 projective map from the unit square to the quad (corners in order: (0,0) (1,0) (1,1) (0,1)). */
export function squareToQuad(q: Quad): number[] {
  const [p0, p1, p2, p3] = q;
  const sx = p0.x - p1.x + p2.x - p3.x, sy = p0.y - p1.y + p2.y - p3.y;
  if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) return [p1.x - p0.x, p2.x - p1.x, p0.x, p1.y - p0.y, p2.y - p1.y, p0.y, 0, 0, 1];
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dy1 = p1.y - p2.y, dy2 = p3.y - p2.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den, h = (dx1 * sy - sx * dy1) / den;
  return [p1.x - p0.x + g * p1.x, p3.x - p0.x + h * p3.x, p0.x, p1.y - p0.y + g * p1.y, p3.y - p0.y + h * p3.y, p0.y, g, h, 1];
}

export function invert3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/** Halves a picture in each direction, averaging, for sampling it smaller without shimmer. */
export function half(p: Picture): Picture {
  const w = Math.max(1, p.w >> 1), h = Math.max(1, p.h >> 1);
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    const y0 = Math.min(p.h - 1, y * 2), y1 = Math.min(p.h - 1, y * 2 + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(p.w - 1, x * 2), x1 = Math.min(p.w - 1, x * 2 + 1);
      for (let k = 0; k < 3; k++) {
        out[(y * w + x) * 3 + k] = (p.data[(y0 * p.w + x0) * 3 + k]! + p.data[(y0 * p.w + x1) * 3 + k]! + p.data[(y1 * p.w + x0) * 3 + k]! + p.data[(y1 * p.w + x1) * 3 + k]! + 2) >> 2;
      }
    }
  }
  return { data: out, w, h };
}

export const mipsOf = (p: Picture, levels = 4): Picture[] => {
  const out = [p];
  while (out.length < levels && out[out.length - 1]!.w > 8 && out[out.length - 1]!.h > 8) out.push(half(out[out.length - 1]!));
  return out;
};

function bilinear(p: Picture, x: number, y: number, out: Float32Array) {
  const fx = Math.min(p.w - 1.001, Math.max(0, x - 0.5)), fy = Math.min(p.h - 1.001, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy);
  const tx = fx - x0, ty = fy - y0;
  const i00 = (y0 * p.w + x0) * 3, i10 = i00 + 3, i01 = i00 + p.w * 3, i11 = i01 + 3;
  const d = p.data;
  for (let k = 0; k < 3; k++) {
    const top = d[i00 + k]! + (d[i10 + k]! - d[i00 + k]!) * tx;
    const bot = d[i01 + k]! + (d[i11 + k]! - d[i01 + k]!) * tx;
    out[k] = top + (bot - top) * ty;
  }
}

const GRID = 12;

export type PaintScratch = { cap: number; ga: Float32Array; qa: Float32Array; u: Float32Array; v: Float32Array; edge: Float32Array; mark: Uint8Array; queue: Int32Array; mix: Float32Array; soft: Float32Array };
export const scratchFor = (pixels: number): PaintScratch => ({
  cap: pixels, ga: new Float32Array(pixels), qa: new Float32Array(pixels), u: new Float32Array(pixels), v: new Float32Array(pixels), edge: new Float32Array(pixels), mark: new Uint8Array(pixels), queue: new Int32Array(pixels),
  mix: new Float32Array(pixels), soft: new Float32Array(pixels),
});

export type PaintOptions = { settings: ScreenSettings; turn: 0 | 1 | 2 | 3; lost: boolean; round: number; seed: number };

/** A coarse grid of averages with its empty cells (NaN) filled from their neighbours, then softened. */
function fillGrid(raw: Float32Array): Float32Array | null {
  if (raw.every((x) => Number.isNaN(x))) return null;
  for (let pass = 0; pass < GRID && raw.some((x) => Number.isNaN(x)); pass++) {
    const prevRaw = raw.slice();
    for (let k = 0; k < GRID * GRID; k++) {
      if (!Number.isNaN(prevRaw[k]!)) continue;
      const gx = k % GRID, gy = (k - gx) / GRID;
      let sum = 0, num = 0;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = gx + ox, ny = gy + oy;
        if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
        const val = prevRaw[ny * GRID + nx]!;
        if (!Number.isNaN(val)) { sum += val; num++; }
      }
      if (num) raw[k] = sum / num;
    }
  }
  const out = new Float32Array(GRID * GRID);
  for (let k = 0; k < GRID * GRID; k++) {
    const gx = k % GRID, gy = (k - gx) / GRID;
    let sum = 0, num = 0;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = gx + ox, ny = gy + oy;
      if (nx < 0 || ny < 0 || nx >= GRID || ny >= GRID) continue;
      const val = raw[ny * GRID + nx]!;
      if (!Number.isNaN(val)) { sum += val; num++; }
    }
    out[k] = num ? sum / num : 0;
  }
  return out;
}

/** A grid value at (u, v) in the screen, bilinear between cell centres. */
function atGrid(g: Float32Array, uu: number, vv: number): number {
  const gx = Math.min(GRID - 1.001, Math.max(0, uu * GRID - 0.5)), gy = Math.min(GRID - 1.001, Math.max(0, vv * GRID - 0.5));
  const ix = Math.floor(gx), iy = Math.floor(gy), tx = gx - ix, ty = gy - iy;
  const g00 = g[iy * GRID + ix]!, g10 = g[iy * GRID + Math.min(GRID - 1, ix + 1)]!;
  const g01 = g[Math.min(GRID - 1, iy + 1) * GRID + ix]!, g11 = g[Math.min(GRID - 1, iy + 1) * GRID + Math.min(GRID - 1, ix + 1)]!;
  const top = g00 + (g10 - g00) * tx;
  return top + (g01 + (g11 - g01) * tx - top) * ty;
}

/** Marks: in front and reaching in from the edge; the same, within two pixels of the green; the green within two pixels of them. */
const FRONT = 1, FRONT_EDGE = 4, FRONT_EDGE2 = 5, RING = 2, RING2 = 3;
/** Pixels outside the screen whose green spill is taken out: only the few next to its edge. */
const SPILL_REACH = 4;
/** How deep into a finger the green it reflects is still taken out, fading with depth. */
const RIM = 6;

/**
 * Paints one frame of the recording into the screen of one frame of the clip, in place.
 * Inside the screen, anything that isn't green and reaches in from its edge (a finger, a thumb, a rounded
 * corner of the bezel) stays in front; specks of glare inside are covered. At a finger's edge the green
 * mixed into each pixel is taken out against the green next to it and the recording put in its place, so
 * no dark or green fringe is left, and the edge is softened by a pixel. Where the clip lost its green,
 * the recording is laid over the whole screen, rounded like the screen's corners.
 */
export function paint(bg: Picture, quad: Quad, rec: Picture[], opts: PaintOptions, scratch?: PaintScratch): PaintScratch {
  const { settings: s, turn, lost } = opts;
  const { w: W, h: H, data } = bg;
  const { lo, hi } = keyRange(s.key);
  const q = grow(quad, s.grow);
  const c = centre(q);
  const lines: Line[] = [];
  for (let k = 0; k < 4; k++) {
    const a = q[k]!, b = q[(k + 1) % 4]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
    // Inward normals: distance is positive inside.
    if (nx * (c.x - a.x) + ny * (c.y - a.y) < 0) { nx = -nx; ny = -ny; }
    lines.push({ nx, ny, c: nx * a.x + ny * a.y });
  }
  const x0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.x)) - SPILL_REACH)), x1 = Math.min(W - 1, Math.ceil(Math.max(...q.map((p) => p.x)) + SPILL_REACH));
  const y0 = Math.max(0, Math.floor(Math.min(...q.map((p) => p.y)) - SPILL_REACH)), y1 = Math.min(H - 1, Math.ceil(Math.max(...q.map((p) => p.y)) + SPILL_REACH));
  if (x1 < x0 || y1 < y0) return scratch ?? scratchFor(1);
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, count = bw * bh;
  const sc = scratch && scratch.cap >= count ? scratch : scratchFor(count);
  const { ga, qa, u, v, edge, mark, queue, mix, soft } = sc;
  // The recording's top left goes to the quad corner `turn` places round.
  const r: Quad = [0, 1, 2, 3].map((k) => q[(k + turn) % 4]!) as Quad;
  const inv = invert3(squareToQuad(r));
  const top = rec[0]!;
  const scale = Math.sqrt((top.w * top.h) / Math.max(1, area(q)));
  const lod = Math.min(rec.length - 1, Math.max(0, Math.log2(Math.max(1e-6, scale)) + s.soft));
  const cells = [new Float64Array(GRID * GRID), new Float64Array(GRID * GRID), new Float64Array(GRID * GRID)], counts = new Float64Array(GRID * GRID);

  for (let y = y0, i = 0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++, i++) {
      const px = x + 0.5, py = y + 0.5;
      let d = Infinity;
      for (const l of lines) { const dd = l.nx * px + l.ny * py - l.c; if (dd < d) d = dd; }
      edge[i] = d;
      const cover = d + 0.5;
      qa[i] = cover <= 0 ? 0 : cover >= 1 ? 1 : cover;
      const p = (y * W + x) * 3;
      const sp = spillOf(data[p]!, data[p + 1]!, data[p + 2]!);
      const gk = data[p + 1]! < MIN_G ? 0 : sp <= lo ? 0 : sp >= hi ? 1 : (sp - lo) / (hi - lo);
      ga[i] = gk;
      mark[i] = 0;
      if (qa[i]! > 0 || d > -SPILL_REACH) {
        const den = inv[6]! * px + inv[7]! * py + inv[8]!;
        const uu = (inv[0]! * px + inv[1]! * py + inv[2]!) / den, vv = (inv[3]! * px + inv[4]! * py + inv[5]!) / den;
        u[i] = uu; v[i] = vv;
        if (gk > 0.85 && qa[i] === 1) {
          const cx = Math.min(GRID - 1, Math.max(0, Math.floor(uu * GRID))), cy = Math.min(GRID - 1, Math.max(0, Math.floor(vv * GRID)));
          const k = cy * GRID + cx;
          cells[0]![k] += data[p]!; cells[1]![k] += data[p + 1]!; cells[2]![k] += data[p + 2]!;
          counts[k]!++;
        }
      }
    }
  }

  // The green itself, cell by cell: its colour (to take out of a finger's edge) and its light (as a gain over the screen).
  let key: Float32Array[] | null = null;
  const gain = new Float32Array(GRID * GRID).fill(1);
  if (!lost) {
    const means = [0, 1, 2].map((ch) => Float32Array.from({ length: GRID * GRID }, (_, k) => (counts[k]! >= 6 ? cells[ch]![k]! / counts[k]! : NaN)));
    const filled = means.map((m) => fillGrid(m));
    if (filled.every(Boolean)) key = filled as Float32Array[];
    if (s.light > 0) {
      const greens: number[] = [];
      for (let k = 0; k < GRID * GRID; k++) if (counts[k]! >= 6) greens.push(cells[1]![k]! / counts[k]!);
      const m = median(greens);
      if (m > 0 && greens.length >= 4) {
        const raw = Float32Array.from({ length: GRID * GRID }, (_, k) => (counts[k]! >= 6 ? Math.min(1.3, Math.max(0.55, cells[1]![k]! / counts[k]! / m)) : NaN));
        const g = fillGrid(raw);
        if (g) for (let k = 0; k < GRID * GRID; k++) gain[k] = 1 + s.light * (g[k]! - 1);
      }
    }
  }

  // Whatever isn't green and reaches in from the screen's edge stays in front of it.
  if (!lost) {
    let head = 0, tail = 0;
    for (let i = 0; i < count; i++) {
      if (qa[i]! > 0 && ga[i]! < 0.5 && edge[i]! < 2.5) { mark[i] = FRONT; queue[tail++] = i; }
    }
    while (head < tail) {
      const j = queue[head++]!;
      const x = j % bw;
      const next = [x > 0 ? j - 1 : -1, x < bw - 1 ? j + 1 : -1, j - bw, j + bw];
      for (const k of next) {
        if (k < 0 || k >= count || mark[k] || qa[k]! <= 0 || ga[k]! >= 0.5) continue;
        mark[k] = FRONT;
        queue[tail++] = k;
      }
    }
    // Two pixels either side of where they meet the green.
    const spread = (from: (m: number) => boolean, toFront: number, toGreen: number) => {
      for (let i = 0; i < count; i++) {
        if (!from(mark[i]!)) continue;
        const x = i % bw;
        for (const k of [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, i - bw, i + bw]) {
          if (k < 0 || k >= count || qa[k]! <= 0) continue;
          if (mark[k] === 0) mark[k] = toGreen;
          else if (mark[k] === FRONT && toFront) mark[k] = toFront;
        }
      }
    };
    // Front pixels touching unmarked green become edge pixels, and that green becomes the ring.
    for (let i = 0; i < count; i++) {
      if (mark[i] !== FRONT) continue;
      const x = i % bw;
      for (const k of [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, i - bw, i + bw]) {
        if (k < 0 || k >= count || qa[k]! <= 0 || mark[k] === FRONT || mark[k] === FRONT_EDGE) continue;
        mark[i] = FRONT_EDGE;
        if (mark[k] === 0) mark[k] = RING;
      }
    }
    spread((m) => m === FRONT_EDGE, FRONT_EDGE2, 0);
    spread((m) => m === RING, 0, RING2);
    // How much of each pixel near the edge is the green, against the green beside it.
    for (let i = 0; i < count; i++) {
      const m = mark[i]!;
      if (m === 0 || m === FRONT) { mix[i] = m === FRONT ? 0 : qa[i]!; continue; }
      const x = x0 + (i % bw), y = y0 + Math.floor(i / bw);
      const p = (y * W + x) * 3;
      if (!key || data[p + 1]! < MIN_G) { mix[i] = m === RING || m === RING2 ? ga[i]! : 0; continue; }
      const kr = atGrid(key[0]!, u[i]!, v[i]!), kg = atGrid(key[1]!, u[i]!, v[i]!), kb = atGrid(key[2]!, u[i]!, v[i]!);
      const t = spillOf(data[p]!, data[p + 1]!, data[p + 2]!) / Math.max(12, spillOf(kr, kg, kb));
      mix[i] = t <= 0 ? 0 : t >= 1 ? 1 : t;
    }
    // Softened by a pixel, which also chokes the edge in by about half of one.
    for (let i = 0; i < count; i++) {
      const m = mark[i]!;
      if (m === 0 || m === FRONT) { soft[i] = mix[i]!; continue; }
      const x = i % bw;
      let sum = mix[i]! * 4, wsum = 4;
      for (const k of [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, i - bw, i + bw]) {
        if (k < 0 || k >= count) continue;
        sum += (mark[k] === 0 ? qa[k]! : mix[k]!) * 2; wsum += 2;
      }
      for (const k of [x > 0 ? i - bw - 1 : -1, x < bw - 1 ? i - bw + 1 : -1, x > 0 ? i + bw - 1 : -1, x < bw - 1 ? i + bw + 1 : -1]) {
        if (k < 0 || k >= count) continue;
        sum += mark[k] === 0 ? qa[k]! : mix[k]!; wsum += 1;
      }
      soft[i] = sum / wsum;
    }
    // A finger lit by the screen keeps an olive rim deeper than the mix: how much to take out there.
    let at = 0, end = 0;
    const around = (i: number) => { const x = i % bw; return [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, i - bw, i + bw]; };
    const reach = (k: number, w: number) => { if (k >= 0 && k < count && mark[k] === FRONT && soft[k] === 0 && w > 0.01) { soft[k] = w; queue[end++] = k; } };
    for (let i = 0; i < count; i++) if (mark[i] === FRONT_EDGE || mark[i] === FRONT_EDGE2) for (const k of around(i)) reach(k, 1);
    while (at < end) { const j = queue[at++]!; for (const k of around(j)) reach(k, soft[j]! - 1 / RIM); }
  }

  const level = Math.floor(lod), blend = lod - level;
  const fine = rec[level]!, coarse = rec[Math.min(rec.length - 1, level + 1)]!;
  const A = new Float32Array(3), B = new Float32Array(3);
  let seed = (opts.seed * 2654435761) >>> 0 || 1;
  const radius = opts.round * Math.min(top.w, top.h);
  for (let y = y0, i = 0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++, i++) {
      const p = (y * W + x) * 3;
      const R0 = data[p]!, G0 = data[p + 1]!, B0 = data[p + 2]!;
      const most = R0 > B0 ? R0 : B0;
      const bgG = G0 > most ? most : G0;
      const m = mark[i]!;
      // Outside the screen, only the few pixels next to its edge are touched: green spill taken off,
      // and green the edge didn't quite reach taken out and filled from the recording's edge.
      const outside = qa[i] === 0;
      // Only a pixel green enough to count as the screen is filled; anything else just loses its spill.
      if (outside && (edge[i]! <= -SPILL_REACH || lost || !key || ga[i] === 0)) { if (edge[i]! > -SPILL_REACH) data[p + 1] = bgG; continue; }
      if (m === FRONT) {
        const over = lost || soft[i] === 0 ? 0 : (G0 - (R0 + B0) / 2) * soft[i]!;
        // Green above what red and blue carry goes, with a little of its light kept. Skin is untouched.
        if (over > 0) { data[p] = Math.min(255, Math.round(R0 + over * 0.2)); data[p + 1] = Math.round(G0 - over); data[p + 2] = Math.min(255, Math.round(B0 + over * 0.2)); }
        continue;
      }
      const uu = u[i]!, vv = v[i]!;
      const rx = uu * top.w, ry = vv * top.h;
      let a = qa[i]!;
      // Right at the screen's edge, the green's own share decides, so the clip's soft edge carries over.
      const band = !lost && key !== null && m === 0 && edge[i]! < 1.5;
      const unmix = !lost && key !== null && (m !== 0 || band);
      if (band) {
        const t = spillOf(R0, G0, B0) / Math.max(12, spillOf(atGrid(key![0]!, uu, vv), atGrid(key![1]!, uu, vv), atGrid(key![2]!, uu, vv)));
        a = t <= 0 ? 0 : t >= 1 ? 1 : t;
      } else if (lost) {
        if (radius > 0) {
          const cx = Math.min(Math.max(rx, radius), top.w - radius), cy = Math.min(Math.max(ry, radius), top.h - radius);
          const dist = Math.hypot(rx - cx, ry - cy);
          const over = (dist - radius) / Math.max(1, scale);
          a *= over <= -0.5 ? 1 : over >= 0.5 ? 0 : 0.5 - over;
        }
      } else if (m) {
        a = key ? soft[i]! : a * ga[i]!;
      }
      // What is in front, with the green that was mixed into it taken out.
      let fr = R0, fg = bgG, fb = B0;
      if (unmix) {
        fr = R0 - a * atGrid(key![0]!, uu, vv); fg = G0 - a * atGrid(key![1]!, uu, vv); fb = B0 - a * atGrid(key![2]!, uu, vv);
        fr = fr < 0 ? 0 : fr; fg = fg < 0 ? 0 : fg; fb = fb < 0 ? 0 : fb;
        // Right against the green, a little more: the edge's own colour, never a green one.
        const cap = m === FRONT_EDGE || m === FRONT_EDGE2 || m === RING ? Math.max((fr + fb) / 2, Math.min(fr, fb)) : Math.max(fr, fb);
        if (fg > cap) fg = cap;
      }
      if (a <= 0) { data[p] = Math.round(fr); data[p + 1] = Math.round(unmix ? fg : bgG); data[p + 2] = Math.round(fb); continue; }
      bilinear(fine, rx / (top.w / fine.w), ry / (top.h / fine.h), A);
      if (blend > 0.15 && coarse !== fine) {
        bilinear(coarse, rx / (top.w / coarse.w), ry / (top.h / coarse.h), B);
        for (let k = 0; k < 3; k++) A[k] = A[k]! + (B[k]! - A[k]!) * blend;
      }
      const k = atGrid(gain, uu, vv);
      let noise = 0;
      if (s.grain > 0) {
        seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
        noise = ((seed & 0xffff) / 0xffff - 0.5) * 2 * s.grain;
      }
      const front = [fr, fg, fb];
      for (let ch = 0; ch < 3; ch++) {
        const rc = A[ch]! * k + noise;
        const out = unmix ? front[ch]! + rc * a : front[ch]! * (1 - a) + rc * a;
        data[p + ch] = out < 0 ? 0 : out > 255 ? 255 : Math.round(out);
      }
    }
  }
  return sc;
}
