// Making media: versions, lettering, videos drawn from code, spending, and the person's final pick.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { behindWords, drawnForPhoto, slideHtml, stillMissing } from '@studio/shared/media';
import { disclosureTell } from '@studio/shared/tells';
import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import type { Renderer } from '../src/media/render.ts';
import { castFor, holdFor } from '../src/ops/cast.ts';
import { confirmRoles, inFormat } from './inFormat.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
let during: ((use: Use) => Promise<void>) | null = null;
let asked = '';
/** Holds the pretend agent's turn open until let go. */
let hold: Promise<void> | null = null;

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
      turn: async (input) => {
        asked = input.text;
        const work = during;
        during = null;
        if (work) {
          const { client, use } = await connect(spec.mcp.key);
          try {
            await work(use);
          } finally {
            await client.close();
          }
        }
        await hold;
        return { reason: 'done' };
      },
      interrupt: async () => {}, configure: async () => true, close: async () => {},
    };
  },
};

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let drawn = 0;
const picture = () => Buffer.concat([PNG, Buffer.from(`#${++drawn}`)]);
const pages: string[] = [];
const renderer: Renderer = {
  async fonts(families) {
    return families.slice(0, 1) as string[];
  },
  still: async (html) => (pages.push(html), picture()),
  motion: async (html, motion) => {
    pages.push(html);
    fs.writeFileSync(motion.out, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(`video ${++drawn}`)]));
    motion.onProgress(0.5);
    return motion.look.map(() => picture());
  },
  close: async () => {},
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
const version = (id: string) => studio.store.get('version', id);
const project = (id: string) => studio.store.get('project', id);
const questionFor = (id: string) => {
  const { data } = version(id);
  return disclosureTell(studio.store.get('draft', data.draftId!).data, data);
};
const answerNobody = (p: { project: string; ws: string }, versionId: string) => {
  return must('version_disclose', { versionId, key: questionFor(versionId)!.key, nobody: true }, p.ws);
};
const until = async (done: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (done()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.fail('timed out');
};
const idle = (projectId: string) => until(() => studio.store.list('thread').filter((t) => t.data.place === `project:${projectId}`).every((t) => t.data.status !== 'working') && studio.store.list('message').every((m) => !m.data.queued));

const upload = async (bytes: Buffer, name: string) => {
  const response = await fetch(`${base}/api/upload?name=${name}`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1' }, body: new Uint8Array(bytes) });
  return ((await response.json()) as { result: { id: string } }).result.id;
};

async function piece(name: string, format = 'carousel', draftExtra: Record<string, unknown> = { frames: [{ headline: 'The crack', sub: 'Where it starts' }, { headline: 'The fix' }], caption: 'Mended.' }) {
  const ws = (await must('workspace_create', { name }, null)).id as string;
  const sketch = format.endsWith('video') || format === 'motion_graphic' ? { kind: 'shots', lines: [{ label: '0s', text: 'The crack' }] } : { kind: 'slides', lines: [{ label: '1', text: 'The crack' }] };
  const idea = await must('concept_save', inFormat({ idea: { platform: 'instagram', format, title: `${name}: mending a split gunwale`, topic: 'repairs', hook: 'That crack is not the end of it.', angle: 'Show the repair.', sketch } }), ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const id = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: id, draft: draftExtra }, ws);
  confirmRoles(studio.store as never);
  return { ws, project: id, draft: draft.id as string, frames: (draft.frames ?? []).map((f: { id: string }) => f.id) as string[], shots: (draft.video?.shots ?? []).map((s: { id: string }) => s.id) as string[] };
}

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-versions-'));
  studio = await createStudio({ home, port: 0, drivers: [agent], renderer });
  base = `http://127.0.0.1:${await studio.listen()}`;
  await until(() => studio.agents.providers().some((p) => p.state === 'ready'));
});

