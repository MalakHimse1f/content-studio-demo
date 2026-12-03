// The real drawing browser, when this computer has one: it draws exactly, steps animation, and reaches nothing.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { sniff } from '../src/media/media.ts';
import { ChromeRenderer } from '../src/media/render.ts';
import { browserPath, ffmpeg } from '../src/research/tools.ts';

const able = Boolean(browserPath() && ffmpeg());
const renderer = new ChromeRenderer();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-render-'));
after(async () => {
  await renderer.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a drawn page cannot reach this computer or the web', { skip: !able }, async () => {
  let reached = 0;
  const server = http.createServer((_, response) => (reached++, response.end('x')));
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  const address = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const picture = await renderer.still(`<!doctype html><body style="margin:0;background:#c00"><img src="${address}/a"><iframe src="${address}/b"></iframe>
<script>fetch('${address}/c').catch(()=>{});try{new WebSocket('${address.replace('http', 'ws')}/d')}catch(e){}window.open('${address}/e');navigator.sendBeacon('${address}/f')</script>`, { width: 300, height: 200 });
  await new Promise((resolve) => setTimeout(resolve, 600));
  server.close();
  assert.equal(picture.subarray(1, 4).toString(), 'PNG');
  assert.equal(picture.readUInt32BE(16), 300);
  assert.equal(reached, 0);
});

test('CSS animation and window.seek are stepped to the exact moment', { skip: !able, timeout: 60_000 }, async () => {
  const out = path.join(dir, 'move.mp4');
  const looked = await renderer.motion(`<!doctype html><style>body{margin:0;background:#000}
#a{position:absolute;left:0;top:0;width:100px;height:100px;background:#fff;animation:go 2s linear both}@keyframes go{to{transform:translateX(300px)}}
#b{position:absolute;left:0;top:150px;width:0;height:50px;background:#fff}</style><div id="a"></div><div id="b"></div>
<script>window.seek=(s)=>{document.getElementById('b').style.width=(s*200)+'px'}</script>`, { width: 400, height: 200, seconds: 2, fps: 12, out, signal: new AbortController().signal, onProgress: () => {}, look: [0, 1.9] });
  assert.equal(looked.length, 2);
  assert.notDeepEqual(looked[0], looked[1]);
  assert.ok(fs.statSync(out).size > 1000);
  // The last frame, decoded: the square has travelled and the bar has grown.
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-sseof', '-0.09', '-i', out, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true });
  const at = (x: number, y: number) => raw[y * 400 + x]!;
  assert.ok(at(350, 50) > 200, 'square reached the right');
  assert.ok(at(20, 50) < 50, 'square left the start');
  assert.ok(at(330, 175) > 200, 'bar grew by script');
});

test('fonts that are here are told apart from ones that are not', { skip: !able }, async () => {
  const found = await renderer.fonts(['Arial', 'Georgia', 'Courier New', 'No Such Face 91x']);
  assert.ok(!found.includes('No Such Face 91x'));
  if (process.platform === 'win32') assert.deepEqual(found, ['Arial', 'Georgia', 'Courier New']);
});

test('font files are known by their bytes', () => {
  const head = (start: string) => Buffer.concat([Buffer.from(start, 'latin1'), Buffer.alloc(28)]);
  assert.equal(sniff(head('wOF2')), 'font/woff2');
  assert.equal(sniff(head('wOFF')), 'font/woff');
  assert.equal(sniff(head('OTTO')), 'font/otf');
  assert.equal(sniff(Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(28)])), 'font/ttf');
});

test('small type, side stripes and covered words are pointed out, and a good page is left alone', { skip: !able, timeout: 60_000 }, async () => {
  const found: string[][] = [];
  const page = (body: string) => `<!doctype html><body style="margin:0;width:1080px;height:1920px;font:48px Arial;position:relative">${body}`;
  await renderer.still(page(`<p style="position:absolute;top:20px;left:80px;margin:0;font-size:16px">Tiny header</p>
<div style="position:absolute;top:600px;left:80px;width:800px;height:160px;border-left:12px solid #c60">Monday</div>
<style>.b{position:absolute;top:900px;left:80px;width:800px;height:160px}.b::before{content:"";position:absolute;left:0;top:0;width:10px;height:100%;background:#c60}</style><div class="b">Tuesday</div>`), { width: 1080, height: 1920 }, (issues) => found.push(issues));
  await renderer.still(page(`<div style="position:absolute;top:600px;left:80px;width:800px;height:160px;border:4px solid #000">Big and clear</div>`), { width: 1080, height: 1920 }, (issues) => found.push(issues));
  assert.match(found[0]!.join(' '), /Type too small.*Tiny header/);
  assert.match(found[0]!.join(' '), /stripe runs down one side of 2 boxes/);
  assert.match(found[0]!.join(' '), /app puts its own.*Tiny header/);
  assert.deepEqual(found[1], []);
});
