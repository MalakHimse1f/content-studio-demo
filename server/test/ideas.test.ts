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
import { inFormat } from './inFormat.ts';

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
  platform: 'instagram', format: 'carousel', title, topic: title, hook, angle: 'Show the work behind the product.', sketch: { kind: 'slides', lines: [{ label: '1', text: hook }] }, ...extra,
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
  const first = await op('concept_save', inFormat({ idea: idea('Why our cedar boards rest a whole summer', 'These boards have not been touched since May.') }));
  assert.ok(first.ok, first.error);
  const again = await op('concept_save', inFormat({ idea: idea('Why cedar boards rest all summer', 'Nobody has touched these boards since May.') }));
  assert.equal(again.ok, false);
  assert.match(again.error!, /too close/);
  assert.ok((await op('concept_save', inFormat({ idea: idea('Why cedar boards rest all summer', 'Nobody has touched these boards since May.', { distinctFrom: 'Filmed as a time-lapse of one board.' }) }))).ok);
  const boast = await op('concept_save', inFormat({ idea: idea('A loud claim about paddles', 'This paddle weighs less than a loaf.', { strength: 'strong' }) }));
  assert.equal(boast.ok, false);
  assert.match(boast.error!, /two real sources/);
  assert.equal((await op('concept_save', inFormat({ idea: idea('Borrowing from nowhere', 'We copied a thing that is not there.', { inspiredBy: [{ captureId: 'nothing', borrow: 'x' }] }) }))).ok, false);
});

/** A source as the studio would have saved it, without reading the web in a test. */
const source = (account: string, extra: Record<string, unknown> = {}) => studio.store.write({ type: 'user' }, 'Added a source', (w) => w.create('capture', {
  url: `https://example.com/${account}/${Math.random()}`, kind: 'video', platform: 'tiktok', method: 'video-tool', status: 'read', capturedAt: new Date().toISOString(), account, title: `By ${account}`, ...extra,
} as never, { workspaceId: ws })).id;
const studied = (account: string, views: number | null = 5000) => source(account, {
  analysis: { hook: 'A cold open on the broken part.', beats: [{ from: 0, to: 3, what: 'The break, close up.' }] },
  ...(views === null ? {} : { stats: { views }, baseline: { medianViews: 1000, sample: 12 } }),
});

