// Runs Find competitors in the real app, the way the Brand page button does, on a fresh copy of the sample data.
// node bench.mjs <label> <provider> <port> [brandIds,comma] [--repo <path>] [--model m] [--effort e]
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SAMPLE = '/Users/lane/.content-studio-demo-handoff';
const SCRATCH = path.dirname(new URL(import.meta.url).pathname);
const argv = process.argv.slice(2);
const flag = (name, d) => { const i = argv.indexOf(name); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const repo = flag('--repo', '/Users/lane/.t3/worktrees/content-studio-demo/t3-6649b378-592e4eb7ad57ec93');
const model = flag('--model', undefined);
const effort = flag('--effort', undefined);
const limitMin = Number(flag('--minutes', '20'));
const tasksFile = flag('--tasks', null);
const [label, provider, portArg, brandArg] = argv;
const port = Number(portArg);
if (!label || !provider || !(port >= 4394 && port <= 4399)) throw new Error('usage: bench.mjs <label> <provider> <port 4394-4399> [brands]');
const BRANDS = { ws_2a14c856356d: 'Fernway Coffee', ws_f92771281bcb: 'Harbor Rope Co', ws_fbb9aa0fcdce: 'Sample: Corner Loaf', ws_fa0b6b0a32d2: 'Sample: Empty studio' };
const brands = brandArg ? brandArg.split(',') : Object.keys(BRANDS);

const out = path.join(SCRATCH, 'runs', label);
const home = path.join(out, 'home');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });
const log = (...a) => { const line = `[${new Date().toISOString().slice(11, 19)}] ${a.join(' ')}`; console.log(line); fs.appendFileSync(path.join(out, 'log.txt'), line + '\n'); };

// Fresh, read-only copy of the sample data, with no competitors and no Brand thread.
for (const db of ['studio.db', 'studio-launch.db']) execFileSync('sqlite3', [`file:${SAMPLE}/${db}?mode=ro`, `.backup '${path.join(home, db)}'`]);
for (const dir of ['media', 'work']) execFileSync('cp', ['-c', '-R', path.join(SAMPLE, dir), path.join(home, dir)]);
for (const f of ['agent-token', 'web-token']) fs.copyFileSync(path.join(SAMPLE, f), path.join(home, f));
execFileSync('sqlite3', [path.join(home, 'studio.db'), `
  update docs set deleted = 1 where kind = 'peer';
  update docs set deleted = 1 where kind = 'message' and json_extract(data, '$.threadId') in (select id from docs where kind = 'thread' and json_extract(data, '$.place') = 'brand');
  update docs set deleted = 1 where kind = 'thread' and json_extract(data, '$.place') = 'brand';`]);

const { findCompetitors } = await import(tasksFile ? path.resolve(SCRATCH, tasksFile) : path.join(repo, 'web/src/lib/tasks.ts'));
log('task from', tasksFile ?? 'repo');
const token = fs.readFileSync(path.join(home, 'web-token'), 'utf8').trim();
const base = `http://127.0.0.1:${port}`;
const headers = { 'x-studio': '1', 'content-type': 'application/json', cookie: `studio_${port}=${token}` };
const op = async (name, input, workspaceId = null) => {
  const r = await fetch(`${base}/api/op/${name}`, { method: 'POST', headers, body: JSON.stringify({ input, workspaceId }) });
  const j = await r.json();
  if (!j.ok) throw new Error(`${name}: ${j.error}`);
  return j.result;
};
const snapshot = async () => (await fetch(`${base}/api/snapshot`, { headers })).json();

