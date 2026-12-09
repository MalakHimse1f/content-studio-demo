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
      asking: 1,
    });
    assert.ok(laid.ok, laid.text);
    assert.deepEqual(laid.result.notSaved.map((n: any) => n.id), ['nopic', 'length'], 'a frame with no real picture and a question with no answer are refused, and the rest is saved');
  });
  const started = await op('mode_start', { key: 'mode-prompt', text: { wanted: 'Canoe repair posts for people who think a crack ends a canoe. See https://example.com/a-post' } });
  id = started.id;
  await idle();
  assert.deepEqual(breakdown(id).given.links, ['https://example.com/a-post'], 'links in the words are picked out');
  assert.deepEqual(breakdown(id).items.map((i) => i.id), ['hook', 'why'], 'no question sits on the canvas');
  assert.equal(breakdown(id).asking, 1, 'the agent is asking in the conversation');
  assert.equal(studio.store.list('workflow', ws).filter((d) => d.data.draft).length, 0, 'nothing is drafted before the person asks');

  const turns = asked.length;
  const first = await op('breakdown_comment', { breakdownId: id, itemId: 'hook', text: 'It opens on the repair, not the crack.' });
  assert.equal(first.said, 'Saved. I have 1 comment from you now. I will not start until you ask.');
  const second = await op('breakdown_comment', { breakdownId: id, text: 'You missed who it is for.' });
  assert.match(second.said, /I have 2 comments from you now/);
  await idle();
  assert.equal(asked.length, turns, 'comments asked no agent anything');

  on(/It opens on the repair, not the crack\./, async (use, words) => {
    assert.match(words, /You missed who it is for\./);
    assert.ok((await use('breakdown_save', { items: [{ id: 'hook', group: 'content', kind: 'point', title: 'Opens on the repair', text: 'Corrected by the person.', basis: 'told' }, { id: 'length', group: 'content', kind: 'question', title: 'How long should a post be?', text: '', basis: 'told', answer: 'Short' }] })).ok);
    assert.ok((await use('breakdown_outcome', { commentId: first.id, outcome: 'done', note: 'Changed the opening to the repair.' })).ok);
  });
  await op('breakdown_act', { breakdownId: id });
  assert.deepEqual(breakdown(id).comments.map((c) => c.state), ['acting', 'acting']);
  await idle();
  const after = breakdown(id);
  assert.equal(after.items.find((i) => i.id === 'hook')!.title, 'Opens on the repair');
  assert.equal(after.items.find((i) => i.id === 'length')!.answer, 'Short', 'what the person decided in the conversation is on the canvas');
  assert.deepEqual(after.comments.map((c) => [c.state, c.outcome]), [['done', 'done'], ['done', 'no-change']], 'every comment is closed, said or not');
  assert.deepEqual([after.rounds[0]!.status, after.rounds[0]!.summary], ['done', '1 done, 1 no change.']);
  await assert.rejects(op('breakdown_act', { breakdownId: id }), /no comments or answers waiting/);

  on(/Draft the format/, async (use, words) => {
    assert.match(words, new RegExp(started.draftKey));
    const drafted = await use('workflow_draft', {
      key: started.draftKey, title: 'Canoe repair post', purpose: 'Writes a short repair post.', shelf: 'making',
      steps: [{ id: 'write', kind: 'agent', title: 'Write the post', says: 'An agent writes it.', instructions: 'Write a short post that opens on the repair.' }],
      format: { name: 'Canoe repair post', kind: 'text_post', works: 'It opens on the repair, so the reader sees the result before the story.', why: 'My reading: the finished repair is the proof, and proof first earns the read.', shape: [{ when: 'Line 1', what: 'The repair, finished.' }, { when: 'Then', what: 'How it was done.' }] },
    });
    assert.ok(drafted.ok, drafted.text);
  });
  await op('breakdown_approve', { breakdownId: id });
  await idle();
  // The format is keyed by the name the draft was given, not by the words it was asked for with.
  const key = breakdown(id).draftKey!;
  assert.equal(key, 'canoe-repair-post');
  assert.notEqual(started.draftKey, key);
  assert.equal(studio.store.list('workflow', ws).some((d) => d.data.key === started.draftKey), false, 'no draft is left under the first key');
  const draft = studio.store.list('workflow', ws).find((d) => d.data.key === key)!;
  assert.equal(draft.data.draft, true, 'the draft waits for the person');
  assert.equal(flows().some((w) => w.key === key && onShelves(w) && !w.doc?.data.draft), false);
  await op('workflow_save', { key: key });
  await idle();
  assert.equal(breakdown(id).outcome, 'saved');
  assert.equal(studio.store.get('workflowRun', breakdown(id).runId!).data.status, 'done');

  // The breakdown is now the record of how the workflow was made, and stays through what happens to it after.
  const made = studio.store.list('workflow', ws).find((d) => d.data.key === key)!;
  const record = breakdown(id);
  assert.equal(record.workflowId, made.id);
  assert.equal(record.mode!.version, 'Shipped');
  assert.ok(record.mode!.steps.length >= 4, 'the mode’s steps are kept with it');
  assert.equal(record.given.text.wanted!.startsWith('Canoe repair posts'), true);
  assert.equal(record.rounds[0]!.before!.items.find((i) => i.id === 'hook')!.title, 'Opens on the crack', 'the canvas before the round is kept');
  await assert.rejects(op('breakdown_remove', { breakdownId: id }), /record of how/);
  const edited = await op('workflow_save', { key: key, title: 'Canoe repair post, edited', rev: made.rev });
  await op('doc_restore', { id: made.id, rev: edited.rev - 1 });
  studio.store.write({ type: 'system' }, 'The run is gone', (w) => w.remove(record.runId!));
  assert.equal(studio.store.list('breakdown').filter((b) => b.data.workflowId === made.id).length, 1, 'edits, a restore and the run going leave the record');
  const clone = await op('workflow_clone', { key: key });
  const theirs = (await studio.registry.call('workspace_create', { name: 'Other brand' }, { ...studio.services, actor: person, workspaceId: null, threadId: null }) as any).id;
  const copied = await op('workflow_copy', { key: key, toWorkspaceId: theirs });
  for (const [workflowId, brand] of [[clone.id, ws], [copied.id, theirs]] as const) {
    const carried = studio.store.list('breakdown').find((b) => b.data.workflowId === workflowId)!;
    assert.equal(carried.workspaceId, brand);
    assert.deepEqual(carried.data.items.map((i) => i.id), ['hook', 'why', 'length']);
    assert.deepEqual(carried.data.comments.map((c) => c.outcome), ['done', 'no-change']);
    assert.match(carried.data.kept!.from, /^Copied from/);
  }
});

