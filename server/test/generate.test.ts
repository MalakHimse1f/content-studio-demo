// Generate ideas: five types with a number and a note each, optional steering for one run, ideas only
// of the types asked for and only from real examples, and agents that can start it but not change the types.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { cannotRead, POST_TYPES, typeOf, typesFor } from '@studio/shared/posts';
import { deckOrder, gist, plainWords, progressInWords, progressOf, reportSections, sameAddress, unreadLinks } from '@studio/shared/research';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { research } from '../src/ops/runs.ts';
import { createStudio, type Studio } from '../src/app.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
let during: ((use: Use) => Promise<'done' | 'failed'>) | null = null;
let last: { text: string; attachments: number } = { text: '', attachments: 0 };
/** What the pretend agent ends its next turn with, when a test cares. */
let said: string | null = null;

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
        last = { text: input.text, attachments: input.attachments.length };
        const work = during;
        during = null;
        if (!work) return { reason: 'done' };
        const { client, use } = await connect(spec.mcp.key);
        try {
          if (await work(use) === 'failed') return { reason: 'failed', error: 'The model went away.', kind: 'other' };
          emit({ type: 'text', block: 'end', delta: said ?? 'Saved two text posts. Carousels came back empty: no carousel in the niche did better than usual.' });
          said = null;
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
const must = async (name: string, input: unknown, workspaceId: string | null) => {
  const reply = await op(name, input, workspaceId);
  assert.ok(reply.ok, reply.error);
  return reply.result;
};
const workspace = async (name: string) => (await must('workspace_create', { name }, null)).id as string;
const source = (ws: string, account: string, url = `https://example.com/${account}/${Math.random()}`) => studio.store.write({ type: 'user' }, 'Added a source', (w) => w.create('capture', {
  url, kind: 'video', platform: 'tiktok', method: 'video-tool', status: 'read', capturedAt: new Date().toISOString(), account, title: `By ${account}`,
  analysis: { hook: 'A cold open on the broken part.', beats: [{ from: 0, to: 3, what: 'The break, close up.' }] },
} as never, { workspaceId: ws })).id;
const idea = (title: string, format: string, extra: Record<string, unknown> = {}) => ({
  platform: 'linkedin', format, title, topic: title, hook: `${title}, in one line.`, angle: 'Show the work behind the product.', sketch: { kind: 'post', lines: [{ label: '1', text: title }] }, ...extra,
});
const settle = async (run: { id: string; threadId: string }) => (await studio.agents.settled(run.threadId), studio.store.get('run', run.id).data);

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the five types take in every older, finer one', () => {
  assert.deepEqual(POST_TYPES, ['text_post', 'image_post', 'carousel', 'short_video', 'long_video']);
  assert.deepEqual(['ugc_video', 'motion_graphic', 'brand_video', 'meme', 'blog_post', 'newsletter', 'story'].map((f) => typeOf(f as never)), ['short_video', 'short_video', 'short_video', 'image_post', 'text_post', 'text_post', 'image_post']);
  const old = { id: 'w', data: { postTypes: ['ugc_video', 'motion_graphic', 'carousel'] } } as never;
  assert.deepEqual(typesFor(old, [], []), { types: ['carousel', 'short_video'], chosen: true });
  assert.equal(cannotRead('short_video', { video: false, browser: true }) !== '', true);
  assert.equal(cannotRead('carousel', { video: false, browser: true }), '');
  assert.equal(cannotRead('text_post', { video: true, browser: false }) !== '', true);
});

test('the deck starts with the newest run, older undecided ideas after it', () => {
  const runs = [{ id: 'r1', data: { startedAt: '2026-12-01' } }, { id: 'r2', data: { startedAt: '2026-12-04' } }];
  const idea = (id: string, runId: string | null, createdAt: string) => ({ id, createdAt, data: { runId } });
  const order = deckOrder([idea('old', null, '2026-11-01'), idea('a', 'r1', '2026-12-01'), idea('b2', 'r2', '2026-12-04T02'), idea('b1', 'r2', '2026-12-04T01')], runs);
  assert.deepEqual(order.map((c) => c.id), ['b1', 'b2', 'a', 'old']);
});

