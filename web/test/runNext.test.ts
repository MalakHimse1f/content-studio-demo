import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Step, WorkflowRun } from '@studio/shared/domain';
import { builtinWorkflow } from '@studio/shared/workflows';
import { runNext } from '../src/workflows/runNext.ts';

const textPost = builtinWorkflow('text-post');
const step = (id: string) => textPost.steps.find((s) => s.id === id)!;
const runOf = (steps: Step[], states: WorkflowRun['states'], status: WorkflowRun['status'], at: string | null) => ({ steps, states, status, at });

test('a run waiting on a You step goes on to the screen that answers it, or says the answer waits in the Agent chat', () => {
  const final = runNext(runOf([step('final')], { final: { status: 'waiting', tries: 0 } }, 'waiting', 'final'));
  assert.equal(final.label, `Go on: ${step('final').title}`);
  assert.deepEqual(final.does, { to: 'screen', screen: 'final' });
  assert.equal(final.missing, undefined);

  const city: Step = { id: 'city', kind: 'you', title: 'Say which city', says: 'You say which city.', ask: { asks: 'Say which city.', answeredBy: [] } };
  const words = runNext(runOf([city], { city: { status: 'waiting', tries: 0 } }, 'waiting', 'city'));
  assert.deepEqual(words.does, { to: 'none' });
  assert.equal(words.missing, 'your answer in the Agent chat', 'never a disabled control without the reason');
});

test('running says what runs; a run it started that waits comes first; failed tries again; done opens the piece', () => {
  const steps = [step('board'), step('drafts')];
  const running = runNext(runOf(steps, { board: { status: 'running', tries: 0 } }, 'running', 'board'));
  assert.equal(running.working, `Running: ${step('board').title}`);
  assert.deepEqual(runNext(runOf(steps, { board: { status: 'running', tries: 0 } }, 'running', 'board'), { child: { title: 'Make it' } }).does, { to: 'child' });
  const failed = runNext(runOf(steps, { board: { status: 'done', tries: 0 }, drafts: { status: 'failed', tries: 0, error: 'No agent' } }, 'failed', 'drafts'));
  assert.deepEqual(failed.does, { to: 'retry', stepId: 'drafts' });
  assert.deepEqual(runNext(runOf(steps, {}, 'done', null), { piece: true }), { label: 'Open the piece', does: { to: 'piece' } });
  assert.equal(runNext(runOf(steps, {}, 'done', null)).label, 'Run it again');
});
