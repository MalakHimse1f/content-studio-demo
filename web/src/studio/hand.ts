// Hand-drawn connectors and the slight untidiness of a real board. Copied from the prototype.
export type Box = { x: number; y: number; w: number; h: number };

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

/** A steady small offset for a thing: the same every time it is drawn. */
export const jitter = (seed: string, by: number) => (hash(seed) - 0.5) * 2 * by;

/** Where a line from the middle of a box toward a point leaves it. */
export function edge(r: Box, tx: number, ty: number): [number, number] {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const s = Math.min(dx ? (r.w / 2 + 7) / Math.abs(dx) : 1e9, dy ? (r.h / 2 + 7) / Math.abs(dy) : 1e9);
  return [cx + dx * s, cy + dy * s];
}

/** A bowed curve with a little wobble, and a sketched arrowhead. It bows to whichever side the seed says, unless told. */
export function handPath(x1: number, y1: number, x2: number, y2: number, seed: string, side?: 1 | -1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = Math.hypot(dx, dy) || 1;
  const nx = -dy / length;
  const ny = dx / length;
  const bow = (side ?? (hash(seed) > 0.5 ? 1 : -1)) * Math.min(64, length * 0.15 + 6);
  const cx = (x1 + x2) / 2 + nx * bow;
  const cy = (y1 + y2) / 2 + ny * bow;
  const steps = Math.max(6, Math.round(length / 34));
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let x = (1 - t) * (1 - t) * x1 + 2 * (1 - t) * t * cx + t * t * x2;
    let y = (1 - t) * (1 - t) * y1 + 2 * (1 - t) * t * cy + t * t * y2;
    if (i && i < steps) {
      const wobble = (hash(`${seed}:${i}`) - 0.5) * 2.6;
      x += nx * wobble;
      y += ny * wobble;
    }
    points.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const tx = x2 - cx;
  const ty = y2 - cy;
  const reach = Math.hypot(tx, ty) || 1;
  const bx = -tx / reach;
  const by = -ty / reach;
  const barb = (angle: number, size: number) => `${(x2 + (bx * Math.cos(angle) - by * Math.sin(angle)) * size).toFixed(1)},${(y2 + (bx * Math.sin(angle) + by * Math.cos(angle)) * size).toFixed(1)}`;
  return { line: `M${points.join(' L')}`, head: `M${barb(0.47 + jitter(`${seed}a`, 0.07), 11)} L${x2.toFixed(1)},${y2.toFixed(1)} L${barb(-0.5 + jitter(`${seed}b`, 0.07), 9.5)}` };
}

/** A connector from one box to another, leaving and arriving at their edges. */
export function wireBetween(from: Box, to: Box, seed: string) {
  const [x1, y1] = edge(from, to.x + to.w / 2, to.y + to.h / 2);
  const [x2, y2] = edge(to, from.x + from.w / 2, from.y + from.h / 2);
  return handPath(x1, y1, x2, y2, seed);
}