test('an idea is only as strong as what was read and broken down', async () => {
  const unread = source('ana');
  const cite = (captureId: string) => [{ captureId, borrow: 'Open on the damage.' }];
  const skipped = await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Mending a split gunwale at home', 'That crack is not the end of it.', { inspiredBy: cite(unread) }) }));
  assert.equal(skipped.ok, false);
  assert.match(skipped.text, /capture_analyze/);

  const guess = (await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Drying wet maps on the car dash', 'Do not do this with your only map.') }))).result;
  assert.equal(guess.strength, 'thin');

  const [a, b, c] = [studied('ana'), studied('ana'), studied('ben')];
  const sameMaker = await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Repacking a throw bag fast', 'Twelve seconds, and it never knots.', { strength: 'strong', inspiredBy: [...cite(a), ...cite(b)] }) }));
  assert.equal(sameMaker.ok, false);
  const flat = await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Coiling a bow line one handed', 'One hand, no tangle.', { strength: 'strong', inspiredBy: [...cite(studied('gil', null)), ...cite(studied('hal', 900))] }) }));
  assert.equal(flat.ok, false);
  assert.match(flat.text, /twice what is usual/);
  const proven = (await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Repacking a throw bag fast', 'Twelve seconds, and it never knots.', { strength: 'strong', inspiredBy: [...cite(a), ...cite(c)] }) }))).result;
  assert.equal(proven.strength, 'strong');

  await op('capture_remove', { id: c });
  assert.equal(studio.store.get('concept', proven.id).data.strength, 'promising');
  const revised = await call('concept_save', inFormat({ id: proven.id, idea: { angle: 'Show one repack in real time.' } }));
  assert.ok(revised.ok, revised.text);
});

test('revising an idea into one already pitched is refused', async () => {
  const first = (await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Waxing zippers before the cold', 'The zipper froze at the worst moment.', { topic: 'winter zipper care' }) }))).result;
  const other = (await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Sharpening a hatchet on a river stone', 'This edge came from a rock.') }))).result;
  const copy = await call('concept_save', inFormat({ id: other.id, idea: { hook: 'The zipper froze at the worst moment.', distinctFrom: 'A completely different camera angle on it.' } }));
  assert.equal(copy.ok, false);
  assert.match(copy.text, /repeats/);
  const reworded = await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Stop your tent seizing up in January', 'Cold metal sticks.', { topic: 'zipper care for winter' }) }));
  assert.equal(reworded.ok, false);
  assert.ok(studio.store.get('concept', first.id));
});

test('a format needs several posts that worked and an ordinary one to compare', async () => {
  const [a, b, c, usual] = [studied('cora'), studied('cora'), studied('dev'), studied('cora', 700)];
  const format = (captureIds: string[], extra: Record<string, unknown> = {}) => call('recipe_save', { workspaceId: ws, format: {
    name: 'Break, mend, test', platform: 'tiktok', format: 'short_video', summary: 'Show the damage, fix it, load it.',
    skeleton: [{ when: '0–3 s', what: 'The damage.' }, { when: '3–20 s', what: 'The fix.' }], fixed: ['Opens on damage'],
    contrast: 'Their ordinary posts open on a talking head and never test the repair.', captureIds, contrastIds: [usual], ...extra,
  } });
  // A format is a pair with its workflow now, and only a study saves one: research notes a format to study instead.
  assert.match((await format([a, b, c])).text, /a format is saved by a study, with its workflow/);
  // One learned before formats arrived is kept, and an idea can still say it rests on it.
  const old = studio.store.write({ type: 'user' }, 'Learned a format', (w) => w.create('recipe', {
    name: 'Break, mend, test', platform: 'tiktok', format: 'short_video', summary: 'Show the damage, fix it, load it.',
    skeleton: [{ when: '0–3 s', what: 'The damage.' }, { when: '3–20 s', what: 'The fix.' }], fixed: ['Opens on damage'],
    contrast: 'Their ordinary posts open on a talking head and never test the repair.', captureIds: [a, b, c], contrastIds: [usual],
  } as never, { workspaceId: ws }));
  const saved = { result: { id: old.id } };
  const made = await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Mending a torn spray skirt', 'It split on the first rapid.', { recipeId: saved.result.id }) }));
  assert.ok(made.ok, made.text);
  await op('capture_remove', { id: usual });
  const unsupported = await call('concept_save', inFormat({ workspaceId: ws, idea: idea('Splicing a frayed painter line', 'Three strands, no knot.', { recipeId: saved.result.id }) }));
  assert.equal(unsupported.ok, false);
  assert.match(unsupported.text, /ordinary post/);
  // What was already pitched in it can still be worked on.
  assert.ok((await call('concept_save', inFormat({ id: made.result.id, idea: { angle: 'Show the split before anything else.' } }))).ok);
});

test('what was learned from the web waits for the person before every agent follows it', async () => {
  const doomed = (await op('concept_save', inFormat({ idea: idea('Lacing a canvas deck by hand', 'Forty holes, one cord.') }))).result;
  const threadId = (await op('agent_ask', { text: 'Read their site. And keep our captions short, always.', place: 'brand' })).result.threadId as string;
  await studio.agents.settled(threadId);
  const key = opened.at(-1)!.mcp.key;
  const inside = new Client({ name: 'inside', version: '1' });
  await inside.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${key}` } } }));
  const use = async (name: string, args: Record<string, unknown>) => {
    const reply = await inside.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
    return { ok: !reply.isError, text: reply.content[0]?.text ?? '' };
  };
  try {
    const before = await use('note_save', { text: 'Never use stock photos.', topic: 'taste' });
    assert.ok(before.ok, before.text);
    assert.doesNotMatch(before.text, /"proposed": ?true/);
    await use('captures_list', {});
    const held = await use('note_save', { text: 'Every board carries a lifetime guarantee.', topic: 'facts' });
    const noteId = JSON.parse(held.text).id as string;
    assert.equal(studio.store.get('note', noteId).data.active, false);
    const change = await use('workspace_update', { id: ws, patch: { about: 'Rewritten by a web page.' } });
    assert.ok(change.ok, change.text);
    assert.match(change.text, /"waiting":true/);
    assert.notEqual(studio.store.get('workspace', ws).data.about, 'Rewritten by a web page.');
    const turnDown = JSON.parse((await use('concept_decide', { id: doomed.id, decision: 'reject', reason: 'Too slow.' })).text);
    const asked = studio.store.get('suggestion', turnDown.suggestionId);
    assert.match(asked.data.summary, /Turn down .Lacing a canvas deck/);
    assert.equal(asked.data.threadId, threadId);
    assert.equal((await use('suggestion_decide', { id: asked.id, allow: true })).ok, false);
    assert.equal((await use('restore', { id: asked.id, rev: 1 })).ok, false);
    assert.equal(studio.store.get('concept', doomed.id).data.status, 'new');
    assert.ok((await op('suggestion_decide', { id: asked.id, allow: true })).ok);
    assert.equal(studio.store.get('concept', doomed.id).data.status, 'rejected');
    assert.equal((await op('suggestion_decide', { id: asked.id, allow: true })).ok, false);
    const stale = JSON.parse((await use('concept_decide', { id: doomed.id, decision: 'reopen' })).text);
    await op('concept_decide', { id: doomed.id, decision: 'keep' });
    assert.match((await op('suggestion_decide', { id: stale.suggestionId, allow: true })).error!, /changed since/);
    assert.ok((await op('suggestion_decide', { id: stale.suggestionId, allow: false })).ok);
    // Their own words, handed back, need no second look.
    const theirs = await use('note_save', { text: 'Always keep our captions short.', topic: 'taste' });
    assert.doesNotMatch(theirs.text, /"proposed": ?true/);
    const twisted = await use('note_save', { text: 'Never keep our captions short.', topic: 'taste' });
    assert.match(twisted.text, /"proposed": ?true/);
    assert.equal((await use('note_save', { id: noteId, active: true })).ok, true);
    assert.equal(studio.store.get('note', noteId).data.active, false);
    assert.equal((await use('note_decide', { id: noteId, keep: true })).ok, false);
    const listed = await use('notes_list', {});
    assert.doesNotMatch(listed.text, /lifetime guarantee/);
    assert.equal((await op('note_decide', { id: noteId, rev: 1, keep: true })).ok, false);
    assert.ok((await op('note_decide', { id: noteId, rev: studio.store.get('note', noteId).rev, keep: true })).ok);
    assert.equal(studio.store.get('note', noteId).data.active, true);
    assert.equal(studio.store.get('thread', threadId).data.readWeb, true);
  } finally {
    await inside.close();
  }
});

test('keeping an idea starts a piece, turning it down removes it, and the reason reaches agents', async () => {
  const made = (await op('concept_save', inFormat({ idea: idea('Five knots every paddler gets wrong', 'You are tying this one backwards.') }))).result;
  await op('concept_decide', { id: made.id, decision: 'keep' });
  const piece = () => studio.store.list('project', ws).find((p) => p.data.conceptId === made.id);
  assert.equal(piece()?.data.stage, 'todo');
  await op('concept_decide', { id: made.id, decision: 'reject', reason: 'We never talk down to customers.' });
  assert.equal(piece(), undefined);

  const threadId = await ask('Anything new?');
  assert.match(opened.at(-1)!.instructions, /Five knots every paddler gets wrong[\s\S]*never talk down/);
  const later = (await op('concept_save', inFormat({ idea: idea('Unboxing the winter repair kit', 'Everything a cracked hull needs fits in here.') }))).result;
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
  const changed = (await call('note_save', { id: mine.id, text: 'Keep captions very short.', scope: 'everyone', workspaceId: ws })).result;
  assert.equal(changed.id, mine.id);
  // A note stays with its brand, whatever scope is asked for.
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

test('a record saved before a field existed still reads whole', () => {
  const made = studio.store.write({ type: 'user' }, 'Added', (w) => w.create('note', { scope: 'workspace', text: 'Older note.' }, { workspaceId: ws }));
  studio.store.db.prepare('UPDATE docs SET data = ? WHERE id = ?').run(JSON.stringify({ scope: 'workspace', topic: 'taste', text: 'Older note.' }), made.id);
  const read = studio.store.get('note', made.id).data;
  assert.equal(read.proposed, false);
  assert.equal(read.active, true);
});
