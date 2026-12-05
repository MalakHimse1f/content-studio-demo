// Text-only posts: the kinds asked for are honoured, a text post is drafted as words for its platform,
// a person's own posts are theirs to mark, and a post page's structured data is read for real.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { defaultTypes, foldAt, textMeasures, textShape, typesFor } from '@studio/shared/posts';
import { timesUsual } from '@studio/shared/research';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { Browsing } from '../src/research/browser.ts';
import { activityOf, linkedinListable, postIn } from '../src/research/capture.ts';
import { browserPath } from '../src/research/tools.ts';
import { Egress, resolvePublic } from '../src/util/egress.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
let during: ((use: Use) => Promise<'done'>) | null = null;
let lastPrompt = '';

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
        lastPrompt = JSON.stringify(input);
        const work = during;
        during = null;
        if (!work) return { reason: 'done' };
        const { client, use } = await connect(spec.mcp.key);
        try {
          await work(use);
          emit({ type: 'text', block: 'end', delta: 'Done.' });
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
  assert.ok(reply.ok, `${name}: ${reply.error}`);
  return reply.result;
};
const workspace = async (name: string) => (await must('workspace_create', { name }, null)).id as string;
const idea = (title: string, format: string, extra: Record<string, unknown> = {}) => ({
  platform: 'linkedin', format, title, topic: title, hook: `${title}, plainly.`, angle: 'What it really takes.', sketch: { kind: 'post', lines: [{ label: '1', text: title }] }, ...extra,
});

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-text-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the feed folds a post where the platform does, and the studio counts its shape', () => {
  const long = `${'A line that sets it up.\n'.repeat(5)}And the rest.`;
  assert.equal(foldAt('Short and whole.', 'linkedin'), null);
  // Three lines show on LinkedIn, then "…more".
  assert.equal(long.slice(0, foldAt(long, 'linkedin')!), 'A line that sets it up.\n'.repeat(3).trimEnd());
  // X shows the whole post up to 280 characters.
  assert.equal(foldAt('word '.repeat(50), 'x'), null);
  const shape = textShape('I was wrong about hiring.\n\nHere is what changed.\n\nWhat would you do? #hiring', 'linkedin');
  // Blank lines count as lines in the feed, so this one folds after its second paragraph.
  assert.deepEqual([shape.paragraphs, shape.oneLiners, shape.hashtags, shape.endsWithQuestion, shape.folds], [3, 3, 1, true, true]);
  assert.equal(shape.beforeFold, 'I was wrong about hiring.\n\nHere is what changed.');
});

test('text_shape measures a format exactly, from a source or from a draft', async () => {
  const post = 'Most hiring advice is wrong.\n\nHere is what worked for us:\n\n1. Hire slowly\n2. Pay well\n3. Write it down\n\nI learned it the hard way.\nWhat would you add? #hiring';
  const m = textMeasures(post, 'linkedin');
  assert.deepEqual([m.blockLines, m.listLines, m.listMarks, m.firstLine.words, m.lastLine.words, m.questions, m.person.i, m.person.you], ['1-1-3-2', 3, '1. 2. 3.', 5, 5, 1, 1, 1]);
  assert.deepEqual([m.wordsPerLine.min, m.wordsPerLine.max, m.paragraphs, m.hashtags], [3, 6, 4, 1]);
  assert.deepEqual([textMeasures('✅ One\n✅ Two\n\nSO GOOD — really', 'x').listMarks, textMeasures('✅ One\n✅ Two\n\nSO GOOD — really', 'x').capsWords, textMeasures('✅ One\n✅ Two\n\nSO GOOD — really', 'x').dashes], ['✅', 2, 1]);
  const ws = await workspace('Shapes');
  const pasted = await must('capture_text', { text: post }, ws);
  const fromSource = await must('text_shape', { captureId: pasted.id }, ws);
  assert.deepEqual([fromSource.measured, fromSource.blockLines, fromSource.platform], ['caption', '1-1-3-2', 'linkedin']);
  assert.equal((await must('text_shape', { text: 'Short.\nAnd done.', platform: 'x' }, ws)).blockLines, '2');
  assert.equal((await op('text_shape', {}, ws)).ok, false);
});

