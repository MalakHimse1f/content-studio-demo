// A research run holds what that one request read and pitched, and never looks busy after it has ended.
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
/** What the pretend agent does during its next turn. */
let during: ((use: Use) => Promise<'done' | 'failed'>) | null = null;

const connect = async (key: string) => {
  const client = new Client({ name: 'agent', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  const use: Use = async (name, args) => {
    const reply = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
    const text = reply.content[0]?.text ?? '';
    return { ok: !reply.isError, text, result: reply.isError ? null : JSON.parse(text) };
  };
  return { client, use };
};

const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec: SessionSpec) {
    return {
      alive: true, resumed: false,
      turn: async (input, emit) => {
        // The scripted work is the pitching turn's: the two turns before it only read.
        const reading = /This is step [12] of 4 in the workflow Generate ideas/.test(input.text);
        const work = reading ? null : during;
        if (work) during = null;
        if (!work) return { reason: 'done' };
        const { client, use } = await connect(spec.mcp.key);
        try {
          const how = await work(use);
          if (how === 'failed') return { reason: 'failed', error: 'The model went away.', kind: 'other' };
          emit({ type: 'text', block: 'end', delta: 'Found one pattern and pitched from it.' });
          return { reason: 'done' };
        } finally {
          await client.close();
        }
      },
      interrupt: async () => {}, configure: async () => true, close: async () => {},
    };
  },
};

let studio: Studio;
/** Research is three turns now: it is over when its record says so, not when the first turn ends. */
const over = async (research: { id: string; threadId: string }) => {
  for (let n = 0; n < 400; n++) {
    await studio.agents.settled(research.threadId);
    if (studio.store.get('run', research.id).data.status !== 'running') return;
    await new Promise((done) => setTimeout(done, 5));
  }
};

let base: string;
let home: string;

const op = async (name: string, input: unknown, workspaceId: string | null) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const workspace = async (name: string) => (await op('workspace_create', { name }, null)).result.id as string;
const source = (ws: string, account: string) => studio.store.write({ type: 'user' }, 'Added a source', (w) => w.create('capture', {
  url: `https://example.com/${account}/${Math.random()}`, kind: 'video', platform: 'tiktok', method: 'video-tool', status: 'read', capturedAt: new Date().toISOString(), account, title: `By ${account}`,
  analysis: { hook: 'A cold open on the broken part.', beats: [{ from: 0, to: 3, what: 'The break, close up.' }] },
} as never, { workspaceId: ws })).id;
const idea = (title: string, hook: string, extra: Record<string, unknown> = {}) => ({
  platform: 'instagram', format: 'carousel', title, topic: title, hook, angle: 'Show the work behind the product.', sketch: { kind: 'slides', lines: [{ label: '1', text: hook }] }, ...extra,
});

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('what a run reads and pitches is kept with it, and it ends with the agent’s report', async () => {
  const ws = await workspace('Fernway');
  const [a, b] = [source(ws, 'ana'), source(ws, 'ben')];
  let again = '';
  during = async (use) => {
    again = (await op('research_start', {}, ws)).error ?? '';
    assert.match((await use('trend_save', { name: 'Repairs', direction: 'steady', note: 'Both open on the damage.', captureIds: [a, a] })).text, /two different posts/);
    const trend = (await use('trend_save', { name: 'Repairs', direction: 'steady', note: 'Both open on the damage.', captureIds: [a, b] })).result;
    assert.match((await use('trend_save', { id: trend.id, name: 'Showing Broken Things Before Repairs', direction: 'steady', note: 'Both open on the damage.', captureIds: [a, b] })).text, /Not saved/);
    const corrected = (await use('trend_save', { id: trend.id, name: 'Damage first', direction: 'steady', note: 'Both open on the damage.', captureIds: [a, b] })).result;
    assert.deepEqual([corrected.id, corrected.name], [trend.id, 'Damage first']);
    await use('trend_save', { id: trend.id, name: 'Repairs', direction: 'steady', note: 'Both open on the damage.', captureIds: [a, b] });
    assert.match((await use('concept_save', inFormat({ idea: idea('A rambling opening', 'And another thing about it. '.repeat(8)) }))).text, /under 160/);
    assert.match((await use('concept_save', inFormat({ idea: idea('Labelled angle', 'Short hook here.', { angle: 'Pillar: Teach. Show it.' }) }))).text, /in `pillar`/);
    assert.match((await use('concept_save', inFormat({ idea: idea('Mending a split gunwale', 'That crack is not the end of it.') }))).text, /without a real example/);
    const inspiredBy = [{ captureId: a, borrow: 'Show the damaged section before showing the repair.' }];
    assert.ok((await use('concept_save', inFormat({ idea: idea('Mending a split gunwale', 'That crack is not the end of it.', { trendId: trend.id, inspiredBy, seenFormat: 'Before and after carousel' }) }))).ok);
    return 'done';
  };
  const run = (await op('research_start', {}, ws)).result;
  // The first run is a full run like any other.
  assert.deepEqual([run.status, run.firstIdea], ['running', false]);
  assert.match(studio.store.get('message', run.messageId).data.prompt, /settle who to learn from. They want 1 text posts; 1 image; 1 carousel; 1 short form video/);
  await over(run);
  assert.match(again, /already running/);
  const [made] = studio.store.list('concept', ws);
  const [pattern] = studio.store.list('trend', ws);
  assert.deepEqual([made!.data.runId, pattern!.data.runId, made!.data.trendId], [run.id, run.id, pattern!.id]);
  const done = studio.store.get('run', run.id).data;
  assert.deepEqual([done.status, done.summary], ['done', 'Found one pattern and pitched from it.']);

  const next = (await op('research_start', {}, ws)).result;
  assert.equal(next.firstIdea, false);
  assert.match(studio.store.get('message', next.messageId).data.prompt, /Before any idea is pitched for Fernway/);
  await over(next);
});

test('a run that fails says so, and a later request is not counted as research', async () => {
  const ws = await workspace('Loaf');
  during = async () => 'failed';
  const run = (await op('research_start', { prompt: 'Winter gifts', trigger: 'ask' }, ws)).result;
  await over(run);
  assert.equal(studio.store.get('run', run.id).data.status, 'failed');
  during = async (use) => (await use('concept_save', inFormat({ idea: idea('Wrapping a loaf for a friend', 'It is still warm.') })), 'done');
  const { threadId } = (await op('agent_ask', { text: 'One more idea.', place: 'backlog', workspaceId: ws }, ws)).result;
  await studio.agents.settled(threadId);
  assert.equal(studio.store.list('concept', ws).find((c) => c.workspaceId === ws)!.data.runId, null);
});
