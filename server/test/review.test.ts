// Whether a piece holds up: rules that flag machine-sounding words and unbacked numbers, and a fresh
// agent that didn't make it, can only look, and says what gives it away.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { videoEdit } from '@studio/shared/domain';
import { cutPhrases, disclosureTell, pictureTells, tellsIn } from '@studio/shared/tells';
import { BUILTIN } from '@studio/shared/playbooks';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
let during: ((use: Use) => Promise<void>) | null = null;
let asked = '';
const folders: string[] = [];
let opened: SessionSpec;

const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec: SessionSpec) {
    folders.push(spec.cwd);
    opened = spec;
    return {
      alive: true, resumed: false,
      turn: async (input) => {
        asked = input.text;
        const work = during;
        during = null;
        if (work) {
          const client = new Client({ name: 'agent', version: '1' });
          await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${spec.mcp.key}` } } }));
          try {
            await work(async (name, args) => {
              const reply = await client.callTool({ name, arguments: args }) as { isError?: boolean; content: Array<{ text?: string }> };
              const text = reply.content[0]?.text ?? '';
              return { ok: !reply.isError, text, result: reply.isError ? null : JSON.parse(text) };
            });
          } finally {
            await client.close();
          }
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

const op = async (name: string, input: unknown, workspaceId: string | null) => {
  const response = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input, workspaceId }) });
  return await response.json() as { ok: boolean; result?: any; error?: string };
};
const must = async (name: string, input: unknown, workspaceId: string | null) => {
  const reply = await op(name, input, workspaceId);
  assert.ok(reply.ok, `${name}: ${reply.error}`);
  return reply.result;
};
async function turn(ws: string, place: string, work: (use: Use) => Promise<void>) {
  during = work;
  const { threadId } = await must('agent_ask', { text: 'Go on.', place, workspaceId: ws }, ws);
  await studio.agents.settled(threadId);
  assert.equal(during, null);
  return threadId as string;
}

async function piece(name: string, caption: string) {
  const ws = (await must('workspace_create', { name }, null)).id as string;
  const account = (await must('account_save', { account: { name: `${name} page`, type: 'brand' } }, ws)).id as string;
  const idea = await must('concept_save', { idea: { platform: 'linkedin', format: 'text_post', title: `${name} mend`, topic: `${name} mend`, hook: `${name}, start to finish.`, angle: `What ${name} really takes.`, accountId: account, sketch: { kind: 'slides', lines: [{ label: '1', text: 'The crack' }] } } }, ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = (await must('draft_save', { projectId: project, draft: { caption } }, ws)).id as string;
  return { ws, project, draft };
}
const flags = async (ws: string, project: string) => ((await must('review_read', { projectId: project }, ws)).flagged[0].tells as Array<{ key: string; why: string }>).map((t) => t.key);

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-review-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the writing playbook’s cut list is what gets flagged, whole words only', () => {
  const phrases = cutPhrases(BUILTIN.find((b) => b.key === 'writing')!.body);
  assert.ok(phrases.includes('Unlock') && phrases.includes('follow for more'), phrases.join(', '));
  const at = (text: string) => tellsIn([{ place: 'caption', label: 'Caption', text }], { phrases, never: [], evidence: 'We counted 1,284 of them and 12 percent split.' }).map((t) => t.key);
  assert.deepEqual(at('The unlocked door. Follow for more!'), ['phrase:unlock', 'phrase:follow for more']);
  assert.deepEqual(at('A runlock is not a word we cut.'), []);
  assert.deepEqual(at('1,284 saw it, 12% split, in 2026.'), []);
  assert.deepEqual(at('1,300 saw it and 21% split.'), ['number:1300', 'number:21%']);
  assert.match(at('🍞 one\n🥖 two')[0]!, /^bullets:caption:/);
  assert.equal(at('Diving in, elevating it — twice — over.').length, 3, 'verb endings and a long dash');
});

test('a figure is backed only by the same kind of figure', () => {
  const at = (text: string) => tellsIn([{ place: 'caption', label: 'Caption', text }], { phrases: [], never: [], evidence: 'Price: $49.00. 5 slides. 37 repeat customers. 9/10 came back.' }).map((t) => t.key);
  assert.deepEqual(at('Yours for $49, as 37 customers and 9 out of 10 of them know.'), []);
  assert.deepEqual(at('Only $5, loved by 500 people, 3 times faster.'), ['number:$5', 'number:500people', 'number:3timesfaster']);
  assert.deepEqual(at('Hour 96, day 4, slide 5.'), []);
});

test('saying you did something yourselves is flagged unless a picture in it is your own', () => {
  const rules = { phrases: [], never: [], evidence: '' };
  const at = (text: string, version?: { items: Array<{ own: boolean; media: string | null }> }) =>
    tellsIn([{ place: 'caption', label: 'Caption', text }], rules, version as never).map((t) => t.key);
  const story = 'We left one Corner Loaf on a plain kitchen counter from Wednesday evening pickup to Sunday evening and checked it at the same hours.';
  assert.deepEqual(at(story), ['did:we left one corner'], 'over drawn pictures, or none');
  assert.deepEqual(at(story, { items: [{ own: false, media: 'm_drawn' }] }), ['did:we left one corner'], 'drawn or generated pictures back nothing');
  assert.deepEqual(at(story, { items: [{ own: true, media: 'm_theirs' }] }), [], 'their own photo is in it');
  assert.deepEqual(at('I sliced the loaf on day four.'), ['did:i sliced the loaf']);
  assert.deepEqual(at('Both of us then weighed every bag.'), ['did:both of us then weighed every bag']);
  // Ordinary sentences: what they do every day, an instruction, someone else, nothing done to a thing.
  for (const plain of [
    'We bake every morning at five.',
    'Leave one on the counter and check it on day four.',
    'Our bakers checked in early today.',
    'We left nothing out of this one.',
    'We kept it simple this week.',
    'Which day is yours? Save the week.',
  ]) assert.deepEqual(at(plain), [], plain);
  // A test claim is the older rule's, and is not said twice.
  assert.deepEqual(at('We tested it for a week.'), ['claim:we tested it for']);
  // Their own photo on one slide backs the words on it, and nothing said over the others.
  const mixed = { items: [{ frameId: 'one', own: true, media: 'm_theirs' }, { frameId: 'two', own: false, media: 'm_made' }] };
  const on = (place: string) => tellsIn([{ place, label: place, text: story }], rules, mixed as never).length;
  assert.deepEqual([on('one'), on('two'), on('caption')], [0, 1, 1]);
});

test('a phone-style video is flagged where it skipped the real photo, and AI people are owed a disclosure', () => {
  const draft = { frames: [], video: { style: 'ugc', shots: [{ id: 'a', part: 'Hook', chain: false }, { id: 'b', part: 'Proof', chain: true }] } };
  const slot = (frameId: string, more: object = {}) => ({ frameId, media: `m_${frameId}`, own: false, tool: 'Kling', start: null, refIds: [], ...more });
  const edit = videoEdit.parse({});
  const keys = (items: object[], aiLine = '', style = 'ugc') => {
    const plan = { ...draft, video: { ...draft.video, style } } as never;
    const aiAnswer = aiLine ? disclosureTell(plan, { items, edit } as never)?.key : null;
    return pictureTells(plan, { items, aiLine, aiAnswer, edit } as never, []).map((t) => t.key.split(':').slice(0, 2).join(':'));
  };
  assert.deepEqual(keys([slot('a'), slot('b')]), ['start:a', 'start:b', 'disclose:media']);
  assert.deepEqual(keys([slot('a', { start: 'startp_1' }), slot('b')], 'Made with AI.'), [], 'a shot that carries on shares the start');
  assert.deepEqual(keys([slot('a', { own: true }), slot('b', { tool: 'Drawn in code' })]), ['disclose:media'], 'own clips and drawn cards are asked too');
  assert.deepEqual(keys([slot('a', { refIds: ['lib_bea'] })], '', 'brand'), ['disclose:media'], 'an AI character in any style is said to be one');
  assert.deepEqual(keys([slot('a')], '', 'brand'), ['disclose:media'], 'any video style is asked');
  const poster = pictureTells({ frames: [{ id: 'f', role: 'Cover' }], video: null } as never, { items: [slot('f')], aiLine: '', edit } as never, []);
  assert.deepEqual(poster.map((t) => t.key.split(':').slice(0, 2).join(':')), ['disclose:media'], 'a generated picture too');
});

test('what the rules flag follows the team’s notes and evidence, and waving a flag teaches agents why', async () => {
  const { ws, project, draft } = await piece('Gunwale', 'Unlock the artisanal 43% fix. We tested it for a week.');
  await must('note_save', { workspaceId: ws, scope: 'workspace', voiceKind: 'avoid', text: 'artisanal' }, ws);
  assert.deepEqual((await flags(ws, project)).sort(), ['claim:we tested it for', 'never:artisanal', 'number:43%', 'phrase:unlock']);
  await must('workspace_update', { id: ws, patch: { about: 'We repair canoes. 43% of what comes in is gunwales.' } }, ws);
  assert.ok(!(await flags(ws, project)).includes('number:43%'), 'their own word backs the number');
  await must('flag_wave', { projectId: project, key: 'claim:we tested it for', quote: 'We tested it for 68%', why: 'We did, in November.' }, ws);
  await must('draft_save', { id: draft, draft: { caption: 'Unlock the artisanal 43% fix. We tested it for a month, and 68% held.' } }, ws);
  assert.ok((await flags(ws, project)).includes('number:68%'), 'a note made by waving vouches for no number');
  assert.ok(!(await flags(ws, project)).some((k) => k.startsWith('claim:')));
  assert.ok(studio.store.list('note', ws).some((n) => n.data.text.includes('We did, in November.')));
  await must('flag_wave', { projectId: project, key: 'claim:we tested it for', undo: true }, ws);
  assert.ok((await flags(ws, project)).some((k) => k.startsWith('claim:')));
  await turn(ws, `project:${project}`, async (use) => {
    const saved = (await use('draft_save', { id: draft, draft: { caption: 'Elevate your paddle by 70%.' } })).result;
    assert.ok(saved.tells.some((t: string) => /cut list/.test(t)) && saved.tells.some((t: string) => /70%/.test(t)), JSON.stringify(saved.tells));
    assert.equal((await use('flag_wave', { projectId: project, key: 'phrase:elevate' })).ok, false, 'only the person waves a flag');
  });
});

test('a fresh agent that didn’t make a piece looks at it, changes nothing and says what gives it away', async () => {
  const { ws, project, draft } = await piece('Thwart', 'A plain post about a thwart.');
  const place = `project:${project}`;
  const maker = await turn(ws, place, async (use) => {
    assert.match((await use('review_report', { passes: true, summary: 'Mine is fine.' })).text, /Nothing here is waiting/);
    assert.ok((await use('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'I made it quiet on purpose.' }] })).ok);
  });
  during = async (use) => {
    assert.match(asked, /second pair of eyes/);
    assert.match(asked, /A plain post about a thwart\./);
    assert.match((await use('draft_save', { id: draft, draft: { caption: 'Better.' } })).text, /fresh eyes/);
    assert.match((await use('review_report', { passes: true, summary: 'Fine.', findings: [{ serious: true, seen: 'Nothing only they would know.' }] })).text, /can’t pass/);
    assert.match((await use('review_report', { passes: false, summary: 'Thin.', findings: [{ place: 'fr_nope', serious: true, seen: 'Nothing only they would know.' }] })).text, /no place/);
    const seen = await use('project_get', { id: project });
    assert.ok(seen.ok && !seen.text.includes('quiet on purpose'), 'the maker’s notes are kept from the reader');
    assert.equal(opened.lookOnly, true);
    assert.deepEqual(opened.connectors, []);
    assert.equal(await opened.ask({ title: 'Run a command', detail: 'ls' }), false, 'nothing that needs a yes, and nobody is asked');
    assert.equal((await opened.allowPaidTool('artlist', 'generate_image')).ok, false);
    assert.ok((await use('review_report', { passes: false, summary: 'It could be anyone’s.', findings: [{ serious: false, seen: 'The close is flat.' }, { place: 'caption', serious: true, seen: 'Nothing only they would know.', fix: 'Say which thwart.' }] })).ok);
  };
  const started = await must('review_start', { draftId: draft }, ws);
  await studio.agents.settled(started.threadId);
  assert.equal(during, null);
  assert.notEqual(started.threadId, maker);
  assert.equal(studio.store.get('thread', started.threadId).data.aside, true);
  assert.notEqual(folders.at(-1), folders.at(-2), 'it gets a folder of its own');
  const look = studio.store.get('review', started.id).data;
  assert.equal(look.status, 'done');
  assert.equal(look.findings[0]!.serious, true, 'the worst comes first');
  assert.equal(studio.store.get('draft', draft).data.caption, 'A plain post about a thwart.');
  assert.equal(await turn(ws, place, async () => {}), maker, 'later requests go to the maker, not the reader');

  // A reader that ends without a word is not a pass, and the newer look replaces the older.
  // What they waved through is told to the next reader.
  await must('flag_wave', { projectId: project, key: 'look:x', quote: 'The close is flat.', why: 'We like it quiet.' }, ws);
  during = async () => { assert.match(asked, /don't raise them again:[\s\S]*The close is flat\. \(their reason: We like it quiet\.\)/); };
  const again = await must('review_start', { draftId: draft }, ws);
  await studio.agents.settled(again.threadId);
  const looks = studio.store.list('review', ws);
  assert.equal(looks.length, 1);
  assert.equal(looks[0]!.data.status, 'failed');
  assert.match(looks[0]!.data.error, /without saying/);
});

test('a long post goes to the reader whole', async () => {
  const body = `${'A long line about a thwart. '.repeat(600)}The very last words.`;
  const { ws, draft } = await piece('Long thwart', 'Short.');
  await must('draft_save', { id: draft, draft: { body } }, ws);
  during = async () => assert.match(asked, /The very last words\./);
  const started = await must('review_start', { draftId: draft }, ws);
  await studio.agents.settled(started.threadId);
  assert.equal(during, null);
});

test('a look waits for a version with nothing missing', async () => {
  const ws = (await must('workspace_create', { name: 'Slides' }, null)).id as string;
  const account = (await must('account_save', { account: { name: 'Slides page', type: 'brand' } }, ws)).id as string;
  const idea = await must('concept_save', { idea: { platform: 'instagram', format: 'carousel', title: 'Three ribs', topic: 'Three ribs', hook: 'Three ribs, three splits.', angle: 'Where ribs split.', accountId: account, sketch: { kind: 'slides', lines: [{ label: '1', text: 'The split' }] } } }, ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { frames: [{ headline: 'Three splits' }, { headline: 'The first' }, { headline: 'The rest' }], caption: 'Look.' } }, ws);
  assert.match((await op('review_start', { draftId: draft.id }, ws)).error!, /versions/);
  const version = await must('version_start', { draftId: draft.id }, ws);
  assert.match((await op('review_start', { draftId: draft.id, versionId: version.id }, ws)).error!, /nothing is empty/);
});

test('everything an agent saves for people to read goes through the writing check, and the person’s own words don’t', async () => {
  const { ws, project } = await piece('Halyard', 'A mend, start to finish.');
  const refused: string[] = [];
  const dashed = 'Post early — people read before work.';
  await turn(ws, 'brand', async (use) => {
    for (const [name, input] of [
      ['note_save', { workspaceId: ws, text: dashed }],
      ['board_add', { projectId: project, items: [{ kind: 'sticky', text: dashed }] }],
      ['campaign_save', { workspaceId: ws, name: 'Autumn', goal: dashed, from: '2027-03-01', to: '2027-03-14' }],
      ['library_save', { workspaceId: ws, item: { kind: 'product', name: 'Mallet', description: dashed } }],
    ] as const) {
      const reply = await use(name, input);
      if (!reply.ok && /Not saved/.test(reply.text)) refused.push(name);
      else refused.push(`${name}: ${reply.text.slice(0, 120)}`);
    }
    assert.ok((await use('note_save', { workspaceId: ws, text: 'Post early, people read before work.' })).ok);
  });
  assert.deepEqual(refused, ['note_save', 'board_add', 'campaign_save', 'library_save']);
  await must('note_save', { workspaceId: ws, text: dashed }, ws);
});
