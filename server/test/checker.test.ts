// Who checks finished work: a step set to the person's choice for checks goes to a second agent only when the
// person picked that agent for the brand. Two pretend agents stand in for two connected ones; nothing real is called.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { Step } from '@studio/shared/domain';
import { BUILTIN_WORKFLOWS, checkerOf } from '@studio/shared/workflows';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string }>;

/** Every turn, with the agent that took it. */
let turns: Array<{ by: string; text: string }> = [];
/** What a write turn does before it ends, used once. */
let whileWriting: (() => Promise<unknown>) | null = null;
/** The verdicts the next checks give, in order; a pass when there is none left. */
let verdicts: Array<'pass' | 'back'> = [];

function pretend(id: 'claude' | 'codex'): AgentDriver {
  return {
    id, label: id === 'claude' ? 'Claude' : 'Codex',
    probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
    async open(spec: SessionSpec) {
      return {
        alive: true, resumed: false,
        turn: async (input) => {
          turns.push({ by: id, text: input.text });
          if (/Write it/.test(input.text) && whileWriting) { const work = whileWriting; whileWriting = null; await work(); }
          if (!/Check it over/.test(input.text)) return { reason: 'done' };
          const client = new Client({ name: 'agent', version: '1' });
          await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${spec.mcp.key}` } } }));
          const use: Use = async (name, args) => {
            const reply = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
            return { ok: !reply.isError, text: reply.content[0]?.text ?? '' };
          };
          try {
            assert.ok((await use('step_verdict', { verdict: verdicts.shift() ?? 'pass', reason: 'Looked at it.' })).ok);
            // The choice is the person's: an agent cannot make it.
            const brand = studio.store.list('workspace')[0]!;
            const tried = await use('workspace_update', { id: brand.id, patch: { checkBy: 'codex' } });
            assert.ok(!tried.ok, 'an agent cannot choose who checks');
          } finally {
            await client.close();
          }
          return { reason: 'done' };
        },
        interrupt: async () => {}, configure: async () => true, close: async () => {},
      };
    },
  };
}

let studio: Studio;
let base: string;
let home: string;
const person = { type: 'user' } as const;
const op = (name: string, input: unknown, workspaceId: string | null) =>
  studio.registry.call(name, input, { ...studio.services, actor: person, workspaceId, threadId: null }) as Promise<any>;

async function idle() {
  for (let i = 0; i < 200; i++) {
    await Promise.all(studio.store.list('thread').map((t) => studio.agents.settled(t.id)));
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (!studio.agents.busy()) return;
  }
  throw new Error('The agents never went quiet.');
}

const STEPS: Step[] = [
  { id: 'write', kind: 'agent', title: 'Write', says: 'Writes it.', instructions: 'Write it.' },
  { id: 'look', kind: 'check', title: 'Look', says: 'Looks it over.', instructions: 'Check it over.', backTo: 'write', tries: 2, model: 'other-agent' },
];
const own = (ws: string) => op('workflow_save', { workspaceId: ws, key: 'write-and-look', title: 'Write and look', purpose: 'For a test.', shelf: 'research', steps: STEPS }, ws);
const choose = (ws: string, checkBy: string) => op('workspace_update', { id: ws, patch: { checkBy } }, ws);

/** Runs the workflow on Claude and says which agent took each turn. */
async function run(ws: string) {
  turns = [];
  const started = await op('run_start', { key: 'write-and-look', place: 'research', provider: 'claude' }, ws);
  await idle();
  const done = studio.runner.get(started.id);
  assert.equal(done.data.status, 'done');
  return { who: turns.map((t) => `${/Check it over/.test(t.text) ? 'look' : 'write'}:${t.by}`), used: done.data.states.look?.used?.provider };
}

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-checker-'));
  studio = await createStudio({ home, port: 0, drivers: [pretend('claude'), pretend('codex')] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('only the agent the person chose, connected, and not the maker, is ever a second agent', () => {
  const both = ['claude', 'codex'];
  assert.equal(checkerOf('', 'claude', both), null, 'not chosen yet');
  assert.equal(checkerOf(undefined, 'claude', both), null, 'a brand saved before the choice existed');
  assert.equal(checkerOf('same', 'claude', both), null);
  assert.equal(checkerOf('codex', 'claude', both), 'codex');
  assert.equal(checkerOf('codex', 'codex', both), null, 'it made the work itself');
  assert.equal(checkerOf('codex', 'claude', ['claude']), null, 'the chosen agent is not connected');
  assert.equal(checkerOf('antigravity', 'claude', both), null, 'never some other agent in its place');
});

test('the shipped checks follow the choice: fresh eyes is set to it and nothing else names an agent', () => {
  const steps = BUILTIN_WORKFLOWS.flatMap((w) => w.steps);
  assert.ok(steps.some((s) => s.id === 'fresh-eyes' && s.model === 'other-agent'));
  assert.ok(steps.every((s) => !s.model || s.model === 'other-agent'), 'no shipped step is tied to one agent');
});

test('with two agents connected a check stays with the default agent until the person picks another', async () => {
  const ws = (await op('workspace_create', { name: 'Fernway' }, null)).id as string;
  await own(ws);
  assert.equal(studio.store.get('workspace', ws).data.checkBy, '', 'a brand starts with no choice made');

  assert.deepEqual(await run(ws), { who: ['write:claude', 'look:claude'], used: 'claude' }, 'not chosen yet: the default agent checks');
  await choose(ws, 'same');
  assert.deepEqual(await run(ws), { who: ['write:claude', 'look:claude'], used: 'claude' }, 'chosen: the same agent');
  await choose(ws, 'codex');
  assert.deepEqual(await run(ws), { who: ['write:claude', 'look:codex'], used: 'codex' }, 'chosen: the second agent');

  // Sent back once: the work is redone by its maker, and the second look goes to the chosen agent again.
  verdicts = ['back', 'pass'];
  assert.deepEqual((await run(ws)).who, ['write:claude', 'look:codex', 'write:claude', 'look:codex']);
});

test('a run already going follows the choice as it stands when its check starts', async () => {
  const ws = studio.store.list('workspace').find((w) => w.data.name === 'Fernway')!.id;
  // Started while a second agent was chosen; the person takes that back before the check runs.
  whileWriting = () => choose(ws, 'same');
  assert.deepEqual((await run(ws)).who, ['write:claude', 'look:claude'], 'the old run does not send it to the second agent');
  // And the other way round: chosen while the run was going.
  whileWriting = () => choose(ws, 'codex');
  assert.deepEqual((await run(ws)).who, ['write:claude', 'look:codex']);
});

test('a copy of the workflow in another brand follows that brand\'s own choice', async () => {
  const from = studio.store.list('workspace').find((w) => w.data.name === 'Fernway')!.id;
  const to = (await op('workspace_create', { name: 'Corner Loaf' }, null)).id as string;
  await op('workflow_copy', { workspaceId: from, key: 'write-and-look', toWorkspaceId: to }, from);
  assert.equal(studio.store.get('workspace', from).data.checkBy, 'codex');
  assert.deepEqual((await run(to)).who, ['write:claude', 'look:claude'], 'Fernway chose a second agent; Corner Loaf did not');
  await choose(to, 'codex');
  assert.deepEqual((await run(to)).who, ['write:claude', 'look:codex']);
});