const server = spawn(process.execPath, ['server/src/main.ts'], { cwd: repo, env: { ...process.env, STUDIO_HOME: home, STUDIO_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
const serverLog = fs.createWriteStream(path.join(out, 'server.log'));
server.stdout.pipe(serverLog); server.stderr.pipe(serverLog);
const stop = () => { try { server.kill('SIGTERM'); } catch {} };
process.on('exit', stop);
process.on('SIGINT', () => process.exit(1));
process.on('SIGTERM', () => process.exit(1));

let snap;
for (let i = 0; i < 120; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  try { snap = await snapshot(); if (snap.providers.find((p) => p.id === provider)?.state === 'ready') break; } catch {}
}
const info = snap?.providers.find((p) => p.id === provider);
if (info?.state !== 'ready') { log('provider not ready', JSON.stringify(snap?.providers.map((p) => [p.id, p.state]))); process.exit(2); }

const started = {};
const threads = {};
for (const ws of brands) {
  const workspace = snap.docs.find((d) => d.id === ws);
  const task = findCompetitors(workspace);
  started[ws] = Date.now();
  const sent = await op('agent_ask', { workspaceId: ws, place: 'brand', text: task.text, label: task.label, provider, model, effort, seeing: { page: 'brand' } }, ws);
  threads[ws] = sent.threadId;
  log('sent', BRANDS[ws], sent.threadId);
}

const done = {};
const allowed = new Set();
const deadline = Date.now() + limitMin * 60_000;
while (Object.keys(done).length < brands.length) {
  await new Promise((r) => setTimeout(r, 5000));
  snap = await snapshot().catch(() => snap);
  for (const ws of brands) {
    if (done[ws]) continue;
    const tid = threads[ws];
    const msgs = snap.docs.filter((d) => d.kind === 'message' && d.data.threadId === tid);
    for (const m of msgs) for (const p of m.data.parts) {
      if (p.type === 'ask' && p.state === 'waiting' && !allowed.has(p.askId)) {
        allowed.add(p.askId);
        log('ALLOW', BRANDS[ws], p.title, '|', (p.detail || '').slice(0, 300).replace(/\n/g, ' '));
        await op('agent_answer', { askId: p.askId, allow: true }).catch((e) => log('answer failed', e.message));
      }
    }
    const thread = snap.docs.find((d) => d.id === tid);
    const busy = snap.activity.some((a) => a.threadId === tid);
    const replied = msgs.some((m) => m.data.role === 'agent');
    if (thread && !busy && replied && thread.data.status !== 'working' && thread.data.status !== 'waiting') done[ws] = Date.now();
    else if (Date.now() > deadline) { log('TIMEOUT', BRANDS[ws]); await op('agent_stop', { threadId: tid }).catch(() => {}); done[ws] = Date.now(); }
  }
}

const result = { label, provider, model: null, effort: null, brands: {} };
for (const ws of brands) {
  const tid = threads[ws];
  const thread = snap.docs.find((d) => d.id === tid);
  result.model = thread?.data.model; result.effort = thread?.data.effort;
  const msgs = snap.docs.filter((d) => d.kind === 'message' && d.data.threadId === tid).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const tools = msgs.flatMap((m) => m.data.parts.filter((p) => p.type === 'tool').map((p) => `${p.name.replace(/^mcp__studio__/, '')}${p.state === 'error' ? '!' : ''}`));
  const reply = msgs.filter((m) => m.data.role === 'agent').flatMap((m) => m.data.parts.filter((p) => p.type === 'text').map((p) => p.text)).join('\n');
  const peers = snap.docs.filter((d) => d.kind === 'peer' && d.workspaceId === ws).map((d) => d.data);
  const caps = Object.fromEntries(snap.docs.filter((d) => d.kind === 'capture' && peers.some((p) => p.captureIds.includes(d.id))).map((d) => [d.id, { url: d.data.url, title: d.data.title, account: d.data.account, postedAt: d.data.postedAt, stats: d.data.stats, audience: d.data.audience, status: d.data.status, missing: d.data.missing }]));
  result.brands[ws] = { brand: BRANDS[ws], minutes: Math.round((done[ws] - started[ws]) / 6000) / 10, status: thread?.data.status, error: thread?.data.error, asks: [...allowed].length, tools, reply, peers: peers.map(({ kind, name, platform, handle, url, audience, audienceFrom, perWeek, basis, summary, fit, captureIds }) => ({ kind, name, platform, handle, url, audience, audienceFrom, perWeek, basis, summary, fit, captureIds })), captures: caps };
  log('done', BRANDS[ws], `${result.brands[ws].minutes}m`, thread?.data.status, `${peers.length} peers:`, peers.map((p) => `${p.name} (${p.platform} ${p.handle || p.url} ${p.audience ?? '-'})`).join('; '));
}
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 2));
fs.rmSync(path.join(home, 'media'), { recursive: true, force: true });
log('finished');
stop();
process.exit(0);
