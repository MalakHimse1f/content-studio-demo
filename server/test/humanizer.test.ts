// The humanizer skill is carried whole, and its surest tells are found.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { HUMANIZER_SKILL } from '@studio/shared/humanizer';
import { BUILTIN } from '@studio/shared/playbooks';
import { surelyAi, tellsIn, titleCased } from '@studio/shared/tells';

test('the humanizer playbook carries the vendored skill word for word', () => {
  const file = fs.readFileSync(new URL('../../third_party/humanizer/SKILL.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  assert.equal(HUMANIZER_SKILL.replace(/\r\n/g, '\n'), file);
  assert.ok(BUILTIN.find((b) => b.key === 'humanizer')!.body.endsWith(HUMANIZER_SKILL));
});

test('the surest tells are named, and the person who writes with dashes keeps them', () => {
  const found = (text: string, dashes = false) => surelyAi(text, { dashes }).map((t) => t.why.split(' ')[0]);
  assert.deepEqual(found('Here’s the thing: bread — real bread — keeps. I hope this helps!'), ['a', 'chatbot', 'a']);
  assert.deepEqual(found('Open 9–12 on Saturday.'), ['a']);
  assert.deepEqual(found('We close at 12 — sharp.', true), []);
  assert.deepEqual(found('A day-old loaf, well kept. Open 9 to 12.'), []);
  const keys = tellsIn([{ place: 'caption', label: 'Caption', text: 'It’s not just bread, it’s a ritual.' }], { phrases: [], never: [], evidence: '' }).map((t) => t.key.split(':')[0]);
  assert.deepEqual(keys, ['contrast']);
});

test('a title with every main word capitalised is caught, and names keep their capitals', () => {
  assert.ok(titleCased('Two Bakers, One Bake Week: Tuesday’s Mix to Monday’s Toast'));
  assert.ok(titleCased('Stop Putting Bread Inside Plastic Bags'));
  assert.ok(!titleCased('Stop putting Corner Loaf in plastic bags', ['Corner Loaf']));
  assert.ok(!titleCased('Pickup at Corner Loaf on Wednesday', ['Corner Loaf']));
  assert.ok(!titleCased('How the AI plans a week of posts'));
});
