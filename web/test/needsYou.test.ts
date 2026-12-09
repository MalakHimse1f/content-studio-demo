// What puts the needs-you sign on the Agent button: only what waits on the person in the conversation about the thing
// on screen, counted once each.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { waitingAt } from '../src/agent/needsYou.ts';

const thread = (id: string, place: string, status: 'idle' | 'working' | 'waiting' | 'error' = 'idle', aside = false) => ({ id, data: { place, status, aside } });
const agentSays = (threadId: string, parts: any[]) => ({ data: { threadId, role: 'agent' as const, parts } });
const empty = { messages: [], estimates: [], suggestions: [] };

test('nothing waits when the agent only talks', () => {
  const got = waitingAt('project:p1', 'w1', { ...empty, threads: [thread('t1', 'project:p1')], messages: [agentSays('t1', [{ type: 'text', text: 'Done.' }])] });
  assert.deepEqual(got, []);
});

test('a permission, a choice, a price and a change to OK each count once, only for this place', () => {
  const threads = [thread('t1', 'project:p1', 'waiting'), thread('t2', 'backlog', 'waiting')];
  const messages = [
    agentSays('t1', [{ type: 'ask', askId: 'a1', title: 'Run ffmpeg?', state: 'waiting' }, { type: 'ask', askId: 'a2', title: 'Old', state: 'allowed' }]),
    agentSays('t1', [{ type: 'choice', askId: 'c1', title: 'Which look?', options: [], picked: '' }, { type: 'choice', askId: 'c2', title: 'Done', options: [], picked: 'x' }]),
    agentSays('t2', [{ type: 'ask', askId: 'a3', title: 'Elsewhere', state: 'waiting' }]),
  ];
  const estimates = [
    { id: 'e1', workspaceId: 'w1', data: { threadId: 't1', status: 'waiting' as const } },
    { id: 'e2', workspaceId: 'w1', data: { threadId: 't1', status: 'approved' as const } },
  ];
  const suggestions = [{ id: 's1', data: { threadId: 't1', status: 'open' } }];
  const got = waitingAt('project:p1', 'w1', { threads, messages, estimates, suggestions } as any);
  assert.deepEqual(got.map((a) => a.key), ['a1', 'c1', 'e1', 's1']);
});

test('a waiting thread with nothing more specific counts once; a side thread never does', () => {
  const got = waitingAt('breakdown:b1', 'w1', { ...empty, threads: [thread('t1', 'breakdown:b1', 'waiting'), thread('t2', 'breakdown:b1', 'waiting', true)] });
  assert.deepEqual(got.map((a) => a.key), ['t1']);
});

test('a price from an agent outside the app waits on the Backlog of its own brand', () => {
  const estimates = [{ id: 'e1', workspaceId: 'w1', data: { threadId: null, status: 'waiting' as const } }, { id: 'e2', workspaceId: 'w2', data: { threadId: null, status: 'waiting' as const } }];
  assert.deepEqual(waitingAt('backlog', 'w1', { ...empty, threads: [], estimates }).map((a) => a.key), ['e1']);
  assert.deepEqual(waitingAt('schedule', 'w1', { ...empty, threads: [], estimates }), []);
});

test('what a screen put in the popover counts too', () => {
  const got = waitingAt('backlog:i1', 'w1', { ...empty, threads: [], extra: [{ key: 'idea-questions:i1', what: 'Questions about this idea' }] });
  assert.deepEqual(got, [{ key: 'idea-questions:i1', what: 'Questions about this idea' }]);
});