after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('a picture from the sheet of an AI character is a known AI person wherever it goes', async () => {
  const p = await piece('From the sheet', 'image_post', { frames: [{ headline: 'Meet Bea' }] });
  const bea = await must('library_save', { workspaceId: p.ws, item: { kind: 'character', name: 'Bea', isAi: true } }, p.ws);
  const portrait = await upload(picture(), 'portrait.png');
  studio.store.write({ type: 'system' }, 'On the sheet', (w) => w.update('libraryItem', bea.id, { media: [{ media: portrait, view: 'Front' }] }));
  const v = (await must('version_start', { draftId: p.draft }, p.ws)).id as string;
  await must('version_put', { versionId: v, place: p.frames[0], media: portrait }, p.ws);
  assert.match((await op('version_disclose', { versionId: v, nobody: true }, p.ws)).error!, /shows a person made with AI/);
  // Artwork drawn from the portrait, and the portrait already in use, still show them once the sheet moves on.
  const artwork = (await studio.media.add(picture(), 'artwork.png', [portrait])).id;
  await must('library_picture', { id: bea.id, media: portrait, remove: true }, p.ws);
  assert.ok(studio.media.showsAiPerson(artwork));
  assert.match((await op('version_disclose', { versionId: v, nobody: true }, p.ws)).error!, /shows a person made with AI/);
});

test('a post with an AI person needs the person’s own line saying so, and blanks are filled, before it is approved', async () => {
  const p = await piece('Said so', 'image_post', { frames: [{ headline: 'Meet Bea' }], caption: 'Bake week with [the day you started].' });
  const bea = await must('library_save', { workspaceId: p.ws, item: { kind: 'character', name: 'Bea', isAi: true } }, p.ws);
  const v = (await must('version_start', { draftId: p.draft }, p.ws)).id as string;
  await must('version_put', { versionId: v, place: p.frames[0], media: await upload(picture(), 'bea.png'), refIds: [bea.id] }, p.ws);
  // Their own upload of a made picture still names the sheet it came from.
  studio.store.write({ type: 'system' }, 'Made by an agent', (w) => { const now = version(v).data; w.update('version', v, { items: now.items.map((i) => ({ ...i, own: false })) }); });
  const approve = () => op('version_final', { projectId: p.project, versionId: v }, p.ws);
  assert.match((await approve()).error!, /Fill in \[the day you started\] first/);
  await must('draft_save', { id: p.draft, draft: { caption: 'Bake week, since Monday.' } }, p.ws);
  studio.store.write({ type: 'system' }, 'Caption', (w) => w.update('version', v, { caption: 'Bake week, since Monday.' }));
  assert.match((await approve()).error!, /Write the line that says so/);
  assert.match((await op('version_disclose', { versionId: v, nobody: true }, p.ws)).error!, /shows a person made with AI/);
  assert.match((await approve()).error!, /Write the line that says so/);
  // A note an agent left for the person is not the line viewers read.
  studio.store.write({ type: 'system' }, 'A note', (w) => w.update('version', v, { disclosure: 'Bea is made with AI; turn on the label.' }));
  assert.match((await approve()).error!, /Write the line that says so/);
  assert.match((await op('version_disclose', { versionId: v, line: 'Made with AI by [name].' }, p.ws)).error!, /Fill in \[name\] first/);
  await must('version_disclose', { versionId: v, line: 'The person in this post was made with AI.' }, p.ws);
  assert.ok((await approve()).ok);
  assert.equal(version(v).data.aiLine, 'The person in this post was made with AI.');
  assert.match((await op('version_disclose', { versionId: v, line: '' }, p.ws)).error!, /is picked as final/);
});

test('an uploaded photograph needs an answer that follows the picture through word edits', async () => {
  const p = await piece('Own photo', 'image_post', { frames: [{ headline: 'The first day' }], caption: 'Fresh today.' });
  const v = (await must('version_start', { draftId: p.draft }, p.ws)).id as string;
  await must('version_put', { versionId: v, place: p.frames[0], media: await upload(picture(), 'own.png') }, p.ws);
  const approve = () => op('version_final', { projectId: p.project, versionId: v }, p.ws);
  assert.equal(version(v).data.items[0]!.own, true);
  assert.match((await approve()).error!, /whether anyone here is made with AI/);
  await answerNobody(p, v);
  const before = version(v).data.items[0]!.composed;
  const frame = studio.store.get('draft', p.draft).data.frames[0]!;
  await must('draft_save', { id: p.draft, draft: { frames: [{ ...frame, headline: 'The next day' }], caption: 'Fresh again.' } }, p.ws);
  await studio.services.making.settled();
  assert.notEqual(version(v).data.items[0]!.composed, before);
  assert.ok((await approve()).ok);

  await must('version_final', { projectId: p.project, versionId: null }, p.ws);
  await must('version_put', { versionId: v, place: p.frames[0], media: await upload(picture(), 'next.png') }, p.ws);
  assert.match((await approve()).error!, /whether anyone here is made with AI/);
});

