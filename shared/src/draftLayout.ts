// Where the parts of a draft stand in its own space on the canvas, measured from the space's top left.
// The studio places an agent's sticky by these, so it lands near the frame it is about.
import type { Data } from './domain.ts';

export const SLIDE = { w: 270, h: 338 };

export const LAYOUT = {
  video: { shotsX: 320, step: 236, shotW: 206, lineY: 430, sayY: 466, refsY: 660, below: 800, captionW: 270, sameW: 300 },
  carousel: { step: SLIDE.w + 60, frameY: 260, refsY: 632, below: 790, captionW: 270 },
  single: { frameX: 214, frameY: 20, frameW: 300, refsX: 540, below: 830 },
  written: { y: 20, longW: 460, shortW: 400 },
};

type Draft = Data<'draft'>;
type Box = { x: number; y: number; w: number; h: number };

const isSingle = (d: Draft) => !d.video && d.frames.length === 1;

/** How much room a draft takes across. */
export function draftWidth(d: Draft): number {
  if (d.video) return LAYOUT.video.shotsX + d.video.shots.length * LAYOUT.video.step + LAYOUT.video.captionW;
  if (d.frames.length > 1) return d.frames.length * LAYOUT.carousel.step + LAYOUT.carousel.captionW;
  if (isSingle(d)) return LAYOUT.single.refsX + 150;
  return d.body ? LAYOUT.written.longW : LAYOUT.written.shortW;
}

/** Where a note about a part of a draft (or the whole of it) goes: clear of the draft, under that part. */
export function noteSpot(d: Draft, target: string): { x: number; y: number; beside: boolean } {
  if (d.video) {
    const shot = d.video.shots.findIndex((s) => s.id === target);
    return { x: shot < 0 ? 0 : LAYOUT.video.shotsX + shot * LAYOUT.video.step, y: LAYOUT.video.below, beside: false };
  }
  if (d.frames.length > 1) {
    const frame = d.frames.findIndex((f) => f.id === target);
    return { x: frame < 0 ? 0 : frame * LAYOUT.carousel.step + 45, y: LAYOUT.carousel.below, beside: false };
  }
  if (isSingle(d)) return { x: LAYOUT.single.frameX + 60, y: LAYOUT.single.below, beside: false };
  // Written pieces run as long as their words, so notes go beside them.
  return { x: draftWidth(d) + 24, y: LAYOUT.written.y, beside: true };
}

/** A free spot for a note of this size about `target`, given what already stands in the draft's space. */
export function placeInDraft(d: Draft, target: string, taken: Box[], size: { w: number; h: number }): Box {
  const spot = noteSpot(d, target);
  const box = { x: spot.x, y: spot.y, ...size };
  for (let i = 0; i < 100; i++) {
    const hit = taken.find((t) => box.x < t.x + t.w + 12 && t.x < box.x + box.w + 12 && box.y < t.y + t.h + 12 && t.y < box.y + box.h + 12);
    if (!hit) break;
    box.y = hit.y + hit.h + 24;
  }
  return box;
}
