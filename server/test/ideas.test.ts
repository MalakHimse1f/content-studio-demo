// Ideas are never pitched twice, a no and its reason reach every agent, and what agents save can be taken back.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { approvedThisMonth, monthCommitted } from '@studio/shared/spending';
import { coversServer } from '../src/agents/paid.ts';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

const opened: SessionSpec[] = [];
const prompts: string[] = [];
const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec) {
    opened.push(spec);
    return {
      alive: true, resumed: false,
      turn: async (input) => (prompts.push(input.text), { reason: 'done' }),
      interrupt: async () => {}, configure: async () => true, close: async () => {},
    };
  },
};

let studio: Studio;
let base: string;
let home: string;
let ws: string;
let outside: Client;

const op = async (name: string, input: unknown, workspaceId: string | null = ws) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const call = async (name: string, args: Record<string, unknown>) => {
  const reply = await outside.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
  const text = reply.content[0]?.text ?? '';
  return { ok: !reply.isError, text, result: reply.isError ? null : JSON.parse(text) };
};
const idea = (title: string, hook: string, extra: Record<string, unknown> = {}) => ({
  platform: 'instagram', format: 'carousel', title, hook, angle: 'Show the work behind the product.', sketch: { kind: 'slides', lines: [{ label: '1', text: hook }] }, ...extra,
});
const ask = async (text: string) => {
  const { threadId } = (await op('agent_ask', { text, place: 'backlog' })).result;
  await studio.agents.settled(threadId);
  return threadId as string;
};

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await op('workspace_create', { name: 'Fernway' }, null)).result.id;
  outside = new Client({ name: 'outside', version: '1' });
  await outside.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${studio.config.agentToken}` } } }));
});
after(async () => {
  await outside.close();
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the same idea is not pitched twice, and strong needs real evidence', async () => {
  const first = await op('concept_save', { idea: idea('Why our cedar boards rest a whole summer', 'These boards have not been touched since May.') });
  assert.ok(first.ok, first.error);
  const again = await op('concept_save', { idea: idea('Why cedar boards rest all summer', 'Nobody has touched these boards since May.') });
  assert.equal(again.ok, false);
  assert.match(again.error!, /too close/);
  assert.ok((await op('concept_save', { idea: idea('Why cedar boards rest all summer', 'Nobody has touched these boards since May.', { distinctFrom: 'Filmed as a time-lapse of one board.' }) })).ok);
  const boast = await op('concept_save', { idea: idea('A loud claim about paddles', 'This paddle weighs less than a loaf.', { strength: 'strong' }) });
  assert.equal(boast.ok, false);
  assert.match(boast.error!, /two real sources/);
  assert.equal((await op('concept_save', { idea: idea('Borrowing from nowhere', 'We copied a thing that is not there.', { inspiredBy: [{ captureId: 'nothing', borrow: 'x' }] }) })).ok, false);
});

test('keeping an idea starts a piece, turning it down removes it, and the reason reaches agents', async () => {
  const made = (await op('concept_save', { idea: idea('Five knots every paddler gets wrong', 'You are tying this one backwards.') })).result;
  await op('concept_decide', { id: made.id, decision: 'keep' });
  const piece = () => studio.store.list('project', ws).find((p) => p.data.conceptId === made.id);
  assert.equal(piece()?.data.stage, 'todo');
  await op('concept_decide', { id: made.id, decision: 'reject', reason: 'We never talk down to customers.' });
  assert.equal(piece(), undefined);

  const threadId = await ask('Anything new?');
  assert.match(opened.at(-1)!.instructions, /Five knots every paddler gets wrong[\s\S]*never talk down/);
  const later = (await op('concept_save', { idea: idea('Unboxing the winter repair kit', 'Everything a cracked hull needs fits in here.') })).result;
  await op('concept_decide', { id: later.id, decision: 'reject', reason: 'Unboxings feel like ads.' });
  assert.equal(await ask('And now?'), threadId);
  assert.match(prompts.at(-1)!, /Unboxings feel like ads/);
  const listed = await call('concepts_list', { workspaceId: ws });
  assert.ok(listed.result.some((c: any) => c.status === 'rejected' && c.reason === 'Unboxings feel like ads.'));

  await op('agent_clear', { threadId });
  assert.ok(studio.store.get('thread', threadId).data.clearedAt);
});

test('a note an agent changes in place keeps its identity', async () => {
  const mine = (await op('note_save', { text: 'Keep captions short.' })).result;
  const widened = (await call('note_save', { id: mine.id, scope: 'everyone', workspaceId: ws })).result;
  assert.equal(widened.id, mine.id);
  assert.equal(studio.store.get('note', mine.id).workspaceId, null);
  await call('note_save', { id: mine.id, scope: 'workspace', workspaceId: ws });
  assert.equal(studio.store.get('note', mine.id).workspaceId, ws);
});

test('an agent working from outside asks to spend, is told how to hear back, and old approvals lapse', async () => {
  const asked = await call('estimate_propose', { workspaceId: ws, title: 'Two product photos', items: [{ label: 'photo', count: 2, unitCost: 4 }], tool: 'Artlist', uses: ['generate_image'], unit: 'credits' });
  assert.ok(asked.ok, asked.text);
  assert.match(asked.result.next, /read .*approved/);
  assert.ok((await op('estimate_decide', { estimateId: asked.result.estimateId, approve: true })).ok);
  const doc = studio.store.get('estimate', asked.result.estimateId);
  assert.ok(approvedThisMonth(doc));
  const nextMonth = new Date(Date.now() + 40 * 86_400_000);
  assert.ok(!approvedThisMonth(doc, nextMonth));
  assert.equal(monthCommitted([doc], ws, 'credits'), 8);
  assert.equal(monthCommitted([doc], ws, 'credits', nextMonth), 0);
});

test('an approval for one service never covers another with a similar name', () => {
  assert.ok(coversServer('Artlist', 'claude_ai_Artlist'));
  assert.ok(coversServer('claude_ai_Artlist', 'claude_ai_Artlist'));
  assert.ok(!coversServer('Art', 'claude_ai_Artlist'));
  assert.ok(!coversServer('Artlist', 'claude_ai_Artlist_Pro'));
});
