// Workflows: built-ins are read-only and cloneable, a person changes their own, an agent's change waits as a proposal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { Step } from '@studio/shared/domain';
import { BUILTIN_WORKFLOWS } from '@studio/shared/workflows';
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
  assert.equal(all.length, BUILTIN_WORKFLOWS.length);
  assert.ok(all.every((w: any) => w.builtIn));
  const research = await asPerson('workflows_list', { shelf: 'research' });
  assert.ok(research.some((w: any) => w.key === 'find-competitors' && w.steps === 5));
  assert.ok(research.every((w: any) => w.shelf === 'research'));
  const text = await asAgent('workflow_get', { key: 'text-post' });
  assert.deepEqual(text.steps.map((s: Step) => s.id), ['board', 'notes', 'drafts', 'pick', 'fresh-eyes', 'final']);
  assert.equal(text.steps[4].backTo, 'drafts');
  await assert.rejects(asPerson('workflow_get', { key: 'nothing-here' }), /no workflow called nothing-here/);
});

test('a built-in stays as it is: it can only be cloned', async () => {
  const steps = BUILTIN_WORKFLOWS.find((w) => w.key === 'text-post')!.steps;
  await assert.rejects(asPerson('workflow_save', { key: 'text-post', title: 'Mine', purpose: 'x', shelf: 'making', steps }), /built in/);
  await assert.rejects(asPerson('workflow_remove', { key: 'text-post' }), /built in/);
  await assert.rejects(asAgent('workflow_propose', { key: 'text-post', steps, reason: 'Shorter.' }), /built in/);
});

test('a person or an agent makes a version, which remembers what it came from', async () => {
  const mine = await asPerson('workflow_clone', { key: 'text-post' });
  assert.equal(mine.key, 'text-post-mine');
  assert.equal(mine.title, 'Text post (my version)');
  const builtin = (await asPerson('workflows_list', {})).find((w: any) => w.key === 'text-post');
  assert.deepEqual(mine.from, { key: 'text-post', rev: builtin.rev });
  const theirs = await asAgent('workflow_clone', { key: 'text-post', title: 'Text post, LinkedIn' });
  assert.equal(theirs.key, 'text-post-mine-2');
  const listed = (await asPerson('workflows_list', {})).find((w: any) => w.key === 'text-post-mine');
  assert.equal(listed.builtIn, false);
  assert.deepEqual(listed.from, { key: 'text-post', title: 'Text post' });
  assert.equal(listed.updatesAvailable, false);
  await assert.rejects(asPerson('workflow_clone', { key: 'text-post', newKey: 'text-post-mine' }), /already a workflow called text-post-mine/);
  assert.equal((await asPerson('workflows_list', {}, other)).some((w: any) => w.key === 'text-post-mine'), false, 'another brand does not see it');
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
  await asPerson('workflow_clone', { key: 'article', newKey: 'article-ours' });
  const now = (await asPerson('workflow_get', { key: 'article-ours' })).steps as Step[];
  const proposed = [...now.filter((s) => s.id !== 'notes'), { id: 'facts', kind: 'you' as const, title: 'Check the facts', says: 'You check every figure.', ask: { asks: 'Check every figure.', answeredBy: [] } }];
  const answer = await asAgent('workflow_propose', { key: 'article-ours', steps: proposed, reason: 'They always add the facts themselves.' });
  assert.deepEqual([answer.added, answer.changed, answer.removed], [['facts'], [], ['notes']]);
  const read = await asPerson('workflow_get', { key: 'article-ours' });
  assert.deepEqual(read.steps.map((s: Step) => s.id), now.map((s) => s.id), 'nothing changes until the person says so');
  assert.equal(read.proposal.reason, 'They always add the facts themselves.');
  assert.deepEqual(read.proposal.added, ['facts']);
  assert.equal((await asPerson('workflows_list', {})).find((w: any) => w.key === 'article-ours').proposal, true);
  await assert.rejects(asAgent('workflow_decide', { key: 'article-ours', accept: true }), /Only the user can/);

  const turned = await asPerson('workflow_decide', { key: 'article-ours', accept: false });
  assert.equal(turned.accepted, false);
  assert.equal((await asPerson('workflow_get', { key: 'article-ours' })).proposal, null);
  await assert.rejects(asPerson('workflow_decide', { key: 'article-ours', accept: true }), /no proposed change/);

  await asAgent('workflow_propose', { key: 'article-ours', steps: proposed, reason: 'Again, with reason.' });
  const accepted = await asPerson('workflow_decide', { key: 'article-ours', accept: true });
  assert.equal(accepted.accepted, true);
  const after = await asPerson('workflow_get', { key: 'article-ours' });
  assert.ok(after.steps.some((s: Step) => s.id === 'facts'));
  assert.equal(after.changeNote, 'Again, with reason.');
  await assert.rejects(asAgent('workflow_propose', { key: 'article-ours', steps: after.steps, reason: 'Nothing new.' }), /Nothing would change/);
  await assert.rejects(asAgent('workflow_propose', { key: 'article-ours', steps: [{ id: 'x', kind: 'check', title: 'Look', says: 'x', instructions: 'Look.' }], reason: 'Bad.' }), /needs the step a send back returns to/);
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
