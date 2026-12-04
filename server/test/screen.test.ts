// Laying a screen recording over a green screen: following the screen, keeping fingers in front, leaving
// no green, and saying where the green was lost. Pure arithmetic, measured against known corners.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { area, autoTurn, fitRecording, grow, look, mipsOf, paint, spillOf, stretches, track, SCREEN_DEFAULTS, type Quad } from '../src/media/screen.ts';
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

const greenLeft = (data: Uint8Array) => { let n = 0; for (let p = 0; p < data.length; p += 3) if (spillOf(data[p]!, data[p + 1]!, data[p + 2]!) > 25) n++; return n; };

test('a screen sliding off the picture keeps its shape, the picture cuts it off, and the frames are reported', () => {
  const frames = Array.from({ length: N }, (_, i) => plateFrame(i, { w: W, h: H, frames: N, finger: false, shift: (k) => ({ x: k * 6, y: 0 }) }));
  const followed = track(frames.map((f) => look(f.picture, 0.5)));
  const off = frames.map((f) => f.quad.some((p) => p.x > W));
  assert.ok(off.filter(Boolean).length >= 10, 'the plate does run off the picture');
  for (let i = 0; i < N; i++) {
    assert.ok(worst(followed.quads[i]!, frames[i]!.quad) < 10, `frame ${i} is off by ${worst(followed.quads[i]!, frames[i]!.quad).toFixed(1)}px`);
    assert.ok(Math.abs(area(followed.quads[i]!) / area(frames[i]!.quad) - 1) < 0.04, `frame ${i} keeps its size`);
  }
  // Squashed into the visible strip, the last frame would be ~100px off; it is reported instead.
  assert.ok(followed.offEdge.filter(Boolean).length >= off.filter(Boolean).length - 2, `${followed.offEdge.filter(Boolean).length} frames reported off the picture`);
  assert.equal(followed.lost.filter(Boolean).length, 0, 'running off the picture is not losing the green');
  // Painting a screen that runs past the picture fills what shows and leaves no green.
  const last = frames[N - 1]!;
  paint(last.picture, followed.quads[N - 1]!, mipsOf(recordingFrame(0, 180, 390)), { settings: { ...SCREEN_DEFAULTS, grain: 0 }, turn: 0, lost: false, round: followed.round, seed: 1 });
  assert.ok(greenLeft(last.picture.data) < 6, `${greenLeft(last.picture.data)} green pixels left`);
});

test('a hand slowly covering an edge does not shrink the screen: the covered side stays where the track has it', () => {
  const frames = Array.from({ length: N }, (_, i) => plateFrame(i, { w: W, h: H, frames: N, finger: false, cover: (k) => Math.max(0, (k - 4) / 14) }));
  const followed = track(frames.map((f) => look(f.picture, 0.5)));
  for (let i = 0; i < N; i++) {
    assert.ok(worst(followed.quads[i]!, frames[i]!.quad) < 5, `frame ${i} is off by ${worst(followed.quads[i]!, frames[i]!.quad).toFixed(1)}px`);
    assert.ok(area(followed.quads[i]!) / area(frames[i]!.quad) > 0.98, `frame ${i} shrank to ${(area(followed.quads[i]!) / area(frames[i]!.quad)).toFixed(3)}`);
  }
  assert.ok(followed.held.filter(Boolean).length >= 8, 'the covered frames are held');
});

test('green lost at the start follows how the phone was moving instead of pinning the screen', () => {
  const lostAt: [number, number] = [0, 6];
  const frames = Array.from({ length: N }, (_, i) => plateFrame(i, { w: W, h: H, frames: N, finger: false, lost: lostAt, shift: (k) => ({ x: k * 2.5, y: -k * 1.5 }) }));
  const followed = track(frames.map((f) => look(f.picture, 0.5)));
  assert.deepEqual(stretches(followed.lost), [lostAt]);
  assert.deepEqual(stretches(followed.guessed), [lostAt], 'the guessed stretch is the lost one at the start');
  const pinned = frames[lostAt[1] + 1]!.quad;
  for (let i = lostAt[0]; i <= lostAt[1]; i++) {
    const err = worst(followed.quads[i]!, frames[i]!.quad);
    assert.ok(err < 7 && err < worst(pinned, frames[i]!.quad) * 0.6 + 1, `frame ${i}: ${err.toFixed(1)}px, pinned would be ${worst(pinned, frames[i]!.quad).toFixed(1)}px`);
  }
});