test('the agent report is laid out in sections and said in one plain line on the card', () => {
  const report = 'I saved no text posts. The posts I read were all ads.\n\n## What I found and why it wasn’t enough\n- **Posts I read:** Randy (14 reactions)\n- [Counter Culture](https://x.com) posts job ads\n\n## What would help next time\n1. Two LinkedIn links';
  assert.deepEqual(reportSections(report).map((s) => s.title), ['What happened', 'What I found and why it wasn’t enough', 'What would help next time']);
  assert.equal(gist(report), 'I saved no text posts.');
  assert.equal(gist('- **Posts I read:** Randy and [Counter Culture](https://x.com) posts'), 'Posts I read: Randy and Counter Culture posts');
  assert.equal(gist('word '.repeat(60), 30).length <= 30, true);
});

test('a finished run’s report shows the person no tool names, field names or ids', async () => {
  const ws = await workspace('Plainword');
  said = 'concept_save accepted 1 image idea, from cap_1a2b3c4d5e6f.\n\n## What the ideas come from\n- A reel I read with `capture_url`, cited in `inspiredBy` (account_scan: 4x usual)\n\n## Sources\n- Added Pale Roast with peer_save\n- https://www.tiktok.com/@pale_roast/video/1';
  during = async () => 'done';
  const run = await must('research_start', { workspaceId: ws }, ws);
  const done = await settle(run);
  assert.equal(done.status, 'done');
  // The card's line, Show more, and the chat all show it through these.
  const shown = [gist(done.summary), ...reportSections(done.summary).flatMap((s) => [s.title, s.body]), plainWords(done.summary)].join('\n');
  assert.doesNotMatch(shown, /\b[a-z]+_[a-z]+\b(?!\/)|inspiredBy|cap_1a2b/);
  assert.equal(gist(done.summary), 'Accepted 1 image idea.');
  assert.match(shown, /- Added Pale Roast\n/);
  assert.match(shown, /@pale_roast\/video/, 'links are left as they are');
});

test('progress counts ideas per type against what was asked, and unread links are named', () => {
  const run = { asks: [{ type: 'text_post', note: '', count: 2 }, { type: 'short_video', note: '', count: 1 }], formats: [] } as never;
  assert.deepEqual(progressOf(run, [{ data: { format: 'ugc_video' } }, { data: { format: 'text_post' } }] as never), [{ type: 'text_post', count: 2, made: 1 }, { type: 'short_video', count: 1, made: 1 }]);
  assert.equal(progressInWords(progressOf(run, [] as never)), '0 of 2 text posts, 0 of 1 short form video');
  assert.ok(sameAddress('https://www.tiktok.com/@a/video/1/', 'https://tiktok.com/@a/video/1#x'));
  const read = [{ url: 'https://tiktok.com/@a/video/1', status: 'read' }, { url: 'https://example.com/b', status: 'blocked' }] as never;
  assert.deepEqual(unreadLinks(['https://www.tiktok.com/@a/video/1', 'https://example.com/b'], read), ['https://example.com/b']);
});