test('a new version leaves the previous version’s AI line behind', async () => {
  const p = await piece('New version', 'image_post', { frames: [{ headline: 'The baker' }] });
  const v = (await must('version_start', { draftId: p.draft }, p.ws)).id as string;
  await must('version_put', { versionId: v, place: p.frames[0], media: await upload(picture(), 'baker.png') }, p.ws);
  const line = 'The baker in this post was made with AI.';
  await must('version_disclose', { versionId: v, line }, p.ws);
  await must('version_final', { projectId: p.project, versionId: v }, p.ws);

  const next = (await must('version_start', { draftId: p.draft, from: v }, p.ws)).id as string;
  assert.equal(version(next).data.items[0]!.media, version(v).data.items[0]!.media);
  assert.equal(version(next).data.aiLine, '');
  assert.equal(version(next).data.aiAnswer, null);
  assert.equal(version(v).data.aiLine, line);
  assert.match((await op('version_final', { projectId: p.project, versionId: next }, p.ws)).error!, /whether anyone here is made with AI/);
});

test('a written line asks for confirmation after a different picture comes in', async () => {
  const p = await piece('Change the picture', 'image_post', { frames: [{ headline: 'First photo' }] });
  const v = (await must('version_start', { draftId: p.draft }, p.ws)).id as string;
  await must('version_put', { versionId: v, place: p.frames[0], media: await upload(picture(), 'first.png') }, p.ws);
  const original = questionFor(v)!.key;
  const line = 'The baker in this post was made with AI.';
  await must('version_disclose', { versionId: v, line, key: original }, p.ws);
  const frame = studio.store.get('draft', p.draft).data.frames[0]!;
  await must('draft_save', { id: p.draft, draft: { frames: [{ ...frame, headline: 'Fresh bread' }], caption: 'Fresh today.' } }, p.ws);
  await studio.services.making.settled();
  assert.equal(questionFor(v)!.key, original);
  const final = { projectId: p.project, versionId: v };
  await must('version_final', final, p.ws);
  await must('version_final', { ...final, versionId: null }, p.ws);
  await must('version_put', { versionId: v, place: p.frames[0], media: await upload(picture(), 'second.png') }, p.ws);
  assert.equal(version(v).data.aiLine, line);
  assert.match((await op('version_final', final, p.ws)).error!, /whether anyone here is made with AI/);
  assert.match((await op('version_disclose', { versionId: v, line, key: original }, p.ws)).error!, /media changed/);
  await must('version_disclose', { versionId: v, line, key: questionFor(v)!.key }, p.ws);
  await must('version_final', final, p.ws);
});

test('the Final screen asks about AI people with the affirmative answer on the right', () => {
  const lightbox = fs.readFileSync(new URL('../../web/src/studio/Lightbox.tsx', import.meta.url), 'utf8');
  const styles = fs.readFileSync(new URL('../../web/src/styles/app.css', import.meta.url), 'utf8');
  assert.ok(lightbox.includes('Is anyone here made with AI?'));
  assert.match(lightbox, /className="lb-ask"[^]*?No, nobody is[^]*?Add the line[^]*?<\/div>/);
  assert.match(lightbox, /answer === 'line' \? version\.data\.aiLine : 'No, nobody is\.'/);
  assert.match(lightbox, /setEditing\(true\)[^\n]*>Change<\/button>/);
  assert.match(styles, /\.lb-ask\{[^}]*justify-content:flex-end/);
});

