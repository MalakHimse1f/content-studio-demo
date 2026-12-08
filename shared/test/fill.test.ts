import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fill, placeholdersIn } from '../src/fill.ts';

test('a placeholder takes its value from the context, by name or by path', () => {
  assert.equal(fill('Board for {piece} on {brand}.', { piece: '“Rain” (project p1)', brand: 'Kiln' }), 'Board for “Rain” (project p1) on Kiln.');
  assert.equal(fill('{fold.chars} characters or {fold.lines} lines', { fold: { chars: 210, lines: 3 } }), '210 characters or 3 lines');
  assert.equal(fill('{fold.chars} characters', { 'fold.chars': 140 }), '140 characters', 'a flat name with a dot wins');
  assert.equal(fill('Only {competitors}.', { competitors: ['A', 'B'] }), 'Only A, B.');
  assert.equal(fill('{count} drafts', { count: 3 }), '3 drafts');
});

test('a placeholder with no value is left out, and a flag prints nothing', () => {
  assert.equal(fill('Hello {nobody}!', {}), 'Hello !');
  assert.equal(fill('a{flag}b', { flag: true }), 'ab');
});

test('an optional clause is kept only when its placeholder has a value', () => {
  const text = 'Write it[if {instruction}: . What they want from it: {instruction}]. Then stop.';
  assert.equal(fill(text, { instruction: 'shorter' }), 'Write it. What they want from it: shorter. Then stop.');
  assert.equal(fill(text, { instruction: '' }), 'Write it. Then stop.');
  assert.equal(fill(text, {}), 'Write it. Then stop.');
  assert.equal(fill('[if {list}: has]', { list: [] }), '');
  assert.equal(fill('[if {n}: has]', { n: 0 }), '');
});

test('a clause can be turned round, nested, and hold other brackets', () => {
  const text = '[if {many}: {count} drafts][if not {many}: one more draft]';
  assert.equal(fill(text, { many: true, count: 3 }), '3 drafts');
  assert.equal(fill(text, { many: false, count: 1 }), 'one more draft');
  const nested = '[if {images}: They attached [if {one}: an image][if not {one}: {images} images].]';
  assert.equal(fill(nested, { images: 2, one: false }), 'They attached 2 images.');
  assert.equal(fill(nested, { images: 1, one: true }), 'They attached an image.');
  assert.equal(fill(nested, { images: 0 }), '');
  const kept = 'Leave a [bracket saying what only they know][if {x}:  and a [? gap] too].';
  assert.equal(fill(kept, { x: 'y' }), 'Leave a [bracket saying what only they know] and a [? gap] too.');
  assert.equal(fill(kept, {}), 'Leave a [bracket saying what only they know].');
});

test('a clause runs over lines, and text that only looks like a placeholder stays', () => {
  assert.equal(fill('A[if {x}: \nB {x}\n]C', { x: 'y' }), 'A\nB y\nC');
  assert.equal(fill('A[if {x}:\nB]C', { x: 'y' }), 'A\nBC', 'a line break straight after the colon is part of the words');
  assert.equal(fill('clip_splice [{"media": "{media}", "from": {from}}]', { media: 'm1', from: 0 }), 'clip_splice [{"media": "m1", "from": 0}]');
  assert.equal(fill('An unclosed [if {x}: clause', { x: 'y' }), 'An unclosed [if y: clause', 'an unclosed clause is plain text');
});

test('the placeholders a text uses can be listed', () => {
  assert.deepEqual(placeholdersIn('{piece} [if {instruction}: {instruction} and {fold.chars}] [if not {many}: one]'), ['piece', 'instruction', 'fold.chars', 'many']);
});
