// Reading sources: what counts as the same address, what is kept from captions and walls, and one real page read.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { createStudio } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { Browsing, wallProblem } from '../src/research/browser.ts';
import { canonical, samePost } from '../src/research/capture.ts';
import { browserPath } from '../src/research/tools.ts';
import { parseVtt } from '../src/research/transcribe.ts';
import { frameTimes, MAX_FRAMES } from '../src/research/video.ts';
import { looksLikeVideo } from '../src/research/ytdlp.ts';
import { authority, Egress, resolvePublic } from '../src/util/egress.ts';
import { fetchRemote, isPrivateAddress } from '../src/util/fetch.ts';

test('one post has one address, whatever was pasted', () => {
  const watch = 'https://www.youtube.com/watch?v=abc123';
  for (const given of ['youtu.be/abc123?si=zz', 'https://youtube.com/shorts/abc123?feature=share', 'https://www.youtube.com/watch?v=abc123&utm_source=x#t=3']) {
    assert.equal(canonical(given).href, watch, given);
  }
  assert.equal(canonical('https://www.tiktok.com/@a/video/9/?is_from_webapp=1&_t=8').href, 'https://www.tiktok.com/@a/video/9');
  assert.equal(canonical('example.com/post?id=4').href, 'https://example.com/post?id=4');
  assert.ok(samePost('https://www.youtube.com/shorts/abc123', new URL(watch)));
});

test('scrolling captions are kept once each', () => {
  const vtt = 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nfirst line\n\n00:00:02.000 --> 00:00:04.000\nfirst line\n<00:00:02.500><c>second</c> line\n\n00:00:04.000 --> 00:00:06.000\nsecond line\nthird &amp; last';
  assert.deepEqual(parseVtt(vtt), [{ t: 0, text: 'first line' }, { t: 2, text: 'second line' }, { t: 4, text: 'third & last' }]);
});

const widestGap = (times: number[]) => Math.max(...times.slice(1).map((t, i) => t - times[i]!));

test('the opening is looked at closely, every shot is seen, and no long stretch is skipped', () => {
  const cuts = [4, 9, 15, 22, 27, 33, 39, 44, 48, 52, 55, 57, 58];
  const times = frameTimes(60, cuts);
  assert.ok(times.length <= MAX_FRAMES);
  assert.deepEqual(times.slice(0, 5), [0, 0.5, 1, 2, 3]);
  assert.ok(times.at(-1)! > 55 && times.at(-1)! < 60);
  assert.deepEqual([...times].sort((a, b) => a - b), times);
  for (const cut of cuts) assert.ok(times.some((t) => t > cut && t < cut + 0.6), `shot at ${cut}`);
  const oneTake = frameTimes(60, []);
  assert.ok(widestGap(oneTake) <= 7, `one take leaves a gap of ${widestGap(oneTake)}s`);
  const long = frameTimes(600, Array.from({ length: 200 }, (_, i) => 3 * i + 4));
  assert.equal(long.length, MAX_FRAMES);
  assert.ok(widestGap(long) <= 60);
  assert.ok(frameTimes(2, []).every((t) => t >= 0 && t < 2));
});

test('only real video hosts count as video sites', () => {
  assert.ok(looksLikeVideo(new URL('https://vimeo.com/123')));
  assert.ok(looksLikeVideo(new URL('https://player.vimeo.com/123')));
  assert.ok(!looksLikeVideo(new URL('https://notvimeo.com/123')));
});

test('the filter refuses this computer, however it is asked, and passes on what it is allowed to', async () => {
  const site = http.createServer((_request, response) => response.end('inside'));
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  const port = (site.address() as { port: number }).port;
  const through = async (egress: Egress, host: string) => {
    const proxy = new URL(await egress.url());
    return new Promise<number>((done) => http.get({ host: proxy.hostname, port: proxy.port, path: `http://${host}:${port}/`, headers: { host: `${host}:${port}` } }, (r) => (r.resume(), done(r.statusCode!))));
  };
  const tunnel = async (egress: Egress, host: string) => {
    const proxy = new URL(await egress.url());
    return new Promise<number>((done) => http.request({ host: proxy.hostname, port: proxy.port, method: 'CONNECT', path: `${host}:${port}` })
      .on('connect', (r, socket) => (socket.destroy(), done(r.statusCode!))).end());
  };
  const strict = new Egress();
  // A name that is checked and connected to in one step: whatever it answers later no longer matters.
  const allowed = new Egress(async (host) => (host === 'site.test' ? '127.0.0.1' : resolvePublic(host)));
  try {
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '[::ffff:127.0.0.1]', '[::ffff:7f00:1]']) {
      assert.equal(await through(strict, host), 403, host);
      assert.equal(await tunnel(strict, host), 403, host);
    }
    assert.equal(await through(allowed, 'site.test'), 200);
    assert.equal(await tunnel(allowed, 'site.test'), 200);
    assert.equal(await through(allowed, 'localhost'), 403);
    await assert.rejects(fetchRemote(`http://localhost:${port}/`), /your local network/);
  } finally {
    await strict.close();
    await allowed.close();
    site.close();
  }
});

