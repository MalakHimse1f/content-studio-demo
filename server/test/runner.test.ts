// The runner: the studio holds each run and moves it one step at a time, with a pretend agent doing the turns.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { Step } from '@studio/shared/domain';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { defineOp } from '../src/ops/registry.ts';
import { NO_VERDICT, RESTARTED } from '../src/workflows/runner.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
type Work = (use: Use, asked: string) => Promise<void | { fail: string }>;

/** What the pretend agent does in a turn whose words match, each used once; any other turn does nothing. */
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
          const said = await work(use, input.text);
          if (said && 'fail' in said) return { reason: 'failed', error: said.fail, kind: 'other' };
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
const person = { type: 'user' } as const;

const op = (name: string, input: unknown, workspaceId: string | null) =>
  studio.registry.call(name, input, { ...studio.services, actor: person, workspaceId, threadId: null }) as Promise<any>;

/** Waits until no agent has anything left to do, however many turns the runs chain. */
async function idle() {
  for (let i = 0; i < 200; i++) {
    await Promise.all(studio.store.list('thread').map((t) => studio.agents.settled(t.id)));
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (!studio.agents.busy()) return;
  }
  throw new Error('The agents never went quiet.');
}

const runOf = (id: string) => studio.runner.get(id);
const statuses = (id: string) => Object.fromEntries(runOf(id).data.steps.map((s) => [s.id, runOf(id).data.states[s.id]?.status]));

async function workspace(name: string) {
  return (await op('workspace_create', { name }, null)).id as string;
}

