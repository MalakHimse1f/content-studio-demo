// Money already spent: an interrupted paid call is not quietly sent again, and a charge over the quote stops things.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { askedKey, chargedIn, nothingMade } from '../src/agents/charges.ts';
import type { AgentDriver, AgentEvent, AgentSession, SessionSpec, TurnResult } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

type Script = (turn: { text: string; spec: SessionSpec; emit: (e: AgentEvent) => void }) => Promise<TurnResult | void>;
let script: Script = async () => {};
const prompts: string[] = [];

const fake: AgentDriver = {
  id: 'claude',
  label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['medium'], defaultEffort: 'medium' }], defaultModel: 'm1', abilities: [], connectors: ['Paid Art'] }),
  async open(spec): Promise<AgentSession> {
    return {
      alive: true,
      resumed: Boolean(spec.resume),
      async turn(input, emit) {
        prompts.push(input.text);
        return (await script({ text: input.text, spec, emit })) ?? { reason: 'done' };
      },
      interrupt: async () => {},
      configure: async () => true,
      close: async () => {},
    };
  },
};

let studio: Studio;
let base: string;
let home: string;
let ws: string;

const op = async (name: string, input: unknown, workspaceId?: string) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const messages = (threadId: string) => studio.store.list('message').filter((m) => m.data.threadId === threadId);
const parts = (threadId: string) => messages(threadId).flatMap((m) => m.data.parts);
const until = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 20));
  assert.ok(check(), `timed out waiting for ${what}`);
};
const propose = async (spec: SessionSpec, count: number) => {
  const client = new Client({ name: 'fake', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(spec.mcp.url), { requestInit: { headers: { authorization: `Bearer ${spec.mcp.key}` } } }));
  const result: any = await client.callTool({ name: 'estimate_propose', arguments: { title: 'Clips', tool: 'Paid Art', uses: ['generate_video'], items: [{ label: 'Clip', count, unitCost: 40 }] } });
  await client.close();
  return JSON.parse(result.content[0].text).estimateId as string;
};
const TOOL = 'mcp__claude_ai_Paid_Art__generate_video';
const call = async (spec: SessionSpec, emit: (e: AgentEvent) => void, id: string, input: unknown) => {
  emit({ type: 'tool', callId: id, name: TOOL, title: '', state: 'running' });
  return spec.allowPaidTool('claude_ai_Paid_Art', 'generate_video', { id, input });
};
const answer = (emit: (e: AgentEvent) => void, id: string, output: string, state: 'done' | 'failed' = 'done') => emit({ type: 'tool', callId: id, name: TOOL, title: '', state, output });
const charge = (callId: string) => studio.store.list('charge').find((c) => c.data.callId === callId)!;

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [fake] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await op('workspace_create', { name: 'Fernway' })).result.id;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a request is recognised however its fields are ordered, and charges are read from answers', () => {
  assert.equal(askedKey('claude_ai_Paid_Art', 'generate_video', { prompt: 'A pour ', seconds: 4, requestId: 'a' }), askedKey('Paid Art', 'generate_video', { seconds: 4, requestId: 'b', prompt: 'A pour' }));
  assert.notEqual(askedKey('Paid Art', 'generate_video', { prompt: 'A pour', seconds: 4 }), askedKey('Paid Art', 'generate_video', { prompt: 'A pour', seconds: 5 }));
  assert.equal(chargedIn('{"status":"queued","creditsCharged":90}'), 90);
  assert.equal(chargedIn('{"result":"{\\"credits_used\\": 12.5}"}'), 12.5);
  assert.equal(chargedIn('{"creditsRemaining": 900}'), null);
  assert.ok(nothingMade('{"status": "confirmation_required"}'));
  assert.ok(!nothingMade('{"status": "queued"}'));
});

