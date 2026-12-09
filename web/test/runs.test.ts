import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Doc, Step, WorkflowRun } from '@studio/shared/domain';
import type { Activity } from '@studio/shared/protocol';
import { builtinWorkflow, fitsPiece } from '@studio/shared/workflows';
import { loopsOf } from '../src/workflows/layout.ts';
import { activityFor, answerOf, childrenOf, deepStatus, deepWords, firstLine, loopTry, madeLink, nodeLook, progressOf, rollup, runWords, stateOf, stripOf, waitingIn } from '../src/workflows/live.ts';

const textPost = builtinWorkflow('text-post');
type States = WorkflowRun['states'];
const runOf = (steps: Step[], states: States, status: WorkflowRun['status'], at: string | null) => ({ steps, states, status, at });
const step = (id: string) => textPost.steps.find((s) => s.id === id)!;
const activity = (requestId: string, label: string): Activity => ({ threadId: 't1', requestId, state: 'tool', label, since: 0, heardAt: 0 });

test('each node shows its state: done with its result, running with the agent\'s live line, failed with the reason, skipped', () => {
  const done = nodeLook(step('board'), { status: 'done', tries: 0, result: { text: '## Board\n\nPut a brief and four cards on the board.', made: [] } });
  assert.deepEqual([done.status, done.word, done.line], ['done', 'Done', 'Board']);
  const live = activity('m1', 'Reading the sources');
  const running = nodeLook(step('drafts'), { status: 'running', tries: 0, messageId: 'm1' }, live);
  assert.deepEqual([running.word, running.line, running.activity], ['Running', 'Reading the sources', live]);
  assert.equal(nodeLook(step('drafts'), { status: 'running', tries: 0 }).line, 'Starting', 'before the agent is heard from');
  const failed = nodeLook(step('drafts'), { status: 'failed', tries: 0, error: 'The agent ran out of time.' });
  assert.deepEqual([failed.word, failed.line], ['Failed', 'The agent ran out of time.']);
  assert.equal(nodeLook(step('notes'), { status: 'skipped', tries: 0 }).word, 'Skipped');
  assert.equal(nodeLook(step('drafts'), { status: 'done', tries: 0, result: { text: '', made: [{ kind: 'draft', id: 'd1' }, { kind: 'draft', id: 'd2' }] } }).line, 'Made 2 things');
  assert.equal(nodeLook(step('drafts'), { status: 'todo', tries: 0 }).activity, null);
});

test('a check shows its verdict, and the try its loop is on, counted the way the runner counts', () => {
  const look = step('fresh-eyes');
  assert.equal(nodeLook(look, { status: 'done', tries: 1, result: { text: 'Fine.', made: [], verdict: 'pass', reason: 'It reads like them.' } }).line, 'Passed. It reads like them.');
  assert.equal(nodeLook(look, { status: 'todo', tries: 1, result: { text: '', made: [], verdict: 'back', reason: 'The opening says nothing.' } }).line, 'Sent back: The opening says nothing.');
  const loop = loopsOf(textPost.steps)[0]!;
  const fresh = runOf(textPost.steps, {}, 'running', 'board');
  assert.equal(loopTry(loop, fresh), null, 'before the loop starts it keeps "up to 2 tries"');
  const first = runOf(textPost.steps, { drafts: { status: 'running', tries: 0 } }, 'running', 'drafts');
  assert.equal(loopTry(loop, first), 'try 1 of 3');
  const second = runOf(textPost.steps, { drafts: { status: 'running', tries: 0 }, 'fresh-eyes': { status: 'todo', tries: 1 } }, 'running', 'drafts');
  assert.equal(loopTry(loop, second), 'try 2 of 3');
  const out = runOf(textPost.steps, { 'fresh-eyes': { status: 'failed', tries: 2 } }, 'failed', 'fresh-eyes');
  assert.equal(loopTry(loop, out), 'try 3 of 3');
});

