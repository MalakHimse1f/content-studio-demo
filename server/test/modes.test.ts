// Modes: a new workflow is made by a mode that studies what was given, lays a breakdown out, takes comments when
// the person presses Act, and drafts only when they ask. Shipped modes never change; a copy is the person's own.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { modesFor, onShelves, workflowsFor } from '@studio/shared/workflows';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
type Work = (use: Use, asked: string) => Promise<void>;

const plan: Array<{ when: RegExp; work: Work }> = [];
const asked: string[] = [];
const on = (when: RegExp, work: Work = async () => {}) => plan.push({ when, work });

const agent: AgentDriver = {
  id: 'codex', label: 'Codex',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['medium'], defaultEffort: 'medium' }], defaultModel: 'm1', abilities: [], connectors: [] }),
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
const person = { type: 'user' } as const;
const op = (name: string, input: unknown) => studio.registry.call(name, input, { ...studio.services, actor: person, workspaceId: ws, threadId: null }) as Promise<any>;
const flows = () => workflowsFor(studio.store.list('workflow', ws), ws);
const breakdown = (id: string) => studio.store.get('breakdown', id).data;

async function idle() {
  for (let i = 0; i < 200; i++) {
    await Promise.all(studio.store.list('thread').map((t) => studio.agents.settled(t.id)));
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (!studio.agents.busy()) return;
  }
  throw new Error('The agents never went quiet.');
}

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-modes-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await studio.registry.call('workspace_create', { name: 'Fernway' }, { ...studio.services, actor: person, workspaceId: null, threadId: null }) as any).id;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the five shipped modes are under New workflow, off the shelves, and cannot be changed', async () => {
  const all = flows();
  assert.deepEqual(modesFor(all).map((m) => m.title), ['Prompt', 'Image', 'Carousel', 'Video', 'Post']);
  assert.ok(all.filter(onShelves).every((w) => w.shelf !== 'modes' && w.key !== 'draft-workflow'), 'neither the modes nor the old draft-workflow are on a shelf');
  assert.ok(all.some((w) => w.key === 'draft-workflow'), 'the old workflow is still there for the runs that used it');
  assert.ok(!(await op('workflows_list', {})).some((w: any) => w.shelf === 'modes'));
  await assert.rejects(op('workflow_save', { key: 'mode-video', title: 'Mine now' }), /Make a copy/);
  await assert.rejects(op('mode_start', { key: 'mode-image', text: { wanted: 'Like this one' } }), /image/i, 'a mode says what it still needs');
});

test('a copy of a shipped mode is the brand’s own: it can be changed, keeps its versions and restores', async () => {
  const copy = await op('mode_new', { from: 'mode-prompt', title: 'Prompt, shorter' });
  assert.match(copy.key, /^mode-/);
  const mine = () => flows().find((w) => w.key === copy.key)!;
  assert.deepEqual([mine().shelf, mine().from?.key, mine().yours], ['modes', 'mode-prompt', true]);
  const steps = mine().steps.map((s) => (s.id === 'study' ? { ...s, instructions: `${s.instructions}\nKeep the breakdown to six items.` } : s));
  const saved = await op('workflow_save', { key: copy.key, steps, changeNote: 'Shorter breakdowns' });
  assert.ok(saved.rev > copy.rev);
  assert.match(mine().steps.find((s) => s.id === 'study')!.instructions ?? '', /six items/);
  const history = await op('doc_history', { id: copy.id });
  const first = history.versions.find((h: any) => h.rev === copy.rev) ?? history.versions.at(-1);
  await op('doc_restore', { id: copy.id, rev: first.rev });
  assert.doesNotMatch(mine().steps.find((s) => s.id === 'study')!.instructions ?? '', /six items/, 'the first version is back');
  assert.ok(modesFor(flows()).some((m) => m.key === copy.key));
  assert.ok(flows().find((w) => w.key === 'mode-prompt')!.steps.every((s) => !/six items/.test(s.instructions ?? '')), 'the shipped one is as it was');
});