test('a run of pictures becomes a version, lettered by the studio, and the person picks it', async () => {
  const p = await piece('Slides');
  let release!: () => void;
  hold = new Promise((resolve) => (release = resolve));
  let versionId = '';
  const source = await upload(picture(), 'source.png');
  const file = path.join(studio.config.workDir, 'locally-made.png');
  fs.writeFileSync(file, picture());
  during = async (use) => {
    versionId = /version A1 \((\w+)\)/.exec(asked)![1]!;
    const imported = await use('media_import', { path: file, sourceIds: [source] });
    assert.ok(imported.ok, imported.text);
    assert.deepEqual(studio.media.get(imported.result.id).sources, [source]);
    const html = await upload(Buffer.from(`<!doctype html><img src="media:${imported.result.id}">`), 'slide.html');
    const first = await use('graphic_render', { htmlMedia: html, width: 1080, height: 1350, versionId, place: p.frames[0] });
    assert.ok(first.ok, first.text);
    assert.deepEqual(studio.media.get(first.result.media).sources, [html, imported.result.id]);
    assert.ok(studio.media.sources(first.result.media).has(source));
    assert.deepEqual(first.result.stillEmpty, [`${p.frames[1]} (Slide 2)`]);
  };
  await must('media_make', { draftId: p.draft }, p.ws);
  await until(() => Boolean(versionId) && Boolean(version(versionId).data.items[0]?.media));
  assert.equal(version(versionId).data.making, true, 'more is on its way while the turn runs');
  assert.equal(project(p.project).data.stage, 'media');
  assert.equal(studio.store.get('draft', p.draft).data.showing, versionId);
  assert.match(asked, /Slide 2 \(empty\)/);
  assert.match(asked, /estimate_propose/);
  assert.equal((await op('media_make', { draftId: p.draft }, p.ws)).ok, false, 'one run at a time');
  release();
  hold = null;
  await idle(p.project);
  assert.equal(version(versionId).data.making, false);

  const early = await op('version_final', { projectId: p.project, versionId }, p.ws);
  assert.match(early.error!, /slide 2 is still empty/);

  // Their own photograph in the second place: lettered, and not for the agent to replace.
  const own = await upload(picture(), 'mine.png');
  const put = await must('version_put', { versionId, place: p.frames[1], media: own }, p.ws);
  assert.equal(put.own, true);
  assert.equal(put.typeset, true);
  assert.ok(put.composed);
  assert.deepEqual(studio.media.get(put.composed).sources, [own]);
  assert.match(pages.at(-1)!, /The fix/);

  // The set is lettered in the family asked for, and keeps it.
  const typed = await must('version_put', { versionId, place: p.frames[1], typeface: 'Georgia' }, p.ws);
  assert.ok(typed.composed);
  assert.equal(version(versionId).data.typeface, 'Georgia');
  assert.match(pages.at(-1)!, /font-family:"Georgia"/);

  // New words on the draft reach the slide.
  const lettered = version(versionId).data.items[1]!.composed;
  const draft = studio.store.get('draft', p.draft).data;
  await must('draft_save', { id: p.draft, draft: { frames: draft.frames.map((f, i) => (i === 1 ? { ...f, headline: 'The clean fix' } : f)) } }, p.ws);
  await studio.services.making.settled();
  assert.equal(version(versionId).data.items[1]!.headline, 'The clean fix');
  assert.notEqual(version(versionId).data.items[1]!.composed, lettered);
  assert.match(pages.at(-1)!, /The clean fix/);

  await answerNobody(p, versionId);
  await must('version_final', { projectId: p.project, versionId }, p.ws);
  assert.equal(project(p.project).data.stage, 'done');
  assert.equal(project(p.project).data.finalVersionId, versionId);
  assert.match((await op('version_put', { versionId, place: p.frames[0], media: own }, p.ws)).error!, /picked as final/);
  assert.match((await op('draft_remove', { id: p.draft }, p.ws)).error!, /final version/);

  // The final one keeps its words when the draft moves on.
  const after = studio.store.get('draft', p.draft).data;
  await must('draft_save', { id: p.draft, draft: { frames: after.frames.map((f) => ({ ...f, headline: 'Later thought' })) } }, p.ws);
  assert.equal(version(versionId).data.items[1]!.headline, 'The clean fix');
});

test('making it again keeps the earlier version and their own file; agents leave their file alone', async () => {
  const p = await piece('Again');
  let first = '';
  during = async (use) => {
    first = /version A1 \((\w+)\)/.exec(asked)![1]!;
    await use('graphic_render', { html: '<!doctype html><body>one slide drawn</body>', width: 1080, height: 1350, versionId: first, place: p.frames[0] });
  };
  await must('media_make', { draftId: p.draft }, p.ws);
  await idle(p.project);
  const own = await upload(picture(), 'mine.png');
  await must('version_put', { versionId: first, place: p.frames[1], media: own }, p.ws);
  const made = version(first).data.items[0]!.media!;

  let refused = '';
  let second = '';
  during = async (use) => {
    second = /version A2 \((\w+)\)/.exec(asked)![1]!;
    refused = (await use('version_put', { versionId: second, place: p.frames[1], media: made })).text;
    await use('graphic_render', { html: '<!doctype html><body>another go at it</body>', width: 1080, height: 1350, versionId: second, place: p.frames[0] });
  };
  await must('media_make', { draftId: p.draft, from: first }, p.ws);
  await idle(p.project);
  assert.match(refused, /their own file/);
  assert.equal(version(first).data.items[0]!.media, made, 'A1 is as it was');
  assert.equal(version(second).data.items[1]!.media, own);
  assert.notEqual(version(second).data.items[0]!.media, made);
  assert.deepEqual(version(second).data.items[0]!.earlier, [made]);

  await must('version_show', { draftId: p.draft, versionId: first }, p.ws);
  assert.equal(studio.store.get('draft', p.draft).data.showing, first);
  await must('version_remove', { id: first }, p.ws);
  assert.equal(studio.store.get('draft', p.draft).data.showing, second);
});

