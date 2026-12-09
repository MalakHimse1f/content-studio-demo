// The strategy changes only when the person says, voice rules reach every agent, and nothing about others is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { planText } from '@studio/shared/strategy';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { inFormat } from './inFormat.ts';

const opened: SessionSpec[] = [];
const prompts: string[] = [];
const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec) {
    opened.push(spec);
    return { alive: true, resumed: false, turn: async (input) => (prompts.push(input.text), { reason: 'done' }), interrupt: async () => {}, configure: async () => true, close: async () => {} };
  },
};

let studio: Studio;
let base: string;
let home: string;
const clients: Client[] = [];

const cookie = () => `studio_${studio.port()}=${studio.config.webToken}`;
const op = async (name: string, input: unknown, workspaceId: string | null) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: cookie(), 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const connect = async (key: string) => {
  const client = new Client({ name: `agent-${clients.length}`, version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  clients.push(client);
  return async (name: string, args: Record<string, unknown>) => {
    const reply = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
    const text = reply.content[0]?.text ?? '';
    return { ok: !reply.isError, text, result: reply.isError ? null : JSON.parse(text) };
  };
};
/** An agent working in the app, asked from `place`. */
const inside = async (ws: string, place: string) => {
  const { threadId } = (await op('agent_ask', { text: 'Please.', place, workspaceId: ws }, ws)).result;
  await studio.agents.settled(threadId);
  return connect(opened.at(-1)!.mcp.key);
};
const workspace = async (name: string) => (await op('workspace_create', { name }, null)).result.id as string;
const account = async (ws: string, name: string) => (await op('account_save', { account: { type: 'brand', name } }, ws)).result.id as string;
const plan = (accountId: string, teach = 60) => ({
  goal: 'Grow subscriptions by teaching people to brew.',
  pillars: [{ name: 'Teach brewing', share: teach }, { name: 'Show the making', share: 100 - teach }],
  cadence: [{ accountId, platform: 'instagram', perWeek: 4, formats: ['carousel'], reason: 'What the team can make.' }],
  roles: [{ accountId, text: 'Teaches' }],
});
const change = { kind: 'rewrite', what: 'More teaching', reason: 'The teaching posts read this month were saved far more.' };

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  for (const client of clients) await client.close();
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('an agent drafts the strategy and only the person locks it', async () => {
  const ws = await workspace('Fernway');
  const brand = await account(ws, 'Fernway Coffee');
  const use = await connect(studio.config.agentToken);
  assert.match((await use('strategy_draft', { workspaceId: ws, ...plan(brand), pillars: [{ name: 'Teach', share: 70 }] })).text, /add to 100/);
  assert.match((await use('strategy_draft', { workspaceId: ws, ...plan('acct_nobody') })).text, /accounts that exist/);
  // What shows on the card stays short; the evidence has its own place.
  const wordy = { name: 'Teach', share: 100, note: 'Because the numbers say so. '.repeat(8) };
  assert.equal((await use('strategy_draft', { workspaceId: ws, ...plan(brand), pillars: [wordy] })).ok, false);
  assert.match((await use('strategy_propose', { workspaceId: ws, summary: 'More teaching', changes: [change], next: plan(brand, 70) })).text, /Nothing is locked/);
  const draft = (await use('strategy_draft', { workspaceId: ws, ...plan(brand) })).result;
  assert.deepEqual([draft.version, draft.locked], [1, false]);
  assert.match((await use('workspace_overview', { workspaceId: ws })).result.strategyStatus, /not locked/);
  assert.equal((await use('workspace_overview', { workspaceId: ws })).result.strategy, null);
  assert.equal((await use('strategy_lock', { id: draft.id, rev: draft.rev })).ok, false);
  const again = (await use('strategy_draft', { workspaceId: ws, ...plan(brand, 50) })).result;
  assert.equal(again.id, draft.id);
  assert.match((await op('strategy_lock', { id: draft.id, rev: draft.rev }, ws)).error!, /changed while/);
  assert.ok((await op('strategy_lock', { id: draft.id, rev: again.rev }, ws)).ok);
  assert.match((await use('strategy_draft', { workspaceId: ws, ...plan(brand) })).text, /locked at v1/);
  assert.match((await use('restore', { id: draft.id, rev: 1 })).text, /Only the person/);
  assert.equal(studio.store.get('strategy', draft.id).data.locked, true);
});

test('a change waits for the person, applies only to the version it was written against, and keeps history', async () => {
  const ws = await workspace('Harbor');
  const brand = await account(ws, 'Harbor Rope');
  const first = (await op('strategy_draft', plan(brand), ws)).result;
  await op('strategy_lock', { id: first.id, rev: first.rev }, ws);
  await op('concept_save', inFormat({ idea: { platform: 'instagram', format: 'carousel', title: 'Three knots that hold wet rope', angle: 'Teach', hook: 'Your knot slips when wet', topic: 'wet knots', sketch: { kind: 'slides', lines: [{ text: 'A slipping knot' }] } } }), ws);
  const use = await inside(ws, 'brand');
  assert.match((await use('strategy_propose', { summary: 'Nothing really', changes: [change], next: plan(brand) })).text, /same as the locked/);
  const one = (await use('strategy_propose', { summary: 'More teaching', changes: [change], next: plan(brand, 70) })).result;
  assert.deepEqual([one.base, one.next.version, one.origin, one.status], [1, 2, 'asked', 'open']);
  // Asking again replaces the one waiting; research can't push in front of the person.
  const two = (await use('strategy_propose', { summary: 'Much more teaching', changes: [change], next: plan(brand, 80) })).result;
  assert.equal(studio.store.get('proposal', one.id).data.status, 'discarded');
  assert.match((await use('strategy_propose', { summary: 'Less teaching', changes: [change], next: plan(brand, 40), unasked: true })).text, /already waiting/);
  assert.equal((await use('proposal_decide', { id: two.id, rev: two.rev, apply: true })).ok, false);
  assert.equal((await use('strategy_get', {})).result.current.version, 1);
  const applied = (await op('proposal_decide', { id: two.id, rev: two.rev, apply: true }, ws)).result;
  assert.deepEqual([applied.version, applied.ideasWaiting], [2, 1]);
  const now = (await use('strategy_get', {})).result;
  assert.deepEqual([now.current.version, now.current.pillars[0].share, now.current.askedBy, now.waiting], [2, 80, 'you', null]);
  assert.deepEqual(now.earlier.map((v: any) => [v.version, v.changeNote]), [[1, 'First strategy']]);
  const suggested = (await use('strategy_propose', { summary: 'Less teaching', changes: [change], next: plan(brand, 40), unasked: true })).result;
  await op('proposal_decide', { id: suggested.id, rev: suggested.rev, apply: false }, ws);
  assert.match((await use('strategy_propose', { summary: 'Less teaching', changes: [change], next: plan(brand, 30), unasked: true })).text, /in the last 30 days/);
  // One written against a version that has since moved on can't be applied.
  const stale = studio.store.write({ type: 'user', name: 'you' } as never, 'test', (w) => w.create('proposal', { summary: 'Old', changes: [change] as never, next: { ...plan(brand, 20), version: 2 } as never, base: 1 }, { workspaceId: ws }));
  assert.match((await op('proposal_decide', { id: stale.id, rev: stale.rev, apply: true }, ws)).error!, /moved on/);
  const names = () => 'Harbor Rope';
  assert.match(planText(now.current, names), /Teach brewing 80%/);
});

test('what an agent drafted from the web still counts as the web when another reads it', async () => {
  const ws = await workspace('Salt');
  const brand = await account(ws, 'Salt Works');
  const reader = await inside(ws, 'brand');
  await reader('captures_list', {});
  const draft = (await reader('strategy_draft', plan(brand))).result;
  assert.equal(draft.fromWeb, true);
  const next = await inside(ws, 'backlog');
  assert.ok((await next('strategy_get', {})).ok);
  assert.equal((await next('account_remove', { id: brand })).result.waiting, true);
});

test('competitors and creators hold only what was read, and picking one is the person’s call', async () => {
  const ws = await workspace('Kiln');
  const use = await inside(ws, 'brand');
  const save = (peer: Record<string, unknown>, extra: Record<string, unknown> = {}) => use('peer_save', { peer, ...extra });
  assert.match((await save({ name: 'Pale Roast' })).text, /needs a kind/);
  assert.match((await save({ kind: 'competitor', name: 'Pale Roast', audience: 31000 })).text, /audienceFrom/);
  assert.match((await save({ kind: 'competitor', name: 'Pale Roast', perWeek: 3 })).text, /basis/);
  assert.match((await save({ kind: 'competitor', name: 'Pale Roast', captureIds: ['cap_none'] })).text, /no capture with id/);
  assert.match((await save({ kind: 'competitor', name: 'Pale Roast', audience: 31000, audienceFrom: 'account_scan on Dec 3' })).text, /not a tool name/);
  assert.match((await save({ kind: 'creator', name: 'Slow Barista', handle: '@slowbarista', platform: 'instagram' })).text, /why you picked Slow Barista/);
  const made = (await save({ kind: 'creator', name: 'Slow Barista', handle: '@slowbarista', platform: 'instagram', fit: 'Her audience brews pour-over at home.' })).result;
  assert.match((await save({ kind: 'creator', name: 'slow barista two', handle: 'SlowBarista', platform: 'instagram', fit: 'Same audience.' })).text, /already listed/);
  const typed = (await op('peer_save', { peer: { kind: 'competitor', name: 'Tidewater', audience: 900 } }, ws)).result;
  assert.equal(typed.audienceFrom, 'you');
  await use('peer_list', {});
  const pick = await save({ inUse: true }, { id: made.id });
  assert.equal(pick.result.waiting, true);
  assert.equal(studio.store.get('peer', made.id).data.inUse, false);
  assert.ok((await op('suggestion_decide', { id: pick.result.suggestionId, allow: true }, ws)).ok);
  assert.equal(studio.store.get('peer', made.id).data.inUse, true);
  assert.equal((await use('peer_remove', { id: made.id })).result.waiting, true);
  assert.match((await save({ inUse: true }, { id: typed.id })).text, /Only a creator/);
  // What waits for an OK reads as words, and an agent can't leave an audience number unsourced.
  const bare = await use('account_save', { workspaceId: ws, account: { type: 'brand', name: 'Fernway', platforms: [{ platform: 'youtube', audience: 500 }] } });
  assert.match(bare.text, /where this audience number comes from/);
  const asked = await use('account_save', { workspaceId: ws, account: { type: 'brand', name: 'Fernway', platforms: [{ platform: 'youtube', handle: '@fernway', audience: 500, source: 'their channel page' }] } });
  const card = studio.store.get('suggestion', asked.result.suggestionId).data.detail;
  assert.match(card, /YouTube @fernway, 500 subscribers \(from their channel page\)/);
  assert.ok(!card.includes('{'));
});

test('every tool can be read by every agent’s model', async () => {
  // Gemini refuses the whole tool list if any choice is an empty string.
  const client = new Client({ name: 'schemas', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${studio.config.agentToken}` } } }));
  clients.push(client);
  const { tools } = await client.listTools();
  const blank = (node: unknown): boolean => Boolean(node) && typeof node === 'object'
    && (Array.isArray((node as { enum?: unknown[] }).enum) && (node as { enum: unknown[] }).enum.includes('') || Object.values(node as object).some(blank));
  assert.deepEqual(tools.filter((tool) => blank(tool.inputSchema)).map((tool) => tool.name), []);
});

test('voice rules are notes every agent on the brand is told, for the brand or for one person', async () => {
  const ws = await workspace('Loaf');
  const theo = (await op('account_save', { account: { type: 'person', name: 'Theo' } }, ws)).result.id;
  const rule = (await op('note_save', { text: 'hack, insane', original: 'hack, insane', voiceKind: 'avoid', workspaceId: ws }, ws)).result;
  assert.deepEqual([rule.topic, rule.voiceKind], ['voice', 'avoid']);
  const own = (await op('note_save', { text: 'First person, one number a paragraph', voiceKind: 'rule', accountId: theo, workspaceId: ws }, ws)).result;
  assert.equal(own.scope, 'workspace');
  // There is no sharing a note with every brand any more: a scope asked for is not taken.
  assert.equal((await op('note_save', { id: own.id, scope: 'everyone', accountId: theo }, ws)).result.scope, 'workspace');
  await inside(ws, 'brand');
  const told = opened.at(-1)!.instructions;
  assert.match(told, /\[voice\] never: hack, insane/);
  assert.match(told, /\[voice, Theo only\] First person/);
  assert.match(prompts.at(-1)!, /Brand page/);
});