test('a step waiting on you is answered in words, or on the screen that answers it', () => {
  const waiting = nodeLook(step('pick'), { status: 'waiting', tries: 0 });
  assert.deepEqual([waiting.word, waiting.line, waiting.answer], ['Waiting for you', 'Pick the draft to carry on with.', { words: false, screen: 'draft' }]);
  assert.deepEqual(answerOf(step('notes')), { words: true, screen: 'board' }, 'what only you know can be said here too');
  assert.deepEqual(answerOf(step('final')), { words: false, screen: 'final' });
  assert.deepEqual(answerOf(builtinWorkflow('generate-ideas').steps.find((s) => s.kind === 'you')!), { words: false, screen: 'deck', done: 'Go on with the ones I kept' }, 'ideas left for later need not hold the run up');
  assert.deepEqual(answerOf(builtinWorkflow('screen-in-hand').steps.find((s) => s.id === 'recording')!), { words: false, screen: 'recording' });
  assert.deepEqual(answerOf({ kind: 'you', ask: { asks: 'Say which city.', answeredBy: [] } }), { words: true, screen: null });
  assert.equal(answerOf(step('board')), null, 'only a You step is answered');
});

test('the agent\'s live line is found by the step\'s turn', () => {
  const lines = [activity('m1', 'Reading'), activity('m2', 'Writing drafts')];
  assert.equal(activityFor(lines, 'm2')?.label, 'Writing drafts');
  assert.equal(activityFor(lines, 'm3'), null);
  assert.equal(activityFor(lines, undefined), null);
});

test('the run\'s status in words, and how far along it is', () => {
  const states: States = { board: { status: 'done', tries: 0 }, notes: { status: 'skipped', tries: 0 }, drafts: { status: 'running', tries: 0 } };
  assert.equal(runWords(runOf(textPost.steps, states, 'running', 'drafts')), 'Running: Write drafts');
  assert.equal(runWords(runOf(textPost.steps, states, 'waiting', 'pick')), 'Waiting for you: Pick a draft');
  assert.equal(runWords(runOf(textPost.steps, states, 'failed', 'drafts')), 'Failed at Write drafts');
  assert.equal(runWords(runOf(textPost.steps, states, 'done', null)), 'Done');
  assert.equal(runWords(runOf(textPost.steps, states, 'stopped', 'drafts')), 'Stopped');
  assert.deepEqual(progressOf(runOf(textPost.steps, states, 'running', 'drafts')), { over: 2, all: 6 });
  assert.equal(stateOf(null, 'board').status, 'todo');
});

test('the strip in a piece: each step with its state and one line; with no run every step is to do', () => {
  const none = stripOf(textPost.steps, null);
  assert.deepEqual(none.items.map((i) => i.status), ['todo', 'todo', 'todo', 'todo', 'todo', 'todo']);
  assert.deepEqual([none.summary, none.live], ['6 steps, not started', false]);
  const states: States = { board: { status: 'done', tries: 0 }, notes: { status: 'waiting', tries: 0 } };
  const waiting = stripOf(textPost.steps, runOf(textPost.steps, states, 'waiting', 'notes'));
  assert.deepEqual(waiting.items.slice(0, 3).map((i) => [i.n, i.title, i.status]), [[1, 'Put the board together', 'done'], [2, 'Add what only you know', 'waiting'], [3, 'Write drafts', 'todo']]);
  assert.deepEqual([waiting.summary, waiting.live], ['Step 2 of 6, waiting for you', true]);
  assert.equal(stripOf(textPost.steps, runOf(textPost.steps, { board: { status: 'running', tries: 0 } }, 'running', 'board')).summary, 'Step 1 of 6');
  assert.equal(stripOf(textPost.steps, runOf(textPost.steps, {}, 'done', null)).summary, 'Done, 6 of 6');
  assert.equal(stripOf(textPost.steps, runOf(textPost.steps, { board: { status: 'failed', tries: 0 } }, 'failed', 'board')).summary, 'Failed at Put the board together');
  assert.equal(stripOf(textPost.steps, runOf(textPost.steps, states, 'stopped', 'notes')).summary, 'Stopped, 1 of 6 done');
});

