// Feedback: comments are saved and wait, one press acts on all of them, and every comment gets an outcome.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { inFormat } from './inFormat.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
type Work = (use: Use, asked: string) => Promise<void>;

const plan: Array<{ when: RegExp; work: Work }> = [];
const asked: string[] = [];
const on = (when: RegExp, work: Work = async () => {}) => plan.push({ when, work });

const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec: SessionSpec) {
    return {
      alive: true, resumed: false,
      turn: async (input) => {
        asked.push(input.text);
        const at = plan.findIndex((p) => p.when.test(input.text));
        if (at < 0) return { reason: 'done' };
        const { work } = plan.splice(at, 1)[0]!;
        const client = new Client({ name: 'agent', version: '1' });
        await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${spec.mcp.key}` } } }));
        const use: Use = async (name, args) => {
          const reply = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
          const text = reply.content[0]?.text ?? '';
          return { ok: !reply.isError, text, result: reply.isError ? null : JSON.parse(text) };
        };
        try {
          await work(use, input.text);
        } finally {
          await client.close();
        }
        return { reason: 'done' };
      },
      interrupt: async () => {}, configure: async () => true, close: async () => {},
    };
  },
};

let studio: Studio;
let base: string;
let home: string;
let ws: string;
let projectId: string;
const person = { type: 'user' } as const;
const op = (name: string, input: unknown) => studio.registry.call(name, input, { ...studio.services, actor: person, workspaceId: ws, threadId: null }) as Promise<any>;
const project = () => studio.store.get('project', projectId);
const comment = (id: string) => studio.store.get('comment', id).data;

async function idle() {
  for (let i = 0; i < 200; i++) {
    await Promise.all(studio.store.list('thread').map((t) => studio.agents.settled(t.id)));
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (!studio.agents.busy()) return;
  }
  throw new Error('The agents never went quiet.');
}

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-feedback-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await studio.registry.call('workspace_create', { name: 'Fernway' }, { ...studio.services, actor: person, workspaceId: null, threadId: null }) as any).id;
  const idea = await op('concept_save', inFormat({ idea: { platform: 'linkedin', format: 'text_post', title: 'A cracked canoe', topic: 'repairs', hook: 'That crack is not the end of it.', angle: 'Show the repair.', sketch: { kind: 'post', lines: [{ label: '1', text: 'The crack' }] } } }));
  await op('concept_decide', { id: idea.id, decision: 'keep' });
  projectId = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  on(/step 1 of 6 in the workflow A story with a lesson: Put the board together/, async (use) => {
    assert.ok((await use('board_add', { projectId, items: [{ kind: 'brief', title: 'The repair', text: 'For owners who think a crack ends a canoe.' }] })).ok);
  });
  await op('board_build', { projectId });
  await idle();
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('a comment is saved and waits: no agent turn, a count, and it can be changed or deleted', async () => {
  const turns = asked.length;
  const first = await op('comment_save', { projectId, view: 'board', about: 'the brief card', text: 'Say “epoxy”, not glue.' });
  assert.deepEqual([first.state, first.view, first.waiting], ['pending', 'board', 1]);
  assert.equal(first.said, 'Saved. I have 1 comment from you now. I will not start until you ask.');
  const second = await op('comment_save', { projectId, view: 'drafts', text: 'Are the drafts meant to be this short?' });
  assert.match(second.said, /I have 2 comments from you now/);
  const third = await op('comment_save', { projectId, view: 'board', text: 'Never mind this one.' });
  await op('comment_save', { projectId, commentId: first.id, text: 'Say “epoxy”, never glue.' });
  assert.deepEqual(comment(first.id).messages.map((m) => m.text), ['Say “epoxy”, never glue.'], 'words still waiting are replaced');
  await op('comment_remove', { commentId: third.id });
  await idle();
  assert.equal(asked.length, turns, 'saving, changing and deleting comments asked no agent anything');
  assert.equal(project().data.rounds.length, 0);
});

test('Act hands every waiting comment over at once: a plan, each step done again once, and an outcome on every comment', async () => {
  const [first, second] = studio.store.list('comment', ws).filter((c) => c.data.projectId === projectId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const stage = project().data.stage;
  const run = studio.runner.runOf(project())!;
  on(/This turn is for planning only/, async (use, words) => {
    assert.match(words, /I saved 2 comments, and nothing has been done about any of it yet/);
    assert.match(words, new RegExp(`Say “epoxy”, never glue\\.`));
    assert.match(words, /- board: Put the board together \(Board\)/);
    assert.doesNotMatch(words, /comment_reply/);
    assert.equal((await use('feedback_plan', { projectId, steps: [{ stepId: 'nope', commentIds: [first!.id] }] })).ok, false);
    assert.ok((await use('feedback_plan', { projectId, steps: [{ stepId: 'board', commentIds: [first!.id], brief: 'Reword the brief card.' }] })).ok);
    assert.ok((await use('comment_outcome', { commentId: second!.id, outcome: 'no-change', note: 'Text posts here run short on purpose, so the drafts stay as they are.' })).ok);
  });
  on(/You are doing this step again because of 1 comment/, async (use, words) => {
    assert.match(words, /step 1 of 6 in the workflow A story with a lesson: Put the board together/);
    assert.match(words, /Do not start it over/);
    assert.match(words, /The plan: Reword the brief card\./);
    const round = project().data.rounds[0]!;
    assert.deepEqual([round.status, round.steps[0]!.status], ['acting', 'running']);
    assert.ok((await use('comment_outcome', { commentId: first!.id, outcome: 'done', note: 'The brief card says epoxy now.' })).ok);
  });
  const acted = await op('feedback_act', { projectId });
  assert.deepEqual([acted.round, acted.comments], [1, 2]);
  assert.equal(comment(first!.id).state, 'acting');
  await assert.rejects(op('feedback_act', { projectId }), /being acted on already/);
  // A comment saved while a round is going waits for the next one.
  const late = await op('comment_save', { projectId, view: 'board', text: 'One more thing, later.' });
  await idle();
  const round = project().data.rounds[0]!;
  assert.deepEqual([round.status, round.steps.map((s) => [s.stepId, s.status]), round.summary], ['done', [['board', 'done']], '1 done, 1 no change. Put the board together ran once.']);
  assert.deepEqual([comment(first!.id).state, comment(first!.id).outcome, comment(first!.id).outcomeNote], ['done', 'done', 'The brief card says epoxy now.']);
  assert.deepEqual([comment(second!.id).state, comment(second!.id).outcome], ['done', 'no-change']);
  assert.deepEqual([comment(late.id).state, comment(late.id).round], ['pending', null]);
  assert.equal(project().data.stage, stage, 'acting on comments does not move the piece back a stage');
  const after = studio.runner.runOf(project())!;
  assert.deepEqual([after.id, after.data.status, after.data.at, after.data.states.board!.status], [run.id, 'waiting', 'notes', 'done'], 'the run is back where it was waiting');
});

test('a comment the agent never closes is closed for it, and Stop leaves the comments saved', async () => {
  // The planning turn says nothing at all.
  on(/This turn is for planning only/);
  await op('feedback_act', { projectId });
  await idle();
  const late = studio.store.list('comment', ws).find((c) => c.data.projectId === projectId && c.data.round === 2)!;
  assert.deepEqual([late.data.state, late.data.outcome], ['done', 'no-change']);
  assert.match(late.data.outcomeNote, /finished without saying what happened/);
  assert.equal(project().data.rounds[1]!.status, 'done');

  // Asking for a step again is a comment too, and Stop gives it back.
  const again = await op('comment_save', { projectId, stepId: 'drafts', text: 'Do this step again, shorter.' });
  assert.deepEqual([again.view, again.stepId, again.state], ['drafts', 'drafts', 'pending']);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  on(/This turn is for planning only/, async (_use, words) => {
    assert.match(words, /asking for the step drafts to be done again/);
    await held;
  });
  await op('feedback_act', { projectId });
  await new Promise((resolve) => setTimeout(resolve, 60));
  const stopped = await op('feedback_stop', { projectId });
  assert.deepEqual([stopped.stopped, stopped.waiting], [true, 1]);
  assert.deepEqual([comment(again.id).state, comment(again.id).round], ['pending', null]);
  release();
  await idle();
  assert.deepEqual([project().data.rounds[2]!.status, comment(again.id).state], ['stopped', 'pending']);
  await assert.rejects(op('comment_remove', { commentId: late.id }), /stays as the record/);
});
