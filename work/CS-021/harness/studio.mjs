// A fresh Content Studio on a read-only copy of the sample data, driven the way the app drives it.
// Asks are allowed and suggestions are OK'd as a person would tap them, and every one is logged.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const SAMPLE = '/Users/lane/.content-studio-demo-handoff';
export const HARNESS = path.dirname(new URL(import.meta.url).pathname);
export const REPO = path.resolve(HARNESS, '../../..');
export const BRANDS = { fernway: 'ws_2a14c856356d', harbor: 'ws_f92771281bcb', loaf: 'ws_fbb9aa0fcdce', empty: 'ws_fa0b6b0a32d2' };
export const PORTS = [4404, 4405, 4406, 4407, 4408, 4409];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startStudio({ out, port, repo = REPO, providers = ['claude', 'codex'], reuse = false }) {
  if (!PORTS.includes(port)) throw new Error(`port ${port} is not one of ${PORTS.join(', ')}`);
  const home = path.join(out, 'home');
  if (!reuse) fs.rmSync(home, { recursive: true, force: true });
  fs.mkdirSync(home, { recursive: true });
  const logFile = path.join(out, 'log.txt');
  const log = (...a) => { const line = `[${new Date().toISOString().slice(11, 19)}] ${a.join(' ')}`; console.log(line); fs.appendFileSync(logFile, line + '\n'); };

  if (!reuse) for (const db of ['studio.db', 'studio-launch.db']) execFileSync('sqlite3', [`file:${SAMPLE}/${db}?mode=ro`, `.backup '${path.join(home, db)}'`]);
  if (!reuse) for (const dir of ['media', 'work']) execFileSync('cp', ['-c', '-R', path.join(SAMPLE, dir), path.join(home, dir)]);
  if (!reuse) for (const f of ['agent-token', 'web-token']) fs.copyFileSync(path.join(SAMPLE, f), path.join(home, f));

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
    await sleep(1000);
    try { snap = await snapshot(); if (providers.every((id) => snap.providers.find((p) => p.id === id)?.state === 'ready')) break; } catch {}
  }
  const states = snap?.providers.map((p) => `${p.id}:${p.state}`).join(' ');
  if (!providers.every((id) => snap?.providers.find((p) => p.id === id)?.state === 'ready')) { stop(); throw new Error(`providers not ready: ${states}`); }
  log('studio up on', port, 'from', repo, states);

  const allowed = new Set();
  /** Sends one task, as a button would, and waits for the agent to finish. Returns what it did and said. */
  async function runTask({ workspaceId, place, text, label, provider, model, effort, minutes = 20 }) {
    const started = Date.now();
    const sent = await op('agent_ask', { workspaceId, place, text, label, provider, model, effort }, workspaceId);
    const tid = sent.threadId;
    log('sent', place, provider, tid);
    const deadline = started + minutes * 60_000;
    let s;
    for (;;) {
      await sleep(4000);
      s = await snapshot().catch(() => s);
      if (!s) continue;
      const msgs = s.docs.filter((d) => d.kind === 'message' && d.data.threadId === tid);
      for (const m of msgs) for (const p of m.data.parts) {
        if (p.type === 'ask' && p.state === 'waiting' && !allowed.has(p.askId)) {
          allowed.add(p.askId);
          log('ALLOW', place, p.title, '|', (p.detail || '').slice(0, 200).replace(/\n/g, ' '));
          await op('agent_answer', { askId: p.askId, allow: true }).catch((e) => log('answer failed', e.message));
        }
      }
      for (const sug of s.docs.filter((d) => d.kind === 'suggestion' && d.data.status === 'open' && d.data.threadId === tid)) {
        if (allowed.has(sug.id)) continue;
        allowed.add(sug.id);
        log('OK', place, sug.data.op, sug.data.summary);
        await op('suggestion_decide', { id: sug.id, allow: true }).catch((e) => log('ok failed', e.message));
      }
      const thread = s.docs.find((d) => d.id === tid);
      const busy = s.activity.some((a) => a.threadId === tid);
      const replied = msgs.some((m) => m.data.role === 'agent');
      const open = s.docs.some((d) => d.kind === 'suggestion' && d.data.status === 'open' && d.data.threadId === tid);
      if (thread && !busy && replied && !open && thread.data.status !== 'working' && thread.data.status !== 'waiting') break;
      if (Date.now() > deadline) { log('TIMEOUT', place); await op('agent_stop', { threadId: tid }).catch(() => {}); break; }
    }
    s = await snapshot();
    const msgs = s.docs.filter((d) => d.kind === 'message' && d.data.threadId === tid).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const tools = msgs.flatMap((m) => m.data.parts.filter((p) => p.type === 'tool').map((p) => `${p.name.replace(/^mcp__studio__/, '')}${p.state === 'error' ? '!' : ''}`));
    const reply = msgs.filter((m) => m.data.role === 'agent').flatMap((m) => m.data.parts.filter((p) => p.type === 'text').map((p) => p.text)).join('\n');
    const thread = s.docs.find((d) => d.id === tid);
    return { threadId: tid, provider, model: thread?.data.model, effort: thread?.data.effort, status: thread?.data.status, error: thread?.data.error, minutes: Math.round((Date.now() - started) / 6000) / 10, tools, reply, snap: s };
  }

  return { op, snapshot, runTask, stop, log, home, port };
}
