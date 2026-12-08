// A campaign is planned from what the person knows, its pieces are ordinary ideas they keep or turn down,
// and a kept piece is made, scheduled and checked in like any other while staying linked to the campaign.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { piecesOf, planTask, replaceTask, resultsOf, unreplaced } from '@studio/shared/campaign';
import type { AgentDriver } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { inFormat } from './inFormat.ts';

const prompts: string[] = [];
const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open() {
    return { alive: true, resumed: false, turn: async (input) => (prompts.push(input.text), { reason: 'done' }), interrupt: async () => {}, configure: async () => true, close: async () => {} };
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
  platform: 'instagram', format: 'carousel', title, topic: title, hook, angle: 'Show the work behind the blend.', pillar: 'Craft', sketch: { kind: 'slides', lines: [{ label: '1', text: hook }] }, ...extra,
});
const docs = () => ({
  concepts: studio.store.list('concept', ws), projects: studio.store.list('project', ws), slots: studio.store.list('slot', ws), checkins: studio.store.list('checkin', ws),
});

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
  ws = (await op('workspace_create', { name: 'Fernway Coffee' }, null)).result.id;
  outside = new Client({ name: 'outside', version: '1' });
  await outside.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${studio.config.agentToken}` } } }));
});
after(async () => {
  await outside.close();
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('a campaign starts from what the person knows, and only with what it needs', async () => {
  assert.match((await op('campaign_save', { name: 'Winter blend', from: '2026-12-05', to: '2026-12-19' })).error!, /what it is for/);
  assert.match((await op('campaign_save', { name: 'Backwards', goal: 'x', from: '2026-12-19', to: '2026-12-05' })).error!, /on or after/);
  assert.match((await op('campaign_save', { name: 'Forever', goal: 'x', from: '2026-01-01', to: '2026-12-30' })).error!, /under 120 days/);
  const made = await op('campaign_save', { name: 'Winter blend', goal: 'Sell 600 bags of the solstice blend before it ships on the 18th', audience: 'Regulars who buy beans online', from: '2026-12-05', to: '2026-12-19', platforms: ['instagram', 'tiktok'], known: '$22 for 12 oz.' });
  assert.ok(made.ok, made.error);
  assert.equal(made.result.pieces.length, 0);
  assert.equal(made.result.from, '2026-12-05');
});

test('an agent plans the thread and the pieces; nothing outside the campaign or already pitched gets in', async () => {
  const { id: campaignId } = (await op('campaigns_list', {})).result[0];
  assert.ok((await call('campaign_frame', { id: campaignId, thread: 'The longest night, in one cup.', why: 'Seasonal blends that tell one story across posts did best for roasters we read.' })).ok);

  const early = await call('campaign_piece_save', inFormat({ campaignId, day: '2026-12-01', role: 'Tease', why: 'Before it opens.', idea: idea('The dark cherry note', 'You have never tasted December like this.') }));
  assert.equal(early.ok, false);
  assert.match(early.text, /outside the campaign/);
  const elsewhere = await call('campaign_piece_save', inFormat({ campaignId, day: '2026-12-06', idea: idea('A LinkedIn note on sourcing', 'Where our cherries come from.', { platform: 'linkedin', format: 'text_post' }) }));
  assert.equal(elsewhere.ok, false);
  assert.match(elsewhere.text, /posts on instagram, tiktok/);

  // Something pitched on the backlog already can't come back dressed as a campaign piece.
  assert.ok((await op('concept_save', inFormat({ idea: idea('Roasting the solstice blend at dawn', 'The roaster at 5 a.m., the shortest day.') }))).ok);
  const repeat = await call('campaign_piece_save', inFormat({ campaignId, day: '2026-12-08', idea: idea('Roasting the solstice blend at dawn', 'The roaster at 5 a.m., the shortest day.') }));
  assert.equal(repeat.ok, false);
  assert.match(repeat.text, /already been pitched/);

  for (const [day, role, title, hook] of [
    ['2026-12-05', 'Tease', 'The dark cherry note', 'You have never tasted December like this.'],
    ['2026-12-09', 'Launch', 'Six hundred bags, numbered', 'Bag 001 is on the scale right now.'],
    ['2026-12-15', 'Last call', 'Three days to the ship date', 'The last numbered bags go Friday.'],
  ]) {
    const saved = await call('campaign_piece_save', inFormat({ campaignId, day, role, why: `The ${role!.toLowerCase()} beat.`, idea: idea(title!, hook!) }));
    assert.ok(saved.ok, saved.text);
  }
  const c = studio.store.get('campaign', campaignId);
  const pieces = piecesOf(c, docs());
  assert.deepEqual(pieces.map((p) => p.role), ['Tease', 'Launch', 'Last call']);
  assert.ok(pieces.every((p) => p.stand === 'decide' && p.needs && p.concept?.data.campaignId === campaignId));
  assert.equal(c.data.thread, 'The longest night, in one cup.');
});

test('kept pieces become pieces of work linked to the campaign; turned-down ones keep their reason and get replaced', async () => {
  const c = studio.store.list('campaign', ws)[0]!;
  const [tease, launch, last] = piecesOf(c, docs());
  assert.ok((await op('concept_decide', { id: launch!.conceptId, decision: 'keep' })).ok);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === launch!.conceptId)!;
  assert.equal(project.data.campaignId, c.id);
  assert.ok((await op('concept_decide', { id: tease!.conceptId, decision: 'reject', reason: 'Too vague. Say the price.' })).ok);

  // A decided piece stays in the plan; one nobody has decided can be taken out.
  assert.match((await call('campaign_piece_remove', { campaignId: c.id, conceptId: tease!.conceptId })).text, /turned that piece down/);
  assert.match((await call('campaign_piece_remove', { campaignId: c.id, conceptId: launch!.conceptId })).text, /kept that piece/);

  const read = (await call('campaign_get', { id: c.id })).result;
  assert.equal(read.pieces.find((p: any) => p.conceptId === tease!.conceptId).turnedDownBecause, 'Too vague. Say the price.');
  assert.deepEqual(read.stillToReplace, [tease!.conceptId]);
  // Every agent hears the reason where ideas are read before pitching.
  const listed = (await call('concepts_list', { workspaceId: ws })).result.find((x: any) => x.id === tease!.conceptId);
  assert.equal(listed.reason, 'Too vague. Say the price.');

  const ask = replaceTask(studio.store.get('campaign', c.id), unreplaced(piecesOf(studio.store.get('campaign', c.id), docs())));
  assert.match(ask.text, /Too vague\. Say the price\./);
  assert.match((await call('campaign_piece_save', inFormat({ campaignId: c.id, day: '2026-12-06', replaces: last!.conceptId, idea: idea('Twenty-two dollars of December', 'Twelve ounces, $22, gone by the 18th.') }))).text, /Only a piece the person turned down/);
  assert.ok((await call('campaign_piece_save', inFormat({ campaignId: c.id, day: '2026-12-06', role: 'Tease', replaces: tease!.conceptId, idea: idea('Twenty-two dollars of December', 'Twelve ounces, $22, gone by the 18th.') }))).ok);
  assert.deepEqual(unreplaced(piecesOf(studio.store.get('campaign', c.id), docs())), []);

  assert.ok((await call('campaign_piece_remove', { campaignId: c.id, conceptId: last!.conceptId })).ok);
  assert.equal(studio.store.find('concept', last!.conceptId), null);
});

test('the campaign shows where each piece is, then how it did once its post is checked in', async () => {
  const c = studio.store.list('campaign', ws)[0]!;
  const launch = piecesOf(c, docs()).find((p) => p.role === 'Launch')!;
  const projectId = launch.project!.id;
  studio.store.write({ type: 'user' }, 'Finished', (w) => w.update('project', projectId, { stage: 'done' }));
  assert.equal(piecesOf(studio.store.get('campaign', c.id), docs()).find((p) => p.role === 'Launch')!.stand, 'approved');
  // The schedule tells the agent picking a time which day the campaign planned.
  const unscheduled = (await call('schedule_get', { workspaceId: ws })).result.unscheduled.find((u: any) => u.projectId === projectId);
  assert.equal(unscheduled.campaign.plannedDay, '2026-12-09');

  const slot = studio.store.write({ type: 'user' }, 'Posted', (w) => w.create('slot', { projectId, platform: 'instagram', at: '2026-12-09T15:00:00Z', status: 'posted', by: 'user', postedAt: '2026-12-09T15:00:00Z' }, { workspaceId: ws }));
  studio.store.write({ type: 'user' }, 'Checked in', (w) => w.create('checkin', { slotId: slot.id, dueAt: '2026-12-12T15:00:00Z', status: 'done', metrics: [{ name: 'Saves', value: '310', verdict: 'above' }, { name: 'Reach', value: '4,100', verdict: 'within' }] }, { workspaceId: ws }));
  const pieces = piecesOf(studio.store.get('campaign', c.id), docs());
  assert.equal(pieces.find((p) => p.role === 'Launch')!.stand, 'posted');
  // Counted in posts: one post with a figure above usual and one as usual is one post above usual.
  assert.deepEqual(resultsOf(pieces), { posted: 1, planned: 2, checked: 1, above: 1, within: 0, below: 0 });
  const read = (await call('campaign_get', { id: c.id })).result;
  assert.equal(read.pieces.find((p: any) => p.role === 'Launch').numbers[0].metrics[0].name, 'Saves');
});

test('asking about a campaign tells the agent which one, and the plan asks for research and no repeats', async () => {
  const c = studio.store.list('campaign', ws)[0]!;
  const task = planTask(c, 'Fernway Coffee');
  assert.match(task.text, /concepts_list/);
  assert.match(task.text, /repeat none of it/);
  assert.match(task.text, /campaign_frame/);
  assert.match(task.text, /Decide none of them/);
  const { threadId } = (await op('agent_ask', { text: task.text, label: task.label, place: `campaign:${c.id}` })).result;
  await studio.agents.settled(threadId);
  assert.match(prompts.at(-1)!, new RegExp(`campaign "Winter blend" open \\(campaign ${c.id}`));
});

test('new dates carry the pieces that have no time with them, and leave a posted one where it went', async () => {
  const c = studio.store.list('campaign', ws)[0]!;
  const was = new Map(c.data.pieces.map((p) => [p.conceptId, p.day]));
  const posted = piecesOf(c, docs()).find((p) => p.stand === 'posted')!;
  const other = piecesOf(c, docs()).find((p) => p.stand !== 'posted')!;
  assert.ok((await op('campaign_save', { id: c.id, from: '2026-12-15', to: '2026-12-18' })).ok);
  const now = studio.store.get('campaign', c.id).data.pieces;
  assert.equal(now.find((p) => p.conceptId === posted.conceptId)!.day, was.get(posted.conceptId));
  const day = now.find((p) => p.conceptId === other.conceptId)!.day;
  assert.ok(day >= '2026-12-15' && day <= '2026-12-18', day);
  // The posted piece keeps its earlier day and can still be marked.
  assert.ok((await call('campaign_piece_save', inFormat({ campaignId: c.id, conceptId: posted.conceptId, day: posted.day, paid: true }))).ok);
  assert.equal(studio.store.get('campaign', c.id).data.pieces.find((p) => p.conceptId === posted.conceptId)!.paid, true);
  assert.match((await call('campaign_piece_save', inFormat({ campaignId: c.id, conceptId: other.conceptId, day: '2026-12-02' }))).text, /outside the campaign/);
});

test('an idea the person already has can join a plan, and taking it out never deletes it', async () => {
  const c = studio.store.list('campaign', ws)[0]!;
  const made = await call('concept_save', inFormat({ workspaceId: ws, idea: idea('The grinder that never gets cleaned', 'Open it and look.') }));
  assert.ok(made.ok, made.text);
  const mine = studio.store.list('concept', ws).find((x) => x.data.title === 'The grinder that never gets cleaned')!;
  assert.ok((await call('campaign_piece_save', inFormat({ campaignId: c.id, conceptId: mine.id, day: '2026-12-16' }))).ok);
  assert.equal(studio.store.get('concept', mine.id).data.campaignId, c.id);
  assert.equal(studio.store.get('campaign', c.id).data.pieces.find((p) => p.conceptId === mine.id)!.joined, true);
  assert.ok((await call('campaign_piece_remove', { campaignId: c.id, conceptId: mine.id })).ok);
  assert.equal(studio.store.get('concept', mine.id).data.campaignId, null);
});

test('a campaign has a client status of its own, with its history', async () => {
  const c = studio.store.list('campaign', ws)[0]!;
  assert.ok((await op('record_set', { targetKind: 'campaign', targetId: c.id, status: 'approved', recipient: 'Dana' })).ok);
  assert.equal(studio.store.get('campaign', c.id).data.record, 'approved');
  assert.ok(studio.store.list('record', ws).some((r) => r.data.targetKind === 'campaign' && r.data.targetId === c.id));
});

test('removing a campaign keeps what the person decided as ordinary ideas', async () => {
  const c = studio.store.list('campaign', ws)[0]!;
  const before = piecesOf(c, docs());
  const undecided = before.filter((p) => p.stand === 'decide').map((p) => p.conceptId);
  const decided = before.filter((p) => p.stand !== 'decide').map((p) => p.conceptId);
  assert.ok((await op('campaign_remove', { id: c.id })).ok);
  assert.equal(studio.store.find('campaign', c.id), null);
  for (const id of undecided) assert.equal(studio.store.find('concept', id), null);
  for (const id of decided) assert.equal(studio.store.get('concept', id).data.campaignId, null);
  assert.ok(studio.store.list('project', ws).every((p) => p.data.campaignId === null));
});
