// Creating a workflow: what the next step says on each screen, and what a mode still needs, said beside it.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { modeNeeds, type ModeInput } from '../../shared/src/modes.ts';
import { breakdownNext, type Where } from '../src/modes/journey.ts';

const at: Where = {
  working: '', acting: false, looking: true, toAct: 0, actLabel: '', hasRevise: true, approved: false, draft: false, view: 'breakdown',
  outcome: '', savedThere: false, isFormat: true, failed: '', ended: false,
};

test('studying: draft the format, or act on comments first with drafting as the quieter control', () => {
  assert.deepEqual(breakdownNext(at), { at: 'study', key: 'approve', label: 'Draft the format' });
  assert.deepEqual(breakdownNext({ ...at, toAct: 2, actLabel: '2 comments' }), { at: 'study', key: 'act', label: 'Act on 2 comments', also: 'approve' });
  // Without a step that acts on comments, they go with the draft.
  assert.equal(breakdownNext({ ...at, toAct: 2, actLabel: '2 comments', hasRevise: false }).key, 'approve');
});

test('while the agent works the control is a status, and a round can be stopped', () => {
  assert.deepEqual(breakdownNext({ ...at, looking: false, working: 'Studying the post' }), { at: 'study', label: '', working: 'Studying the post' });
  assert.equal(breakdownNext({ ...at, looking: false, acting: true, working: 'Acting on 2 comments' }).also, 'stop');
  assert.equal(breakdownNext({ ...at, approved: true, looking: false }).working, 'Drafting');
});

test('the draft: save it from the top bar, or step forward to it from the breakdown', () => {
  const drafted = { ...at, approved: true, draft: true, looking: false };
  assert.deepEqual(breakdownNext({ ...drafted, view: 'draft' }), { at: 'draft', key: 'save', label: 'Save format', also: 'edit' });
  assert.equal(breakdownNext({ ...drafted, view: 'draft', isFormat: false }).label, 'Save workflow');
  assert.deepEqual(breakdownNext(drafted), { at: 'study', key: 'showDraft', label: 'Next: Draft' });
});

test('ended, failed and saved each leave one clear way on', () => {
  assert.equal(breakdownNext({ ...at, looking: false, failed: 'Study the post' }).key, 'retry');
  assert.equal(breakdownNext({ ...at, looking: false, ended: true }).label, 'Start a new one');
  assert.deepEqual(breakdownNext({ ...at, outcome: 'saved', savedThere: true }), { at: 'save', key: 'open', label: 'Open the format' });
  assert.equal(breakdownNext({ ...at, outcome: 'dropped' }).key, 'again');
});

test('what a mode still needs reads after "Needs"', () => {
  const carousel: ModeInput[] = [
    { key: 'images', label: 'The slides', type: 'images', required: false },
    { key: 'links', label: 'Or a link to the post', type: 'links', required: false },
    { key: 'wanted', label: 'What do you want from it?', type: 'text', required: false },
  ] as ModeInput[];
  const none = { text: {}, links: [], images: 0, videos: 0 };
  assert.equal(modeNeeds(carousel, none), 'a picture or a link');
  assert.equal(modeNeeds(carousel, { ...none, links: ['https://x.test/p'] }), '');
  const prompt = [{ key: 'wanted', label: 'What should this workflow make?', type: 'text', required: true }] as ModeInput[];
  assert.equal(modeNeeds(prompt, none), 'a few words');
  assert.equal(modeNeeds(prompt, { ...none, text: { wanted: 'Reels' } }), '');
});
