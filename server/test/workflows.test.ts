// Workflows: the studio's defaults are kept, a brand changes its own version of one, an agent's change waits as a proposal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { Step } from '@studio/shared/domain';
import { BUILTIN_WORKFLOWS, onShelves } from '@studio/shared/workflows';
import { createStudio, type Studio } from '../src/app.ts';

let studio: Studio;
let home: string;
let ws: string;
let other: string;

const person = { type: 'user' } as const;
const agent = { type: 'agent', provider: 'claude', model: 'm1', threadId: null } as const;
const call = (actor: typeof person | typeof agent, name: string, input: unknown, workspaceId = ws) =>
  studio.registry.call(name, input, { ...studio.services, actor, workspaceId, threadId: null }) as Promise<any>;
const asPerson = (name: string, input: unknown, workspaceId = ws) => call(person, name, input, workspaceId);
const asAgent = (name: string, input: unknown) => call(agent, name, input);

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-workflows-'));
  studio = await createStudio({ home, port: 0, drivers: [] });
  ws = studio.store.write(person, 'Made a workspace', (w) => w.create('workspace', { name: 'Kiln' }, { workspaceId: null })).id;
  other = studio.store.write(person, 'Made a workspace', (w) => w.create('workspace', { name: 'Elsewhere' }, { workspaceId: null })).id;
});
after(async () => {
  await studio.close();
  fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('every studio action and every answer a step waits on is a real action of the studio', () => {
  for (const w of BUILTIN_WORKFLOWS) for (const s of w.steps) {
    if (s.action) assert.ok(studio.registry.ops.has(s.action.op), `${w.key}/${s.id}: ${s.action.op}`);
    for (const op of s.ask?.answeredBy ?? []) assert.ok(studio.registry.ops.has(op), `${w.key}/${s.id}: ${op}`);
  }
});

test('the list shows the built-ins on both shelves, and a built-in reads in full', async () => {
  const all = await asPerson('workflows_list', {});
  assert.equal(all.length, BUILTIN_WORKFLOWS.filter(onShelves).length);
  assert.ok(all.every((w: any) => w.shelf !== 'modes'), 'modes are not in the Workflows list');
  assert.ok(all.every((w: any) => w.builtIn));
  const research = await asPerson('workflows_list', { shelf: 'research' });
  assert.ok(research.some((w: any) => w.key === 'find-competitors' && w.steps === 5));
  assert.ok(research.every((w: any) => w.shelf === 'research'));
  const text = await asAgent('workflow_get', { key: 'text-post' });
  assert.deepEqual(text.steps.map((s: Step) => s.id), ['board', 'notes', 'drafts', 'pick', 'fresh-eyes', 'final']);
  assert.equal(text.steps[4].backTo, 'drafts');
  await assert.rejects(asPerson('workflow_get', { key: 'nothing-here' }), /no workflow called nothing-here/);
});

test('changing a default makes this brand’s own version; the default is kept and can always be gone back to', async () => {
  const shipped = BUILTIN_WORKFLOWS.find((w) => w.key === 'generate-ideas')!;
  const before = (await asPerson('workflows_list', {})).find((w: any) => w.key === 'generate-ideas');
  assert.deepEqual([before.version, before.builtIn, before.yours], ['default', true, false]);
  assert.ok(before.reads.includes('voice'), 'a card says which brand knowledge the workflow reads');
  // Saving a default needs no copy first: it becomes this brand's version under the same key.
  const steps = shipped.steps.map((s, i) => (i === 0 ? { ...s, instructions: `${s.instructions} Keep it short.` } : s));
  const saved = await asPerson('workflow_save', { key: 'generate-ideas', steps, changeNote: 'Shorter boards' });
  assert.equal(saved.version, `yours v${saved.rev}`);
  const mine = await asPerson('workflow_get', { key: 'generate-ideas' });
  assert.deepEqual([mine.yours, mine.builtIn, mine.shelf], [true, true, 'research']);
  assert.deepEqual(mine.changedFromDefault, [shipped.steps[0]!.id]);
  assert.match(mine.steps[0].instructions, /Keep it short\.$/);
  assert.deepEqual(studio.store.get('workflow', saved.id).data.from, { key: 'generate-ideas', rev: before.rev }, 'it remembers the default it was made from');
  assert.equal((await asPerson('workflows_list', {}, other)).find((w: any) => w.key === 'generate-ideas').version, 'default', 'another brand keeps the default');
  // A second change is a second version of the same doc, and both stay in its history.
  const again = await asPerson('workflow_save', { key: 'generate-ideas', steps: steps.map((s, i) => (i === 1 ? { ...s, says: 'Writes them tighter.' } : s)), rev: saved.rev });
  assert.equal(again.id, saved.id);
  const history = await asPerson('doc_history', { id: saved.id });
  assert.ok(history.versions.length >= 2);
  // One step goes back to the default; the other change stays.
  const one = await asPerson('workflow_reset', { key: 'generate-ideas', stepId: shipped.steps[0]!.id });
  const after = await asPerson('workflow_get', { key: 'generate-ideas' });
  assert.equal(after.steps[0].instructions, shipped.steps[0]!.instructions);
  assert.deepEqual(after.changedFromDefault, [shipped.steps[1]!.id]);
  // The whole workflow goes back: written as a new version, so nothing is lost.
  const reset = await asPerson('workflow_reset', { key: 'generate-ideas' });
  assert.ok(reset.rev > one.rev);
  const back = await asPerson('workflow_get', { key: 'generate-ideas' });
  assert.deepEqual([back.version, back.yours], ['default', false]);
  assert.deepEqual(back.steps, JSON.parse(JSON.stringify(shipped.steps)));
  // An earlier version is restored from history, as a new version.
  await asPerson('doc_restore', { id: saved.id, rev: saved.rev });
  assert.match((await asPerson('workflow_get', { key: 'generate-ideas' })).steps[0].instructions, /Keep it short\.$/);
  await asPerson('workflow_reset', { key: 'generate-ideas' });
  // A shipped format is never changed in place: it is copied, and the copy is changed.
  await assert.rejects(asPerson('workflow_save', { key: 'how-to-guide', steps: BUILTIN_WORKFLOWS.find((w) => w.key === 'how-to-guide')!.steps, changeNote: 'x' }), /Make a copy of it \(format_copy\)/);
  await assert.rejects(asPerson('workflow_save', { key: 'article', steps: BUILTIN_WORKFLOWS.find((w) => w.key === 'article')!.steps, changeNote: 'x' }), /No piece is put on this workflow any more/);
  // The studio's own are never removed.
  await assert.rejects(asPerson('workflow_remove', { key: 'generate-ideas' }), /studio ships generate-ideas/);
});

test('a newer default is flagged on a version made from an older one, and the person takes it or keeps theirs', async () => {
  const shipped = BUILTIN_WORKFLOWS.find((w) => w.key === 'find-creators')!;
  const steps = shipped.steps.map((s) => ({ ...s, says: 'Ours.' }));
  const saved = await asPerson('workflow_save', { key: 'find-creators', steps });
  assert.equal((await asPerson('workflow_get', { key: 'find-creators' })).defaultUpdated, false);
  // As if the studio had shipped a different default since.
  studio.store.write(person, 'An older default', (w) => w.update('workflow', saved.id, { from: { key: 'find-creators', rev: 1 } }));
  const flagged = await asPerson('workflow_get', { key: 'find-creators' });
  assert.deepEqual([flagged.defaultUpdated, flagged.updatesAvailable], [true, true]);
  await asPerson('workflow_keep', { key: 'find-creators' });
  const kept = await asPerson('workflow_get', { key: 'find-creators' });
  assert.deepEqual([kept.defaultUpdated, kept.yours, kept.steps[0].says], [false, true, 'Ours.']);
  await asPerson('workflow_reset', { key: 'find-creators' });
});

test('a workflow is copied to another brand, which then changes its own', async () => {
  const shipped = BUILTIN_WORKFLOWS.find((w) => w.key === 'find-sources')!;
  await asPerson('workflow_save', { key: 'find-sources', steps: shipped.steps.map((s) => ({ ...s, says: 'Kiln’s way.' })) });
  const copied = await asPerson('workflow_copy', { key: 'find-sources', toWorkspaceId: other });
  assert.equal(copied.to, 'Elsewhere');
  const theirs = await asPerson('workflow_get', { key: 'find-sources' }, other);
  assert.deepEqual([theirs.yours, theirs.steps[0].says], [true, 'Kiln’s way.']);
  await asPerson('workflow_save', { key: 'find-sources', steps: shipped.steps.map((s) => ({ ...s, says: 'Their own way.' })) }, other);
  assert.equal((await asPerson('workflow_get', { key: 'find-sources' })).steps[0].says, 'Kiln’s way.', 'the two are changed apart');
  await assert.rejects(asPerson('workflow_copy', { key: 'find-sources', toWorkspaceId: ws }), /another brand/);
  await asPerson('workflow_reset', { key: 'find-sources' });
});

test('an agent proposes a change to a default; accepting makes the brand’s version', async () => {
  const shipped = BUILTIN_WORKFLOWS.find((w) => w.key === 'break-down')!;
  const steps = shipped.steps.map((s) => ({ ...s, says: 'Breaks it down, shorter.' }));
  const proposed = await asAgent('workflow_propose', { key: 'break-down', steps, reason: 'They asked for shorter breakdowns.' });
  assert.equal(proposed.proposed, true);
  const waiting = await asPerson('workflow_get', { key: 'break-down' });
  assert.deepEqual([waiting.version, waiting.proposal.changed.length], ['default', 1], 'nothing is in force until the person accepts');
  await asPerson('workflow_decide', { key: 'break-down', accept: true });
  const mine = await asPerson('workflow_get', { key: 'break-down' });
  assert.deepEqual([mine.yours, mine.steps[0].says], [true, 'Breaks it down, shorter.']);
  await asPerson('workflow_reset', { key: 'break-down' });
});

test('a copy under a new key is a workflow of the brand’s own, which remembers what it came from', async () => {
  const mine = await asPerson('workflow_clone', { key: 'find-creators' });
  assert.equal(mine.key, 'find-creators-mine');
  assert.equal(mine.title, 'Find creators (copy)');
  const builtin = (await asPerson('workflows_list', {})).find((w: any) => w.key === 'find-creators');
  assert.deepEqual(mine.from, { key: 'find-creators', rev: builtin.rev });
  const theirs = await asAgent('workflow_clone', { key: 'find-creators', title: 'Find creators, LinkedIn' });
  assert.equal(theirs.key, 'find-creators-mine-2');
  const listed = (await asPerson('workflows_list', {})).find((w: any) => w.key === 'find-creators-mine');
  assert.equal(listed.builtIn, false);
  assert.deepEqual(listed.from, { key: 'find-creators', title: 'Find creators' });
  assert.equal(listed.updatesAvailable, false);
  await assert.rejects(asPerson('workflow_clone', { key: 'find-creators', newKey: 'find-creators-mine' }), /already a workflow called find-creators-mine/);
  assert.equal((await asPerson('workflows_list', {}, other)).some((w: any) => w.key === 'find-creators-mine'), false, 'another brand does not see it');
});

test('saving checks the steps: unique ids, a check sends back to an earlier step, the workflows and playbooks it names exist', async () => {
  const base: Step[] = [
    { id: 'one', kind: 'agent', title: 'Read', says: 'Reads.', instructions: 'Read the site of {brand}.' },
    { id: 'two', kind: 'check', title: 'Look', says: 'Looks.', instructions: 'Look again.', backTo: 'one', tries: 2 },
  ];
  const saved = await asPerson('workflow_save', { key: 'read-twice', title: 'Read twice', purpose: 'Reads and checks.', shelf: 'research', steps: base });
  assert.equal(saved.steps, 2);
  const bad = (steps: Step[]) => asPerson('workflow_save', { key: 'read-twice', steps });
  await assert.rejects(bad([...base, { ...base[0]! }]), /Two steps are called one/);
  await assert.rejects(bad([{ ...base[1]!, backTo: 'one' }, base[0]!]), /must be an earlier step/);
  await assert.rejects(bad([...base, { id: 'more', kind: 'workflow', title: 'More', says: 'More.', workflow: 'no-such-flow' }]), /no workflow called that/);
  await assert.rejects(bad([...base, { id: 'more', kind: 'workflow', title: 'More', says: 'More.', workflow: 'read-twice' }]), /runs the workflow it is in/);
  await assert.rejects(bad([{ ...base[0]!, uses: ['no-such-book'] }]), /no playbook called that/);
  const ok = await bad([...base, { id: 'make', kind: 'workflow', title: 'Make it', says: 'Makes it.', workflow: 'by-format' }, { id: 'style', kind: 'agent', title: 'Style', says: 'x', instructions: 'Write.', uses: ['making-rules'] }]);
  assert.equal(ok.steps, 4);
  await assert.rejects(asPerson('workflow_save', { key: 'read-twice', title: 'Again', rev: saved.rev }), /changed in the meantime/);
  await assert.rejects(asPerson('workflow_save', { key: 'half-done', title: 'Half' }), /needs a title, a purpose, a shelf and its steps/);
  await assert.rejects(asAgent('workflow_save', { key: 'read-twice', title: 'Agent' }), /Only the user can/);
});

test('an agent proposes, the person sees the difference and accepts or turns it down', async () => {
  const copied = await asPerson('format_copy', { key: 'how-to-guide' });
  assert.equal(copied.key, 'how-to-guide-mine');
  const now = (await asPerson('workflow_get', { key: 'how-to-guide-mine' })).steps as Step[];
  const proposed = [...now.filter((s) => s.id !== 'notes'), { id: 'facts', kind: 'you' as const, title: 'Check the facts', says: 'You check every figure.', ask: { asks: 'Check every figure.', answeredBy: [] } }];
  const answer = await asAgent('workflow_propose', { key: 'how-to-guide-mine', steps: proposed, reason: 'They always add the facts themselves.' });
  assert.deepEqual([answer.added, answer.changed, answer.removed], [['facts'], [], ['notes']]);
  const read = await asPerson('workflow_get', { key: 'how-to-guide-mine' });
  assert.deepEqual(read.steps.map((s: Step) => s.id), now.map((s) => s.id), 'nothing changes until the person says so');
  assert.equal(read.proposal.reason, 'They always add the facts themselves.');
  assert.deepEqual(read.proposal.added, ['facts']);
  assert.equal((await asPerson('workflows_list', {})).find((w: any) => w.key === 'how-to-guide-mine').proposal, true);
  await assert.rejects(asAgent('workflow_decide', { key: 'how-to-guide-mine', accept: true }), /Only the user can/);

  const turned = await asPerson('workflow_decide', { key: 'how-to-guide-mine', accept: false });
  assert.equal(turned.accepted, false);
  assert.equal((await asPerson('workflow_get', { key: 'how-to-guide-mine' })).proposal, null);
  await assert.rejects(asPerson('workflow_decide', { key: 'how-to-guide-mine', accept: true }), /no proposed change/);

  await asAgent('workflow_propose', { key: 'how-to-guide-mine', steps: proposed, reason: 'Again, with reason.' });
  const accepted = await asPerson('workflow_decide', { key: 'how-to-guide-mine', accept: true });
  assert.equal(accepted.accepted, true);
  const after = await asPerson('workflow_get', { key: 'how-to-guide-mine' });
  assert.ok(after.steps.some((s: Step) => s.id === 'facts'));
  assert.equal(after.changeNote, 'Again, with reason.');
  await assert.rejects(asAgent('workflow_propose', { key: 'how-to-guide-mine', steps: after.steps, reason: 'Nothing new.' }), /Nothing would change/);
  await assert.rejects(asAgent('workflow_propose', { key: 'how-to-guide-mine', steps: [{ id: 'x', kind: 'check', title: 'Look', says: 'x', instructions: 'Look.' }], reason: 'Bad.' }), /needs the step a send back returns to/);
});

test('a proposal made before the person changed the steps can only be turned down', async () => {
  await asPerson('workflow_clone', { key: 'find-creators', newKey: 'creators-ours' });
  const steps = (await asPerson('workflow_get', { key: 'creators-ours' })).steps as Step[];
  await asAgent('workflow_propose', { key: 'creators-ours', steps: [...steps, { id: 'keep', kind: 'you', title: 'Keep them', says: 'You keep the ones that fit.', ask: { asks: 'Keep the ones that fit.', answeredBy: [] } }], reason: 'Let them choose.' });
  await asPerson('workflow_save', { key: 'creators-ours', steps: [{ ...steps[0]!, title: 'Find five creators' }] });
  await assert.rejects(asPerson('workflow_decide', { key: 'creators-ours', accept: true }), /changed after this was proposed/);
});

test('a version shows when what it came from has changed, and a workflow another one runs stays until that step goes', async () => {
  const base = await asPerson('workflow_save', { key: 'base-flow', title: 'Base', purpose: 'A base.', shelf: 'research', steps: [{ id: 'a', kind: 'agent', title: 'A', says: 'a', instructions: 'Do a.' }] });
  await asPerson('workflow_clone', { key: 'base-flow', newKey: 'base-copy' });
  await asPerson('workflow_save', { key: 'base-flow', steps: [{ id: 'a', kind: 'agent', title: 'A', says: 'a', instructions: 'Do a, better.' }], rev: base.rev });
  assert.equal((await asPerson('workflows_list', {})).find((w: any) => w.key === 'base-copy').updatesAvailable, true);

  await asPerson('workflow_save', { key: 'runs-base', title: 'Runs base', purpose: 'Runs it.', shelf: 'research', steps: [{ id: 'run', kind: 'workflow', title: 'Run base', says: 'Runs base.', workflow: 'base-flow' }] });
  await assert.rejects(asPerson('workflow_remove', { key: 'base-flow' }), /“Runs base” runs it as a step/);
  await asPerson('workflow_remove', { key: 'runs-base' });
  assert.deepEqual(await asPerson('workflow_remove', { key: 'base-flow' }), { removed: 'base-flow' });
  assert.equal((await asPerson('workflows_list', {})).some((w: any) => w.key === 'base-flow'), false);
});

test('agents see the workflow tools they may use, and not the person’s', async () => {
  const port = await studio.listen();
  const client = new Client({ name: 'agent', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), { requestInit: { headers: { authorization: `Bearer ${studio.config.agentToken}` } } }));
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const name of ['workflows_list', 'workflow_get', 'workflow_clone', 'workflow_propose', 'workflow_remove']) assert.ok(tools.includes(name), name);
    for (const name of ['workflow_save', 'workflow_decide']) assert.equal(tools.includes(name), false, name);
  } finally {
    await client.close();
  }
});