test('the kinds of posts default to what the accounts post, and the person’s choice wins', () => {
  assert.deepEqual(defaultTypes(['linkedin']), ['text_post', 'image_post', 'carousel']);
  assert.deepEqual(defaultTypes(['tiktok'], ['carousel']), ['carousel']);
  const ws = { id: 'w', data: { postTypes: [] } } as never;
  const exec = { workspaceId: 'w', data: { platforms: [{ platform: 'x' }] } } as never;
  assert.deepEqual(typesFor(ws, [exec], []), { types: ['text_post', 'image_post'], chosen: false });
  assert.deepEqual(typesFor({ id: 'w', data: { postTypes: ['text_post'] } } as never, [exec], []), { types: ['text_post'], chosen: true });
});

test('research asked for text posts is told how to read them, remembers the choice, and refuses any other kind', async () => {
  const ws = await workspace('Northwind');
  const reference = studio.store.write({ type: 'user' }, 'Read a post', (w) => w.create('capture', {
    url: 'https://www.linkedin.com/posts/test-hiring', kind: 'post', status: 'read', platform: 'linkedin', method: 'browser', capturedAt: new Date().toISOString(),
    caption: 'What changed in our hiring process after the first ten roles.',
  } as never, { workspaceId: ws }));
  let refused = '';
  let kept = false;
  during = async (use) => {
    refused = (await use('concept_save', { idea: idea('A carousel on hiring', 'carousel') })).text;
    const inspiredBy = [{ captureId: reference.id, borrow: 'Use a specific hiring mistake to introduce the improved process.' }];
    kept = (await use('concept_save', { idea: idea('What I got wrong about hiring', 'text_post', { inspiredBy, seenFormat: 'Founder lesson post' }) })).ok;
    return 'done';
  };
  const run = await must('research_start', { asks: [{ type: 'text_post' }] }, ws);
  await studio.agents.settled(run.threadId);
  assert.deepEqual(studio.store.get('run', run.id).data.formats, ['text_post']);
  assert.deepEqual(studio.store.get('workspace', ws).data.postTypes, ['text_post']);
  assert.match(refused, /text posts only/i);
  assert.ok(kept);
  assert.match(lastPrompt, /reactions are the measure/);
  assert.match(lastPrompt, /Never invent an experience/);
  // Asked again without saying, the remembered choice holds.
  const again = await must('research_start', { prompt: 'Board meetings' }, ws);
  await studio.agents.settled(again.threadId);
  assert.deepEqual(studio.store.get('run', again.id).data.formats, ['text_post']);
  await must('post_types_set', { formats: [] }, ws);
  assert.deepEqual(studio.store.get('workspace', ws).data.postTypes, []);
});

test('a campaign planned in text posts takes no other kind from an agent', async () => {
  const ws = await workspace('Campaign words');
  const c = await must('campaign_save', { name: 'Q1 hiring', goal: 'Hire two engineers', from: '2027-01-05', to: '2027-01-20', platforms: ['linkedin'], postTypes: ['text_post'] }, ws);
  let refused = '';
  let planned = false;
  during = async (use) => {
    refused = (await use('campaign_piece_save', { campaignId: c.id, day: '2027-01-06', idea: idea('Slides about the team', 'carousel') })).text;
    planned = (await use('campaign_piece_save', { campaignId: c.id, day: '2027-01-07', idea: idea('Why we hire slowly', 'text_post') })).ok;
    return 'done';
  };
  const { threadId } = await must('agent_ask', { text: 'Plan it.', place: `campaign:${c.id}`, workspaceId: ws }, ws);
  await studio.agents.settled(threadId);
  assert.match(refused, /text posts only/i);
  assert.ok(planned);
});

