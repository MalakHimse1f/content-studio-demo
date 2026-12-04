import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';

import { articleMarkdown, articleSections } from '@studio/shared/article';
import { createStudio } from '../src/app.ts';

async function prepare(t: TestContext) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-article-'));
  const studio = await createStudio({ home, drivers: [] });
  t.after(async () => {
    await studio.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const actor = { type: 'user' } as const;
  const ws = studio.store.write(actor, 'Made a workspace', (w) => w.create('workspace', { name: 'Field notes' }, { workspaceId: null }));
  const project = studio.store.write(actor, 'Kept an article idea', (w) => w.create('project', { title: 'How we measure rain', platform: 'blog', format: 'blog_post' }, { workspaceId: ws.id }));
  const op = <T = { id: string; rev: number }>(name: string, input: unknown) => studio.registry.call(name, input, { ...studio.services, actor, workspaceId: ws.id, threadId: null }) as Promise<T>;
  const approve = (draftId: string, draftRev: number) => op<{ finalVersionId: string }>('version_final', { projectId: project.id, draftId, draftRev });
  const schedule = async () => {
    const { id } = await op('slot_save', { projectId: project.id, at: new Date(Date.now() + 3600000).toISOString() });
    return studio.store.get('slot', id);
  };
  return { studio, project, op, approve, schedule };
}

test('a body-only article keeps its Markdown citations from draft to Schedule', async (t) => {
  const { studio, project, op, approve, schedule } = await prepare(t);
  const body = 'We measured rain for a year [1]. Read the [field log][log].\n\n[log]: https://example.com/field-log';
  const draft = await op('draft_save', { projectId: project.id, draft: { body } });
  assert.equal(studio.store.get('draft', draft.id).data.article, null);
  const final = await approve(draft.id, draft.rev);
  const slot = await schedule();
  assert.equal(slot.data.versionId, final.finalVersionId);
  const article = studio.store.get('version', slot.data.versionId!).data.article!;
  assert.equal(articleMarkdown(article, () => assert.fail('The article is text only')), body);
});

test('an illustrated article keeps its reviewed words, figure files and placement through Schedule', async (t) => {
  const { studio, project, op, approve, schedule } = await prepare(t);
  const hero = await studio.media.add(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlVbVcAAAAASUVORK5CYII=', 'base64'), 'rain.png');
  const inline = await studio.media.add(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), 'gauge.gif');
  await op('board_add', { projectId: project.id, items: [{ kind: 'reference', title: 'Rain gauge', media: inline.id }] });
  const draft = await op('draft_save', { projectId: project.id, draft: { article: { headline: 'How we measure rain' } } });
  await assert.rejects(approve(draft.id, draft.rev), /Write the article body/);
  const incomplete = await op('draft_save', { id: draft.id, draft: { body: 'A draft with a hero placeholder.', article: { hero: { id: 'hero' } } } });
  await assert.rejects(approve(draft.id, incomplete.rev), /Choose a hero image/);
  const undescribed = await op('draft_save', { id: draft.id, draft: { article: { hero: { id: 'hero', media: hero.id } } } });
  await assert.rejects(approve(draft.id, undescribed.rev), /Describe the hero image/);
  const body = '## The gauge\n\nRead the [field log][log].\n\n### A closer look\n\nCheck the line.\n\n## The records\n\nWe measured rain for a year [1].\n\n[log]: https://example.com/log';
  const first = articleSections(body)[0]!.key;
  const updated = await op('draft_save', { id: draft.id, rev: undescribed.rev, draft: { body, article: {
    hero: { id: 'hero', media: hero.id, alt: 'Rain falling', caption: 'Photo by the owner' },
    inline: [{ id: 'inline', media: inline.id, alt: 'Markings on the gauge', caption: 'Field team', after: first }],
    imageBrief: 'Find a photograph of rain.',
  } } });
  await assert.rejects(approve(draft.id, draft.rev), /draft changed/);
  const final = await approve(draft.id, updated.rev);
  const slot = await schedule();
  assert.equal(slot.data.versionId, final.finalVersionId);
  const article = studio.store.get('version', slot.data.versionId!).data.article!;
  const variant = await op('draft_save', { projectId: project.id, draft: { body: 'A different article body.', article: { headline: 'A different headline' } } });
  await op('draft_save', { id: variant.id, rev: variant.rev, draft: { body: 'Another edit.' } });
  await assert.rejects(op('draft_save', { id: draft.id, draft: { article: { hero: null } } }), /This article is approved/);
  assert.equal(studio.store.get('project', project.id).data.finalVersionId, slot.data.versionId);
  assert.deepEqual(studio.store.get('version', slot.data.versionId!).data.article, article);
  const files = new Map([[hero.id, 'images/rain.png'], [inline.id, 'images/gauge.gif']]);
  const markdown = articleMarkdown(article, (id) => files.get(id)!);
  assert.match(markdown, /^# How we measure rain\n\n!\[Rain falling\]\(<images\/rain\.png>\)\n\n\*Photo by the owner\*/);
  assert.match(markdown, /Check the line\.\n\n!\[Markings on the gauge\]\(<images\/gauge\.gif>\)\n\n\*Field team\*\n\n## The records/);
  assert.ok(markdown.includes('[field log][log]') && markdown.includes('[log]: https://example.com/log'));
  assert.ok(!markdown.includes('Find a photograph'));
  await op('version_final', { projectId: project.id, versionId: null });
  assert.equal(studio.store.find('slot', slot.id), null);
  const edited = await op('draft_save', { id: draft.id, draft: { body: '## The field\n\nThe body changed.', article: { hero: null, inline: [] } } });
  assert.deepEqual(studio.store.get('version', final.finalVersionId).data.article, article);
  const replacement = await approve(draft.id, edited.rev);
  assert.notEqual(replacement.finalVersionId, final.finalVersionId);
  const rescheduled = await schedule();
  assert.equal(rescheduled.data.versionId, replacement.finalVersionId);
  await op('slot_posted', { id: rescheduled.id });
  await assert.rejects(op('version_final', { projectId: project.id, versionId: null }), /has gone out/);
});

test('a removed working draft leaves its previous approval readable and protected', async (t) => {
  const { studio, project, op, approve, schedule } = await prepare(t);
  const old = await op('draft_save', { projectId: project.id, draft: { body: 'The first approved copy.' } });
  const { finalVersionId: previous } = await approve(old.id, old.rev);
  await op('version_final', { projectId: project.id, versionId: null });
  await op('draft_remove', { id: old.id });
  const archived = studio.store.get('version', previous);
  assert.equal(archived.data.draftId, null);
  assert.equal(archived.data.article?.body, 'The first approved copy.');
  await assert.rejects(op('version_remove', { id: previous }), /stay in the article history/);
  const next = await op('draft_save', { projectId: project.id, draft: { body: 'The next approved copy.' } });
  const { finalVersionId: active } = await approve(next.id, next.rev);
  assert.notEqual(studio.store.get('version', active).data.label, archived.data.label);
  assert.equal((await schedule()).data.versionId, active);
  assert.deepEqual(studio.store.get('version', previous), archived);
});

test('a legacy framed draft carries composed images and wording through approval and reopening', async (t) => {
  const { studio, project, op, schedule } = await prepare(t);
  const original = await studio.media.add(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), 'old.gif');
  const composed = await studio.media.add(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlVbVcAAAAASUVORK5CYII=', 'base64'), 'lettered.png');
  const actor = { type: 'user' } as const;
  const { draftId, versionId } = studio.store.write(actor, 'Saved a legacy illustrated draft', (w) => {
    const draft = w.create('draft', { projectId: project.id, label: 'A', body: 'An article link [1].', caption: 'The original caption.',
      frames: [{ id: 'frame-one', headline: 'Lettered in the image' }, { id: 'frame-two', headline: 'Gauge detail' }] }, { workspaceId: project.workspaceId });
    const version = w.create('version', { projectId: project.id, draftId: draft.id, label: 'A1', caption: 'The original caption.',
      items: [{ frameId: 'frame-one', media: original.id, composed: composed.id }, { frameId: 'frame-two', media: original.id, headline: 'Gauge detail' }] }, { workspaceId: project.workspaceId });
    w.update('draft', draft.id, { showing: version.id });
    w.update('project', project.id, { finalVersionId: version.id, stage: 'done' });
    return { draftId: draft.id, versionId: version.id };
  });
  assert.equal((await schedule()).data.versionId, versionId);
  await op('version_final', { projectId: project.id, versionId: null });
  const previous = studio.store.get('version', versionId).data.article!;
  assert.deepEqual(previous.inline.map((image) => image.media), [composed.id, original.id]);
  const change = await op('draft_save', { id: draftId, draft: { note: 'Keep the illustrated draft.' } });
  const input = { projectId: project.id, draftId, draftRev: change.rev, versionRev: 0 };
  await assert.rejects(op('version_final', input), /images changed/);
  const { finalVersionId } = await op<{ finalVersionId: string }>('version_final', { ...input, versionRev: studio.store.get('version', versionId).rev });
  const slot = await schedule();
  assert.equal(slot.data.versionId, finalVersionId);
  const snapshot = studio.store.get('version', finalVersionId).data.article!;
  assert.deepEqual(snapshot.inline.map((image) => [image.media, image.caption]), [[composed.id, ''], [original.id, 'Gauge detail']]);
  assert.ok(snapshot.body.includes('The original caption.'));
  await op('version_final', { projectId: project.id, versionId: null });
  assert.equal(studio.store.get('draft', draftId).data.showing, versionId);
  const native = await op('draft_save', { id: draftId, draft: { body: snapshot.body, article: {
    headline: 'The owner’s updated headline',
    inline: snapshot.inline.map((image) => ({ ...image, alt: 'The gauge' })),
  } } });
  await op('version_final', { projectId: project.id, draftId, draftRev: native.rev });
  assert.deepEqual(studio.store.get('version', finalVersionId).data.article, snapshot);
  assert.deepEqual(studio.store.get('version', versionId).data.article, previous);
});

test('saving only the headline on a legacy framed draft keeps its composed image and caption through Schedule', async (t) => {
  const { studio, project, op, approve, schedule } = await prepare(t);
  const raw = await studio.media.add(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'), 'raw.gif');
  const composed = await studio.media.add(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9WlVbVcAAAAASUVORK5CYII=', 'base64'), 'lettered.png');
  const id = studio.store.write({ type: 'user' }, 'Seed a legacy illustrated article', (w) => {
    const draft = w.create('draft', { projectId: project.id, label: 'A', body: 'A timeline of the work.', caption: 'An earlier draft caption.',
      frames: [{ id: 'section-image', headline: 'Early plans' }] }, { workspaceId: project.workspaceId });
    const illustrated = w.create('version', { projectId: project.id, draftId: draft.id, label: 'A1', caption: 'Credit from the illustrated version.',
      items: [{ frameId: 'section-image', media: raw.id, composed: composed.id }] }, { workspaceId: project.workspaceId });
    w.update('draft', draft.id, { showing: illustrated.id });
    return draft.id;
  });
  const saved = await op('draft_save', { id, draft: { article: { headline: 'The finished headline' } } });
  const final = await approve(id, saved.rev);
  const slot = await schedule();
  assert.equal(slot.data.versionId, final.finalVersionId);
  const article = studio.store.get('version', final.finalVersionId).data.article!;
  assert.equal(article.headline, 'The finished headline');
  assert.equal(article.body, 'A timeline of the work.\n\nCredit from the illustrated version.');
  assert.deepEqual(article.inline.map(({ media }) => media), [composed.id]);
  assert.ok(articleMarkdown(article, () => 'images/lettered.png').includes('images/lettered.png'));

  await op('version_final', { projectId: project.id, versionId: null });
  const full = await op('draft_save', { id, draft: { body: article.body, article: {
    headline: 'Updated in the editor', hero: null, inline: article.inline, imageBrief: '',
  } } });
  const updated = await approve(id, full.rev);
  const fromEditor = studio.store.get('version', updated.finalVersionId).data.article!;
  assert.equal(fromEditor.headline, 'Updated in the editor');
  assert.equal(fromEditor.body, article.body);
  assert.deepEqual(fromEditor.inline, article.inline);

  await op('version_final', { projectId: project.id, versionId: null });
  const original = article.inline[0]!;
  const replacedFigure = { ...original, media: raw.id };
  const newFigure = { ...original, id: 'added-image' };
  const changed = await op('draft_save', { id, draft: { article: { inline: [replacedFigure, newFigure] } } });
  await assert.rejects(approve(id, changed.rev), /Describe inline image 1/);
  const described = await op('draft_save', { id, draft: { article: { inline: [{ ...replacedFigure, alt: 'Early plans' }, newFigure] } } });
  await assert.rejects(approve(id, described.rev), /Describe inline image 2/);

  const textOnly = await op('draft_save', { id, draft: { article: { inline: [] } } });
  const replacement = await approve(id, textOnly.rev);
  const replaced = studio.store.get('version', replacement.finalVersionId).data.article!;
  assert.deepEqual(replaced.inline, []);
  assert.equal(replaced.body, article.body);
});
