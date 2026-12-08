// Setup is a workflow: a name and a website start it, what the person adds goes to the step that can use it, and one review pass ends the research.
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
const person = { type: 'user' } as const;
const call = (name: string, input: unknown, ws: string | null) => studio.registry.call(name, input, { ...studio.services, actor: person, workspaceId: ws, threadId: null }) as Promise<any>;

async function idle() {
  for (let i = 0; i < 200; i++) {
    await Promise.all(studio.store.list('thread').map((t) => studio.agents.settled(t.id)));
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (!studio.agents.busy()) return;
  }
  throw new Error('The agents never went quiet.');
}
const gate = () => { let open = () => {}; const wait = new Promise<void>((resolve) => { open = resolve; }); return { open, wait }; };
const until = async (what: () => boolean) => { for (let i = 0; i < 200 && !what(); i++) await new Promise((resolve) => setTimeout(resolve, 15)); assert.ok(what(), 'it never happened'); };

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-setup-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('a name and a website start setup, and what is added goes to the step that can use it', async () => {
  const site = gate(), competitors = gate(), creators = gate();
  on(/step 2 of 11 in the workflow Set up a brand: Read the website/, async (_use, words) => {
    assert.match(words, /Read https:\/\/fernway\.example, the website of Fernway\./);
    await site.wait;
  });
  const started = await call('setup_start', { name: 'Fernway', website: 'https://fernway.example' }, null);
  const ws: string = started.workspaceId;
  const run = () => studio.store.get('workflowRun', started.runId).data;
  assert.deepEqual([studio.store.get('workspace', ws).data.setupStep, run().workflowKey, run().steps.length, run().states.basics!.status, run().states.site!.status], ['researching', 'set-up-brand', 11, 'done', 'running']);
  assert.equal((await call('setup_start', { workspaceId: ws }, ws)).already, true, 'setup never starts twice');

  // Its step has not run: it waits, and the step starts from it.
  const kiln = await call('peer_save', { peer: { kind: 'competitor', name: 'Kiln and Kettle' } }, ws);
  const waits = await call('setup_add', { runId: started.runId, kind: 'competitor', label: 'Kiln and Kettle', docId: kiln.id }, ws);
  assert.deepEqual([waits.how, waits.stepId], ['waits', 'competitors']);
  assert.match(waits.said, /Waiting for step 5/);
  on(/step 5 of 11 in the workflow Set up a brand: Find competitors/, async (_use, words) => {
    assert.match(words, new RegExp(`I added these myself: Kiln and Kettle \\(${kiln.id}\\)\\. They come first`));
    await competitors.wait;
  });
  on(/step 6 of 11 in the workflow Set up a brand: Find creators/, async (_use, words) => {
    assert.doesNotMatch(words, /I added these myself/);
    await creators.wait;
  });
  site.open();
  await until(() => run().states.competitors!.status === 'running');

  // Its step is running: it is handed to the run.
  const slow = await call('peer_save', { peer: { kind: 'competitor', name: 'Slow Pour' } }, ws);
  const handed = await call('setup_add', { runId: started.runId, kind: 'competitor', label: 'Slow Pour', docId: slow.id }, ws);
  assert.equal(handed.how, 'handed');
  competitors.open();
  await until(() => run().states.creators!.status === 'running');
  assert.ok(asked.some((a) => a.includes('I just added a competitor myself: Slow Pour')), 'the run was told about it');

  // Its step is done: it is read on its own, and setup does not start over.
  const north = await call('peer_save', { peer: { kind: 'competitor', name: 'Northbound' } }, ws);
  const own = await call('setup_add', { runId: started.runId, kind: 'competitor', label: 'Northbound', docId: north.id }, ws);
  assert.equal(own.how, 'own');
  assert.equal(studio.store.get('workflowRun', own.runId).data.workflowKey, 'read-peer');
  assert.equal(run().states.competitors!.status, 'done');
  const note = await call('setup_add', { runId: started.runId, kind: 'note', label: 'We never run discounts.' }, ws);
  assert.equal(note.how, 'kept');
  assert.deepEqual((run().inputs.added as any[]).map((a) => [a.label, a.how]), [['Kiln and Kettle', 'waits'], ['Slow Pour', 'handed'], ['Northbound', 'own'], ['We never run discounts.', 'kept']]);
  creators.open();
  await idle();

  // One review pass, then the strategy.
  assert.deepEqual([run().status, run().at, studio.store.get('workspace', ws).data.setupStep], ['waiting', 'review', 'researching']);
  await call('setup_decide', { runId: started.runId, docId: north.id, keep: false }, ws);
  const reviewed = await call('setup_reviewed', { runId: started.runId }, ws);
  assert.equal(reviewed.dropped, 1);
  await idle();
  assert.deepEqual([run().states.review!.status, run().states.strategy!.status, run().at, studio.store.get('workspace', ws).data.setupStep], ['done', 'done', 'lock', 'researching']);
  assert.ok(asked.some((a) => /step 9 of 11 in the workflow Set up a brand: Draft the strategy/.test(a)));
});

test('two changes to a brand’s details can wait at once, and each still takes its OK', async () => {
  const brand = await call('workspace_create', { name: 'Tidewater' }, null);
  const actor = { type: 'agent' as const, provider: 'claude', model: 'm1', threadId: null };
  const ask = (patch: Record<string, unknown>) => studio.store.write(actor, 'Asked for your OK', (w) => w.create('suggestion', {
    op: 'workspace_update', input: { id: brand.id, patch }, summary: 'Change the details of Tidewater', targets: [{ id: brand.id, rev: studio.store.get('workspace', brand.id).rev }], actor,
  }, { workspaceId: brand.id }));
  const about = ask({ about: 'Roasts coffee by the harbor.' }), address = ask({ address: '1 Quay St' }), late = ask({ about: 'Sells tea.' });
  await call('suggestion_decide', { id: about.id, allow: true }, brand.id);
  // The brand has changed since, but not where this one writes.
  await call('suggestion_decide', { id: address.id, allow: true }, brand.id);
  assert.deepEqual([studio.store.get('workspace', brand.id).data.about, studio.store.get('workspace', brand.id).data.address], ['Roasts coffee by the harbor.', '1 Quay St']);
  // This one would overwrite what was just agreed, so it is refused as before.
  await assert.rejects(() => call('suggestion_decide', { id: late.id, allow: true }, brand.id), /changed since it was asked/);
});

test('"Fill what is missing" runs the same steps, each only where Brand is thin', async () => {
  const ws = studio.store.list('workspace')[0]!.id;
  // The setup run still waits on the strategy, so a second one is not started beside it.
  assert.equal((await call('setup_start', { workspaceId: ws, key: 'fill-missing' }, ws)).already, true);
  const other = await call('workspace_create', { name: 'Harbor Rope' }, null);
  const filled = await call('setup_start', { workspaceId: other.id, key: 'fill-missing' }, other.id);
  await idle();
  const run = studio.store.get('workflowRun', filled.runId).data;
  assert.deepEqual([run.workflowKey, run.steps.map((s) => s.id), run.at], ['fill-missing', ['site', 'accounts', 'voice', 'competitors', 'creators', 'sources', 'review'], 'review']);
  assert.ok(asked.some((a) => a.includes('This run only fills what is missing or stale in Brand for Harbor Rope') && a.includes('Harbor Rope has no website yet')));
  assert.equal(studio.store.get('workspace', other.id).data.setupStep, 'new', 'topping up is not the first setup');
});