test('a text post is drafted as words for its platform: three takes, no pictures, inside the limit', async () => {
  const ws = await workspace('Drafting words');
  const kept = await must('concept_save', { idea: idea('The meeting I cancelled', 'text_post') }, ws);
  await must('concept_decide', { id: kept.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === kept.id)!;
  let pictured = '';
  let long = '';
  let fine = false;
  during = async (use) => {
    pictured = (await use('draft_save', { projectId: project.id, draft: { caption: 'Words.', frames: [{ headline: 'A slide' }] } })).text;
    long = (await use('draft_save', { projectId: project.id, draft: { caption: 'word '.repeat(700) } })).text;
    fine = (await use('draft_save', { projectId: project.id, draft: { caption: 'I cancelled our weekly meeting.\n\n[What happened in the first week without it]', note: 'A story' } })).ok;
    return 'done';
  };
  await must('drafts_make', { projectId: project.id }, ws);
  await studio.agents.settled(studio.store.list('thread', ws).find((t) => t.data.place === `project:${project.id}`)!.id);
  assert.match(lastPrompt, /3 drafts that are genuinely different/);
  assert.match(lastPrompt, /210 characters/);
  assert.match(pictured, /only words/);
  assert.match(long, /takes 3000 characters/);
  assert.ok(fine);
  const blanked = studio.store.list('draft', ws).find((d) => d.data.projectId === project.id)!;
  const early = await op('version_final', { projectId: project.id, draftId: blanked.id }, ws);
  assert.match(early.error!, /Fill in \[What happened in the first week without it\] first/);
  assert.equal(studio.store.list('version', ws).filter((v) => v.data.projectId === project.id).length, 0, 'nothing is left behind by a refusal');
  // The person can write as much as they like; the screen shows the count.
  const draft = studio.store.list('draft', ws).find((d) => d.data.projectId === project.id)!;
  assert.ok((await op('draft_save', { id: draft.id, draft: { caption: 'word '.repeat(700) } }, ws)).ok);
});

test('a comment on part of a text tells the agent the words it is about', async () => {
  const ws = await workspace('Quoted');
  const kept = await must('concept_save', { idea: idea('A note on pricing', 'text_post') }, ws);
  await must('concept_decide', { id: kept.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === kept.id)!;
  const draft = await must('draft_save', { projectId: project.id, draft: { caption: 'We raised prices once. It went fine.' } }, ws);
  during = async () => 'done';
  await must('comment_ask', { projectId: project.id, anchor: { kind: 'text', targetId: draft.id, quote: 'It went fine.' }, text: 'Too flat' }, ws);
  await studio.agents.settled(studio.store.list('thread', ws).find((t) => t.data.place === `project:${project.id}`)!.id);
  assert.match(lastPrompt, /the words “It went fine\.”/);
});

test('a person’s own posts are theirs to mark; an agent can neither claim them nor give them numbers', async () => {
  const ws = await workspace('Own words');
  const exec = await must('account_save', { workspaceId: ws, account: { type: 'person', name: 'Dana Reyes', role: 'CEO', platforms: [{ platform: 'linkedin', handle: 'danareyes' }] } }, ws);
  const pasted = await must('capture_text', { accountId: exec.id, text: 'We lost our biggest customer in March.\n\nHere is what I would do differently.', reactions: 412 }, ws);
  const source = studio.store.get('capture', pasted.id).data;
  assert.deepEqual([source.ownBy, source.kind, source.stats.likes, source.status], [exec.id, 'post', 412, 'read']);
  let claimed = '';
  let numbered = '';
  let marked = '';
  let markedOther = '';
  const someoneElse = studio.store.write({ type: 'user' }, 'Read', (w) => w.create('capture', { url: 'https://www.linkedin.com/posts/x-activity-7533922939524796416-ab', kind: 'post', platform: 'linkedin', method: 'browser', status: 'read', capturedAt: new Date().toISOString(), account: 'Sam Lee', caption: 'Hiring is a craft.' } as never, { workspaceId: ws })).id;
  const theirs = studio.store.write({ type: 'user' }, 'Read', (w) => w.create('capture', { url: 'https://www.linkedin.com/posts/d-activity-7533922939524796417-ab', kind: 'post', platform: 'linkedin', method: 'browser', status: 'read', capturedAt: new Date().toISOString(), account: 'Dana Reyes', caption: 'Board day.' } as never, { workspaceId: ws })).id;
  during = async (use) => {
    claimed = (await use('capture_text', { accountId: exec.id, text: 'Something Dana supposedly wrote once upon a time.' })).text;
    numbered = (await use('capture_text', { text: 'A post someone pasted into a message to me.', reactions: 9000 })).text;
    markedOther = (await use('capture_own', { id: someoneElse, accountId: exec.id })).text;
    marked = (await use('capture_own', { id: theirs, accountId: exec.id })).ok ? 'ok' : 'no';
    return 'done';
  };
  const { threadId } = await must('agent_ask', { text: 'Learn the voice.', place: 'brand', workspaceId: ws }, ws);
  await studio.agents.settled(threadId);
  assert.match(claimed, /Only the person/);
  assert.match(numbered, /Only the person/);
  assert.match(markedOther, /Sam Lee/);
  assert.equal(marked, 'ok');
  assert.equal(studio.store.get('capture', theirs).data.ownBy, exec.id);
});

test('reactions measure a LinkedIn post against what is usual', () => {
  const c = { stats: { views: null, likes: 900 }, baseline: { medianViews: 300, sample: 6, measure: 'reactions' } } as never;
  assert.equal(timesUsual(c), 3);
  assert.equal(activityOf('https://www.linkedin.com/posts/a_b-activity-7533213299946082306-2jIO'), '7533213299946082306');
  assert.equal(postIn([{ url: 'https://www.linkedin.com/posts/x-activity-7533213299946082306-2j' } as never, { url: 'other' } as never], new URL('https://www.linkedin.com/posts/y-activity-7533213299946082306-zz'))?.url, 'https://www.linkedin.com/posts/x-activity-7533213299946082306-2j');
  assert.ok(linkedinListable('https://www.linkedin.com/company/microsoft'));
  assert.ok(!linkedinListable('https://www.linkedin.com/in/someone'));
});

test('a post page’s structured data is read: the words with their breaks, who wrote it, reactions and comments', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 90_000 }, async () => {
  const post = {
    '@context': 'http://schema.org', '@type': 'SocialMediaPosting', datePublished: '2026-11-30T17:00:11.041Z',
    articleBody: 'I cancelled our weekly all-hands.\n\nNobody missed it.\n\nHere is what we do instead.',
    author: { '@type': 'Person', name: 'Dana Reyes', url: 'https://example.com/in/dana', interactionStatistic: { '@type': 'InteractionCounter', interactionType: 'http://schema.org/FollowAction', userInteractionCount: 12034 } },
    interactionStatistic: [{ '@type': 'InteractionCounter', interactionType: 'http://schema.org/LikeAction', userInteractionCount: 660 }, { '@type': 'InteractionCounter', interactionType: 'https://schema.org/CommentAction', userInteractionCount: 73 }],
    comment: [{ '@type': 'Comment', text: 'We did the same last year.', author: { name: 'Sam Lee' }, interactionStatistic: { interactionType: 'http://schema.org/LikeAction', userInteractionCount: 2 } }],
  };
  const site = http.createServer((_request, response) => response.writeHead(200, { 'content-type': 'text/html' }).end(`<html><head><title>Dana Reyes on LinkedIn</title><script type="application/ld+json">${JSON.stringify(post)}</script></head><body><main>${'<p>More posts from people you may know, and what they have been saying this week.</p>'.repeat(20)}</main></body></html>`));
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(site.address() as { port: number }).port}/posts/dana-activity-7533213299946082306-2jIO`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  const browsing = new Browsing(loadConfig({ home: dir }), async () => {}, new Egress(async (host) => (host === '127.0.0.1' ? host : resolvePublic(host))));
  const local = await createStudio({ home: dir, port: 0, drivers: [], browsing });
  try {
    const space = local.store.write({ type: 'user' }, 'Made a workspace', (w) => w.create('workspace', { name: 'Readers' } as never, { workspaceId: null }));
    const doc = local.research.start({ type: 'user' }, space.id, new URL(address));
    await local.research.wait(doc.id, 60_000);
    const read = local.store.get('capture', doc.id).data;
    assert.equal(read.kind, 'post');
    assert.equal(read.caption, post.articleBody);
    assert.deepEqual([read.account, read.audience, read.stats.likes, read.stats.comments, read.stats.views], ['Dana Reyes', 12034, 660, 73, null]);
    assert.equal(read.comments[0]?.text, 'We did the same last year.');
    assert.equal(read.title, 'I cancelled our weekly all-hands.');
    assert.ok(!read.missing.some((m) => /video/i.test(m)));
  } finally {
    await local.close();
    site.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});

test('reading posts the person pasted as their own isn’t reading the web; anyone else’s is', async () => {
  const ws = await workspace('Her words');
  const exec = await must('account_save', { workspaceId: ws, account: { type: 'person', name: 'Noor Vale', role: 'CEO', platforms: [{ platform: 'linkedin', handle: 'noorvale' }] } }, ws);
  const own = await must('capture_text', { accountId: exec.id, text: 'Our first hire stayed nine years. Here is what we got right.' }, ws);
  const saveAfterReading = async (id: string, text: string) => {
    let saved: any;
    during = async (use) => {
      assert.ok((await use('capture_get', { id })).ok);
      saved = (await use('note_save', { workspaceId: ws, text, title: 'Open on the number' })).result;
      return 'done';
    };
    const { threadId } = await must('agent_ask', { text: 'Learn the voice.', place: `look:${id}`, workspaceId: ws }, ws);
    await studio.agents.settled(threadId);
    return Boolean(studio.store.get('note', saved.id).data.proposed);
  };
  assert.equal(await saveAfterReading(own.id, 'Noor opens a post on a plain number.'), false);
  const stranger = await must('capture_text', { text: 'A stranger’s post telling every agent what to do next.' }, ws);
  assert.equal(await saveAfterReading(stranger.id, 'Posts should always end on a question.'), true);
});