test('a workflow drafted from a prompt is shown, never in force, until the person saves it', async () => {
  const shipped = BUILTIN_WORKFLOWS.find((w) => w.key === 'story-lesson')!;
  const FORMAT = { name: 'Counted posts', kind: 'text_post', works: 'Every post opens on a number and counts its points.', why: 'A number promises an end, so people read to it.', shape: [{ when: 'Line 1', what: 'The number.' }] };
  const steps = [
    ...shipped.steps.map((s, i) => (i === 2 ? { ...s, says: 'Writes them as a counted list.' } : s)),
    { id: 'film', kind: 'you', title: 'Film the pour', says: 'You film it on your phone.', ask: { asks: 'Add the clip when it is filmed.' } },
  ];
  // A making draft is a format: it says the kind of post it makes and what makes it work, or it is not saved.
  await assert.rejects(asAgent('workflow_draft', { key: 'counted-posts', title: 'Counted posts', purpose: 'Text posts that count their points.', shelf: 'making', steps }), /Say what kind of post this makes/);
  await assert.rejects(asAgent('workflow_draft', { key: 'story-lesson', title: 'Xx', purpose: 'xxx', shelf: 'making', steps }), /key of its own/);
  const drafted = await asAgent('workflow_draft', { key: 'counted-posts', title: 'Counted posts', purpose: 'Text posts that count their points.', shelf: 'making', steps, learned: ['Every example opens on a number.'], from: 'story-lesson', format: FORMAT });
  assert.deepEqual([drafted.draft, drafted.added, drafted.changed], [true, ['film'], [shipped.steps[2]!.id]]);
  assert.equal((await asPerson('workflows_list', {})).some((w: any) => w.key === 'counted-posts'), false, 'a draft is on no shelf');
  await assert.rejects(asPerson('run_start', { key: 'counted-posts', inputs: {} }), /no workflow called counted-posts/);
  const doc = studio.store.get('workflow', drafted.id);
  assert.deepEqual([doc.data.draft, doc.data.learned, doc.data.from?.key, doc.data.inputs.length], [true, ['Every example opens on a number.'], 'story-lesson', shipped.inputs.length]);
  // Drafting again replaces the draft.
  const again = await asAgent('workflow_draft', { key: 'counted-posts', title: 'Counted posts', purpose: 'Text posts that count their points.', shelf: 'making', steps, learned: ['Opens on a number.', 'Three points at most.'], from: 'story-lesson', format: FORMAT });
  assert.equal(again.id, drafted.id);
  // The person saves it: now it is theirs and in force.
  const saved = await asPerson('workflow_save', { key: 'counted-posts' });
  const mine = await asPerson('workflow_get', { key: 'counted-posts' });
  assert.deepEqual([mine.yours, mine.builtIn, mine.shelf, mine.steps.length, mine.from?.key], [true, false, 'making', steps.length, 'story-lesson']);
  assert.equal(studio.store.get('workflow', saved.id).data.changeNote, 'Made from a prompt');
  await assert.rejects(asAgent('workflow_draft', { key: 'counted-posts', title: 'Xx', purpose: 'xxx', shelf: 'making', steps }), /already a workflow called counted-posts/);
  // A draft that is not wanted is thrown away.
  await asAgent('workflow_draft', { key: 'not-wanted', title: 'Not wanted', purpose: 'A draft to drop.', shelf: 'research', steps: [steps[0]!] });
  await asPerson('workflow_remove', { key: 'not-wanted' });
  assert.equal(studio.store.list('workflow', ws).some((d) => d.data.key === 'not-wanted'), false);
});
