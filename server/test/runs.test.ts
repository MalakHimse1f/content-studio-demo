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
      turn: async (_input, emit) => {
        const work = during;
        during = null;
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
    assert.match((await use('concept_save', { idea: idea('A rambling opening', 'And another thing about it. '.repeat(8)) })).text, /under 160/);
    assert.match((await use('concept_save', { idea: idea('Labelled angle', 'Short hook here.', { angle: 'Pillar: Teach. Show it.' }) })).text, /in `pillar`/);
    assert.match((await use('concept_save', { idea: idea('Mending a split gunwale', 'That crack is not the end of it.') })).text, /without a real example/);
    const inspiredBy = [{ captureId: a, borrow: 'Show the damaged section before showing the repair.' }];
    assert.ok((await use('concept_save', { idea: idea('Mending a split gunwale', 'That crack is not the end of it.', { trendId: trend.id, inspiredBy, seenFormat: 'Before and after carousel' }) })).ok);
    return 'done';
  };
  const run = (await op('research_start', {}, ws)).result;
  // The first run is a full run like any other.
  assert.deepEqual([run.status, run.firstIdea], ['running', false]);
  assert.match(studio.store.get('message', run.messageId).data.prompt, /Find new ideas for Fernway: 1 text posts; 1 image; 1 carousel; 1 short form video/);
  await studio.agents.settled(run.threadId);
  assert.match(again, /already running/);
  const [made] = studio.store.list('concept', ws);
  const [pattern] = studio.store.list('trend', ws);
  assert.deepEqual([made!.data.runId, pattern!.data.runId, made!.data.trendId], [run.id, run.id, pattern!.id]);
  const done = studio.store.get('run', run.id).data;
  assert.deepEqual([done.status, done.summary], ['done', 'Found one pattern and pitched from it.']);

  const next = (await op('research_start', {}, ws)).result;
  assert.equal(next.firstIdea, false);
  assert.match(studio.store.get('message', next.messageId).data.prompt, /Find new ideas for Fernway/);
  await studio.agents.settled(next.threadId);
});

test('a run that fails says so, and a later request is not counted as research', async () => {
  const ws = await workspace('Loaf');
  during = async () => 'failed';
  const run = (await op('research_start', { prompt: 'Winter gifts', trigger: 'ask' }, ws)).result;
  await studio.agents.settled(run.threadId);
  assert.equal(studio.store.get('run', run.id).data.status, 'failed');
  during = async (use) => (await use('concept_save', { idea: idea('Wrapping a loaf for a friend', 'It is still warm.') }), 'done');
  const { threadId } = (await op('agent_ask', { text: 'One more idea.', place: 'backlog', workspaceId: ws }, ws)).result;
  await studio.agents.settled(threadId);
  assert.equal(studio.store.list('concept', ws).find((c) => c.workspaceId === ws)!.data.runId, null);
});

test('making from a style: the brief steers it, the piece lands kept with a draft task, and only one is made', async () => {
  const ws = await workspace('Kiln');
  assert.match((await op('make_start', { style: 'no-such-style' }, ws)).error ?? '', /no style called/);
  let saved: any;
  let second = '';
  let drafted: any;
  during = async (use) => {
    // No real example is needed when the person said what they want.
    saved = (await use('concept_save', { idea: idea('Three glazes we stopped using', 'We binned three glazes this year.', { platform: 'instagram', format: 'carousel' }) })).result;
    second = (await use('concept_save', { idea: idea('Another carousel', 'A different opening line.') })).text;
    drafted = (await use('draft_save', { projectId: saved.projectId, draft: { note: 'Follows Carousels and image posts.', caption: 'Three glazes, gone.', frames: [{ headline: 'We binned three glazes', picture: 'Three test tiles on a bench.' }, { headline: 'Here is why', picture: 'A crazed glaze, close up.' }] } })).result;
    return 'done';
  };
  const run = (await op('make_start', { style: 'carousels', prompt: 'Slide 1: we binned three glazes. Slide 2: why. Slide 3: what replaced them.' }, ws)).result;
  assert.deepEqual([run.status, run.style], ['running', { key: 'carousels', title: 'Carousels and image posts' }]);
  const asked = studio.store.get('message', run.messageId).data.prompt;
  assert.match(asked, /in the style “Carousels and image posts”/);
  assert.match(asked, /playbook_get carousels/);
  assert.match(asked, /Slide 1: we binned three glazes/);
  assert.match(asked, /A detailed brief/);
  assert.match(asked, /A short ask/);
  await studio.agents.settled(run.threadId);
  assert.ok(saved, 'the piece was saved');
  assert.equal(saved.status, 'accepted');
  assert.equal(saved.seenFormat, 'Carousels and image posts');
  assert.match(saved.next, /draft_save/);
  assert.match(saved.next, /playbook_get carousels/);
  assert.match(second, /already saved/);
  assert.ok(drafted, 'its draft was written');
  const project = studio.store.get('project', saved.projectId);
  assert.deepEqual([project.data.conceptId, project.data.stage], [saved.id, 'draft']);
  assert.equal(studio.store.get('run', run.id).data.status, 'done');
});

test('a short ask carries no brief, and still names the style and the research to do', async () => {
  const ws = await workspace('Ferry');
  during = async () => 'done';
  const run = (await op('make_start', { style: 'text-posts' }, ws)).result;
  const asked = studio.store.get('message', run.messageId).data.prompt;
  assert.match(asked, /They gave no brief beyond the style/);
  assert.match(asked, /concepts_list/);
  assert.match(asked, /schedule_get/);
  assert.doesNotMatch(asked, /—/);
  await studio.agents.settled(run.threadId);
  assert.match((await op('make_start', { style: 'text-posts', prompt: 'x' }, ws)).result?.status ?? '', /running/);
});

test('making from a style can take an idea already waiting, never one turned down', async () => {
  const ws = await workspace('Mill');
  const waiting = (await op('concept_save', { workspaceId: ws, idea: idea('Flour by the sack', 'Forty kilos, one week.') }, ws)).result;
  const refused = (await op('concept_save', { workspaceId: ws, idea: idea('Rye that went wrong', 'It never rose.') }, ws)).result;
  await op('concept_decide', { id: refused.id, decision: 'reject', reason: 'Not about failures' }, ws);
  let fromRefused: any;
  let adopted: any;
  during = async (use) => {
    fromRefused = (await use('concept_save', { id: refused.id, idea: { angle: 'Show what went wrong with the rye and what changed.' } })).result;
    adopted = (await use('concept_save', { id: waiting.id, idea: { angle: 'Follow one sack from delivery to the last loaf.' } })).result;
    return 'done';
  };
  const run = (await op('make_start', { style: 'carousels' }, ws)).result;
  await studio.agents.settled(run.threadId);
  assert.equal(fromRefused.status, 'rejected');
  assert.equal(fromRefused.projectId, undefined);
  assert.deepEqual([adopted.status, adopted.runId], ['accepted', run.id]);
  assert.match(adopted.next, /draft_save/);
  assert.equal(studio.store.get('project', adopted.projectId).data.conceptId, waiting.id);
});
