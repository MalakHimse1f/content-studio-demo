import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeArticleEdit, type ArticleFields, type ArticleSession } from '../src/studio/articleSession.ts';

const figure = (id: string) => ({ id, media: id, after: null, alt: 'Figure ' + id, caption: 'Caption ' + id });
const fields = (...ids: string[]): ArticleFields => ({ body: 'Article text', headline: '', imageBrief: '', hero: null, inline: ids.map(figure) });
const session = (base: ArticleFields, value: ArticleFields): ArticleSession => ({ base, value, uploaded: [], busy: null });

test('independent captions merge by figure ID even when one editor reorders the figures', () => {
  const base = fields('a', 'b');
  const mine = { ...base, inline: [base.inline[1]!, { ...base.inline[0]!, caption: 'Local A' }] };
  const saved = { ...base, inline: [base.inline[0]!, { ...base.inline[1]!, caption: 'Saved B' }] };
  const merged = mergeArticleEdit(session(base, mine), saved);
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.value.inline.map(({ id, caption }) => [id, caption]), [['b', 'Saved B'], ['a', 'Local A']]);
});

test('both choices for a competing caption preserve the other editor’s independent changes', () => {
  const base = fields('a', 'b', 'c');
  const [a, b, c] = base.inline;
  const mine = { ...base, inline: [{ ...a!, caption: 'Local A' }, { ...b!, caption: 'Local B' }, c!] };
  const saved = { ...base, inline: [{ ...a!, caption: 'Saved A', alt: 'Saved alt A' }, b!, { ...c!, caption: 'Saved C' }] };
  for (const preferSaved of [false, true]) {
    const merged = mergeArticleEdit(session(base, mine), saved, preferSaved);
    assert.deepEqual(merged.conflicts, ['inline image 1']);
    assert.deepEqual(merged.value.inline.map((image) => image.caption), [preferSaved ? 'Saved A' : 'Local A', 'Local B', 'Saved C']);
    assert.equal(merged.value.inline[0]!.alt, 'Saved alt A');
  }
});

test('resolving incompatible reorders keeps an independent reordered group and inserted figures', () => {
  const base = fields('a', 'b', 'c', 'd', 'e');
  const [a, b, c, d, e] = base.inline;
  const mine = { ...base, inline: [b!, a!, c!, d!, e!] };
  const saved = { ...base, inline: [a!, c!, b!, e!, d!, figure('new')] };
  const localResult = mergeArticleEdit(session(base, mine), saved);
  assert.deepEqual(localResult.conflicts, ['inline image order']);
  assert.deepEqual(localResult.value.inline.map((image) => image.id), ['b', 'a', 'c', 'e', 'd', 'new']);
  const savedResult = mergeArticleEdit(session(base, mine), saved, true);
  assert.deepEqual(savedResult.value.inline.map((image) => image.id), ['a', 'c', 'b', 'e', 'd', 'new']);
});
