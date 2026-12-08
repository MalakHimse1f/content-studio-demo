import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Step } from '../src/domain.ts';
import { placeholdersIn } from '../src/fill.ts';
import { BUILTIN, playbooksFor } from '../src/playbooks.ts';
import { BUILTIN_WORKFLOWS, makingKeyFor, proposalDiff, stepText, workflowProblems, workflowsFor } from '../src/workflows.ts';
import { FORMATS } from '../src/domain.ts';

const known = { workflows: BUILTIN_WORKFLOWS.map((w) => w.key), playbooks: playbooksFor([], null).map((p) => p.key) };

test('every built-in workflow holds together', () => {
  assert.equal(new Set(known.workflows).size, known.workflows.length, 'each key once');
  for (const w of BUILTIN_WORKFLOWS) {
    assert.deepEqual(workflowProblems(w.steps, known), [], w.key);
    assert.ok(w.shipped, w.key);
    const ids = w.steps.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, `${w.key}: step ids are unique`);
    w.steps.forEach((s, at) => {
      if (s.backTo) assert.ok(ids.indexOf(s.backTo) < at && ids.includes(s.backTo), `${w.key}/${s.id} sends back to an earlier step`);
      for (const key of s.uses ?? []) assert.ok(known.playbooks.includes(key), `${w.key}/${s.id} uses ${key}`);
      if (s.workflow) assert.ok(s.workflow === 'by-format' || known.workflows.includes(s.workflow), `${w.key}/${s.id} runs ${s.workflow}`);
    });
  }
});

test('the built-ins cover both shelves, and every format has a making workflow that fits it', () => {
  const keys = new Set(known.workflows);
  for (const key of ['text-post', 'article', 'short-video', 'carousel', 'screen-in-hand', 'voice-commentary', 'camera-demo', 'reaction', 'ugc']) assert.ok(keys.has(key), key);
  for (const key of ['generate-ideas', 'find-competitors', 'find-creators', 'read-peer', 'learn-voice', 'check-numbers', 'learn-format', 'find-sources', 'break-down', 'read-website', 'find-accounts', 'draft-strategy', 'style-from-example', 'idea-to-post', 'plan-campaign', 'replace-campaign-pieces', 'campaign-lessons']) assert.ok(keys.has(key), key);
  for (const key of ['screen-photo', 'screen-clip']) assert.ok(keys.has(key), key);
  for (const format of FORMATS) assert.ok(keys.has(makingKeyFor(format)), format);
  assert.equal(BUILTIN_WORKFLOWS.find((w) => w.key === 'find-competitors')!.steps.length, 5, 'find competitors keeps its five numbered steps');
  assert.ok(BUILTIN_WORKFLOWS.find((w) => w.key === 'idea-to-post')!.steps.some((s) => s.kind === 'workflow' && s.workflow === 'by-format'));
});

test('the making rules are a playbook the media steps use', () => {
  assert.ok(BUILTIN.some((b) => b.key === 'making-rules'));
  for (const key of ['short-video', 'carousel', 'motion-video', 'mend-clip']) {
    assert.ok(BUILTIN_WORKFLOWS.find((w) => w.key === key)!.steps.some((s) => s.uses?.includes('making-rules') && s.instructions?.includes('{rules}')), key);
  }
});

test('every placeholder the built-ins use is one the studio fills', () => {
  const filled = new Set([
    'piece', 'brand', 'site', 'count', 'many', 'instruction', 'fold.chars', 'fold.lines', 'more', 'limit', 'rules',
    'version', 'versionId', 'draft', 'draftId', 'title', 'projectId', 'size', 'seconds', 'cut', 'places',
    'format', 'platform', 'account', 'accountId', 'person', 'posted', 'waved',
    'number', 'shot', 'media', 'plate', 'from', 'at', 'need', 'note',
    'wanted', 'types', 'prompt', 'links', 'images', 'oneImage', 'steered', 'listed', 'listedMany', 'competitors', 'creators', 'dropped', 'onlyText', 'wantsText',
    'peer', 'peerId', 'sourceId', 'playbook', 'both', 'files', 'oneFile', 'type', 'typeName', 'brandOnly',
    // A screen-recording shot, and a campaign.
    'shotId', 'device', 'deviceKey', 'photoId', 'photoMedia', 'licence',
    'name', 'campaignId', 'to', 'days', 'where', 'turned',
  ]);
  for (const w of BUILTIN_WORKFLOWS) for (const s of w.steps) for (const name of placeholdersIn(`${s.instructions ?? ''} ${s.ask?.asks ?? ''}`)) assert.ok(filled.has(name), `${w.key}/${s.id}: {${name}}`);
});

test('a step fills its words, and optional clauses drop out', () => {
  const text = BUILTIN_WORKFLOWS.find((w) => w.key === 'article')!;
  const one = stepText(text, 'drafts', { piece: '“Rain”', count: 1, many: false, instruction: '' });
  assert.match(one, /^Write one more draft of “Rain”\. Read project_get/);
  const two = stepText(text, 'drafts', { piece: '“Rain”', count: 2, many: true, instruction: 'shorter' });
  assert.match(two, /^Write 2 genuinely different drafts of “Rain”\. What they want from it: shorter\. Read/);
  assert.match(two, /\[\? what only the owner knows\]/, 'its own brackets stay');
});

test('a workspace sees the built-ins and its own workflows, not another brand’s', () => {
  const own = { id: 'wf_1', kind: 'workflow', workspaceId: 'ws_a', rev: 3, data: { ...BUILTIN_WORKFLOWS[0]!, key: 'my-text', shipped: false } } as never;
  const theirs = { id: 'wf_2', kind: 'workflow', workspaceId: 'ws_b', rev: 1, data: { ...BUILTIN_WORKFLOWS[0]!, key: 'their-text', shipped: false } } as never;
  const seen = workflowsFor([own, theirs], 'ws_a');
  assert.ok(seen.some((w) => w.key === 'my-text' && w.rev === 3 && !w.shipped));
  assert.ok(!seen.some((w) => w.key === 'their-text'));
  assert.equal(seen.filter((w) => w.shipped).length, BUILTIN_WORKFLOWS.length);
});

test('problems are said plainly, and a proposal reads as steps added, changed and removed', () => {
  const steps: Step[] = [
    { id: 'a', kind: 'agent', title: 'Write', says: '', instructions: 'Write it.' },
    { id: 'a', kind: 'check', title: 'Look', says: '', instructions: 'Look.', backTo: 'b' },
    { id: 'b', kind: 'workflow', title: 'More', says: '', workflow: 'nothing-here' },
    { id: 'c', kind: 'agent', title: 'Style', says: '', instructions: 'x', uses: ['no-such-book'] },
  ];
  const problems = workflowProblems(steps, known).join('\n');
  assert.match(problems, /Two steps are called a/);
  assert.match(problems, /sends back to b, which must be an earlier step/);
  assert.match(problems, /no workflow called that/);
  assert.match(problems, /no playbook called that/);
  const before = BUILTIN_WORKFLOWS.find((w) => w.key === 'text-post')!.steps;
  const after = [...before.filter((s) => s.id !== 'notes').map((s) => (s.id === 'drafts' ? { ...s, title: 'Write three drafts' } : s)), { id: 'extra', kind: 'you' as const, title: 'Approve', says: '', ask: { asks: 'Approve.', answeredBy: [] } }];
  assert.deepEqual(proposalDiff(before, after), { added: ['extra'], changed: ['drafts'], removed: ['notes'] });
});
