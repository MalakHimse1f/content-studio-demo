// Saving a workflow from a mode makes a format only when it makes a whole piece. When it does not, the person is told why.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { whyNoFormat } from '../src/formats.ts';

const input = (label: string, required: boolean) => ({ key: 'topic', label, type: 'text' as const, required });

test('a making workflow that starts from an idea alone is a format', () => {
  assert.equal(whyNoFormat({ key: 'one-tip', shelf: 'making', inputs: [input('Topic', false)] }), null);
});

test('another shelf, or a required input, says why not and what to do', () => {
  assert.match(whyNoFormat({ key: 'scan', shelf: 'research', inputs: [] })!.because, /Research shelf/);
  const asks = whyNoFormat({ key: 'fix', shelf: 'making', inputs: [input('The clip', true)] })!;
  assert.match(asks.because, /asks for “The clip” before it starts/);
  assert.match(asks.todo, /make that input optional/);
});