test('a finger’s edge over the green comes out clean: no dark or green fringe where skin and green mix', () => {
  const { picture } = plateFrame(12, { w: W, h: H, frames: N, samples: 4 });
  const before = new Uint8Array(picture.data);
  const followed = track([look(picture, 0.5)], 0);
  const rec = recordingFrame(0, 180, 390);
  rec.data.fill(245);
  paint(picture, followed.quads[0]!, mipsOf(rec), { settings: { ...SCREEN_DEFAULTS, grain: 0, light: 0 }, turn: 0, lost: false, round: followed.round, seed: 1 });
  let mixed = 0, dark = 0, green = 0;
  for (let p = 0; p < before.length; p += 3) {
    const sp = spillOf(before[p]!, before[p + 1]!, before[p + 2]!);
    if (!(sp > 5 && sp < 110 && before[p]! > 60)) continue;
    mixed++;
    const r = picture.data[p]!, g = picture.data[p + 1]!, b = picture.data[p + 2]!;
    // Skin is at least ~180 at its brightest channel and the recording 245: a mix of the two is never darker.
    if (Math.max(r, g, b) < 170) dark++;
    if (g > Math.max(r, b) + 2) green++;
  }
  assert.ok(mixed > 40, `${mixed} mixed edge pixels`);
  assert.ok(dark / mixed < 0.08, `${dark} of ${mixed} edge pixels came out dark (the old despill left about half)`);
  assert.equal(green, 0, 'no green comes back');
});

test('green spill is taken off only next to the screen, not off green things further away', () => {
  const room: [number, number, number] = [100, 128, 90];
  const { picture } = plateFrame(10, { w: W, h: H, frames: N, finger: false, room });
  const before = new Uint8Array(picture.data);
  const followed = track([look(picture, 0.5)], 0);
  paint(picture, followed.quads[0]!, mipsOf(recordingFrame(0, 180, 390)), { settings: { ...SCREEN_DEFAULTS, grain: 0 }, turn: 0, lost: false, round: followed.round, seed: 1 });
  // The few pixels next to the screen's edge may lose their spill; nothing further out.
  const near = grow(followed.quads[0]!, SCREEN_DEFAULTS.grow + 5);
  const inside = (x: number, y: number) => near.every((p, k) => { const q = near[(k + 1) % 4]!; return (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x) >= 0; });
  let roomPx = 0, changed = 0;
  for (let p = 0; p < before.length; p += 3) {
    if (Math.abs(before[p]! - room[0]) > 4 || Math.abs(before[p + 1]! - room[1]) > 4 || Math.abs(before[p + 2]! - room[2]) > 4) continue;
    if (inside(((p / 3) % W) + 0.5, Math.floor(p / 3 / W) + 0.5)) continue;
    roomPx++;
    if (Math.abs(picture.data[p + 1]! - before[p + 1]!) > 1) changed++;
  }
  assert.ok(roomPx > 1000);
  assert.equal(changed, 0, `${changed} pixels of the green-ish room around the device lost their green`);
});

test('only a phone turns the recording by itself, either way round, and a very different shape fits inside with bars', () => {
  const tall: Quad = [{ x: 100, y: 50 }, { x: 200, y: 50 }, { x: 200, y: 260 }, { x: 100, y: 260 }];
  const wide: Quad = [{ x: 50, y: 100 }, { x: 260, y: 100 }, { x: 260, y: 200 }, { x: 50, y: 200 }];
  // Rising to the right: the phone was turned clockwise, its top on the right.
  const risingRight: Quad = [{ x: 50, y: 130 }, { x: 260, y: 90 }, { x: 270, y: 190 }, { x: 60, y: 230 }];
  const risingLeft: Quad = [{ x: 50, y: 90 }, { x: 260, y: 130 }, { x: 250, y: 230 }, { x: 40, y: 190 }];
  assert.equal(autoTurn(tall, 390, 844, 'phone'), 0);
  assert.equal(autoTurn(risingRight, 390, 844, 'phone'), 1);
  assert.equal(autoTurn(risingLeft, 390, 844, 'phone'), 3);
  assert.equal(autoTurn(wide, 390, 844, 'phone'), 3, 'held level, the usual counter-clockwise turn');
  assert.equal(autoTurn(wide, 390, 844, 'laptop'), 0, 'a laptop never turns a tall recording');
  assert.equal(autoTurn(wide, 390, 844, 'desktop'), 0);
  // Near the screen's shape: stretched over. Far from it: fitted inside with bars, at the recording's own shape.
  assert.equal(fitRecording(1920, 1080, 1.6, 800, 450).mode, 'stretch');
  const bars = fitRecording(390, 844, 1.6, 390, 844);
  assert.equal(bars.mode, 'bars');
  assert.ok(Math.abs(bars.w / bars.h - 1.6) < 0.02, `frame ${bars.w}×${bars.h}`);
  assert.ok(Math.abs(bars.inner.w / bars.inner.h - 390 / 844) < 0.02 && bars.inner.h === bars.h, `inner ${bars.inner.w}×${bars.inner.h}`);
  assert.ok([bars.w, bars.h, bars.inner.w, bars.inner.h].every((v) => v % 2 === 0));
});