test('types, numbers and notes are kept per brand; steering goes to the agent for that run only', async () => {
  const ws = await workspace('Fernway');
  const other = await workspace('Hemlock');
  await must('post_types_set', { formats: ['short_video'] }, other);
  const image = await studio.media.add(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlVbVcAAAAASUVORK5CYII=', 'base64'), 'liked.png');
  const asks = [{ type: 'text_post', count: 2, note: 'founder talking, no hashtags' }, { type: 'carousel', count: 1 }];
  const run = await must('research_start', { asks, prompt: 'I like this, make ideas like it', links: ['https://example.com/liked-post'], images: [image.id] }, ws);
  assert.equal(run.firstIdea, false);
  await settle(run);
  assert.match(last.text, /Find new ideas for Fernway: 2 text posts \(they want: “founder talking, no hashtags”\); 1 carousel/);
  assert.match(last.text, /They said: “I like this, make ideas like it”/);
  assert.match(last.text, /Read each with capture_url first.*cite it in inspiredBy/);
  assert.match(last.text, /never a copy/);
  assert.match(last.text, /seenFormat/);
  assert.match(last.text, /playbooks_list/);
  assert.match(last.text, /Never invent an example/);
  assert.match(last.text, /Come back with every type asked for, in the number asked for/);
  assert.match(last.text, /if any type came back short, why/);
  assert.equal(last.attachments, 1);
  const brand = studio.store.get('workspace', ws).data;
  assert.deepEqual(brand.postTypes, ['text_post', 'carousel']);
  assert.deepEqual(brand.typeAsks.text_post, { note: 'founder talking, no hashtags', count: 2 });
  assert.deepEqual(studio.store.get('workspace', other).data.postTypes, ['short_video']);

  // Again with nothing said: the brand's choice and numbers, no steering, and a second run the same day.
  const again = await must('research_start', {}, ws);
  await settle(again);
  assert.deepEqual(studio.store.get('run', again.id).data.asks.map((a: any) => [a.type, a.count]), [['text_post', 2], ['carousel', 1]]);
  assert.doesNotMatch(last.text, /They said|They pointed|They attached/);
  assert.equal(last.attachments, 0);
});

test('in a run, ideas keep to the types and numbers, from a real example, naming its format', async () => {
  const ws = await workspace('Northwind');
  const [a] = [source(ws, 'ana')];
  const inspiredBy = [{ captureId: a, borrow: 'Open on the broken part, then fix it on camera.' }];
  const said: string[] = [];
  during = async (use) => {
    const save = async (i: object) => { const r = await use('concept_save', { idea: i }); said.push(r.ok ? 'ok' : r.text); };
    await save(idea('A long walkthrough of the kiln', 'long_video', { inspiredBy, seenFormat: 'Workshop tour' }));
    await save(idea('Our first glaze test', 'ugc_video', { seenFormat: 'UGC talking head' }));
    await save(idea('Our first glaze test', 'ugc_video', { inspiredBy }));
    await save(idea('Our first glaze test', 'ugc_video', { inspiredBy, seenFormat: 'UGC talking head' }));
    await save(idea('The crack that saved a batch', 'short_video', { inspiredBy, seenFormat: 'Motion graphic explainer' }));
    return 'done';
  };
  const run = await must('research_start', { asks: [{ type: 'short_video', count: 1 }] }, ws);
  const ended = await settle(run);
  assert.match(said[0]!, /asked for short form video only/);
  assert.match(said[1]!, /never goes out without a real example/);
  assert.match(said[2]!, /seenFormat/);
  assert.equal(said[3], 'ok');
  assert.match(said[4]!, /more than the 1 short form video/);
  const made = studio.store.list('concept', ws).filter((c) => c.workspaceId === ws);
  assert.deepEqual(made.map((c) => [c.data.format, c.data.seenFormat, c.data.runId]), [['ugc_video', 'UGC talking head', run.id]]);
  assert.equal(ended.status, 'done');
});

test('outside a run, an agent keeps to the types the brand chose', async () => {
  const ws = await workspace('Loaf');
  await must('post_types_set', { formats: ['text_post', 'carousel'] }, ws);
  let refused = '';
  let kept = false;
  during = async (use) => {
    refused = (await use('concept_save', { idea: idea('Bread in slow motion', 'short_video') })).text;
    kept = (await use('concept_save', { idea: idea('Why the crust cracks', 'carousel') })).ok;
    return 'done';
  };
  const { threadId } = await must('agent_ask', { text: 'One idea please.', place: 'backlog', workspaceId: ws }, ws);
  await studio.agents.settled(threadId);
  assert.match(refused, /This brand wants text posts, carousel only/);
  assert.ok(kept);
});

test('an agent can start research with the brand’s types but cannot change them', async () => {
  const ws = await workspace('Kiln');
  await must('research_start', { asks: [{ type: 'image_post', count: 3, note: 'plain table' }] }, ws).then(settle);
  const { client, use } = await connect(studio.config.agentToken);
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(tools.includes('research_start'));
    assert.equal(tools.includes('post_types_set'), false);
    const changed = await use('research_start', { workspaceId: ws, asks: [{ type: 'long_video', count: 1 }] });
    assert.match(changed.text, /Only the person chooses which types Kiln wants \(image\)/);
    const started = await use('research_start', { workspaceId: ws, prompt: 'Winter gifts' });
    assert.ok(started.ok, started.text);
    const run = studio.store.get('run', started.result.id);
    assert.equal(run.data.trigger, 'agent');
    assert.deepEqual(run.data.asks.map((a) => [a.type, a.count, a.note]), [['image_post', 3, 'plain table']]);
    await studio.agents.settled(run.data.threadId!);
  } finally {
    await client.close();
  }
  assert.deepEqual(studio.store.get('workspace', ws).data.postTypes, ['image_post']);
});

