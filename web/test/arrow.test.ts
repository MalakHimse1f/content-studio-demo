import assert from 'node:assert/strict';
import { test } from 'node:test';
import { placeArrow } from '../src/ui/arrow.ts';
import { pinAt, pinOf } from '../src/studio/pin.ts';

const area = { left: 0, top: 0, right: 800, bottom: 600 };
const marker = (x: number, y: number) => ({ left: x - 12, top: y - 24, right: x + 12, bottom: y });

test('the popover opens under its marker with the arrow on it, and over it when there is no room under', () => {
  const below = placeArrow(marker(300, 100), { w: 316, h: 240 }, area);
  assert.equal(below.side, 'below');
  assert.ok(below.top > 100);
  assert.equal(below.left + below.arrow, 300, 'the arrow tip is over the marker');

  const above = placeArrow(marker(300, 520), { w: 316, h: 240 }, area);
  assert.equal(above.side, 'above');
  assert.ok(above.top + 240 < 520 - 24, 'it ends before the marker starts');

  const timeline = placeArrow(marker(300, 300), { w: 316, h: 240 }, area, 'above');
  assert.equal(timeline.side, 'above', 'a timeline prefers to open over its moment');
});

test('it stays inside the area, and the arrow stays off the rounded corners', () => {
  const edge = placeArrow(marker(4, 100), { w: 316, h: 240 }, area);
  assert.equal(edge.left, 8);
  assert.ok(edge.arrow >= 20);
  const phone = placeArrow(marker(200, 100), { w: 316, h: 240 }, { left: 0, top: 0, right: 320, bottom: 640 });
  assert.equal(phone.width, 304);
  assert.ok(phone.left >= 8 && phone.left + phone.width <= 312);
});

test('with its marker out of view or nothing to point at, it waits in the corner without an arrow', () => {
  assert.equal(placeArrow(marker(1200, 100), { w: 316, h: 240 }, area).side, null);
  assert.equal(placeArrow(null, { w: 316, h: 240 }, area).side, null);
});

test('a marker is kept as a share of its card, so zoom and size change nothing', () => {
  const pin = pinOf({ x: 150, y: 90 }, { left: 100, top: 50, width: 200, height: 80 });
  assert.deepEqual(pin, { x: 0.25, y: 0.5 });
  assert.deepEqual(pinAt(pin, { x: 1000, y: 400, w: 400, h: 160 }), { left: 1100, top: 480 });
  assert.deepEqual(pinOf({ x: 0, y: 999 }, { left: 100, top: 50, width: 200, height: 80 }), { x: 0, y: 1 });
});
