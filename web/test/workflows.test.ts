import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Step } from '@studio/shared/domain';
import { builtinWorkflow, workflowsFor } from '@studio/shared/workflows';
import { backLine, loopBox, loopsOf, LOOP, reachOf, roomOf, triesLabel } from '../src/workflows/layout.ts';
import { changedFields, joined, proposalView } from '../src/workflows/proposal.ts';
import { cardOf, inserted, keyFor, moved, newStep, shelvesOf, stepIdFor, withKind, without } from '../src/workflows/shelf.ts';

const step = (id: string, extra: Partial<Step> = {}): Step => ({ id, kind: 'agent', title: id, says: `${id} says`, instructions: 'Do it.', ...extra });
const check = (id: string, backTo: string, tries = 2): Step => step(id, { kind: 'check', backTo, tries });

test('a check loops from the step it sends back to through itself, and a loop around another sits further out', () => {
  const steps = [step('a'), step('b'), check('c', 'b'), check('d', 'a', 3), step('e')];
  const loops = loopsOf(steps);
  assert.deepEqual(loops.map((l) => [l.check, l.from, l.to, l.tries, l.depth]), [['c', 1, 2, 2, 1], ['d', 0, 3, 3, 2]]);
  assert.deepEqual(reachOf(loops), { left: 2 * LOOP.left, right: 2 * LOOP.right });
  assert.equal(triesLabel(3), 'up to 3 tries');
  assert.equal(triesLabel(1), 'up to 1 try');
});

test('two checks that send back to the same step nest, crossing loops get their own levels, and loops apart share one', () => {
  const voice = builtinWorkflow('voice-commentary');
  const loops = loopsOf(voice.steps);
  assert.equal(loops.length, 2);
  assert.deepEqual(loops.map((l) => l.depth).sort(), [1, 2]);
  const crossing = loopsOf([step('a'), step('b'), check('c', 'a'), check('d', 'b')]);
  assert.notEqual(crossing[0]!.depth, crossing[1]!.depth, 'overlapping loops never draw on top of each other');
  const apart = loopsOf([step('a'), check('b', 'a'), step('c'), check('d', 'c')]);
  assert.deepEqual(apart.map((l) => l.depth), [1, 1], 'loops with nothing in common sit at the same level');
});

test('a check that points nowhere, or forward, draws no loop', () => {
  assert.deepEqual(loopsOf([check('a', 'b'), step('b')]), []);
  assert.deepEqual(loopsOf([step('a'), check('b', 'gone')]), []);
});

test('each step has room above for the labels of loops that start at it, and below for those that end', () => {
  const steps = [step('a'), step('b'), check('c', 'b'), check('d', 'b')];
  const room = roomOf(steps.length, loopsOf(steps));
  assert.deepEqual(room.map((r) => r.above), [0, LOOP.gap + 2 * LOOP.label, LOOP.gap, LOOP.gap]);
  assert.deepEqual(room.map((r) => r.below), [0, 0, LOOP.foot, LOOP.foot]);
});

test('a loop box goes around its steps, the outer one wider, higher and lower, and the send-back line runs inside it', () => {
  const steps = [step('a'), check('b', 'a'), check('c', 'a')];
  const loops = loopsOf(steps);
  const nodes = [{ x: 0, y: 100, w: 300, h: 80 }, { x: 0, y: 230, w: 300, h: 80 }, { x: 0, y: 360, w: 300, h: 80 }];
  const inner = loopBox(loops[0]!, loops, nodes);
  const outer = loopBox(loops[1]!, loops, nodes);
  assert.ok(inner.x > outer.x && inner.y > outer.y && inner.x + inner.w < outer.x + outer.w);
  assert.ok(inner.y < 100 && inner.y + inner.h > 310 && inner.y + inner.h < 360, 'the inner loop ends before the step after its check');
  assert.ok(outer.y + outer.h > 440);
  const line = backLine(loops[0]!, nodes);
  assert.deepEqual(line.from, [306, 270]);
  assert.deepEqual(line.to, [306, 140]);
  assert.ok(line.from[0] + 64 < inner.x + inner.w, 'the curve has room to bow inside its box');
});

test('a proposal shows the new steps in order, with the removed ones back where they were', () => {
  const before = [step('a'), step('b'), step('c'), step('d')];
  const after = [step('a'), step('x'), step('c', { title: 'C, better' }), step('d')];
  const view = proposalView(before, after);
  assert.deepEqual(view.map((m) => `${m.step.id}:${m.mark}`), ['a:same', 'b:removed', 'x:added', 'c:changed', 'd:same']);
  assert.equal(view[3]!.was!.title, 'c');
  assert.deepEqual(changedFields(view[3]!.was!, view[3]!.step), ['title']);
});

