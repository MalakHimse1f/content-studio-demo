// Laying a screen recording over a green screen: following the screen, keeping fingers in front, leaving
// no green, and saying where the green was lost. Pure arithmetic, measured against known corners.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { look, mipsOf, paint, spillOf, stretches, track, SCREEN_DEFAULTS, type Quad } from '../src/media/screen.ts';
import { plateFrame, recordingFrame } from './plate.ts';

const W = 270, H = 480, N = 24;
const LOST: [number, number] = [14, 17];

const worst = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i]!.x, p.y - b[i]!.y)));

test('follows a moving phone screen in perspective to within a pixel and a half, and says where the green was lost', () => {
  const frames = Array.from({ length: N }, (_, i) => plateFrame(i, { w: W, h: H, frames: N, lost: LOST }));
  const looks = frames.map((f) => look(f.picture, SCREEN_DEFAULTS.key));
  const followed = track(looks);
  for (let i = 0; i < N; i++) {
    if (i >= LOST[0] && i <= LOST[1]) continue;
    assert.ok(worst(followed.quads[i]!, frames[i]!.quad) < 1.5, `frame ${i} is off by ${worst(followed.quads[i]!, frames[i]!.quad).toFixed(2)}px`);
  }
  assert.deepEqual(stretches(followed.lost), [LOST]);
  // Filled in across the lost stretch from the frames either side: still close.
  for (let i = LOST[0]; i <= LOST[1]; i++) assert.ok(worst(followed.quads[i]!, frames[i]!.quad) < 6, `lost frame ${i} drifts ${worst(followed.quads[i]!, frames[i]!.quad).toFixed(1)}px`);
  assert.ok(followed.round > 0.05 && followed.round < 0.2, `corner rounding ${followed.round}`);
});

test('follows a laptop screen too', () => {
  const frames = Array.from({ length: 12 }, (_, i) => plateFrame(i * 2, { w: 480, h: 300, frames: 24, device: 'laptop', finger: false }));
  const followed = track(frames.map((f) => look(f.picture, 0.5)));
  for (let i = 0; i < frames.length; i++) assert.ok(worst(followed.quads[i]!, frames[i]!.quad) < 1.5, `frame ${i}`);
  assert.equal(followed.lost.filter(Boolean).length, 0);
});

test('paints the recording inside the screen with the finger in front and no green left', () => {
  const i = 12;
  const { picture, quad } = plateFrame(i, { w: W, h: H, frames: N });
  const followed = track([look(picture, 0.5)], 0);
  const rec = recordingFrame(0, 180, 390);
  const before = new Uint8Array(picture.data);
  paint(picture, followed.quads[0]!, mipsOf(rec), { settings: { ...SCREEN_DEFAULTS, grain: 0, light: 0 }, turn: 0, lost: false, round: followed.round, seed: 1 });
  let green = 0;
  for (let p = 0; p < picture.data.length; p += 3) if (spillOf(picture.data[p]!, picture.data[p + 1]!, picture.data[p + 2]!) > 25) green++;
  assert.ok(green < 4, `${green} green pixels are left`);
  // The red header of the recording sits along the top of the screen.
  const at = (u: number, v: number) => {
    const x = Math.round(quad[0].x + (quad[1].x - quad[0].x) * u + (quad[3].x - quad[0].x) * v);
    const y = Math.round(quad[0].y + (quad[1].y - quad[0].y) * u + (quad[3].y - quad[0].y) * v);
    const k = (y * W + x) * 3;
    return { r: picture.data[k]!, g: picture.data[k + 1]!, b: picture.data[k + 2]!, was: { r: before[k]!, g: before[k + 1]!, b: before[k + 2]! } };
  };
  const header = at(0.3, 0.05);
  assert.ok(header.r > 180 && header.g < 110, `header reads ${JSON.stringify(header)}`);
  const body = at(0.04, 0.6);
  assert.ok(body.r > 200 && body.g > 200 && body.b > 200, `screen body reads ${JSON.stringify(body)}`);
  // Where the finger was over the screen, it still is.
  let skin = 0, kept = 0;
  for (let p = 0; p < picture.data.length; p += 3) {
    const r = before[p]!, g = before[p + 1]!, b = before[p + 2]!;
    if (r > 175 && g > 125 && g < 175 && b > 100 && b < 150 && r - b > 50) { skin++; if (Math.abs(picture.data[p]! - r) < 12 && Math.abs(picture.data[p + 2]! - b) < 12) kept++; }
  }
  assert.ok(skin > 200 && kept / skin > 0.97, `finger kept ${kept} of ${skin}`);
});

test('where the green was lost, the recording is laid over the whole screen, rounded', () => {
  const { picture, quad } = plateFrame(15, { w: W, h: H, frames: N, lost: LOST, finger: false });
  const rec = recordingFrame(0, 180, 390);
  paint(picture, quad, mipsOf(rec), { settings: { ...SCREEN_DEFAULTS, grain: 0 }, turn: 0, lost: true, round: 0.12, seed: 1 });
  const k = (Math.round((quad[0].y + quad[2].y) / 2) * W + Math.round((quad[0].x + quad[2].x) / 2)) * 3;
  const headerY = quad[0].y + (quad[3].y - quad[0].y) * 0.05, headerX = quad[0].x + (quad[1].x - quad[0].x) * 0.5 + (quad[3].x - quad[0].x) * 0.05;
  const h = (Math.round(headerY) * W + Math.round(headerX)) * 3;
  assert.ok(picture.data[h]! > 180 && picture.data[h + 1]! < 120, 'the header shows');
  assert.ok(picture.data[k]! > 200, 'the middle shows the recording');
  // The sharp corner itself stays the bezel's.
  const c = (Math.round(quad[0].y + 1) * W + Math.round(quad[0].x + 1)) * 3;
  assert.ok(picture.data[c]! < 90, 'the rounded corner is left alone');
});

test('stretches join short gaps', () => {
  assert.deepEqual(stretches([false, true, true, false, true, false, false, false, true]), [[1, 4], [8, 8]]);
});
