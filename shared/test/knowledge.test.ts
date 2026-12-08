import assert from 'node:assert/strict';
import { test } from 'node:test';

import { KINDS, type Doc, type Kind } from '../src/domain.ts';
import { brandParts, BRAND_SECTIONS, calledIn, KNOWLEDGE, knowledge, knowledgeCalls, originOf, originWords, readsOf, usedBy, type Reads } from '../src/knowledge.ts';

const WS = 'ws_1';
let n = 0;
const doc = <K extends Kind>(kind: K, data: unknown, by = 'you', workspaceId: string | null = WS, id = `${kind}_${++n}`): Doc<K> =>
  ({ id, kind, workspaceId, rev: 1, createdAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z', createdBy: by, updatedBy: by, data: KINDS[kind].parse(data) }) as Doc<K>;
const reads = (docs: Doc[]): Reads => ({ list: (kind, ws) => docs.filter((d) => d.kind === kind && (d.workspaceId === ws || d.workspaceId === null)) as never });

test('every kind of knowledge has a home on the Brand page, a way to be called and a way to be read', () => {
  const empty = reads([doc('workspace', { name: 'Fernway' }, 'you', null, WS)]);
  for (const kind of KNOWLEDGE) {
    assert.ok(BRAND_SECTIONS.includes(kind.section), `${kind.key} lives in a section`);
    assert.ok(kind.tools.length && kind.call.trim(), `${kind.key} says how it is read`);
    assert.ok(Array.isArray(kind.read(empty, WS).items));
  }
  assert.equal(new Set(KNOWLEDGE.map((k) => k.key)).size, KNOWLEDGE.length);
  assert.deepEqual(Object.keys(knowledgeCalls()).sort(), KNOWLEDGE.map((k) => `brand.${k.key}`).sort());
});

test('knowledge is read from the records that already hold it, and only what is in force', () => {
  const docs: Doc[] = [
    doc('workspace', { name: 'Fernway', website: 'fernway.example', about: 'Roasts weekly.', droppedPeers: [{ name: 'BeanHype' }], postTypes: ['carousel'] }, 'you', null, WS),
    doc('note', { topic: 'voice', voiceKind: 'rule', text: 'Numbers over adjectives' }),
    doc('note', { topic: 'voice', text: 'Waiting', proposed: true, active: false }, 'claude'),
    doc('note', { topic: 'facts', text: 'We do not run discounts' }),
    doc('note', { topic: 'visual', text: 'One window, warm surfaces' }),
    doc('note', { topic: 'process', text: 'The campaign taught us to post Tuesdays', source: 'Campaign “Launch”' }),
    doc('peer', { kind: 'competitor', name: 'Kiln and Kettle' }, 'claude'),
    doc('peer', { kind: 'competitor', name: 'Off', active: false }, 'claude'),
    doc('peer', { kind: 'creator', name: 'Ethan Rode', inUse: true }),
    doc('note', { topic: 'other', text: 'Belongs to another brand' }, 'you', 'ws_2'),
  ];
  const r = reads(docs);
  const titles = (key: string) => knowledge(key)!.read(r, WS).items.map((i) => i.title);
  assert.deepEqual(titles('voice'), ['Numbers over adjectives']);
  assert.deepEqual(titles('notes'), ['We do not run discounts']);
  assert.deepEqual(titles('look'), ['One window, warm surfaces']);
  assert.deepEqual(titles('lessons'), ['The campaign taught us to post Tuesdays']);
  assert.deepEqual(titles('competitors'), ['Kiln and Kettle']);
  assert.deepEqual(titles('creators'), ['Ethan Rode']);
  assert.deepEqual(titles('never-cite'), ['BeanHype']);
  assert.equal(knowledge('types')!.read(r, WS).summary, '1 type');
  const parts = brandParts(r, WS);
  assert.equal(parts.length, 13);
  assert.equal(parts.find((p) => p.section === 'basics')!.state, 'full');
  assert.equal(parts.find((p) => p.section === 'voice')!.state, 'ask');
  assert.equal(parts.find((p) => p.section === 'competitors')!.state, 'half');
});

test('a step reads what it lists and what its words call, and used-by finds it', () => {
  assert.deepEqual(calledIn('Read {brand.strategy}, {brand.notes} and {brand.strategy}. Not {brand} or {brand.nothing}.'), ['strategy', 'notes']);
  const step = { id: 'a', title: 'Pitch', reads: ['voice'], instructions: 'Read {brand.strategy}.' };
  assert.deepEqual(readsOf(step), ['voice', 'strategy']);
  const used = usedBy('strategy', [{ key: 'generate-ideas', title: 'Generate ideas', steps: [step as never] }]);
  assert.deepEqual(used, [{ workflow: 'generate-ideas', workflowTitle: 'Generate ideas', stepId: 'a', stepTitle: 'Pitch' }]);
});

test('an old record still shows a source, worked out from what it holds', () => {
  assert.deepEqual(originOf(doc('note', { text: 'Typed' })), { by: 'you', how: 'typed', at: '2026-12-01T10:00:00.000Z' });
  assert.equal(originOf(doc('note', { text: 'From a no', conceptId: 'idea_1' })).how, 'declined-idea');
  assert.equal(originOf(doc('note', { text: 'Agent, web', proposed: true, threadId: 'th_1' }, 'claude')).how, 'website');
  assert.equal(originOf(doc('note', { text: 'Agent, chat', threadId: 'th_1' }, 'claude')).how, 'feedback');
  assert.equal(originOf(doc('peer', { kind: 'competitor', name: 'K', url: 'https://tiktok.com/@k' }, 'codex')).how, 'website');
  const capture = { url: 'https://x.example/p', kind: 'post', platform: 'web', method: 'browser', status: 'read', capturedAt: '2026-12-01T10:00:00.000Z' };
  assert.equal(originOf(doc('capture', capture)).how, 'link');
  assert.equal(originOf(doc('capture', { ...capture, method: 'user-upload' })).how, 'file');
  const kept = originOf(doc('peer', { kind: 'creator', name: 'L', origin: { by: 'agent', how: 'workflow', workflow: 'Find creators', step: 'Find creators', model: 'claude sonnet' } }, 'claude'));
  assert.equal(originWords(kept).line, 'Found by the workflow Find creators');
  assert.equal(originWords({ by: 'you', how: 'typed' }).line, 'You typed it');
  assert.match(originWords({ by: 'agent', how: 'website', url: 'https://www.fernway.example/about', model: 'claude' }).line, /^Read from fernway\.example by Claude/);
});
