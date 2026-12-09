// What the old entry points ask an agent, kept word for word, so moving the prompts into workflows changes nothing.
// Since the runner, each is one step of a run: after the same words come the playbooks to read, what earlier steps
// did and the closing line.
// Run with CAPTURE=1 to write the record again (only when a change to a prompt is meant).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { createStudio } from '../src/app.ts';
import { confirmRoles, formatKeyFor } from './inFormat.ts';

const RECORD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'prompts.json');

test('the board, draft, media, fresh look and research prompts read as they always have', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-prompts-'));
  const studio = await createStudio({ home, drivers: [] });
  t.after(async () => {
    await studio.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });
  const sent: Array<{ label: string; text: string }> = [];
  let n = 0;
  studio.agents.send = ((input: { label?: string; text: string }) => {
    sent.push({ label: input.label ?? '', text: input.text });
    n++;
    return { threadId: `thr_${String(n).padStart(12, '0')}`, messageId: `msg_${String(n).padStart(12, '0')}` };
  }) as typeof studio.agents.send;

  const actor = { type: 'user' } as const;
  const ws = studio.store.write(actor, 'Made a workspace', (w) => w.create('workspace', { name: 'Kiln', website: 'https://kiln.example' }, { workspaceId: null }));
  const account = studio.store.write(actor, 'Added an account', (w) => w.create('account', { type: 'person', name: 'Mara Kiln' }, { workspaceId: ws.id }));
  const op = (name: string, input: unknown) => studio.registry.call(name, input, { ...studio.services, actor, workspaceId: ws.id, threadId: null }) as Promise<any>;
  const piece = (title: string, platform: string, format: string, extra: Record<string, unknown> = {}) =>
    studio.store.write(actor, 'Kept an idea', (w) => w.create('project', { title, platform, format, accountId: account.id, workflowKey: formatKeyFor(format, platform), ...extra } as never, { workspaceId: ws.id }));
  const draftOf = (projectId: string, data: Record<string, unknown>) =>
    studio.store.write(actor, 'Wrote a draft', (w) => w.create('draft', { projectId, label: 'A', ...data } as never, { workspaceId: ws.id }));
  const shots = [
    { id: 's1', part: 'Hook', from: 0, to: 4, sees: 'A hand opens the kiln.' },
    { id: 's2', part: 'Payoff', from: 4, to: 9, sees: 'The finished bowl, held up to the window.' },
  ];
  const video = (style: string) => ({ durationSec: 9, style, continuity: {}, shots });

  const text = piece('Why we stopped estimating', 'linkedin', 'text_post', { waved: [{ key: 'k', quote: 'we were wrong', why: 'it is true', at: '2026-01-01T00:00:00.000Z' }] });
  const short = piece('Short take', 'x', 'text_post');
  const article = piece('How we measure rain', 'blog', 'blog_post');
  const reel = piece('Opening the kiln', 'instagram', 'short_video');
  const slides = piece('Five glazes', 'instagram', 'carousel');

  for (const p of [text, short, article, reel, slides]) await op('board_build', { projectId: p.id });
  for (const p of [text, short, article, reel, slides]) {
    await op('drafts_make', { projectId: p.id });
    await op('drafts_make', { projectId: p.id, count: 1, instruction: 'shorter' });
  }
  await op('drafts_make', { projectId: reel.id, count: 3 });

  confirmRoles(studio.store as never);
  await op('media_make', { draftId: draftOf(reel.id, { video: video('brand') }).id });
  await op('media_make', { draftId: draftOf(reel.id, { video: video('brand') }).id, moving: true, instruction: 'slower' });
  const drawn = draftOf(piece('The kiln, drawn', 'instagram', 'motion_graphic').id, { video: video('motion') }).id;
  confirmRoles(studio.store as never);
  await op('media_make', { draftId: drawn });
  await op('media_make', { draftId: draftOf(slides.id, { frames: [{ id: 'f1', headline: 'One', picture: 'A cup on a bench.' }, { id: 'f2', headline: 'Two', picture: 'A bowl in the light.' }] }).id, instruction: 'warmer' });

  await op('review_start', { draftId: draftOf(text.id, { caption: 'We stopped estimating.\nHere is why.' }).id });

  const settle = () => studio.store.write(actor, 'Ended', (w) => { for (const r of w.list('run', ws.id)) if (r.data.status === 'running') w.update('run', r.id, { status: 'done' }); });
  await op('research_start', { asks: [{ type: 'text_post', count: 2, note: 'about hiring' }] });
  settle();
  studio.store.write(actor, 'Added peers', (w) => {
    w.create('peer', { kind: 'competitor', name: 'Pale Roast' } as never, { workspaceId: ws.id });
    w.create('peer', { kind: 'creator', name: 'Ana' } as never, { workspaceId: ws.id });
    w.create('peer', { kind: 'creator', name: 'Bo' } as never, { workspaceId: ws.id });
    w.update('workspace', ws.id, { droppedPeers: [{ name: 'Loud Beans', handle: '', platform: null }] });
  });
  await op('research_start', { asks: [{ type: 'carousel', count: 2, note: '' }, { type: 'text_post', count: 1, note: '' }], prompt: 'Winter gifts', links: ['https://example.com/a'] });
  settle();
  await op('research_start', { asks: [{ type: 'short_video', count: 1, note: 'calm' }] });

  // Ids are random, so each is named by the order it first appears in.
  const names = new Map<string, string>();
  const steady = sent.map((s) => JSON.parse(JSON.stringify(s).replace(/\b([a-z]+)_[0-9a-f]{12}\b/g, (whole, prefix) => {
    if (!names.has(whole)) names.set(whole, `${prefix}_#${names.size + 1}`);
    return names.get(whole)!;
  })) as { label: string; text: string });

  if (process.env.CAPTURE) {
    fs.mkdirSync(path.dirname(RECORD), { recursive: true });
    fs.writeFileSync(RECORD, `${JSON.stringify(steady, null, 2)}\n`);
  }
  const kept = JSON.parse(fs.readFileSync(RECORD, 'utf8')) as typeof steady;
  assert.equal(steady.length, kept.length);
  steady.forEach((s, i) => {
    assert.equal(s.label, kept[i]!.label, `label ${i}`);
    assert.equal(s.text, kept[i]!.text, `prompt ${i}: ${kept[i]!.label}`);
  });
});