test('a link to something made of parts: the agent has to say how many it read, and the person is told when some were not', async () => {
  const carousel = flows().find((w) => w.key === 'mode-carousel')!;
  assert.equal(carousel.inputs.find((i) => i.type === 'links')!.parts, 'slide');
  const item = { id: 'cover', group: 'content', kind: 'point', title: 'The cover', text: 'A promise.', basis: 'seen' };
  let thread = '';
  on(/carousels like the one/, async (use) => {
    const bare = await use('breakdown_save', { groups: [{ id: 'content', title: 'Content', says: '' }], items: [item] });
    assert.equal(bare.ok, false, 'a canvas with no count is refused');
    assert.match(bare.text, /how many slides there are/);
    assert.equal((await use('breakdown_save', { groups: [{ id: 'content', title: 'Content', says: '' }], items: [item], parts: { total: 3, read: 4 } })).ok, false);
    const laid = await use('breakdown_save', { groups: [{ id: 'content', title: 'Content', says: '' }], items: [item], parts: { total: null, read: 1 } });
    assert.ok(laid.ok, laid.text);
    assert.match(laid.result.told, /Only 1 slide could be read/);
  });
  const { id } = await op('mode_start', { key: 'mode-carousel', links: ['https://example.com/p/a-carousel'] });
  await idle();
  const b = breakdown(id);
  assert.deepEqual([b.parts!.unit, b.parts!.total, b.parts!.read, b.parts!.declared], ['slide', null, 1, true]);
  thread = studio.store.list('thread', ws).at(-1)!.id;
  const said = studio.store.list('message', ws).filter((m) => m.data.threadId === thread && m.data.role === 'event').map((m) => (m.data.parts[0] as any).text).join(' ');
  assert.match(said, /Only 1 slide could be read\..*Attach the slides/, 'the run says it too, from the studio');

  // The person gives the slides and pastes a caption: both wait like comments, then one Act hands them over.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const slides = [(await studio.services.media.add(png, 'slide-1.png')).id, (await studio.services.media.add(Buffer.concat([png, Buffer.from([0])]), 'slide-2.png')).id];
  const turns = asked.length;
  const gave = await op('breakdown_give', { breakdownId: id, media: slides });
  assert.match(gave.said, /Saved: 2 slides\. .*until you press Act/);
  await op('breakdown_give', { breakdownId: id, itemId: 'cover', note: 'The caption under the post.', text: 'Five ways to patch a canoe before the weekend.' });
  await assert.rejects(op('breakdown_give', { breakdownId: id }), /Paste the words, attach a file or add a link/);
  await idle();
  assert.equal(asked.length, turns, 'giving something asked no agent anything');
  await assert.rejects(op('breakdown_approve', { breakdownId: id }), /not been studied yet/);
  // The same holds when the step is answered or skipped from the run's own page.
  await assert.rejects(op('step_answer', { runId: breakdown(id).runId!, stepId: 'look', answer: 'Fine.' }), /not been studied yet/);
  await assert.rejects(op('step_skip', { runId: breakdown(id).runId!, stepId: 'look' }), /not been studied yet/);
  assert.equal(breakdown(id).approvedAt, '');
  on(/I am giving you because you could not read it yourself/, async (use, words) => {
    assert.ok(words.includes(`Pictures, in the order I attached them: ${slides[0]} (slide-1.png), ${slides[1]}`));
    assert.match(words, /Words I pasted \(46 characters\), between the lines:\s-----\sFive ways to patch a canoe before the weekend\.\s-----/);
    assert.match(words, /basis `given`/);
    assert.equal((await use('breakdown_save', { items: [{ ...item, text: 'Seen in full now.' }] })).ok, false, 'new pictures need a new count');
    assert.ok((await use('breakdown_save', { items: [{ ...item, text: 'Seen in full now.', basis: 'given' }], parts: { total: 2, read: 2 } })).ok);
  });
  await op('breakdown_act', { breakdownId: id });
  await idle();
  const now = breakdown(id);
  assert.deepEqual([now.parts!.total, now.parts!.read, now.parts!.uploads], [2, 2, 2]);
  assert.equal(now.items[0]!.basis, 'given', 'what rests on it is marked as the person’s');
  assert.deepEqual(now.given.media, slides);
  assert.deepEqual(now.comments.map((c) => [c.gave?.media.length ?? 0, c.gave?.text.length ?? 0]), [[2, 0], [0, 46]], 'what was given is kept with the breakdown');
  assert.equal(now.rounds[0]!.before!.items[0]!.text, 'A promise.');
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