test('a mode runs end to end: breakdown, comments that wait, Act, another look, the draft, and the save', async () => {
  let id = '';
  on(/Canoe repair posts/, async (use, words) => {
    assert.match(words, /breakdown-canvas|Laying out a breakdown/);
    const laid = await use('breakdown_save', {
      title: 'Canoe repair posts', summary: 'What was asked for, as I understand it.',
      groups: [{ id: 'content', title: 'Content', says: 'What it says' }, { id: 'questions', title: 'Questions', says: '' }],
      items: [
        { id: 'hook', group: 'content', kind: 'point', title: 'Opens on the crack', text: 'The first line names the damage.', basis: 'told' },
        { id: 'why', group: 'content', kind: 'sticky', title: '', text: 'I think the plain opening is why it would work.', basis: 'inferred', about: 'hook' },
        { id: 'nopic', group: 'content', kind: 'frame', title: 'A frame with no picture', text: '', basis: 'seen' },
        { id: 'length', group: 'questions', kind: 'question', title: 'How long should a post be?', text: '', basis: 'inferred', options: ['Short', 'Long'] },
      ],
    });
    assert.ok(laid.ok, laid.text);
    assert.deepEqual(laid.result.notSaved.map((n: any) => n.id), ['nopic'], 'a frame with no real picture is refused, and the rest is saved');
  });
  const started = await op('mode_start', { key: 'mode-prompt', text: { wanted: 'Canoe repair posts for people who think a crack ends a canoe. See https://example.com/a-post' } });
  id = started.id;
  await idle();
  assert.deepEqual(breakdown(id).given.links, ['https://example.com/a-post'], 'links in the words are picked out');
  assert.deepEqual(breakdown(id).items.map((i) => i.id), ['hook', 'why', 'length']);
  assert.equal(studio.store.list('workflow', ws).filter((d) => d.data.draft).length, 0, 'nothing is drafted before the person asks');

  const turns = asked.length;
  const first = await op('breakdown_comment', { breakdownId: id, itemId: 'hook', text: 'It opens on the repair, not the crack.' });
  assert.equal(first.said, 'Saved. I have 1 comment from you now. I will not start until you ask.');
  const second = await op('breakdown_comment', { breakdownId: id, text: 'You missed who it is for.' });
  assert.match(second.said, /I have 2 comments from you now/);
  await op('breakdown_answer', { breakdownId: id, itemId: 'length', answer: 'Short' });
  await idle();
  assert.equal(asked.length, turns, 'comments and answers asked no agent anything');

  on(/It opens on the repair, not the crack\./, async (use, words) => {
    assert.match(words, /You missed who it is for\./);
    assert.match(words, /How long should a post be\?.*Short/s);
    assert.ok((await use('breakdown_save', { items: [{ id: 'hook', group: 'content', kind: 'point', title: 'Opens on the repair', text: 'Corrected by the person.', basis: 'told' }] })).ok);
    assert.ok((await use('breakdown_outcome', { commentId: first.id, outcome: 'done', note: 'Changed the opening to the repair.' })).ok);
  });
  await op('breakdown_act', { breakdownId: id });
  assert.deepEqual(breakdown(id).comments.map((c) => c.state), ['acting', 'acting']);
  await idle();
  const after = breakdown(id);
  assert.equal(after.items.find((i) => i.id === 'hook')!.title, 'Opens on the repair');
  assert.equal(after.items.find((i) => i.id === 'length')!.answer, 'Short', 'an answer outlives a change to the canvas');
  assert.deepEqual(after.comments.map((c) => [c.state, c.outcome]), [['done', 'done'], ['done', 'no-change']], 'every comment is closed, said or not');
  assert.deepEqual([after.rounds[0]!.status, after.rounds[0]!.summary], ['done', '1 done, 1 no change.']);
  await assert.rejects(op('breakdown_act', { breakdownId: id }), /no comments or answers waiting/);

  on(/Draft the workflow/, async (use, words) => {
    assert.match(words, new RegExp(started.draftKey));
    const drafted = await use('workflow_draft', {
      key: started.draftKey, title: 'Canoe repair post', purpose: 'Writes a short repair post.', shelf: 'making',
      steps: [{ id: 'write', kind: 'agent', title: 'Write the post', says: 'An agent writes it.', instructions: 'Write a short post that opens on the repair.' }],
    });
    assert.ok(drafted.ok, drafted.text);
  });
  await op('breakdown_approve', { breakdownId: id });
  await idle();
  const draft = studio.store.list('workflow', ws).find((d) => d.data.key === started.draftKey)!;
  assert.equal(draft.data.draft, true, 'the draft waits for the person');
  assert.equal(flows().some((w) => w.key === started.draftKey && onShelves(w) && !w.doc?.data.draft), false);
  await op('workflow_save', { key: started.draftKey });
  await idle();
  assert.equal(breakdown(id).outcome, 'saved');
  assert.equal(studio.store.get('workflowRun', breakdown(id).runId!).data.status, 'done');
});

test('stopping a round puts its comments back to wait', async () => {
  on(/A plain prompt/, async (use) => {
    assert.ok((await use('breakdown_save', { groups: [{ id: 'content', title: 'Content', says: '' }], items: [{ id: 'one', group: 'content', kind: 'point', title: 'One thing', text: '', basis: 'told' }] })).ok);
  });
  const { id } = await op('mode_start', { key: 'mode-prompt', text: { wanted: 'A plain prompt' } });
  await idle();
  await op('breakdown_comment', { breakdownId: id, text: 'Not this.' });
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  on(/Not this\./, () => held);
  await op('breakdown_act', { breakdownId: id });
  const stopped = await op('breakdown_stop', { breakdownId: id });
  release();
  await idle();
  assert.equal(stopped.waiting, 1);
  assert.deepEqual(breakdown(id).comments.map((c) => c.state), ['pending']);
  assert.equal(breakdown(id).rounds[0]!.status, 'stopped');
  await op('breakdown_remove', { breakdownId: id });
  assert.equal(studio.store.find('breakdown', id), null);
});
