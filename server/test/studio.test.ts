// A piece's board and drafts: the person and an agent work on the same things, and neither tramples the other.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { placeFor, sizeOf } from '../src/ops/studio.ts';
import { inFormat } from './inFormat.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
/** What the pretend agent does during its next turn, and what it was asked. */
let during: ((use: Use) => Promise<void>) | null = null;
let asked = '';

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

/** A workspace with one kept carousel idea, and the piece it became. */
async function piece(name: string) {
  const ws = (await op('workspace_create', { name }, null)).result.id as string;
  const idea = (await op('concept_save', inFormat({ idea: { platform: 'instagram', format: 'carousel', title: `${name}: mending a split gunwale`, topic: 'repairs', hook: 'That crack is not the end of it.', angle: 'Show the repair.', sketch: { kind: 'slides', lines: [{ label: '1', text: 'The crack' }] } } }), ws)).result;
  await op('concept_decide', { id: idea.id, decision: 'keep' }, ws);
  const project = studio.store.list('project', ws).find((p) => p.data.conceptId === idea.id)!;
  return { ws, project: project.id };
}

/** Runs one agent turn in a piece's place, doing `work` with the studio's tools. */
async function turn(ws: string, project: string, work: (use: Use) => Promise<void>, step = true) {
  during = work;
  const { threadId, messageId } = (await op('agent_ask', { text: 'Go on.', place: `project:${project}`, workspaceId: ws }, ws)).result;
  // An agent writes to a piece only as a step of its workflow: these turns stand for the step that owns the work.
  if (step) studio.runner.asStep(messageId, { projectId: project, workflowKey: studio.store.get('project', project).data.workflowKey!, stepId: 'drafts' });
  await studio.agents.settled(threadId);
  assert.equal(during, null);
}

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('things are placed clear of each other, and beside what they are about', () => {
  const long = sizeOf('format', 'Delivery (14–34 s)', 'x'.repeat(220));
  assert.ok(long.h > sizeOf('format', 'Hook', 'Short.').h, 'more words, a taller card');
  const first = placeFor('format', [], undefined, { w: 206, h: 340 });
  const second = placeFor('format', [first], undefined, long);
  assert.ok(second.x >= first.x + first.w);
  // A card hanging into the next row pushes that row's first thing down, not off to the side.
  const source = placeFor('inspiration', [first, second]);
  assert.ok(source.x === first.x && source.y >= first.y + first.h);
  // Stickies about the top row sit over it; a second one about the same card goes under what is there.
  const over = placeFor('sticky', [first, second, source], second);
  assert.ok(over.x === second.x && over.y + over.h < second.y);
  const under = placeFor('sticky', [first, second, source, over], second);
  assert.ok(under.x === second.x && under.y >= second.y + second.h);
});