test('a comment on a picture opens a new version for just that change', async () => {
  const p = await piece('Comment');
  let first = '';
  during = async (use) => {
    first = /version A1 \((\w+)\)/.exec(asked)![1]!;
    for (const place of p.frames) await use('graphic_render', { html: '<!doctype html><body>a slide drawn in code</body>', width: 1080, height: 1350, versionId: first, place });
    await use('version_finish', { versionId: first });
  };
  await must('media_make', { draftId: p.draft }, p.ws);
  await idle(p.project);
  const kept = version(first).data.items[1]!.media;
  let second = '';
  during = async (use) => {
    assert.match(asked, new RegExp(`looking at version A1 \\(${first}\\)`));
    const opened = await use('version_start', { draftId: p.draft, from: first, remake: [p.frames[0]] });
    second = opened.result.id;
    assert.equal(version(second).data.making, true);
    await use('graphic_render', { html: '<!doctype html><body>less shine this time</body>', width: 1080, height: 1350, versionId: second, place: p.frames[0] });
  };
  await must('comment_ask', { projectId: p.project, anchor: { kind: 'spot', targetId: p.frames[0], x: 0.5, y: 0.4, t: null, versionId: first }, text: 'Less shine.' }, p.ws);
  await idle(p.project);
  assert.equal(version(second).data.label, 'A2');
  assert.equal(version(second).data.items[1]!.media, kept);
  assert.equal(version(second).data.making, false, 'the turn is over');
});

test('paid pictures wait for the person, and the version carries on when they say yes', async () => {
  const p = await piece('Paid');
  let versionId = '';
  during = async (use) => {
    versionId = /version A1 \((\w+)\)/.exec(asked)![1]!;
    const proposed = await use('estimate_propose', { title: 'Two photographs', items: [{ label: 'Photograph', count: 2, unitCost: 5 }], tool: 'paint', uses: ['generate_image'] });
    assert.ok(proposed.ok, proposed.text);
  };
  await must('media_make', { draftId: p.draft }, p.ws);
  await idle(p.project);
  const estimate = studio.store.list('estimate', p.ws)[0]!;
  assert.equal(estimate.data.versionId, versionId);
  assert.equal(estimate.data.projectId, p.project);
  assert.equal(version(versionId).data.making, false);
  let release!: () => void;
  hold = new Promise((resolve) => (release = resolve));
  await must('estimate_decide', { estimateId: estimate.id, approve: true }, p.ws);
  assert.equal(version(versionId).data.making, true);
  release();
  hold = null;
  await idle(p.project);
  assert.equal(version(versionId).data.making, false);
});