test('research finds its own sources for every type, and the list is a start, not the limit', () => {
  const text = [{ type: 'text_post' as const, note: '', count: 1 }];
  const none = research('Kiln', text, { prompt: '', links: [], images: 0 });
  assert.match(none, /saved no competitors or creators yet/);
  assert.match(none, /Find the direct competitors and the people who post text in this niche .* yourself, at least three/);
  assert.match(none, /peer_save .*fit: why you picked it/);
  const listed = [{ kind: 'competitor' as const, name: 'Pale Roast' }];
  const short = research('Kiln', [{ type: 'carousel', note: '', count: 2 }], { prompt: '', links: [], images: 0 }, { listed, dropped: ['Loud Beans'] });
  assert.match(short, /competitors Pale Roast and no creators: read their recent posts\. Find the direct competitors and the creators and influencers its audience follows yourself/);
  assert.match(short, /They removed Loud Beans: never read, cite or add them again/);
  const full = research('Kiln', text, { prompt: '', links: [], images: 0 }, { listed: [...listed, { kind: 'creator', name: 'A' }, { kind: 'creator', name: 'B' }], dropped: [] });
  assert.match(full, /Also look beyond the list/);
  assert.match(full, /## Why some came back short/);
  assert.doesNotMatch(full, /far (above|better)/);
  assert.match(full, /no fixed multiple to beat/);
  assert.match(full, /never name a tool, a field or an id/);
});

test('sources research found say why; one the person removed is never added or cited again', async () => {
  const ws = await workspace('Ember');
  const theirs = source(ws, 'loudbeans');
  const said: string[] = [];
  during = async (use) => {
    said.push((await use('peer_save', { peer: { kind: 'competitor', name: 'Loud Beans', handle: '@loudbeans', platform: 'tiktok' } })).text);
    said.push((await use('peer_save', { peer: { kind: 'competitor', name: 'Loud Beans', handle: '@loudbeans', platform: 'tiktok', fit: 'Sells the same small-batch roasts to the same town.' } })).ok ? 'ok' : 'refused');
    return 'done';
  };
  await must('research_start', { asks: [{ type: 'short_video', count: 1 }] }, ws).then(settle);
  assert.match(said[0]!, /Say in peer\.fit why you picked Loud Beans/);
  assert.equal(said[1], 'ok');
  const peer = studio.store.list('peer', ws).find((p) => p.workspaceId === ws)!;
  await must('peer_remove', { id: peer.id }, ws);
  assert.deepEqual(studio.store.get('workspace', ws).data.droppedPeers.map((d) => d.name), ['Loud Beans']);
  during = async (use) => {
    said.push((await use('peer_save', { peer: { kind: 'creator', name: 'loudbeans', handle: 'LoudBeans', platform: 'tiktok', fit: 'Their audience brews at home.' } })).text);
    said.push((await use('concept_save', { idea: idea('Roast day at full volume', 'ugc_video', { inspiredBy: [{ captureId: theirs, borrow: 'The loud open.' }], seenFormat: 'UGC talking head' }) })).text);
    return 'done';
  };
  await must('research_start', {}, ws).then(settle);
  assert.match(last.text, /They removed Loud Beans: never read, cite or add them again/);
  assert.match(said[2]!, /They removed Loud Beans from the list/);
  assert.match(said[3]!, /They removed Loud Beans from their sources/);
  assert.equal(studio.store.list('peer', ws).filter((p) => p.workspaceId === ws).length, 0);
  // The person can add it back, and then it is theirs to use again.
  await must('peer_save', { peer: { kind: 'competitor', name: 'Loud Beans' } }, ws);
  assert.deepEqual(studio.store.get('workspace', ws).data.droppedPeers, []);
});

test('a run that stops on an error keeps why, and what it saved', async () => {
  const ws = await workspace('Mill');
  const a = source(ws, 'ana');
  during = async (use) => {
    await use('concept_save', { idea: idea('Stone ground, explained', 'text_post', { inspiredBy: [{ captureId: a, borrow: 'One plain claim, proven with a photo of the stone.' }], seenFormat: 'Founder text post' }) });
    return 'failed';
  };
  const run = await must('research_start', { asks: [{ type: 'text_post', count: 2 }] }, ws);
  const ended = await settle(run);
  assert.deepEqual([ended.status, ended.summary], ['failed', 'The model went away.']);
  assert.equal(studio.store.list('concept', ws).filter((c) => c.data.runId === run.id).length, 1);
});
