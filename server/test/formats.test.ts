// The one rule: nothing is made without a format, and no format exists without its workflow. Checked where it is
// enforced, in the actions, with a pretend agent doing the turns.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { AgentDriver, SessionSpec } from '../src/agents/types.ts';
import { createStudio, type Studio } from '../src/app.ts';
import { formatsArrived, PASS_NOTE } from '../src/ops/contentFormats.ts';

type Use = (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; text: string; result: any }>;
type Work = (use: Use, asked: string) => Promise<void>;

const plan: Array<{ when: RegExp; work: Work }> = [];
const failures: Error[] = [];
const on = (when: RegExp, work: Work = async () => {}) => plan.push({ when, work });

const agent: AgentDriver = {
  id: 'claude', label: 'Claude',
  probe: async () => ({ state: 'ready', detail: '', version: '1', models: [{ id: 'm1', label: 'M1', efforts: ['low'], defaultEffort: 'low' }], defaultModel: 'm1', abilities: [], connectors: [] }),
  async open(spec: SessionSpec) {
    return {
      alive: true, resumed: false,
      turn: async (input) => {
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
        try { await work(use, input.text); } catch (error) { failures.push(error as Error); } finally { await client.close(); }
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
const op = (name: string, input: unknown, workspaceId: string | null) =>
  studio.registry.call(name, input, { ...studio.services, actor: person, workspaceId, threadId: null }) as Promise<any>;

async function idle() {
  for (let i = 0; i < 200; i++) {
    await Promise.all(studio.store.list('thread').map((t) => studio.agents.settled(t.id)));
    await new Promise((resolve) => setTimeout(resolve, 15));
    if (!studio.agents.busy()) return;
  }
  throw new Error('The agents never went quiet.');
}
/** What a pretend agent asserted in its turn fails the test it belongs to. */
function sound() {
  const first = failures.shift();
  failures.length = 0;
  if (first) throw first;
}

const workspace = async (name: string) => (await op('workspace_create', { name }, null)).id as string;
const idea = (title: string, extra: Record<string, unknown> = {}) => ({
  platform: 'instagram', format: 'carousel', title, topic: title.toLowerCase(), hook: `${title}, in one line.`, angle: 'Show it plainly.',
  sketch: { kind: 'slides', lines: [{ label: '1', text: 'The start' }] }, ...extra,
});
const pieceOf = (ws: string, conceptId: string) => studio.store.list('project', ws).find((p) => p.data.conceptId === conceptId);
const capture = (ws: string, n: number) => studio.store.write(person, 'Read a post', (w) => w.create('capture', {
  url: `https://example.com/p/${n}`, kind: 'post', platform: 'instagram', method: 'browser', status: 'read', capturedAt: new Date().toISOString(), account: `maker${n % 2}`, title: `Post ${n}`,
  analysis: { hook: 'Hands and one tool.', beats: [{ from: 0, to: 3, what: 'The tool, close.' }] },
} as never, { workspaceId: ws })).id;

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-formats-'));
  studio = await createStudio({ home, port: 0, drivers: [agent] });
  base = `http://127.0.0.1:${await studio.listen()}`;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('an idea is saved in a format the brand has or under a format to study, never neither, and only a format makes a piece', async () => {
  const ws = await workspace('Alder');
  await assert.rejects(op('concept_save', { idea: idea('No format at all') }, ws), /Pick the format this idea is made in, or say it needs study/);
  await assert.rejects(op('concept_save', { idea: idea('A wrong kind', { formatKey: 'story-lesson' }) }, ws), /makes text post pieces, and this one is a carousel/);
  await assert.rejects(op('concept_save', { idea: idea('No such format', { formatKey: 'made-up' }) }, ws), /no format called made-up/);
  await assert.rejects(op('concept_save', { idea: idea('A general workflow', { formatKey: 'carousel' }) }, ws), /no format called carousel/);

  const saved = await op('concept_save', { idea: idea('Five knots', { formatKey: 'step-by-step' }) }, ws);
  assert.deepEqual([saved.formatKey, saved.studyId, saved.formatBy], ['step-by-step', null, 'you']);
  assert.equal(pieceOf(ws, saved.id), undefined, 'an idea is not a piece until it is kept');
  const kept = await op('concept_decide', { id: saved.id, decision: 'keep' }, ws);
  const piece = pieceOf(ws, saved.id)!;
  assert.equal(kept.pieceId, piece.id);
  assert.deepEqual([piece.data.workflowKey, piece.data.formatBy], ['step-by-step', 'you'], 'the piece is made in the idea’s format, and its workflow is that format’s');

  // A format switched off takes no new idea.
  await op('format_switch', { key: 'myths-fixes', on: false }, ws);
  await assert.rejects(op('concept_save', { idea: idea('Three myths', { formatKey: 'myths-fixes' }) }, ws), /switched off/);
  assert.equal((await op('formats_list', {}, ws)).formats.find((f: any) => f.key === 'myths-fixes').on, false, 'it is kept, and shown as off');

  // Every piece is on its format's workflow: a general workflow, or another format's, is never started on it.
  await assert.rejects(op('run_start', { key: 'carousel', projectId: piece.id }, ws), /No piece is put on|not how|format/);
  await assert.rejects(op('run_start', { key: 'before-after', projectId: piece.id }, ws), /made as|format/);
  // Changing the format changes the workflow with it, and the idea follows.
  await op('piece_format', { projectId: piece.id, key: 'before-after', why: 'It is a before and after.' }, ws);
  assert.equal(studio.store.get('project', piece.id).data.workflowKey, 'before-after');
  assert.deepEqual([studio.store.get('concept', saved.id).data.formatKey, studio.store.get('concept', saved.id).data.formatWhy], ['before-after', 'It is a before and after.']);
});

test('an agent pitches every idea with a format decision and a reason, and one that needs study waits until the study is saved', async () => {
  const ws = await workspace('Birch');
  const posts = [capture(ws, 1), capture(ws, 2)];
  let studyId = '';
  let matched = '';
  let waiting = '';
  on(/Go on\./, async (use) => {
    assert.match((await use('concept_save', { idea: idea('Agent, no decision') })).text, /Every idea carries a format decision/);
    assert.match((await use('concept_save', { idea: idea('Agent, no reason', { formatKey: 'step-by-step' }) })).text, /formatWhy/);
    const ok = await use('concept_save', { idea: idea('Agent, matched', { formatKey: 'step-by-step', formatWhy: 'It teaches one thing in ordered steps, which is this format.' }) });
    assert.ok(ok.ok, ok.text);
    matched = ok.result.id;
    assert.equal(ok.result.formatBy, 'agent');
    const study = await use('study_save', { name: 'Two hands, one tool', says: 'Hands only, one tool, no face, no words.', format: 'carousel', platform: 'instagram', captureIds: posts });
    assert.ok(study.ok, study.text);
    studyId = study.result.id;
    assert.match((await use('concept_save', { idea: idea('Agent, both', { formatKey: 'step-by-step', studyId, formatWhy: 'Both at once is not allowed.' }) })).text, /never both/);
    assert.match((await use('concept_save', { idea: idea('Nothing behind it', { studyId, formatWhy: 'It has no post to study at all.' }) })).text, /no real post behind it can never need study/);
    const held = await use('concept_save', { idea: idea('The mallet, in hands', { studyId, formatWhy: 'No format here is hands only with one tool and no words.', inspiredBy: [{ captureId: posts[0], borrow: 'Hands and one tool, nothing else.' }] }) });
    assert.ok(held.ok, held.text);
    waiting = held.result.id;
    assert.deepEqual([held.result.formatKey, held.result.studyId], [null, studyId]);
    // An agent cannot settle a piece's format for the person, or make a piece itself.
    assert.equal((await use('piece_make', { key: 'step-by-step', title: 'Made by an agent' })).ok, false);
  });
  await op('agent_ask', { text: 'Go on.', place: 'backlog', workspaceId: ws }, ws);
  await idle();
  sound();
  assert.ok(matched && waiting && studyId);

  // Kept, it waits under its format to study: no piece exists.
  const kept = await op('concept_decide', { id: waiting, decision: 'keep' }, ws);
  assert.deepEqual([kept.pieceId ?? null, kept.waits], [null, 'study']);
  assert.equal(pieceOf(ws, waiting), undefined);
  const listed = (await op('studies_list', {}, ws)).find((s: any) => s.id === studyId);
  assert.deepEqual([listed.status, listed.ideas.length], ['open', 1]);

  // "It is one I have": the study is settled as a format the brand has, and the idea waiting becomes a piece in it.
  const settled = await op('study_is', { id: studyId, formatKey: 'before-after' }, ws);
  assert.equal(settled.pieces, 1);
  const piece = pieceOf(ws, waiting)!;
  assert.deepEqual([piece.data.workflowKey, piece.data.formatBy], ['before-after', 'study']);
  assert.deepEqual([studio.store.get('concept', waiting).data.formatKey, studio.store.get('concept', waiting).data.studyId], ['before-after', null]);
});

test('a chat about a piece can read it and cannot write it: an agent writes to a piece only as a step of its workflow', async () => {
  const ws = await workspace('Cedar');
  const saved = await op('concept_save', { idea: idea('Mending a split gunwale', { formatKey: 'step-by-step' }) }, ws);
  await op('concept_decide', { id: saved.id, decision: 'keep' }, ws);
  const piece = pieceOf(ws, saved.id)!;
  let refusal = '';
  on(/Add a sticky for me/, async (use) => {
    assert.ok((await use('project_get', { id: piece.id })).ok, 'a chat reads the piece');
    refusal = (await use('board_add', { projectId: piece.id, items: [{ kind: 'sticky', text: 'Open on the crack.' }] })).text;
    assert.equal((await use('draft_save', { projectId: piece.id, draft: { frames: [{ headline: 'One' }, { headline: 'Two' }] } })).ok, false);
  });
  await op('agent_ask', { text: 'Add a sticky for me.', place: `project:${piece.id}`, workspaceId: ws }, ws);
  await idle();
  sound();
  assert.match(refusal, /Nothing on a piece is written outside the steps of its workflow/);
  assert.match(refusal, /Step by step/, 'it names the format the piece is made in');
  assert.match(refusal, /Tell the person/, 'and says what to tell them to do instead');
  assert.equal(studio.store.list('boardItem', ws).filter((i) => i.data.projectId === piece.id).length, 0);

  // The same write, as the board step of the piece's workflow, is saved.
  on(/Put together the board/, async (use) => {
    const added = await use('board_add', { projectId: piece.id, items: [{ kind: 'brief', title: 'The repair', text: 'For owners who think a crack ends a canoe.' }] });
    assert.ok(added.ok, added.text);
  });
  await op('board_build', { projectId: piece.id }, ws);
  await idle();
  sound();
  assert.equal(studio.store.list('boardItem', ws).filter((i) => i.data.projectId === piece.id).length, 1);
  assert.equal(studio.runner.runOf(studio.store.get('project', piece.id))!.data.workflowKey, 'step-by-step');
});

test('the pass that runs once when formats arrive gives older things a format, writes down each change, and can be undone', async () => {
  const ws = await workspace('Dogwood');
  // Data shaped as it was before formats: pieces on general workflows or none, an idea with no decision, and the
  // brand's own version of a workflow that is now a shipped format.
  const old = studio.store.write(person, 'Older data', (w) => {
    const concept = w.create('concept', idea('An older kept idea', { status: 'accepted' }) as never, { workspaceId: ws });
    const waitingIdea = w.create('concept', idea('An older idea still waiting') as never, { workspaceId: ws });
    const slides = w.create('project', { title: 'An older kept idea', platform: 'instagram', format: 'carousel', conceptId: concept.id, workflowKey: 'carousel' } as never, { workspaceId: ws });
    const words = w.create('project', { title: 'Older words', platform: 'linkedin', format: 'text_post' } as never, { workspaceId: ws });
    const letter = w.create('project', { title: 'An older newsletter', platform: 'newsletter', format: 'newsletter', workflowKey: 'article' } as never, { workspaceId: ws });
    const reel = w.create('project', { title: 'An older reel', platform: 'tiktok', format: 'short_video', workflowKey: 'short-video' } as never, { workspaceId: ws });
    const shipped = studio.store.list('workflow', ws).length;
    void shipped;
    return { concept, waitingIdea, slides, words, letter, reel };
  });
  const before = JSON.stringify(studio.store.list('project', ws).map((p) => [p.id, p.data.workflowKey ?? null]));

  const [ran] = formatsArrived(studio.store).filter((r) => r.workspaceId === ws);
  assert.ok(ran && ran.changes >= 4, 'it ran for this brand');
  const key = (id: string) => studio.store.get('project', id).data.workflowKey;
  assert.deepEqual([key(old.slides.id), key(old.words.id), key(old.letter.id), key(old.reel.id)], ['step-by-step', 'story-lesson', 'newsletter-issue', 'short-video']);
  assert.equal(studio.store.get('project', old.slides.id).data.formatBy, 'pass');
  assert.match(studio.store.get('project', old.slides.id).data.formatWhy, new RegExp(PASS_NOTE));
  assert.equal(studio.store.get('concept', old.concept.id).data.formatKey, 'step-by-step', 'a kept idea follows its piece');
  assert.equal(studio.store.get('concept', old.waitingIdea.id).data.formatKey, null, 'an idea still waiting is left to be matched when it is opened');
  // It is written on the brand, each change in plain words.
  const pass = studio.store.get('workspace', ws).data.formatsPass!;
  assert.equal(pass.changes.length, ran.changes);
  assert.ok(pass.changes.every((c) => c.what.length > 10));
  // Nothing was lost, and running it again changes nothing.
  assert.equal(studio.store.list('project', ws).length, 4);
  assert.equal(formatsArrived(studio.store).filter((r) => r.workspaceId === ws && r.changes > 0).length, 0);

  // Undone, everything it set is as it was, and it does not run again behind the person's back.
  const undone = await op('formats_pass_undo', {}, ws);
  assert.equal(undone.left, 0);
  assert.equal(JSON.stringify(studio.store.list('project', ws).map((p) => [p.id, p.data.workflowKey ?? null])), before);
  assert.equal(studio.store.get('concept', old.concept.id).data.formatKey, null);
  assert.equal(formatsArrived(studio.store).filter((r) => r.workspaceId === ws).length, 0);
  await assert.rejects(op('formats_pass_undo', {}, ws), /nothing to undo/);
});

test('a shipped format is read in full and never changed: a copy is the brand’s own, both halves, with its own history', async () => {
  const ws = await workspace('Elm');
  const all = (await op('formats_list', {}, ws)).formats as any[];
  assert.equal(all.filter((f) => f.shipped).length, 24);
  const read = await op('format_get', { key: 'talking-head' }, ws);
  assert.ok(read.works && read.why && read.shape.length && read.workflow.steps.length, 'what makes it work, why, its shape and its steps are all there to read');
  await assert.rejects(op('format_change', { key: 'talking-head', works: 'Something else.' }, ws), /copy/);
  const copy = await op('format_copy', { key: 'talking-head', name: 'Talking head, ours' }, ws);
  assert.equal(copy.key, 'talking-head-mine');
  await op('format_change', { key: copy.key, works: 'One point, said to camera, in our shop.' }, ws);
  const mine = await op('format_get', { key: copy.key }, ws);
  assert.deepEqual([mine.shipped, mine.works, mine.from], [false, 'One point, said to camera, in our shop.', 'talking-head']);
  assert.equal((await op('format_get', { key: 'talking-head' }, ws)).works, read.works, 'the shipped one is as it was');
  // Ideas from a chosen format: the run is held to that format.
  on(/asked for ideas in one format/, async (use) => {
    assert.match((await use('concept_save', { idea: idea('Wrong format here', { formatKey: 'step-by-step', formatWhy: 'It is a carousel in steps, not what was asked.' }) })).text, /asked for ideas in the format|only/);
  });
  const started = await op('research_start', { formatKey: 'bold-line', count: 2 }, ws);
  assert.ok(started.runId);
  await idle();
  sound();
  assert.equal(studio.store.list('run', ws)[0]!.data.formatKey, 'bold-line');
});