test('an agent builds the board, answers a sticky without rewriting it, and only sees changes once', async () => {
  const { ws, project } = await piece('Fernway');
  let during_build = '';
  during = async (use) => {
    during_build = asked;
    const added = (await use('board_add', { projectId: project, items: [{ kind: 'brief', title: 'The repair', text: 'For owners who think a crack ends a canoe.' }, { kind: 'format', title: 'Hook', text: 'The crack, close.' }] })).result;
    assert.ok((await use('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'Repair posts that open on damage did better.', about: added[1].id }] })).ok);
    assert.match((await use('board_add', { projectId: project, items: [{ kind: 'brief', title: 'Again', text: 'A second brief.' }] })).text, /already has its brief/);
    assert.match((await use('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'x'.repeat(300) }] })).text, /one finding/);
    assert.match((await use('board_add', { projectId: project, items: [{ kind: 'format', title: 'Payoff', text: 'x'.repeat(400) }] })).text, /under 220 characters/);
    assert.match((await use('board_add', { projectId: project, items: [{ kind: 'sheet', refId: 'lib_nope' }] })).text, /not a sheet/);
  };
  await op('board_build', { projectId: project }, ws);
  await studio.agents.settled(studio.store.list('thread', ws).find((t) => t.data.place === `project:${project}`)!.id);
  assert.match(during_build, /Put together the board/);
  // The piece's run goes straight on to its drafts step, then waits for a draft to be picked.
  const run = studio.runner.runOf(studio.store.get('project', project))!;
  assert.deepEqual([run.data.states.board?.status, run.data.states.drafts?.status, run.data.status, run.data.at], ['done', 'done', 'waiting', 'pick']);
  assert.equal(studio.store.get('project', project).data.stage, 'draft');
  assert.equal(studio.store.list('boardItem', ws).filter((i) => i.data.projectId === project).length, 3);
  assert.equal(studio.store.list('connector', ws).filter((c) => c.data.projectId === project).length, 1);

  assert.match((await op('board_send', { projectId: project }, ws)).error!, /Nothing has changed/);
  const hook = studio.store.list('boardItem', ws).find((i) => i.data.title === 'Hook')!.id;
  const mine = (await op('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'Open on my hands instead.', about: hook }] }, ws)).result[0];
  during = async (use) => {
    assert.match(asked, new RegExp(`${mine.id}.*Open on my hands instead.*about ${hook}`));
    assert.match((await use('board_change', { id: mine.id, text: 'Rewritten' })).text, /user wrote that/);
    assert.match((await use('board_remove', { id: mine.id })).text, /Only the user/);
    assert.ok((await use('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'Hook now opens on your hands.', about: mine.id }] })).ok);
  };
  assert.equal((await op('board_send', { projectId: project }, ws)).result.sent, 1);
  const threadId = studio.store.list('thread', ws).find((t) => t.data.place === `project:${project}`)!.id;
  await studio.agents.settled(threadId);
  const sent = studio.store.list('message', ws).find((m) => m.data.threadId === threadId && m.data.boardSend)?.data.boardSend;
  assert.equal(sent?.count, 1);
  assert.deepEqual(new Set(sent?.cards), new Set([mine.id, hook]));
  assert.equal(during, null);
  assert.match((await op('board_send', { projectId: project }, ws)).error!, /Nothing has changed/);
  await op('board_change', { id: mine.id, text: 'Open on my hands and the glue.' }, ws);
  assert.equal(studio.store.get('boardItem', mine.id).data.sent, false);
  await op('board_remove', { id: mine.id }, ws);
  assert.equal(studio.store.list('connector', ws).some((c) => c.data.from === mine.id || c.data.to === mine.id), false);
});

test('drafts are checked against the kind of piece, labelled in turn, and keep their frames’ ids', async () => {
  const { ws, project } = await piece('Loaf');
  const frames = [{ headline: 'The crack', picture: 'A split gunwale, close, window light.' }, { headline: 'The fix', picture: 'Clamps on the glued split.' }];
  await turn(ws, project, async (use) => {
    assert.match((await use('draft_save', { projectId: project, draft: { frames: frames.slice(0, 1) } })).text, /each slide/);
    assert.match((await use('draft_save', { projectId: project, draft: { frames: [{ ...frames[0], refIds: ['lib_nope'] }, frames[1]] } })).text, /not a sheet/);
    assert.match((await use('draft_save', { projectId: project, draft: { frames: [{ ...frames[0], headline: 'Mend it (white text, dark outline)' }, frames[1]] } })).text, /would be lettered too/);
    const a = (await use('draft_save', { projectId: project, draft: { note: 'Damage first', caption: 'It can be mended.', frames } })).result;
    const b = (await use('draft_save', { projectId: project, draft: { note: 'Result first', frames } })).result;
    assert.deepEqual([a.label, b.label], ['A', 'B']);
    assert.ok((await use('board_connect', { projectId: project, from: a.frames[1].id, to: a.frames[0].id })).ok);
    const changed = (await use('draft_save', { id: a.id, draft: { frames: [a.frames[0], { headline: 'A new ending', picture: 'The canoe back on the water.' }] } })).result;
    assert.equal(changed.frames[0].id, a.frames[0].id);
    assert.notEqual(changed.frames[1].id, a.frames[1].id);
    assert.equal(changed.caption, 'It can be mended.');
  });
  assert.equal(studio.store.get('project', project).data.stage, 'draft');
  // A connector to a frame that is gone goes with it.
  assert.equal(studio.store.list('connector', ws).filter((c) => c.data.projectId === project).length, 0);
});

test('what the person changes or puts on a draft stays theirs, and stays with that draft', async () => {
  const { ws, project } = await piece('Wherry');
  let card = '';
  let frame = '';
  let draftId = '';
  during = async (use) => {
    const added = (await use('board_add', { projectId: project, items: [{ kind: 'brief', title: 'The oar', text: 'For people who row.' }, { kind: 'format', title: 'Hook', text: 'The split blade.' }] })).result;
    card = added[1].id;
    const saved = (await use('draft_save', { projectId: project, draft: { frames: [{ headline: 'Split', picture: 'A split blade.' }, { headline: 'Mended', picture: 'The same blade, mended.' }] } })).result;
    draftId = saved.id;
    frame = saved.frames[1].id;
    const note = (await use('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'Check the grain here.', about: frame }] })).result[0];
    assert.equal(note.space, draftId, 'a note about a frame goes on that draft');
    assert.ok(note.y > 700, 'under the frames, not over them');
  };
  await op('board_build', { projectId: project }, ws);
  await studio.agents.settled(studio.store.list('thread', ws).find((t) => t.data.place === `project:${project}`)!.id);

  await op('board_change', { id: card, text: 'Open on the crack, close.' }, ws);
  assert.equal(studio.store.get('boardItem', card).data.edited, true);
  during = async (use) => {
    assert.match((await use('board_change', { id: card, text: 'Something else.' })).text, /haven.t sent/);
    assert.match((await use('board_remove', { id: card })).text, /haven.t sent/);
    assert.match((await use('restore', { id: card, rev: 1 })).text, /person.s own|Only they|waiting/);
  };
  await op('drafts_make', { projectId: project, count: 1 }, ws);
  await studio.agents.settled(studio.store.list('thread', ws).find((t) => t.data.place === `project:${project}`)!.id);
  assert.equal(studio.store.get('boardItem', card).data.text, 'Open on the crack, close.');

  const blank = (await op('board_add', { projectId: project, items: [{ kind: 'sticky' }] }, ws)).result[0].id;
  during = async () => {};
  assert.equal((await op('board_send', { projectId: project }, ws)).result.sent, 1, 'the reworded card goes; the blank sticky does not');
  assert.match(asked, /they reworded your format/);
  assert.equal(studio.store.get('boardItem', blank).data.sent, false);

  const mine = (await op('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'Keep the varnish smell in.', space: draftId, x: 40, y: 800 }] }, ws)).result[0].id;
  await op('comment_ask', { projectId: project, anchor: { kind: 'frame', targetId: frame, x: null, y: null, t: null }, text: 'Closer.' }, ws);
  await op('draft_remove', { id: draftId }, ws);
  assert.equal(studio.store.get('boardItem', mine).data.space, 'board', 'the person’s note moves to the board');
  assert.equal(studio.store.list('boardItem', ws).filter((i) => i.data.space === draftId).length, 0);
  assert.ok(studio.store.list('comment', ws).every((c) => c.data.resolved), 'comments on what was removed are closed');
});

test('a video draft needs shots that run in order within its length', async () => {
  const { ws, project } = await piece('Reel');
  studio.store.write({ type: 'user' }, 'Made it a video', (w) => w.update('project', project, { format: 'short_video' }));
  const shot = (part: string, from: number, to: number) => ({ part, from, to, sees: 'Hands on the hull.' });
  const video = (shots: unknown[]) => ({ durationSec: 12, continuity: { characters: 'The builder, grey apron.' }, shots });
  await turn(ws, project, async (use) => {
    assert.match((await use('draft_save', { projectId: project, draft: { caption: 'x' } })).text, /needs `video`/);
    assert.match((await use('draft_save', { projectId: project, draft: { video: video([shot('Hook', 0, 4), shot('Payoff', 3, 8)]) } })).text, /before the one before/);
    assert.match((await use('draft_save', { projectId: project, draft: { video: video([shot('Hook', 0, 20)]) } })).text, /video is 12s/);
    assert.ok((await use('draft_save', { projectId: project, draft: { video: video([shot('Hook', 0, 4), shot('Payoff', 4, 12)]) } })).ok);
  });
});

test('a comment is answered in place, and only the person can start work', async () => {
  const { ws, project } = await piece('Notes');
  during = async (use) => {
    const id = /A comment \((\S+)\)/.exec(asked)![1]!;
    assert.ok((await use('comment_reply', { commentId: id, text: 'Shortened it.', resolved: true })).ok);
  };
  const made = (await op('comment_ask', { projectId: project, anchor: { kind: 'project' }, text: 'Shorter, please.' }, ws)).result;
  await studio.agents.settled(studio.store.list('thread', ws).find((t) => t.data.place === `project:${project}`)!.id);
  const thread = studio.store.get('comment', made.id).data;
  assert.deepEqual([thread.messages.map((m) => m.by), thread.resolved], [['user', 'agent'], true]);

  const { client } = await connect(studio.config.agentToken);
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const name of ['board_build', 'drafts_make', 'board_send', 'comment_ask']) assert.equal(names.includes(name), false);
  for (const name of ['project_get', 'board_add', 'draft_save', 'comment_reply']) assert.ok(names.includes(name));
  await client.close();
});

test('a comment keeps the spot it was made on a card, and the moment on a track', async () => {
  const { ws, project } = await piece('Markers');
  const card = (await op('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'Warmer light here.' }] }, ws)).result[0].id;
  const settle = () => studio.agents.settled(studio.store.list('thread', ws).find((t) => t.data.place === `project:${project}`)!.id);
  during = async () => {};
  const spot = await op('comment_ask', { projectId: project, anchor: { kind: 'item', targetId: card, card, stage: 'board', pin: { x: 0.25, y: 0.625 } }, text: 'Less orange.' }, ws);
  assert.ok(spot.ok, spot.error);
  await settle();
  assert.deepEqual(studio.store.get('comment', spot.result.id).data.anchor.pin, { x: 0.25, y: 0.625 });

  during = async () => {};
  const moment = await op('comment_ask', { projectId: project, anchor: { kind: 'time', targetId: 'music', t: 3.4, stage: 'edit' }, text: 'Quieter here.' }, ws);
  assert.ok(moment.ok, moment.error);
  await settle();
  const saved = studio.store.get('comment', moment.result.id).data.anchor;
  assert.deepEqual([saved.t, saved.pin], [3.4, undefined], 'a moment has no spot on a card');

  const outside = await op('comment_ask', { projectId: project, anchor: { kind: 'item', targetId: card, card, stage: 'board', pin: { x: 1.5, y: 0 } }, text: 'Here.' }, ws);
  assert.equal(outside.ok, false, 'a spot is a share of the card, never past its edge');
});

test('Final ranges keep their exact cut, request and revision without changing approved media', async () => {
  const { ws, project } = await piece('Final ranges');
  studio.store.write({ type: 'user' }, 'Made it a video', (w) => w.update('project', project, { format: 'short_video' }));
  const saved = await op('draft_save', { projectId: project, draft: { caption: 'Approved caption.', hashtags: ['first'], video: {
    durationSec: 5, continuity: {}, shots: [{ part: 'Title', from: 0, to: 5, sees: 'An animated title.', onScreen: 'The reviewed title' }],
  } } }, ws);
  assert.ok(saved.ok, saved.error);
  const draftId = saved.result.id;
  const source = (await op('version_start', { draftId }, ws)).result.id;
  const unrelated = (await op('version_start', { draftId }, ws)).result.id;
  const media = [];
  for (const name of ['original', 'new', 'unrelated']) {
    const file = await studio.media.add(Buffer.from(`0000ftypmp42${name}`), `${name}.mp4`);
    studio.store.db.prepare('UPDATE media SET duration = 5 WHERE id = ?').run(file.id);
    media.push(file.id);
  }
  const [original, revised, other] = media;
  const originalDraft = studio.store.get('draft', draftId).data.video!;
  const shotId = originalDraft.shots[0]!.id;
  studio.store.write({ type: 'user' }, 'Held the original shot', (w) => {
    w.update('version', source, (version) => ({
      ...version,
      items: version.items.map((item) => item.frameId === shotId ? { ...item, media: original! } : item),
    }));
  });
  assert.ok((await op('version_put', { versionId: source, place: 'cut', media: original }, ws)).ok);
  assert.ok((await op('version_put', { versionId: unrelated, place: 'cut', media: other }, ws)).ok);
  assert.ok((await op('version_disclose', { versionId: source, nobody: true }, ws)).ok);
  const approved = await op('version_final', { projectId: project, versionId: source }, ws);
  assert.ok(approved.ok, approved.error);
  assert.ok((await op('draft_save', { id: draftId, draft: {
    caption: 'An unapproved draft caption.', hashtags: ['second'],
    video: { ...originalDraft, shots: originalDraft.shots.map((shot) => ({ ...shot, onScreen: 'The working title' })) },
  } }, ws)).ok);
  const workingDraft = studio.store.get('draft', draftId).data.video;

  const range = { kind: 'time', versionId: source, review: { cutId: `media:${original}`, lane: 'mixed', start: 8, end: 1.12345 } };
  const send = (anchor: typeof range) => op('comment_ask', { projectId: project, anchor, text: 'Quieter here.' }, ws);
  const wrongCut = await send({ ...range, review: { ...range.review, cutId: `media:${other}` } });
  assert.match(wrongCut.error!, /cut or channel changed/);
  assert.equal(studio.store.list('comment', ws).length, 0);
  const wrongLane = await send({ ...range, review: { ...range.review, lane: 'music' } });
  assert.match(wrongLane.error!, /cut or channel changed/);

  const hold = Promise.withResolvers<void>();
  let first = '';
  let second = '';
  let revision = '';
  let completed = false;
  during = async (use) => {
    await hold.promise;
    assert.match(asked, /Mixed audio from 1\.123s to 5s/);
    assert.match((await use('comment_reply', { commentId: second, text: 'Changed it.' })).text, /own request/);
    assert.match((await use('comment_reply', { commentId: first, text: 'Changed it.', reviewVersionId: unrelated })).text, /this comment request/);
    assert.match((await use('version_put', { versionId: source, place: 'cut', media: revised })).text, /reviewed cut/);
    assert.match((await use('screen_set', { draftId, shotId, device: 'phone' })).text, /reviewed cut/);
    assert.match((await use('restore', { id: source, rev: 1 })).text, /reviewed cut/);
    assert.match((await use('restore', { id: project, rev: 1 })).text, /reviewed cut/);
    assert.match((await use('version_start', { draftId, from: unrelated })).text, /exact cut/);
    const opened = await use('version_start', { draftId, from: source, remake: ['cut'] });
    assert.ok(opened.ok, opened.text);
    revision = opened.result.id;
    assert.deepEqual([opened.result.caption, opened.result.hashtags, opened.result.reviewOf], ['Approved caption.', ['first'], source]);
    const swapped = await use('version_put', { versionId: revision, place: shotId, media: revised });
    assert.ok(swapped.ok, swapped.text);
    assert.equal(swapped.result.headline, 'The reviewed title');
    assert.ok((await use('version_put', { versionId: revision, place: shotId, headline: 'Words for this revision' })).ok);
    const fromEarlier = await use('version_put', { versionId: revision, place: shotId, media: original });
    assert.ok(fromEarlier.ok, fromEarlier.text);
    assert.equal(fromEarlier.result.headline, 'Words for this revision');
    assert.match((await use('comment_reply', { commentId: first, text: 'Changed it.', reviewVersionId: revision })).text, /ready to watch/);
    assert.ok((await use('version_put', { versionId: revision, place: 'cut', media: revised })).ok);
    assert.ok((await use('version_finish', { versionId: revision })).ok);
    assert.ok((await use('comment_reply', { commentId: first, text: 'Turned the sound down.', reviewVersionId: revision, resolved: true })).ok);
    completed = true;
  };
  try {
    const one = await send(range);
    assert.ok(one.ok, one.error);
    first = one.result.id;
    const two = await send({ ...range, review: { ...range.review, start: 2, end: 2 } });
    assert.ok(two.ok, two.error);
    second = two.result.id;
    const a = studio.store.get('comment', first).data;
    const b = studio.store.get('comment', second).data;
    const am = a.messages[0]!;
    const bm = b.messages[0]!;
    assert.deepEqual(a.anchor.review, { cutId: `media:${original}`, lane: 'mixed', start: 1.123, end: 5 });
    assert.equal(a.anchor.t, 1.123);
    assert.equal(b.anchor.review?.start, b.anchor.review?.end);
    assert.ok(am.requestId && bm.requestId);
    assert.notEqual(am.requestId, bm.requestId);
    const message = studio.store.get('message', bm.requestId);
    assert.equal(message.data.queued, true);
    assert.equal(studio.agents.current(message.data.threadId), am.requestId);
  } finally {
    hold.resolve();
  }
  await studio.agents.settled(studio.store.list('thread', ws)[0]!.id);
  assert.ok(completed, 'the review turn completed');
  const firstThread = studio.store.get('comment', first).data;
  assert.equal(firstThread.messages[0]?.requestId, firstThread.messages[1]?.requestId);
  assert.deepEqual(firstThread.messages[1]?.revision, { versionId: revision, cutId: `media:${revised}` });
  assert.equal(studio.store.get('comment', second).data.messages.length, 1);
  assert.equal(studio.store.get('project', project).data.finalVersionId, source);
  assert.deepEqual(studio.store.get('draft', draftId).data.video, workingDraft);
  assert.equal(studio.store.get('version', source).data.items.find((i) => i.frameId === shotId)?.headline, 'The reviewed title');
  assert.equal(studio.store.get('version', revision).data.items.find((i) => i.frameId === shotId)?.headline, 'Words for this revision');
  assert.equal(studio.store.get('version', source).data.items.find((i) => i.frameId === 'cut')?.media, original);

  // A subsequent replacement must neither accept a new old-cut pin nor repoint the saved comment.
  assert.ok((await op('version_final', { projectId: project, versionId: null }, ws)).ok);
  assert.ok((await op('version_put', { versionId: source, place: 'cut', media: other }, ws)).ok);
  assert.match((await send(range)).error!, /cut or channel changed/);
  during = async (use) => {
    assert.match(asked, /cut is no longer displayed/);
    assert.match((await use('version_start', { draftId, from: source, remake: ['cut'] })).text, /exact cut/);
  };
  assert.ok((await op('comment_ask', { projectId: project, commentId: first, text: 'Can we try again?' }, ws)).ok);
  await studio.agents.settled(studio.store.list('thread', ws)[0]!.id);
  assert.deepEqual(studio.store.get('comment', first).data.anchor, firstThread.anchor);
});

test('a scoped comment follows its field and becomes saved when the quote is ambiguous or the owner goes away', async () => {
  const { ws, project } = await piece('Scoped comments');
  const added = await op('board_add', { projectId: project, items: [{ kind: 'sticky', text: 'Give the buyer exact steps.' }] }, ws);
  const [{ id }] = added.result;
  const anchor = { kind: 'text', stage: 'board', targetId: id, card: id, field: 'text', quote: 'exact steps' };
  const send = (target: typeof anchor) => op('comment_ask', { projectId: project, anchor: target, text: 'Move this to the opening.' }, ws);
  const created = await send(anchor);
  assert.equal(created.ok, true);
  const thread = studio.store.list('thread', ws).find((t) => t.data.place === 'project:' + project)!;
  await studio.agents.settled(thread.id);
  assert.match(asked, /field text.*exact steps/);
  assert.equal(studio.store.get('boardItem', id).data.sent, false, 'the card still goes with Board Send');

  assert.equal((await op('board_change', { id, text: 'Before the examples, give the buyer exact steps.' }, ws)).ok, true);
  assert.equal((await send(anchor)).ok, true, 'the unique phrase follows edits within the field');
  await studio.agents.settled(thread.id);
  assert.equal((await op('board_change', { id, text: 'Give exact steps, then repeat the exact steps.' }, ws)).ok, true);
  assert.match((await send(anchor)).error ?? '', /appear once/);
  assert.equal((await op('board_remove', { id }, ws)).ok, true);
  const commentId = created.result.id;
  assert.equal((await op('comment_ask', { projectId: project, commentId, text: 'Can you still make the change?' }, ws)).ok, true);
  await studio.agents.settled(thread.id);
  assert.match(asked, /original target is unavailable/);
  assert.equal(studio.store.get('comment', commentId).data.anchor.targetId, id);
});

test('article comments use the words rendered by GitHub-flavored Markdown', async () => {
  const ws = (await op('workspace_create', { name: 'Article comments' }, null)).result.id as string;
  const project = studio.store.write({ type: 'user' }, 'Create article', (w) =>
    w.create('project', { title: 'Updating a caption', format: 'blog_post', platform: 'blog', workflowKey: 'how-to-guide' }, { workspaceId: ws }));
  const body = 'Keep ~~the old caption~~ for comparison.\n\n| Source | Claim |\n| --- | --- |\n| Field notes | Checked last week |';
  const saved = await op('draft_save', { projectId: project.id, draft: { body } }, ws);
  assert.equal(saved.ok, true, saved.error);
  for (const quote of ['Keep the old caption for comparison.', 'Checked last week']) {
    const comment = await op('comment_ask', {
      projectId: project.id,
      anchor: { kind: 'text', targetId: saved.result.id, stage: 'drafts', field: 'article', quote },
      text: 'Explain what changed.',
    }, ws);
    assert.equal(comment.ok, true, comment.error);
    assert.equal(studio.store.get('comment', comment.result.id).data.anchor.quote, quote);
  }
  const thread = studio.store.list('thread', ws).find((t) => t.data.place === 'project:' + project.id)!;
  await studio.agents.settled(thread.id);
});

test('legacy article artwork feedback stays with the displayed file', async () => {
  const ws = (await op('workspace_create', { name: 'Legacy figures' }, null)).result.id as string;
  const [project, draft, original, same, replacement] = studio.store.write({ type: 'user' }, 'Seed legacy figures', (w) => {
    const project = w.create('project', { title: 'An illustrated article', format: 'blog_post', platform: 'blog', workflowKey: 'how-to-guide' }, { workspaceId: ws });
    const draft = w.create('draft', { projectId: project.id, label: 'A', body: 'An illustrated note.', frames: [{ id: 'figure' }] }, { workspaceId: ws });
    const make = (label: string, media: string) => w.create('version', {
      projectId: project.id, draftId: draft.id, label, items: [{ frameId: 'figure', media }],
    }, { workspaceId: ws });
    const original = make('A1', 'original-image');
    const same = make('A2', 'original-image');
    const replacement = make('A3', 'replacement-image');
    w.update('draft', draft.id, { showing: same.id });
    return [project, draft, original, same, replacement] as const;
  });
  const anchor = { kind: 'spot', targetId: draft.id, stage: 'drafts', field: 'figure:figure',
    versionId: original.id, artwork: 'original-image', x: 0.4, y: 0.5 };
  const send = () => op('comment_ask', { projectId: project.id, anchor, text: 'Crop this corner.' }, ws);
  const created = await send();
  assert.equal(created.ok, true, created.error);
  assert.equal(studio.store.get('draft', draft.id).data.showing, same.id);
  const thread = studio.store.list('thread', ws).find((t) => t.data.place === 'project:' + project.id)!;
  await studio.agents.settled(thread.id);

  studio.store.write({ type: 'user' }, 'Show the replacement figure', (w) => w.update('draft', draft.id, { showing: replacement.id }));
  assert.match((await send()).error ?? '', /current comment target/);
  const reply = await op('comment_ask', { projectId: project.id, commentId: created.result.id, text: 'Can you still crop it?' }, ws);
  assert.equal(reply.ok, true, reply.error);
  await studio.agents.settled(thread.id);
  assert.match(asked, /original target is unavailable/);
  assert.equal(studio.store.get('comment', created.result.id).data.anchor.artwork, 'original-image');
});