test('a proposal that only reorders marks the steps that moved, and a removed first step stays first', () => {
  const view = proposalView([step('a'), step('b'), step('c')], [step('b'), step('a'), step('c')]);
  assert.deepEqual(view.map((m) => `${m.step.id}:${m.mark}`), ['b:moved', 'a:moved', 'c:same']);
  const first = proposalView([step('a'), step('b'), step('c')], [step('b'), step('c')]);
  assert.deepEqual(first.map((m) => `${m.step.id}:${m.mark}`), ['a:removed', 'b:same', 'c:same']);
  const two = proposalView([step('a'), step('b'), step('c'), step('d')], [step('a'), step('d')]);
  assert.deepEqual(two.map((m) => `${m.step.id}:${m.mark}`), ['a:same', 'b:removed', 'c:removed', 'd:same']);
});

test('changed fields read as words', () => {
  assert.deepEqual(changedFields(step('a'), step('a', { says: 'new', instructions: 'Other.' })), ['one-line summary', 'instructions']);
  assert.equal(joined(['title']), 'title');
  assert.equal(joined(['title', 'instructions', 'tries']), 'title, instructions and tries');
});

test('a card says how many steps, the default or the brand’s version, what a copy came from, and when that moved on', () => {
  const source = builtinWorkflow('text-post');
  const doc = (data: object, rev = 1) => ({ id: 'w1', kind: 'workflow', workspaceId: 'ws', rev, createdAt: '', updatedAt: '', createdBy: '', updatedBy: '', data }) as never;
  const clone = { ...source, key: 'text-post-mine', title: 'Text post (my version)', shipped: false, from: { key: 'text-post', rev: 1 }, proposal: null };
  const all = workflowsFor([doc(clone)], 'ws');
  const card = cardOf(all.find((w) => w.key === 'text-post-mine')!, all);
  assert.deepEqual([card.steps, card.builtIn, card.from?.title, card.updatesAvailable], [source.steps.length, false, 'Text post', true]);
  const current = workflowsFor([doc({ ...clone, from: { key: 'text-post', rev: all.find((w) => w.key === 'text-post')!.rev } })], 'ws');
  assert.equal(cardOf(current.find((w) => w.key === 'text-post-mine')!, current).updatesAvailable, false);
  const shelves = shelvesOf(all);
  assert.deepEqual(shelves.map((s) => s.name), ['Setup', 'Making', 'Research', 'Upkeep']);
  assert.equal(shelves[1]!.cards.at(-1)!.key, 'text-post-mine', 'their own come after the studio’s');
  assert.ok(shelves[2]!.cards.every((c) => c.shelf === 'research'));
  // A brand's version of a default sits where the default sat, and says it is theirs.
  const changed = workflowsFor([doc({ ...source, shipped: false, title: 'Text post, shorter', from: { key: 'text-post', rev: all.find((w) => w.key === 'text-post')!.rev }, proposal: null })], 'ws');
  const mine = cardOf(changed.find((w) => w.key === 'text-post')!, changed);
  assert.deepEqual([mine.builtIn, mine.yours, mine.title, mine.updatesAvailable], [true, true, 'Text post, shorter', false]);
  assert.equal(changed.filter((w) => w.key === 'text-post').length, 1, 'the default and the version are one card');
});

test('new keys and step ids come from the words, and never repeat one already there', () => {
  assert.equal(keyFor('Launch week posts!', []), 'launch-week-posts');
  assert.equal(keyFor('Launch week posts', ['launch-week-posts']), 'launch-week-posts-2');
  assert.equal(keyFor('Ça va', []), 'ca-va');
  assert.equal(keyFor('?', []), 'workflow');
  assert.match(keyFor('x', []), /^[a-z0-9-]{2,60}$/);
  assert.equal(stepIdFor('New step', [step('new-step')]), 'new-step-2');
});

test('steps move, go in after another and come out, and a check sending back to a removed step falls back to the one before', () => {
  const steps = [step('a'), step('b'), check('c', 'b')];
  assert.deepEqual(moved(steps, 'b', -1).map((s) => s.id), ['b', 'a', 'c']);
  assert.equal(moved(steps, 'a', -1), steps, 'the first step can go no higher');
  const added = newStep(steps);
  assert.deepEqual(inserted(steps, added, 'a').map((s) => s.id), ['a', 'new-step', 'b', 'c']);
  assert.deepEqual(inserted(steps, added).map((s) => s.id), ['a', 'b', 'c', 'new-step']);
  assert.equal(without(steps, 'b').find((s) => s.id === 'c')!.backTo, 'a');
});

test('changing a step\'s kind keeps what still fits and starts what the new kind needs', () => {
  const steps = [step('a'), step('b')];
  const asCheck = withKind(steps[1]!, 'check', steps);
  assert.deepEqual([asCheck.kind, asCheck.backTo, asCheck.tries, asCheck.instructions], ['check', 'a', 2, 'Do it.']);
  const asYou = withKind(asCheck, 'you', steps);
  assert.equal(asYou.backTo, undefined);
  assert.equal(asYou.instructions, undefined);
  assert.deepEqual(asYou.ask, { asks: 'b says', answeredBy: [] });
  assert.equal(withKind(step('a'), 'workflow', steps).workflow, undefined);
});