test('a motion piece is drawn from code into its finished video', async () => {
  const p = await piece('Motion', 'motion_graphic', { video: { durationSec: 6, style: 'motion', continuity: {}, shots: [{ part: 'Hook', from: 0, to: 3, sees: 'The words arrive' }, { part: 'Payoff', from: 3, to: 6, sees: 'The mend' }] }, caption: 'Six seconds.' });
  const sketch = await upload(picture(), 'logo.png');
  const audio = await upload(Buffer.from('RIFF0000WAVE'), 'tone.wav');
  let versionId = '';
  let said: any;
  during = async (use) => {
    versionId = /version A1 \((\w+)\)/.exec(asked)![1]!;
    assert.match(asked, /draw the whole video in code/);
    assert.match(asked, /cut · Finished video \(empty\)/);
    assert.doesNotMatch(asked, /· Hook \(empty\)/);
    said = (await use('motion_render', { html: `<!doctype html><img src="media:${sketch}"><body>moving</body>`, width: 1080, height: 1920, seconds: 6, audio, versionId, place: 'cut' })).result;
  };
  await must('media_make', { draftId: p.draft }, p.ws);
  await idle(p.project);
  assert.equal(said.status, 'done');
  assert.equal(said.images.length, 3);
  assert.deepEqual(studio.media.get(said.media).sources, [sketch, audio]);
  for (const image of said.images) assert.deepEqual(studio.media.get(image).sources, [said.media]);
  assert.match(pages.at(-1)!, /src="data:image\/png;base64,/);
  const cut = version(versionId).data.items.find((i) => i.frameId === 'cut')!;
  assert.equal(cut.media, said.media);
  assert.deepEqual(stillMissing(studio.store.get('draft', p.draft).data, version(versionId).data), []);
  assert.match((await op('version_final', { projectId: p.project, versionId }, p.ws)).error!, /whether anyone here is made with AI/);
  await answerNobody(p, versionId);
  await must('version_final', { projectId: p.project, versionId }, p.ws);
});

test('words alone can be marked final; an incomplete or foreign thing cannot', async () => {
  const p = await piece('Words', 'text_post', { caption: 'A plain post about the mend.' });
  assert.match((await op('media_make', { draftId: p.draft }, p.ws)).error!, /words only/);
  const done = await must('version_final', { projectId: p.project, draftId: p.draft }, p.ws);
  assert.equal(done.stage, 'done');
  assert.equal(questionFor(done.finalVersionId), undefined);
  assert.match((await op('draft_save', { id: p.draft, draft: { caption: 'Changed after the yes.' } }, p.ws)).error!, /words are approved/);
  await must('version_final', { projectId: p.project, versionId: null }, p.ws);
  assert.equal(project(p.project).data.finalVersionId, null);
  await must('draft_save', { id: p.draft, draft: { caption: 'Changed after reopening.' } }, p.ws);
  const other = await piece('Other');
  assert.equal((await op('version_final', { projectId: other.project, versionId: done.finalVersionId }, other.ws)).ok, false);
});

test('a slide with its words drawn in keeps them, so a later change shows; tools get plain names', async () => {
  const p = await piece('Drawn');
  let versionId = '';
  during = async (use) => {
    versionId = /version A1 \((\w+)\)/.exec(asked)![1]!;
    await use('graphic_render', { html: '<!doctype html><body>the crack, drawn</body>', width: 1080, height: 1350, versionId, place: p.frames[0] });
    await use('version_finish', { versionId, madeWith: ['mcp__studio__graphic_render', 'Drawn in code (HTML and CSS) by the studio', 'media_import', 'Imagen'] });
  };
  await must('media_make', { draftId: p.draft }, p.ws);
  await idle(p.project);
  assert.deepEqual(version(versionId).data.madeWith, ['Drawn in code', 'Imagen']);
  const frames = studio.store.get('draft', p.draft).data.frames;
  await must('draft_save', { id: p.draft, draft: { frames: frames.map((f, i) => (i === 0 ? { ...f, headline: 'A new line' } : f)) } }, p.ws);
  await studio.services.making.settled();
  assert.equal(version(versionId).data.items[0]!.headline, 'The crack', 'the picture still says what it says');
  assert.deepEqual(behindWords(studio.store.get('draft', p.draft).data, version(versionId).data).map((b) => b.number), [1]);
  const next = await must('version_start', { draftId: p.draft, from: versionId }, p.ws);
  assert.equal(version(next.id).data.items[0]!.headline, 'The crack');
  // A slide planned as a photograph and drawn instead is known as such.
  assert.deepEqual(drawnForPhoto({ frames: frames.map((f, i) => ({ ...f, picture: i ? '' : 'Phone photo of the crack, window light' })) }, version(versionId).data).map((s) => s.number), [1]);
});

test('going back through a place walks its whole history and brings each file back as it was', async () => {
  const p = await piece('History');
  let versionId = '';
  let refused = '';
  during = async (use) => {
    versionId = /version A1 \((\w+)\)/.exec(asked)![1]!;
    for (const html of ['first drawing of it', 'second drawing of it']) await use('graphic_render', { html: `<!doctype html><body>${html}</body>`, width: 1080, height: 1350, versionId, place: p.frames[0] });
    refused = (await use('version_finish', { versionId, note: 'Drawn at 1080x1350 in HTML.' })).text;
  };
  await must('media_make', { draftId: p.draft }, p.ws);
  await idle(p.project);
  assert.match(refused, /plain sentence/);
  const slot = () => version(versionId).data.items[0]!;
  const [a, b] = [slot().earlier[0]!, slot().media!];
  const c = await upload(picture(), 'theirs.png');
  await must('version_put', { versionId, place: p.frames[0], media: c }, p.ws);
  assert.deepEqual([slot().own, slot().typeset], [true, true]);
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) {
    await must('version_put', { versionId, place: p.frames[0], media: slot().earlier.at(-1) }, p.ws);
    seen.push(slot().media!);
    if (slot().media !== c) assert.deepEqual([slot().own, slot().typeset, slot().tool], [false, false, 'Drawn in code']);
    else assert.deepEqual([slot().own, slot().typeset], [true, true]);
  }
  assert.deepEqual(seen, [b, a, c]);
});