test('an unanswered paid call is looked for before it is paid for again, and a charge over the quote stops the spending', async () => {
  let estimateId = '';
  script = async ({ spec }) => void (estimateId = await propose(spec, 5));
  const { threadId } = (await op('agent_ask', { text: 'Make the clips', place: 'clips' }, ws)).result;
  await studio.agents.settled(threadId);

  // Approved: one call goes out, and the turn is cut off before it answers.
  script = async ({ spec, emit }) => {
    assert.ok((await call(spec, emit, 'c1', { prompt: 'The pour, close', seconds: 4 })).ok);
    return { reason: 'stopped' };
  };
  assert.ok((await op('estimate_decide', { estimateId, approve: true })).ok);
  await studio.agents.settled(threadId);
  assert.equal(charge('c1').data.status, 'unknown');
  assert.equal(charge('c1').data.what, 'The pour, close');

  // The next request is told about it; sending the same thing again waits for the person.
  const gates: Array<{ ok: boolean; reason?: string }> = [];
  script = async ({ spec, emit }) => void gates.push(await call(spec, emit, 'c2', { seconds: 4, prompt: 'The pour, close' }));
  await op('agent_ask', { text: 'Carry on', threadId, place: 'clips' }, ws);
  await until(() => parts(threadId).some((p) => p.type === 'ask' && p.state === 'waiting'), 'the question');
  assert.match(prompts.at(-1)!, /may never have been used[^]*The pour, close[^]*no answer was seen/);
  const ask = parts(threadId).find((p) => p.type === 'ask' && p.state === 'waiting') as { askId: string; title: string; detail: string };
  assert.equal(ask.title, 'Send the same paid request again?');
  assert.match(ask.detail, /pay twice/);
  await op('agent_answer', { askId: ask.askId, allow: false });
  await studio.agents.settled(threadId);
  assert.equal(gates[0]!.ok, false);
  assert.match(gates[0]!.reason!, /did not agree/);
  assert.equal(studio.store.get('estimate', estimateId).data.calls, 1, 'a refused repeat costs nothing');

  // Nothing made yet means the call is given back; a different request goes through without a question.
  script = async ({ spec, emit }) => {
    assert.ok((await call(spec, emit, 'c3', { prompt: 'The steam' })).ok);
    answer(emit, 'c3', '{"status":"confirmation_required"}');
    assert.ok((await call(spec, emit, 'c4', { prompt: 'The steam', confirm: true })).ok);
    answer(emit, 'c4', '{"status":"queued","generationId":"g-7","creditsCharged":40}');
  };
  await op('agent_ask', { text: 'The steam shot', threadId, place: 'clips' }, ws);
  await studio.agents.settled(threadId);
  assert.equal(studio.store.get('estimate', estimateId).data.calls, 2);
  assert.deepEqual([charge('c3').data.status, charge('c4').data.status, charge('c4').data.settled, studio.store.get('estimate', estimateId).data.spent], ['failed', 'answered', true, 40]);

  // The person may agree to send it again; then a charge above the quote closes the approval.
  script = async ({ spec, emit }) => {
    assert.ok((await call(spec, emit, 'c5', { prompt: 'The pour, close', seconds: 4 })).ok);
    answer(emit, 'c5', '{"generationId":"g-8","creditsCharged":95}');
    gates.push(await call(spec, emit, 'c6', { prompt: 'The room' }));
  };
  await op('agent_ask', { text: 'Send the pour again', threadId, place: 'clips' }, ws);
  await until(() => parts(threadId).some((p) => p.type === 'ask' && p.state === 'waiting'), 'the second question');
  await op('agent_answer', { askId: (parts(threadId).find((p) => p.type === 'ask' && p.state === 'waiting') as { askId: string }).askId, allow: true });
  await studio.agents.settled(threadId);
  const estimate = studio.store.get('estimate', estimateId).data;
  assert.equal(estimate.over, 'One call charged 95 credits, more than the 40 quoted.');
  assert.equal(estimate.spent, 135);
  assert.equal(gates.at(-1)!.ok, false);
  assert.match(gates.at(-1)!.reason!, /more than the 40 quoted/);
  assert.ok(charge('c1').data.repeated);
  assert.ok(parts(threadId).some((p) => p.type === 'text' && /Nothing more will be spent/.test(p.text)), 'the person is told');
});

test('answered work that was cut off is not made twice, and closing the studio leaves unanswered calls in doubt', async () => {
  let estimateId = '';
  script = async ({ spec }) => void (estimateId = await propose(spec, 4));
  const { threadId } = (await op('agent_ask', { text: 'Make the wide shot', place: 'wide' }, ws)).result;
  await studio.agents.settled(threadId);
  script = async ({ spec, emit }) => {
    assert.ok((await call(spec, emit, 'w1', { prompt: 'The wide shot' })).ok);
    answer(emit, 'w1', '{"generationId":"g-wide"}');
    // A timeout says nothing about whether it was taken, so an immediate retry is asked about too.
    assert.ok((await call(spec, emit, 'w2', { prompt: 'The detail' })).ok);
    answer(emit, 'w2', 'MCP error -32001: Request timed out', 'failed');
    return { reason: 'failed', error: 'The session ended.', kind: 'other' };
  };
  await op('estimate_decide', { estimateId, approve: true });
  await studio.agents.settled(threadId);
  assert.deepEqual([charge('w1').data.status, charge('w1').data.settled, charge('w2').data.status], ['answered', false, 'unknown']);

  // Close with one call still out.
  script = async ({ spec, emit }) => {
    assert.ok((await call(spec, emit, 'w3', { prompt: 'The door' })).ok);
    await new Promise(() => {});
  };
  await op('agent_ask', { text: 'And the door', threadId, place: 'wide' }, ws);
  await until(() => Boolean(charge('w3')), 'the third call');
  assert.match(prompts.at(-1)!, /The wide shot[^]*g-wide[^]*The detail[^]*may still have been made/);
  await studio.close();
  studio = await createStudio({ home, port: 0, drivers: [fake] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  assert.equal(charge('w3').data.status, 'unknown');

  script = async () => {};
  await op('agent_ask', { text: 'Carry on', threadId, place: 'wide' }, ws);
  await studio.agents.settled(threadId);
  assert.match(prompts.at(-1)!, /The door/);
  await op('agent_ask', { text: 'And again', threadId, place: 'wide' }, ws);
  await studio.agents.settled(threadId);
  assert.doesNotMatch(prompts.at(-1)!, /may never have been used/, 'once a whole turn has had them, they are not repeated');
});