test('what a step made opens on the right screen, and something gone has no link', () => {
  const docs = new Map<string, Doc>([
    ['b1', { id: 'b1', kind: 'boardItem', data: { projectId: 'p1', space: 'board', title: 'The brief', text: '' } } as unknown as Doc],
    ['d1', { id: 'd1', kind: 'draft', data: { projectId: 'p1', label: 'A', note: 'The repair story' } } as unknown as Doc],
    ['v1', { id: 'v1', kind: 'version', data: { projectId: 'p1', draftId: 'd1', label: 'A1' } } as unknown as Doc],
    ['c1', { id: 'c1', kind: 'concept', data: { title: 'Cracks are not the end' } } as unknown as Doc],
    ['e1', { id: 'e1', kind: 'peer', data: { kind: 'creator', name: 'Ana Wood' } } as unknown as Doc],
    ['n1', { id: 'n1', kind: 'note', data: { title: 'Owners fear the cost' } } as unknown as Doc],
    ['r1', { id: 'r1', kind: 'workflowRun', data: { title: 'Text post' } } as unknown as Doc],
  ]);
  const find = (id: string) => docs.get(id);
  assert.deepEqual(madeLink({ kind: 'boardItem', id: 'b1' }, find), { what: 'Card', title: 'The brief', opens: { projectId: 'p1', ws: 'board', cards: ['b1'] } });
  assert.deepEqual(madeLink({ kind: 'draft', id: 'd1' }, find), { what: 'Draft', title: 'Draft A: The repair story', opens: { projectId: 'p1', ws: 'd1' } });
  assert.deepEqual(madeLink({ kind: 'version', id: 'v1' }, find).opens, { projectId: 'p1', ws: 'd1', versionId: 'v1' });
  assert.deepEqual(madeLink({ kind: 'concept', id: 'c1' }, find).opens, { page: 'backlog', id: 'c1' });
  assert.deepEqual(madeLink({ kind: 'peer', id: 'e1' }, find), { what: 'Creator', title: 'Ana Wood', opens: { page: 'brand', id: 'e1' } });
  assert.deepEqual(madeLink({ kind: 'note', id: 'n1' }, find).opens, { page: 'knowledge', id: 'n1' });
  assert.deepEqual(madeLink({ kind: 'workflowRun', id: 'r1' }, find).opens, { page: 'run', id: 'r1' });
  assert.deepEqual(madeLink({ kind: 'draft', id: 'gone' }, find), { what: 'Draft', title: 'No longer here', opens: null });
  assert.equal(firstLine('\n\n**Done.** Two drafts.\nMore'), 'Done. Two drafts.');
  assert.equal(firstLine('I saved two drafts:\n- A\n- B'), 'I saved two drafts.', 'a line that leads into a list ends as a sentence');
});

test('a piece can follow only the making workflows that fit its format and platform', () => {
  const piece = { format: 'text_post' as const, platform: 'linkedin' as const };
  assert.equal(fitsPiece(builtinWorkflow('story-lesson'), piece), true);
  assert.equal(fitsPiece(builtinWorkflow('short-video'), piece), false);
  assert.equal(fitsPiece(builtinWorkflow('generate-ideas'), piece), false, 'a research workflow makes no piece');
  assert.equal(fitsPiece({ shelf: 'making', fits: {} }, piece), false, 'one that names no kind of post fits nothing until it says one');
  assert.equal(fitsPiece({ shelf: 'making', fits: { formats: ['text_post'], platforms: ['x'] } }, piece), false);
  const video = { format: 'short_video' as const, platform: 'tiktok' as const };
  assert.equal(fitsPiece(builtinWorkflow('short-video'), video), true);
  for (const key of ['mend-clip', 'screen-photo', 'screen-clip']) assert.equal(fitsPiece(builtinWorkflow(key), video), false, `${key} is a part of the making, not how a whole piece is made`);
});