test('lettering is escaped and sized to the picture', () => {
  const html = slideHtml({ picture: 'data:image/png;base64,AA', headline: '<script>x</script>', sub: 'A & B', first: true, width: 1080, height: 1350, base: 270 });
  assert.match(slideHtml({ picture: 'data:image/png;base64,AA', headline: 'x', sub: '', first: true, width: 1080, height: 1350, base: 270, typeface: 'Georgia"}<b>' }), /font-family:"Georgiab","Geist"/);
  // A slide an older run recorded by the tool's code name is still a drawing.
  assert.deepEqual(drawnForPhoto({ frames: [{ id: 'f1', headline: '', sub: '', picture: 'Photo of the loaf', refIds: [] }] }, { items: [{ frameId: 'f1', media: 'm_1', tool: 'graphic_render' }] } as never).map((s) => s.number), [1]);
  assert.doesNotMatch(html, /<script/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /zoom:4;/);
});

test('roles: nothing is made until the person has said what fills them, and the picks reach the step', async () => {
  const ws = (await must('workspace_create', { name: 'Roles' }, null)).id as string;
  const idea = await must('concept_save', { idea: { platform: 'instagram', format: 'short_video', title: 'Roles: one claim to camera', topic: 'repairs', hook: 'That crack is not the end of it.', angle: 'Say it plainly.', sketch: { kind: 'shots', lines: [{ label: '0s', text: 'The claim' }] }, formatKey: 'talking-head', formatWhy: 'One person says one claim.' } }, ws);
  await must('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!.id;
  const draft = await must('draft_save', { projectId: project, draft: { caption: 'Mended.', video: { durationSec: 4, style: 'brand', continuity: {}, shots: [{ part: 'Hook', from: 0, to: 4, sees: 'She says the claim.' }] } } }, ws);
  await assert.rejects(must('media_make', { draftId: draft.id }, ws), /Presenter|roles/, 'held while a required role is open');

  const bea = await must('library_save', { workspaceId: ws, item: { kind: 'character', name: 'Bea', isAi: true } }, ws);
  const mug = await must('library_save', { workspaceId: ws, item: { kind: 'product', name: 'The mug' } }, ws);
  await assert.rejects(must('piece_cast', { projectId: project, picks: [{ role: 'presenter', assetIds: [mug.id] }] }, ws), /character|kind|Character/i, 'a role takes only its kind of asset');
  await assert.rejects(must('piece_cast', { projectId: project, picks: [{ role: 'presenter', skip: true }] }, ws), /required|needed|skip/i, 'a required role is not skipped');
  await assert.rejects(must('piece_cast', { projectId: project, picks: [], confirm: true }, ws), /Presenter/, 'not confirmed with a required role open');
  await must('piece_cast', { projectId: project, picks: [{ role: 'presenter', assetIds: [bea.id] }] }, ws);
  await assert.rejects(must('media_make', { draftId: draft.id }, ws), /confirm/, 'filled, and still held until the person confirms');
  await must('piece_cast', { projectId: project, picks: [{ role: 'setting', skip: true }], confirm: true }, ws);

  const doc = studio.store.get('project', project);
  assert.ok(doc.data.cast!.confirmedAt);
  assert.equal(holdFor({ store: studio.store }, doc), '');
  const cast = castFor({ store: studio.store }, doc);
  assert.match(cast.words, new RegExp(bea.id), 'the step is told the picked asset by its id');
  assert.match(cast.byRole.presenter!, /Bea/);
  await must('piece_cast', { projectId: project, picks: [{ role: 'presenter', make: 'A new presenter in her forties' }] }, ws);
  assert.equal(studio.store.get('project', project).data.cast!.confirmedAt, '', 'a change asks for the yes again');
});
