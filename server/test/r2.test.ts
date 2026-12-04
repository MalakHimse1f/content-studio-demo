import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';

import { authorization, sha256 } from '../src/backup/s3.ts';
import { createStudio, type Studio } from '../src/app.ts';

// A stand-in for the bucket, on this computer. It checks every signature, and keeps objects in memory.
const KEY = 'AKIATESTTESTTEST';
const SECRET = 'not-a-real-secret-for-the-stand-in';
const objects = new Map<string, Buffer>();
let refuse = false;
/** While set, reading a stored file waits for it: how a slow line looks. */
let slow: Promise<void> | null = null;
const bucket = http.createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', (c) => chunks.push(c));
  request.on('end', async () => {
    if (slow && request.method === 'GET' && request.url!.includes('/media/')) await slow;
    const body = Buffer.concat(chunks);
    const signed = /SignedHeaders=([^,]+)/.exec(request.headers.authorization ?? '')?.[1]?.split(';') ?? [];
    const expected = authorization({
      method: request.method!, path: request.url!, headers: Object.fromEntries(signed.map((n) => [n, String(request.headers[n])])),
      payloadHash: sha256(body), accessKeyId: KEY, secretAccessKey: SECRET, region: 'auto', amzDate: String(request.headers['x-amz-date']),
    });
    if (refuse || request.headers.authorization !== expected) return void response.writeHead(403).end();
    const name = request.url!;
    if (request.method === 'PUT') return void (objects.set(name, body), response.writeHead(200).end());
    if (request.method === 'DELETE') return void (objects.delete(name), response.writeHead(204).end());
    const held = objects.get(name);
    if (!held) return void response.writeHead(404).end();
    const range = /^bytes=(\d+)-(\d*)$/.exec(String(request.headers.range ?? ''));
    if (range) {
      const part = held.subarray(Number(range[1]), range[2] ? Number(range[2]) + 1 : held.length);
      return void response.writeHead(206, { 'content-length': part.length, 'content-range': `bytes ${range[1]}-${Number(range[1]) + part.length - 1}/${held.length}` }).end(part);
    }
    response.writeHead(200, { 'content-length': held.length });
    response.end(request.method === 'HEAD' ? undefined : held);
  });
});

let studio: Studio;
let home: string;
let endpoint: string;
let ws: string;
const SYS = { type: 'system' } as const;
const call = (name: string, input: unknown, actor: { type: 'user' } | { type: 'outside'; name: string } = { type: 'user' }) =>
  studio.registry.call(name, input, { ...studio.services, actor, workspaceId: ws, threadId: null }) as Promise<any>;
const picture = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(600)]);
const here = (id: string) => fs.existsSync(studio.media.file(id));
const stored = (id: string) => [...objects.keys()].find((k) => k.includes(id));
const get = (id: string, headers: Record<string, string> = {}) =>
  fetch(`http://127.0.0.1:${studio.port()}/media/${id}`, { headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, ...headers } });

before(async () => {
  await new Promise<void>((resolve) => bucket.listen(0, '127.0.0.1', resolve));
  endpoint = `http://127.0.0.1:${(bucket.address() as { port: number }).port}`;
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-r2-'));
  studio = await createStudio({ home, port: 0, drivers: [] });
  // Files just asked for stay a while; most of these tests want to see them go at once.
  studio.services.backup.quietMs = 0;
  studio.services.backup.settleMs = 0;
  await studio.listen();
  ws = studio.store.write(SYS, 'ws', (w) => w.create('workspace', { name: 'Loaf' }, { workspaceId: null }).id);
});
after(async () => {
  await studio.close();
  bucket.close();
  fs.rmSync(home, { recursive: true, force: true });
});