test('a Workflow step shows the runs it started, each with its piece and how it stands, summed up on the node', () => {
  const ideaToPost = builtinWorkflow('idea-to-post');
  const ideas = builtinWorkflow('generate-ideas');
  const doc = (id: string, kind: string, data: unknown) => ({ id, kind, data, rev: 1, workspaceId: 'w1', createdAt: '', updatedAt: '' }) as unknown as Doc;
  const run = (id: string, key: string, title: string, steps: Step[], states: States, status: WorkflowRun['status'], at: string | null, projectId?: string) =>
    doc(id, 'workflowRun', { workflowKey: key, title, steps, states, status, at, inputs: {}, target: { workspaceId: 'w1', ...(projectId ? { projectId } : {}) } }) as Doc<'workflowRun'>;
  const research = run('r1', 'generate-ideas', 'Generate ideas', ideas.steps, { ideas: { status: 'done', tries: 0 }, keep: { status: 'waiting', tries: 0 } }, 'waiting', 'keep');
  const making = run('r2', 'text-post', 'Text post', textPost.steps, { board: { status: 'running', tries: 0 } }, 'running', 'board', 'p1');
  const failed = run('r3', 'carousel', 'Carousel and image post', builtinWorkflow('carousel').steps, { board: { status: 'failed', tries: 0, error: 'Down.' } }, 'failed', 'board', 'p2');
  const docs = new Map<string, Doc>([[research.id, research], [making.id, making], [failed.id, failed], ['p1', doc('p1', 'project', { title: 'Ten winters on one splice' })], ['p2', doc('p2', 'project', { title: 'Five knots' })]]);
  const find = (id: string) => docs.get(id);
  const parent = run('r0', 'idea-to-post', 'Idea to post', ideaToPost.steps, { ideas: { status: 'running', tries: 0, result: { text: '', made: [{ kind: 'workflowRun', id: 'r1' }] } } }, 'running', 'ideas');

  const first = childrenOf(stateOf(parent.data, 'ideas'), find);
  assert.deepEqual(first, [{ id: 'r1', title: 'Generate ideas', status: 'waiting', words: 'Waiting for you: Keep ideas' }]);
  const node = nodeLook(ideaToPost.steps[0]!, stateOf(parent.data, 'ideas'), null, first);
  assert.deepEqual([node.word, node.line, node.children.length], ['Running', 'Waiting for the run it started', 1], 'one run is listed with where it is');
  assert.equal(deepStatus(parent, find), 'waiting', 'a run waits on you when a run it started does');
  assert.equal(deepWords(parent, find), 'Waiting for you: Keep ideas');
  assert.equal(waitingIn(parent, find)?.id, 'r1', 'the run to open');

  const kids = childrenOf({ status: 'running', tries: 0, result: { text: '', made: [{ kind: 'workflowRun', id: 'r2' }, { kind: 'workflowRun', id: 'r3' }, { kind: 'workflowRun', id: 'gone' }] } }, find);
  assert.deepEqual(kids.map((k) => [k.title, k.status]), [['Text post: Ten winters on one splice', 'running'], ['Carousel and image post: Five knots', 'failed']], 'each names its piece; a run that is gone is left out');
  assert.equal(rollup(kids), '1 running, 1 failed', 'a child that fails shows on the parent');
  assert.equal(nodeLook(ideaToPost.steps[1]!, { status: 'failed', tries: 0, error: '“Carousel and image post” failed' }, null, kids).line, '“Carousel and image post” failed. 1 running, 1 failed');
  assert.deepEqual(nodeLook(textPost.steps[0]!, { status: 'running', tries: 0 }, null, kids).children, [], 'only a Workflow step lists runs');
});
