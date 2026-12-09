// Offering a shipped format before a near-copy is drafted: only when the breakdown says which format it is.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { shippedFit } from '../src/modes/fits.ts';

const formats = [
  { key: 'talking-head-one-point', name: 'Talking head, one point', shipped: true, active: true },
  { key: 'myths-and-fixes', name: 'Myths and fixes', shipped: true, active: true },
  { key: 'myths-and-fixes-mine', name: 'Myths and fixes', shipped: false, active: true },
  { key: 'show-how', name: 'Show how it works', shipped: true, active: false },
];
const item = (title: string, text = '') => ({ id: 'i', group: 'g', kind: 'point', title, text, basis: 'seen' }) as any;

test('a shipped format named where the canvas says what format this is', () => {
  const b = { summary: 'A creator explains one tip.', items: [item('Likely format: Talking head — one point', 'One person, one claim.')] };
  assert.equal(shippedFit(b, formats)?.key, 'talking-head-one-point');
});

test('nothing when the canvas only mentions the words, or the format is off or not shipped', () => {
  assert.equal(shippedFit({ summary: 'We bust myths and fixes are shown.', items: [] }, formats), undefined);
  assert.equal(shippedFit({ summary: 'Likely format: Show how it works.', items: [] }, formats), undefined);
  assert.equal(shippedFit({ summary: '', items: [item('Format: something new entirely')] }, formats), undefined);
});