/** A kept idea and the piece it became. */
async function piece(ws: string, format: string, platform: string) {
  const idea = await op('concept_save', { idea: { platform, format, title: `A piece in ${format}`, topic: 'repairs', hook: 'That crack is not the end of it.', angle: 'Show the repair.', sketch: { kind: 'post', lines: [{ label: '1', text: 'The crack' }] } } }, ws);
  await op('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  return studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!;
}

/** A workflow of this brand's own, on the research shelf. */
const own = (ws: string, key: string, steps: Step[]) => op('workflow_save', { workspaceId: ws, key, title: key, purpose: 'For a test.', shelf: 'research', steps }, ws);
const agentStep = (id: string, words: string): Step => ({ id, kind: 'agent', title: `Step ${id}`, says: words, instructions: words });
const checkStep = (id: string, backTo: string, tries: number): Step => ({ id, kind: 'check', title: `Check ${id}`, says: 'Looks it over.', instructions: `Check it over (${id}).`, backTo, tries });

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-runner-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  studio.registry.add(defineOp({
    name: 'test_job', title: 'Make something slowly', description: 'For a test: starts a job and hands back its id.',
    input: z.object({ workspaceId: z.string().optional() }),
    run: (ctx, input) => ctx.store.write(ctx.actor, 'Started a job', (w) => ({ jobId: w.create('job', { kind: 'other', label: 'Slow thing', status: 'running', startedAt: new Date().toISOString() }, { workspaceId: input.workspaceId ?? null }).id })),
  }));
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('a text post runs from the board to the final, each step its own turn, with old buttons answering what waits', async () => {
  const ws = await workspace('Fernway');
  const project = await piece(ws, 'text_post', 'linkedin');
  assert.equal(project.data.workflowKey, 'text-post', 'a piece knows its making workflow from its format');

  on(/step 1 of 6 in the workflow Text post: Put the board together/, async (use) => {
    assert.ok((await use('board_add', { projectId: project.id, items: [{ kind: 'brief', title: 'The repair', text: 'For owners who think a crack ends a canoe.' }] })).ok);
  });
  await op('board_build', { projectId: project.id }, ws);
  await idle();
  let run = studio.runner.runOf(studio.store.get('project', project.id))!;
  assert.equal(studio.store.get('project', project.id).data.runId, run.id);
  assert.deepEqual([run.data.status, run.data.at], ['waiting', 'notes']);
  assert.equal(studio.store.get('project', project.id).data.stage, 'board');
  assert.equal(run.data.states.board!.result!.made.filter((m) => m.kind === 'boardItem').length, 1, 'the card the board step made is kept on it');
  assert.match(asked.at(-1)!, /Read the playbook “text-posts” with playbook_get/);

  // Sending the board, the old way, answers "add what only you know"; the drafts step follows.
  const brief = studio.store.list('boardItem', ws).find((i) => i.data.projectId === project.id)!;
  await op('board_add', { projectId: project.id, items: [{ kind: 'sticky', text: 'We used epoxy, not glue.', about: brief.id }] }, ws);
  let draftId = '';
  on(/step 3 of 6 in the workflow Text post: Write drafts/, async (use, words) => {
    assert.match(words, /What the steps before this one did:\n- Put the board together:/);
    draftId = (await use('draft_save', { projectId: project.id, draft: { caption: 'A crack in a gunwale looks like the end. It is a weekend of epoxy and clamps.' } })).result.id;
  });
  await op('board_send', { projectId: project.id }, ws);
  await idle();
  run = runOf(run.id);
  assert.deepEqual([run.data.states.notes!.status, run.data.states.drafts!.status, run.data.at], ['done', 'done', 'pick']);
  assert.deepEqual(run.data.states.drafts!.result!.made, [{ kind: 'draft', id: draftId }]);
  assert.equal(studio.store.get('project', project.id).data.stage, 'draft');

  // A fresh look, the old button, picks the draft and runs the check; its report is the verdict.
  on(/Fresh eyes/, async (use) => {
    assert.ok((await use('review_report', { passes: true, summary: 'It reads like the owner wrote it.' })).ok);
  });
  await op('review_start', { draftId }, ws);
  await idle();
  run = runOf(run.id);
  assert.deepEqual([run.data.states.pick!.status, run.data.states['fresh-eyes']!.status, run.data.states['fresh-eyes']!.result!.verdict, run.data.at], ['done', 'done', 'pass', 'final']);
  assert.equal(studio.store.list('review', ws).find((r) => r.data.draftId === draftId)?.data.status, 'done');

  await op('version_final', { projectId: project.id, draftId }, ws);
  run = runOf(run.id);
  assert.deepEqual([run.data.status, run.data.at, run.data.states.final!.status], ['done', null, 'done']);
  assert.equal(studio.store.get('project', project.id).data.stage, 'done');
});

test('a check sends back once, the step it names runs again knowing why, then it passes', async () => {
  const ws = await workspace('Kiln');
  await own(ws, 'write-and-check', [agentStep('write', 'Write the thing.'), checkStep('look', 'write', 2)]);
  on(/Check it over \(look\)/, async (use) => {
    assert.ok((await use('step_verdict', { verdict: 'back', reason: 'The opening says nothing.' })).ok);
  });
  on(/Check it over \(look\)/, async (use) => {
    assert.ok((await use('step_verdict', { verdict: 'pass', reason: 'Better.' })).ok);
  });
  on(/Write the thing/, async (use) => {
    assert.match((await use('step_verdict', { verdict: 'pass', reason: 'Not mine to judge.' })).text, /not a check/);
  });
  const started = await op('run_start', { key: 'write-and-check', place: 'research' }, ws);
  await idle();
  const run = runOf(started.id);
  assert.deepEqual([run.data.status, run.data.states.look!.tries, run.data.states.look!.result!.verdict], ['done', 1, 'pass']);
  const writes = asked.filter((a) => a.includes('Write the thing.'));
  assert.equal(writes.length, 2);
  assert.match(writes[1]!, /“Check look” sent this back \(try 2 of 3\): The opening says nothing\./);
  assert.match(asked.find((a) => a.includes('Check it over (look)'))!, /End by calling step_verdict/);
});

test('a verdict is taken only from the turn of the running check: another thread, the person and a later turn are refused', async () => {
  const ws = await workspace('Brine');
  await own(ws, 'guarded-check', [agentStep('write', 'Write the guarded thing.'), checkStep('guard', 'write', 1)]);
  let checking!: () => void;
  const checkRuns = new Promise<void>((resolve) => { checking = resolve; });
  let sneaked!: (said: { ok: boolean; text: string }) => void;
  const sneak = new Promise<{ ok: boolean; text: string }>((resolve) => { sneaked = resolve; });
  // An agent busy in another thread, at the same time as the check, tries to give the check's verdict.
  on(/A turn somewhere else/, async (use) => {
    await checkRuns;
    sneaked(await use('step_verdict', { verdict: 'pass', reason: 'Looks fine from here.' }));
  });
  let runId = '';
  on(/Check it over \(guard\)/, async (use) => {
    checking();
    const other = await sneak;
    assert.equal(other.ok, false, 'an agent in another thread cannot give the verdict');
    assert.match(other.text, /No check is waiting for a verdict here/);
    assert.equal(runOf(runId).data.states.guard!.result?.verdict, undefined, 'nothing was recorded');
    // The person, through the app, has no turn to give it from.
    await assert.rejects(op('step_verdict', { verdict: 'pass', reason: 'I say so.' }, ws), /No check is waiting/);
    assert.ok((await use('step_verdict', { verdict: 'pass', reason: 'It holds up.' })).ok, 'the check\'s own turn gives it');
  });
  studio.agents.send({ workspaceId: ws, place: 'brand', text: 'A turn somewhere else.', attachments: [], provider: 'claude' });
  runId = (await op('run_start', { key: 'guarded-check', place: 'research' }, ws)).id;
  await idle();
  const run = runOf(runId);
  assert.deepEqual([run.data.status, run.data.states.guard!.result!.verdict, run.data.states.guard!.result!.reason], ['done', 'pass', 'It holds up.']);

  // Once the check has settled, a turn in its own thread can't give another.
  on(/Too late for it/, async (use) => {
    assert.match((await use('step_verdict', { verdict: 'back', reason: 'Changed my mind.' })).text, /No check is waiting/);
  });
  studio.agents.send({ workspaceId: ws, place: 'research', text: 'Too late for it.', attachments: [], provider: 'claude' });
  await idle();
  assert.equal(runOf(runId).data.states.guard!.result!.verdict, 'pass');
});

test('a check that keeps sending back fails once its tries run out, and one with no verdict fails', async () => {
  const ws = await workspace('Loaf');
  await own(ws, 'strict', [agentStep('write', 'Write it strictly.'), checkStep('look', 'write', 1)]);
  for (const reason of ['Still too long.', 'Too long again.']) on(/Check it over \(look\)/, async (use) => void await use('step_verdict', { verdict: 'back', reason }));
  const started = await op('run_start', { key: 'strict' }, ws);
  await idle();
  let run = runOf(started.id);
  assert.deepEqual([run.data.status, run.data.at, run.data.states.look!.status, run.data.states.look!.error], ['failed', 'look', 'failed', 'Too long again.']);
  assert.equal(asked.filter((a) => a.includes('Write it strictly.')).length, 2);

  // Try again: this time the check ends without a verdict.
  await op('step_run', { runId: run.id, stepId: 'look' }, ws);
  await idle();
  run = runOf(started.id);
  assert.deepEqual([run.data.status, run.data.states.look!.error], ['failed', NO_VERDICT]);
});

test('research starts Generate ideas: the ideas the agent saves are kept on the step, and keeping them answers the last step', async () => {
  const ws = await workspace('Pale Roast');
  const read = studio.store.write(person, 'Added a source', (w) => w.create('capture', {
    url: 'https://example.com/roaster/1', kind: 'post', platform: 'instagram', method: 'browser', status: 'read', capturedAt: new Date().toISOString(), account: 'roaster', title: 'By roaster',
  } as never, { workspaceId: ws })).id;
  on(/step 1 of 2 in the workflow Generate ideas/, async (use) => {
    const pitches = [
      { title: 'Why we roast on Mondays', topic: 'the weekly roast day', hook: 'Monday smells different in here.', angle: 'Walk through the one day a week the roaster runs.' },
      { title: 'The bean every roaster turned down', topic: 'a rejected green bean', hook: 'Six roasters passed on this sack.', angle: 'Follow one unloved lot from sack to cup.' },
    ];
    for (const pitch of pitches) {
      assert.ok((await use('concept_save', { idea: { platform: 'instagram', format: 'carousel', ...pitch, sketch: { kind: 'slides', lines: [{ label: '1', text: pitch.hook }] }, inspiredBy: [{ captureId: read, borrow: 'The close crop.' }], seenFormat: 'photo carousel' } })).ok);
    }
  });
  await op('research_start', { asks: [{ type: 'carousel', count: 2, note: '' }] }, ws);
  await idle();
  const run = studio.store.list('workflowRun', ws).find((r) => r.data.workflowKey === 'generate-ideas')!;
  assert.equal(studio.store.list('run', ws)[0]?.data.messageId, run.data.states.ideas!.messageId, 'the research record still follows the turn');
  const ideas = run.data.states.ideas!.result!.made.filter((m) => m.kind === 'concept');
  assert.equal(ideas.length, 2);
  assert.deepEqual([runOf(run.id).data.status, runOf(run.id).data.at], ['waiting', 'keep']);
  await op('concept_decide', { id: ideas[0]!.id, decision: 'keep' }, ws);
  assert.equal(runOf(run.id).data.status, 'waiting', 'one idea still waits');
  await op('concept_decide', { id: ideas[1]!.id, decision: 'reject', reason: 'Not us.' }, ws);
  assert.deepEqual([runOf(run.id).data.status, runOf(run.id).data.states.keep!.result!.made.map((m) => m.kind)], ['done', ['concept']]);
});

test('a studio step runs the studio action as the studio, and one that starts a job ends with it', async () => {
  const ws = await workspace('Elm');
  await own(ws, 'studio-steps', [
    { id: 'read', kind: 'studio', title: 'Read the workspace', says: 'The studio reads it.', action: { op: 'workspace_overview', settings: {} } },
    { id: 'slow', kind: 'studio', title: 'Make it slowly', says: 'The studio makes it.', action: { op: 'test_job', settings: {} } },
  ]);
  const started = await op('run_start', { key: 'studio-steps' }, ws);
  await new Promise((resolve) => setTimeout(resolve, 50));
  let run = runOf(started.id);
  assert.deepEqual(statuses(run.id), { read: 'done', slow: 'running' });
  const jobId = run.data.states.slow!.jobId!;
  assert.ok(jobId);
  studio.store.write({ type: 'system' }, 'Finished', (w) => w.update('job', jobId, { status: 'done' }));
  run = runOf(started.id);
  assert.deepEqual([run.data.status, statuses(run.id).slow], ['done', 'done']);
});

test('a workflow step starts a child run and waits for it', async () => {
  const ws = await workspace('Birch');
  await own(ws, 'with-child', [
    { id: 'creators', kind: 'workflow', title: 'Find creators', says: 'Runs Find creators.', workflow: 'find-creators' },
    agentStep('after', 'Sum up what was found.'),
  ]);
  const started = await op('run_start', { key: 'with-child' }, ws);
  await idle();
  const run = runOf(started.id);
  const child = studio.store.list('workflowRun', ws).find((r) => r.data.parent?.runId === run.id)!;
  assert.deepEqual([child.data.workflowKey, child.data.status, child.data.parent?.stepId], ['find-creators', 'done', 'creators']);
  assert.deepEqual(run.data.states.creators!.result!.made, [{ kind: 'workflowRun', id: child.id }]);
  assert.deepEqual([run.data.status, statuses(run.id).after], ['done', 'done']);
  assert.ok(asked.some((a) => a.includes('This is step 1 of 1 in the workflow Find creators')));
});

test('a person skips a step, runs from an earlier one, and a kept result stays', async () => {
  const ws = await workspace('Ash');
  await own(ws, 'three', [
    agentStep('one', 'Do the first thing.'),
    { id: 'ok', kind: 'you', title: 'Say it is fine', says: 'You say so.', ask: { asks: 'Is it fine?', answeredBy: [] } },
    agentStep('two', 'Do the second thing.'),
  ]);
  const started = await op('run_start', { key: 'three' }, ws);
  await idle();
  assert.deepEqual([runOf(started.id).data.status, runOf(started.id).data.at], ['waiting', 'ok']);
  await op('step_skip', { runId: started.id, stepId: 'ok' }, ws);
  await idle();
  assert.deepEqual(statuses(started.id), { one: 'done', ok: 'skipped', two: 'done' });
  assert.equal(runOf(started.id).data.status, 'done');

  await op('step_keep', { runId: started.id, stepId: 'one' }, ws);
  const firsts = asked.filter((a) => a.includes('Do the first thing.')).length;
  await op('step_run_from', { runId: started.id, stepId: 'one' }, ws);
  assert.deepEqual([runOf(started.id).data.status, runOf(started.id).data.at], ['waiting', 'ok'], 'the kept step stays done, the run waits again');
  assert.equal(asked.filter((a) => a.includes('Do the first thing.')).length, firsts);
  await op('step_answer', { runId: started.id, stepId: 'ok', answer: 'Yes, fine.' }, ws);
  await idle();
  assert.deepEqual([runOf(started.id).data.status, runOf(started.id).data.states.ok!.result!.text], ['done', 'Yes, fine.']);
  await assert.rejects(op('step_answer', { runId: started.id, stepId: 'ok', answer: 'Again' }, ws), /not going|not waiting/);
});

test('a stopped run starts nothing more', async () => {
  const ws = await workspace('Oak');
  await own(ws, 'stoppable', [{ id: 'wait', kind: 'you', title: 'Wait', says: 'You.', ask: { asks: 'Go on?', answeredBy: [] } }, agentStep('later', 'Never asked.')]);
  const started = await op('run_start', { key: 'stoppable' }, ws);
  await op('run_stop', { id: started.id }, ws);
  assert.equal(runOf(started.id).data.status, 'stopped');
  await assert.rejects(op('step_answer', { runId: started.id, stepId: 'wait' }, ws), /not waiting|not going/);
  assert.ok(!asked.some((a) => a.includes('Never asked.')));
});

test('after a restart, a turn that had ended is read from its reply, and a lost one fails', async () => {
  const there = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-restart-'));
  const first = await createStudio({ home: there, port: 0, drivers: [] });
  const system = { type: 'system' } as const;
  const ids = first.store.write(system, 'Set up', (w) => {
    const ws = w.create('workspace', { name: 'Restart' }, { workspaceId: null }).id;
    const steps: Step[] = [agentStep('a', 'First.'), { id: 'b', kind: 'you', title: 'Then you', says: 'You.', ask: { asks: 'Go on?', answeredBy: [] } }];
    const thread = (status: 'idle' | 'working') => w.create('thread', { place: 'research', title: 'x', status, provider: 'claude', model: 'm1', effort: 'low' }, { workspaceId: ws }).id;
    const ended = thread('idle');
    const lost = thread('working');
    const ask = (threadId: string) => w.create('message', { threadId, role: 'user', parts: [{ type: 'text', text: 'Go.' }] }, { workspaceId: ws }).id;
    const endedAsk = ask(ended);
    w.create('message', { threadId: ended, role: 'agent', parts: [{ type: 'text', text: 'Found three.' }] }, { workspaceId: ws });
    const lostAsk = ask(lost);
    const run = (messageId: string) => w.create('workflowRun', {
      workflowKey: 'x-run', title: 'X', steps, target: { workspaceId: ws }, status: 'running', at: 'a',
      states: { a: { status: 'running', tries: 0, messageId }, b: { status: 'todo', tries: 0 } },
    }, { workspaceId: ws }).id;
    return { ws, ended: run(endedAsk), lost: run(lostAsk) };
  });
  await first.close();
  const second = await createStudio({ home: there, port: 0, drivers: [] });
  try {
    const read = (id: string) => second.store.get('workflowRun', id).data;
    assert.deepEqual([read(ids.lost).status, read(ids.lost).states.a!.status, read(ids.lost).states.a!.error], ['failed', 'failed', RESTARTED]);
    assert.deepEqual([read(ids.ended).states.a!.status, read(ids.ended).states.a!.result!.text], ['done', 'Found three.']);
    await second.listen();
    assert.deepEqual([read(ids.ended).status, read(ids.ended).at], ['waiting', 'b'], 'once listening, it carries on to the next step');
  } finally {
    await second.close();
    fs.rmSync(there, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('a by-format step starts the making workflow that fits the piece, and the piece follows that run', async () => {
  const ws = await workspace('Cedar');
  const project = await piece(ws, 'carousel', 'instagram');
  await own(ws, 'make-it', [{ id: 'make', kind: 'workflow', title: 'Make it', says: 'Runs the making workflow that fits.', workflow: 'by-format' }]);
  const started = await op('run_start', { key: 'make-it', projectId: project.id }, ws);
  await idle();
  const child = studio.store.list('workflowRun', ws).find((r) => r.data.parent?.runId === started.id)!;
  assert.deepEqual([child.data.workflowKey, child.data.status, child.data.at], ['carousel', 'waiting', 'pick']);
  assert.equal(studio.store.get('project', project.id).data.runId, child.id);
  assert.deepEqual([runOf(started.id).data.status, statuses(started.id).make], ['running', 'running'], 'the parent waits on its child');
});

test('a piece no run is moving still moves along when the person works on it by hand', async () => {
  const ws = await workspace('Spruce');
  const project = await piece(ws, 'carousel', 'instagram');
  await op('board_add', { projectId: project.id, items: [{ kind: 'sticky', text: 'Start with the crack.' }] }, ws);
  assert.equal(studio.store.get('project', project.id).data.stage, 'board');
  assert.equal(studio.store.get('project', project.id).data.runId, undefined);
});

test('a piece can follow another making workflow that fits it, and its next step starts a run of that one', async () => {
  const ws = await workspace('Larch');
  const project = await piece(ws, 'text_post', 'linkedin');
  await op('board_build', { projectId: project.id }, ws);
  await idle();
  const first = studio.runner.runOf(studio.store.get('project', project.id))!;
  assert.equal(first.data.workflowKey, 'text-post');
  await op('workflow_clone', { workspaceId: ws, key: 'text-post', newKey: 'text-post-short', title: 'Short text post' }, ws);
  await assert.rejects(op('piece_workflow', { projectId: project.id, key: 'text-post-short' }, ws), /Stop it first/, 'not while a run is making it');
  await assert.rejects(op('piece_workflow', { projectId: project.id, key: 'short-video' }, ws), /doesn’t make a piece like this one/);
  await op('run_stop', { id: first.id }, ws);
  await op('piece_workflow', { projectId: project.id, key: 'text-post-short' }, ws);
  assert.equal(studio.store.get('project', project.id).data.workflowKey, 'text-post-short');
  await op('board_build', { projectId: project.id }, ws);
  await idle();
  const next = studio.runner.runOf(studio.store.get('project', project.id))!;
  assert.notEqual(next.id, first.id);
  assert.deepEqual([next.data.workflowKey, next.data.status, next.data.at], ['text-post-short', 'waiting', 'notes']);
});