test('a private address is private however it is written', () => {
  for (const inside of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.0.9', '169.254.169.254', '100.64.0.1', '0.0.0.0', '255.255.255.255', '::', '::1', '::ffff:7f00:1', '::ffff:c0a8:9', '::ffff:a9fe:a9fe', '::7f00:1', '::ffff:0:7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', 'fd00::1', 'fe80::1', 'fe90::1', 'febf::1', 'fe80::1%12', 'ff02::1', 'not an address']) {
    assert.ok(isPrivateAddress(inside), inside);
  }
  for (const out of ['8.8.8.8', '172.32.0.1', '::ffff:808:808', '2606:4700:4700::1111']) assert.ok(!isPrivateAddress(out), out);
  assert.deepEqual(authority('example.com:80'), { host: 'example.com', port: 80 });
  assert.deepEqual(authority('[2606:4700::1111]:443'), { host: '2606:4700::1111', port: 443 });
  assert.equal(authority('2130706433:80').host, '127.0.0.1');
  for (const odd of ['example.com', 'a@b:80', 'example.com:80/x', '']) assert.throws(() => authority(odd), Error, odd);
});

test('a wall is called a wall, and a real page is not', () => {
  const page = { status: 200, path: '/p/1', asked: '/p/1', title: 'A post', text: 'words '.repeat(400), length: 2400, passwordField: false };
  assert.equal(wallProblem(page).problem, '');
  assert.equal(wallProblem({ ...page, path: '/accounts/login' }).needsSignIn, true);
  assert.equal(wallProblem({ ...page, status: 404 }).needsSignIn, false);
  assert.ok(wallProblem({ ...page, status: 404 }).problem);
  assert.equal(wallProblem({ ...page, title: 'Just a moment...', length: 100, text: 'checking' }).needsSignIn, true);
});

test('an address on this computer or the home network is refused', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  const studio = await createStudio({ home, port: 0, drivers: [] });
  const base = `http://127.0.0.1:${await studio.listen()}`;
  try {
    for (const url of ['http://127.0.0.1/', 'http://192.168.1.1/', 'http://localhost:4399/api/snapshot', 'file:///etc/hosts']) {
      const response = await fetch(`${base}/api/op/capture_url`, { method: 'POST', headers: { cookie: `studio_${studio.port()}=${studio.config.webToken}`, 'x-studio': '1', 'content-type': 'application/json' }, body: JSON.stringify({ input: { url }, workspaceId: null }) });
      assert.equal(((await response.json()) as { ok: boolean }).ok, false, url);
    }
    assert.equal(studio.store.list('capture').length, 0);
  } finally {
    await studio.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a page is read for real, and a missing one is reported as missing', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 90_000 }, async () => {
  const site = http.createServer((request, response) => {
    if (request.url !== '/story') return void response.writeHead(404, { 'content-type': 'text/html' }).end('<title>Not found</title><p>Nothing here.</p>');
    response.writeHead(200, { 'content-type': 'text/html' }).end(`<html><head><title>How we dry cedar</title><meta name="author" content="Fernway"></head><body><article>${'<p>We stack the boards in the loft and wait a full summer before we touch them again.</p>'.repeat(14)}</article></body></html>`);
  });
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve));
  const address = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  // The real studio refuses this computer's own addresses; only this test lets its browser through.
  const browsing = new Browsing(loadConfig({ home }), async () => {}, new Egress(async (host) => (host === '127.0.0.1' ? host : resolvePublic(host))));
  const studio = await createStudio({ home, port: 0, drivers: [], browsing });
  try {
    const space = studio.store.write({ type: 'user' }, 'Made a workspace', (w) => w.create('workspace', { name: 'Fernway' } as never, { workspaceId: null }));
    const read = async (path: string) => {
      const doc = studio.research.start({ type: 'user' }, space.id, new URL(address + path));
      await studio.research.wait(doc.id, 60_000);
      return studio.store.get('capture', doc.id).data;
    };
    const story = await read('/story');
    assert.equal(story.status, 'read', story.problem);
    assert.equal(story.title, 'How we dry cedar');
    assert.match(story.text, /stack the boards/);
    assert.ok(story.thumb);
    const gone = await read('/gone');
    assert.notEqual(gone.status, 'read');
    assert.match(gone.problem, /404/);
    assert.equal(gone.text, '');
  } finally {
    await studio.close();
    site.close();
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
