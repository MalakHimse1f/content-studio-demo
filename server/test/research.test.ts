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
import { canonical } from '../src/research/capture.ts';
import { browserPath } from '../src/research/tools.ts';
import { parseVtt } from '../src/research/transcribe.ts';
import { frameTimes, MAX_FRAMES } from '../src/research/video.ts';

test('one post has one address, whatever was pasted', () => {
  const watch = 'https://www.youtube.com/watch?v=abc123';
  for (const given of ['youtu.be/abc123?si=zz', 'https://youtube.com/shorts/abc123?feature=share', 'https://www.youtube.com/watch?v=abc123&utm_source=x#t=3']) {
    assert.equal(canonical(given).href, watch, given);
  }
  assert.equal(canonical('https://www.tiktok.com/@a/video/9/?is_from_webapp=1&_t=8').href, 'https://www.tiktok.com/@a/video/9');
  assert.equal(canonical('example.com/post?id=4').href, 'https://example.com/post?id=4');
});

test('scrolling captions are kept once each', () => {
  const vtt = 'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nfirst line\n\n00:00:02.000 --> 00:00:04.000\nfirst line\n<00:00:02.500><c>second</c> line\n\n00:00:04.000 --> 00:00:06.000\nsecond line\nthird &amp; last';
  assert.deepEqual(parseVtt(vtt), [{ t: 0, text: 'first line' }, { t: 2, text: 'second line' }, { t: 4, text: 'third & last' }]);
});

test('the opening is looked at closely and the rest is spread, within the limit', () => {
  const times = frameTimes(60, [4, 9, 15, 22, 27, 33, 39, 44, 48, 52, 55, 57, 58]);
  assert.ok(times.length <= MAX_FRAMES);
  assert.deepEqual(times.slice(0, 3), [0, 1, 2.5]);
  assert.ok(times.at(-1)! > 55 && times.at(-1)! < 60);
  assert.deepEqual([...times].sort((a, b) => a - b), times);
  assert.ok(frameTimes(2, []).every((t) => t >= 0 && t < 2));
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
  const browsing = new Browsing(loadConfig({ home }), async () => {});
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