test('signs as Amazon’s own example does', () => {
  const got = authorization({
    method: 'GET', path: '/test.txt', region: 'us-east-1', amzDate: '20130524T000000Z', payloadHash: sha256(''),
    accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    headers: { host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9', 'x-amz-content-sha256': sha256(''), 'x-amz-date': '20130524T000000Z' },
  });
  assert.match(got, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});

test('copies every file, and moves off only what posted work alone points at', async () => {
  const [posted, shared, working] = await Promise.all(['posted', 'shared', 'working'].map(async (n) => (await studio.media.add(picture(), `${n}.png`)).id)) as [string, string, string];
  const ids = studio.store.write(SYS, 'pieces', (w) => {
    const piece = (title: string, stage: 'done' | 'media') => w.create('project', { title, platform: 'instagram', format: 'carousel', stage }, { workspaceId: ws }).id;
    const out = piece('Out', 'done');
    const open = piece('Open', 'media');
    const version = w.create('version', { projectId: out, label: 'A1', items: [{ frameId: 'f1', media: posted }, { frameId: 'f2', media: shared }] }, { workspaceId: ws }).id;
    w.update('project', out, { finalVersionId: version });
    w.create('version', { projectId: open, label: 'A1', items: [{ frameId: 'f1', media: working }] }, { workspaceId: ws });
    w.create('libraryItem', { kind: 'reference', name: 'Counter', media: [{ media: shared, view: 'front' }] }, { workspaceId: ws });
    return { out, open };
  });

  await assert.rejects(call('backup_save', { account: endpoint, bucket: 'loaf', accessKeyId: KEY, secretAccessKey: SECRET, freeUp: true }, { type: 'outside', name: 'agent' }), /Only the user/);
  await assert.rejects(call('backup_save', { account: endpoint, bucket: 'loaf', accessKeyId: KEY, secretAccessKey: 'wrong', freeUp: true }), /refused/);
  const saved = await call('backup_save', { account: endpoint, bucket: 'loaf', accessKeyId: KEY, secretAccessKey: SECRET, freeUp: true });
  assert.ok(!JSON.stringify(saved).includes(SECRET));
  await studio.services.backup.run();
  assert.ok([posted, shared, working].every((id) => stored(id) && here(id)), 'copied, and all still here');

  const original = fs.readFileSync(studio.media.file(posted));
  await call('slot_posted', { id: ids.out });
  await studio.services.backup.run();
  assert.equal(here(posted), false, 'the posted picture moved off');
  assert.ok(here(shared), 'one the library also uses stays');
  assert.ok(here(working), 'unposted work stays');
  assert.equal((await call('backup_status', {})).away, 1);

  // Looking at it passes it through without putting it back.
  assert.deepEqual(Buffer.from(await (await get(posted)).arrayBuffer()), original);
  const part = await get(posted, { range: 'bytes=0-7' });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 8);
  assert.equal(here(posted), false);

  // Work that needs the file gets it back.
  await call('media_path', { id: posted }, { type: 'outside', name: 'agent' });
  assert.deepEqual(fs.readFileSync(studio.media.file(posted)), original);
  await studio.services.backup.run();
  assert.equal(here(posted), false);

  await call('slot_posted', { id: ids.out, undo: true });
  await studio.services.backup.run();
  assert.ok(here(posted), 'taking the posted mark back brings it home');
});

test('keeps the file when the stored copy is not the same, and everything comes back on stopping', async () => {
  const id = (await studio.media.add(picture(), 'fragile.png')).id;
  const project = studio.store.write(SYS, 'piece', (w) => {
    const p = w.create('project', { title: 'Fragile', platform: 'instagram', format: 'image_post', stage: 'done' }, { workspaceId: ws }).id;
    const v = w.create('version', { projectId: p, label: 'A1', items: [{ frameId: 'f1', media: id }] }, { workspaceId: ws }).id;
    w.update('project', p, { finalVersionId: v });
    return p;
  });
  await studio.services.backup.run();
  objects.set(stored(id)!, Buffer.from('not the picture'));
  await call('slot_posted', { id: project });
  await studio.services.backup.run();
  assert.ok(here(id), 'a bad copy removes nothing');
  assert.match((await call('backup_status', {})).error, /doesn’t match/);
  // The next pass sends it again, and then it can go.
  await studio.services.backup.run();
  assert.equal(here(id), false);

  refuse = true;
  await assert.rejects(call('backup_off', {}), /still on/);
  assert.equal((await call('backup_status', {})).on, true);
  refuse = false;
  const off = await call('backup_off', {});
  assert.equal(off.on, false);
  assert.ok(here(id));
});

/** A finished single-picture post holding one file. */
function post(title: string, media: string): string {
  return studio.store.write(SYS, 'piece', (w) => {
    const p = w.create('project', { title, platform: 'instagram', format: 'image_post', stage: 'done' }, { workspaceId: ws }).id;
    const v = w.create('version', { projectId: p, label: 'A1', items: [{ frameId: 'f1', media }] }, { workspaceId: ws }).id;
    w.update('project', p, { finalVersionId: v });
    return p;
  });
}
const settle = () => studio.services.backup.run();
const connect = (name: string) => call('backup_save', { account: endpoint, bucket: name, accessKeyId: KEY, secretAccessKey: SECRET, freeUp: true });

test('leaves a file alone while something has just asked for it', async () => {
  await connect('loaf');
  const id = (await studio.media.add(picture(), 'in-use.png')).id;
  const piece = post('In use', id);
  await call('slot_posted', { id: piece });
  studio.services.backup.quietMs = 60_000;
  await studio.media.local(id);
  await settle();
  assert.ok(here(id), 'just asked for, so it stays');
  studio.services.backup.quietMs = 0;
  await settle();
  assert.equal(here(id), false);
});

test('keeps the pictures an unfinished drawing names, and fetches them with it', async () => {
  const inside = (await studio.media.add(picture(), 'inside.png')).id;
  const page = (await studio.media.add(Buffer.from(`<!doctype html><img src="media:${inside}">`), 'card.html')).id;
  studio.store.write(SYS, 'kept', (w) => w.create('libraryItem', { kind: 'reference', name: 'Card', media: [{ media: page, view: 'front' }] }, { workspaceId: ws }));
  await call('slot_posted', { id: post('Drawn', inside) });
  await settle();
  await settle();
  assert.ok(here(page) && here(inside), 'a kept page keeps what it draws');
});

test('backed-up inspiration leaves only when every piece that used it was posted', async () => {
  const [postedOnly, shared, unused, campaignUsed, suggestionUsed] = await Promise.all(['inspiration', 'format inspiration', 'unused inspiration', 'campaign inspiration', 'suggestion inspiration'].map(async (name) =>
    (await studio.media.add(picture(), name + '.png')).id));
  const original = fs.readFileSync(studio.media.file(postedOnly!));
  const { posted, upcoming } = studio.store.write(SYS, 'Saved inspiration', (w) => {
    const captureIds = [postedOnly!, shared!, unused!, campaignUsed!, suggestionUsed!].map((media, i) => w.create('capture', {
      url: 'https://example.com/inspiration/' + i, kind: 'video', platform: 'instagram', method: 'video-tool',
      status: 'read', capturedAt: new Date().toISOString(), frames: [{ t: 0, media }],
    }, { workspaceId: ws }).id);
    w.create('recipe', {
      name: 'An unused format', platform: 'instagram', format: 'image_post', summary: 'Show the repair.',
      skeleton: [{ when: 'First', what: 'The crack' }, { when: 'Next', what: 'The fix' }],
      fixed: ['Show a repair.'], contrast: 'They usually show only the fixed part.', captureIds,
    }, { workspaceId: ws });
    const recipe = w.create('recipe', {
      name: 'A format in use', platform: 'instagram', format: 'image_post', summary: 'Show the repair.',
      skeleton: [{ when: 'First', what: 'The crack' }, { when: 'Next', what: 'The fix' }],
      fixed: ['Show a repair.'], contrast: 'Others show only the result.',
      captureIds: [captureIds[1], ...[1, 2].map((i) => w.create('capture', {
        url: 'https://example.com/format/' + i, kind: 'video', platform: 'instagram', method: 'video-tool',
        status: 'read', capturedAt: new Date().toISOString(),
      }, { workspaceId: ws }).id)],
    }, { workspaceId: ws });
    const campaign = w.create('campaign', {
      name: 'Repairs', goal: 'Show the repair', from: '2026-12-03', to: '2026-12-17', captureIds: [captureIds[3]],
    }, { workspaceId: ws });
    w.create('peer', { kind: 'competitor', name: 'Another shop', captureIds }, { workspaceId: ws });
    w.create('proposal', {
      summary: 'Show a repair', base: 1, next: { version: 2, goal: 'Explain repairs', pillars: [] },
      changes: [{ kind: 'add', what: 'Show the fix', reason: 'Show how it is done', captureIds }],
    }, { workspaceId: ws });
    const piece = (title: string, stage: 'done' | 'media', sources: string[], recipeId?: string) => {
      const idea = w.create('concept', {
        title, platform: 'linkedin', format: 'text_post', angle: 'Explain a fix', hook: 'Look closer.',
        sketch: { kind: 'post', lines: [{ text: 'The fix' }] }, status: 'accepted',
        recipeId,
        inspiredBy: sources.map((captureId) => ({ captureId, borrow: 'The order' })),
      }, { workspaceId: ws });
      return w.create('project', { title, platform: 'linkedin', format: 'text_post', conceptId: idea.id, stage }, { workspaceId: ws }).id;
    };
    const posted = piece('Posted repair', 'done', captureIds.filter((_, i) => i !== 2));
    const final = w.create('version', { projectId: posted, label: 'A1', caption: 'The fix' }, { workspaceId: ws });
    w.update('project', posted, { finalVersionId: final.id });
    const forRecipe = piece('Upcoming repair', 'media', [], recipe.id);
    const forCampaign = piece('Campaign repair', 'media', []);
    w.update('project', forCampaign, { campaignId: campaign.id });
    const forSuggestion = piece('Suggested repair', 'media', []);
    w.create('suggestion', {
      op: 'concept_decide', input: { captureIds: [captureIds[4]] }, summary: 'Show the repair',
      actor: { type: 'outside', name: 'Researcher' }, status: 'done', targets: [{ id: forSuggestion, rev: 1 }],
    }, { workspaceId: ws });
    return { posted, upcoming: [forRecipe, forCampaign, forSuggestion] };
  });
  await call('slot_posted', { id: posted });
  try {
    await settle();
    assert.ok(stored(postedOnly!) && !here(postedOnly!), 'inspiration used only by posted work is backed up and removed');
    assert.ok(here(shared!), 'an unposted piece uses this format example');
    assert.ok(here(campaignUsed!), 'an unposted piece uses this campaign example');
    assert.ok(here(suggestionUsed!), 'an unposted piece uses this suggestion example');
    assert.ok(here(unused!), 'no piece has used this example');
    assert.deepEqual(Buffer.from(await (await get(postedOnly!)).arrayBuffer()), original);
    studio.store.write(SYS, 'Finished the rest', (w) => {
      for (const id of upcoming) {
        const final = w.create('version', { projectId: id, label: 'A1', caption: 'The fix' }, { workspaceId: ws });
        w.update('project', id, { stage: 'done', finalVersionId: final.id });
      }
    });
    for (const id of upcoming) await call('slot_posted', { id });
    await settle();
    assert.ok([shared!, campaignUsed!, suggestionUsed!].every((id) => stored(id) && !here(id)));
  } finally {
    for (const id of [posted, ...upcoming]) await call('slot_posted', { id, undo: true });
    await settle();
  }
});

test('changing the bucket in the middle of a copy never leaves a file somewhere forgotten', async () => {
  // Nothing may be only in the old bucket to begin with, so what went out earlier is taken back.
  for (const p of studio.store.list('project')) if (p.data.stage === 'done') await call('slot_posted', { id: p.id, undo: true }).catch(() => {});
  await settle();
  assert.equal((await call('backup_status', {})).away, 0);
  const id = (await studio.media.add(picture(), 'moving.png')).id;
  const piece = post('Moving', id);
  await settle();
  let finish = () => {};
  slow = new Promise((resolve) => (finish = resolve));
  await call('slot_posted', { id: piece });
  const first = settle();
  await new Promise((resolve) => setTimeout(resolve, 50));
  const changed = connect('loaf-two');
  await new Promise((resolve) => setTimeout(resolve, 50));
  finish();
  slow = null;
  await Promise.all([first, changed]);
  await settle();
  assert.equal((await call('backup_status', {})).bucket, 'loaf-two');
  assert.ok(here(id) || [...objects.keys()].some((k) => k.startsWith('/loaf-two/') && k.includes(id)), 'here, or in the bucket now in use');
  assert.equal((await get(id)).status, 200);
});

test('waits a little after posting, so taking the mark back costs nothing', async () => {
  const id = (await studio.media.add(picture(), 'settling.png')).id;
  const piece = post('Settling', id);
  await settle();
  studio.services.backup.settleMs = 60_000;
  await call('slot_posted', { id: piece });
  await settle();
  assert.ok(here(id), 'just posted, so still here');
  studio.services.backup.settleMs = 0;
  await settle();
  assert.equal(here(id), false);
});

test('a file the bucket lost can be given up, so backup can still be stopped', async () => {
  const id = (await studio.media.add(picture(), 'vanishing.png')).id;
  await call('slot_posted', { id: post('Vanishing', id) });
  await settle();
  assert.equal(here(id), false);
  for (const key of [...objects.keys()]) if (key.includes(id)) objects.delete(key);
  await assert.rejects(call('backup_off', {}), /no longer in the bucket/);
  const status = await call('backup_status', {});
  assert.equal(status.on, true);
  assert.deepEqual(status.lost, ['vanishing.png']);
  const off = await call('backup_off', { withoutLost: true });
  assert.equal(off.on, false);
  assert.deepEqual(off.lost, []);
});
