// Blind judges, one per provider: the original plus two new pieces on the same new topic, in random order.
// Each picks the one in the original's format and scores both, 0 to 10 per format point.
// node judge.mjs <label>...   (writes runs/<label>/judged.json; skips examples already judged)
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HARNESS } from './studio.mjs';

export const POINTS = ['opening', 'length', 'layout', 'structure', 'close', 'devices'];
const originals = JSON.parse(fs.readFileSync(path.join(HARNESS, 'originals.json'), 'utf8'));
const KIND = { linkedin: 'a LinkedIn post', x: 'the opening post of an X thread', instagram: 'an Instagram caption' };
const { examples } = JSON.parse(fs.readFileSync(path.join(HARNESS, 'examples.json'), 'utf8'));
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cs021-judge-'));

const prompt = (e, a, b) => `You judge the FORMAT of short social posts, never their topic or quality.

ORIGINAL is a real post (${KIND[e.platform]}). A and B are two new posts on another subject, written for another business. One of them was written to follow the original's format; the other follows a different format.

Format means: how it opens (length and what the opening does), overall length, layout (line breaks, blank lines, line length, rhythm), structure (the parts in order and what each part does), how it ends, and devices (lists and their markers, emoji, capitals, punctuation habits, hashtags, links, I/we/you).

1. Say which of A or B a reader would call the same format as ORIGINAL.
2. Score each of A and B against ORIGINAL, 0 to 10 per point: ${POINTS.join(', ')}. 10 is the same format; 5 is a recognisable relative; 0 is unrelated.
3. Say for each whether it borrows the original's subject matter, names or phrases (topicLeak).

Reply with JSON only, no other text:
{"match":"A or B","why":"one sentence","scores":{"A":{${POINTS.map((p) => `"${p}":0`).join(',')}},"B":{${POINTS.map((p) => `"${p}":0`).join(',')}}},"topicLeak":{"A":false,"B":false}}

<ORIGINAL>
${originals[e.id].text}
</ORIGINAL>

<A>
${a}
</A>

<B>
${b}
</B>`;

const run = (cmd, args, input) => new Promise((resolve) => {
  const child = execFile(cmd, args, { cwd, timeout: 600_000, maxBuffer: 20 << 20 }, (error, stdout, stderr) => resolve({ error, stdout: String(stdout), stderr: String(stderr) }));
  child.stdin.end(input);
});
const JUDGES = {
  claude: (p) => run('claude', ['-p', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence', '--model', 'claude-sonnet-5-5'], p),
  codex: (p) => run('codex', ['exec', '--skip-git-repo-check', '--ephemeral', '-s', 'read-only', '-'], p),
};
const parse = (text) => {
  const m = text.match(/\{[\s\S]*"match"[\s\S]*\}/g);
  for (const s of (m ?? []).reverse()) { try { return JSON.parse(s.slice(0, s.lastIndexOf('}') + 1)); } catch {} }
  return null;
};

async function judgeOne(e, x) {
  const swap = Math.random() < 0.5;
  const [a, b] = swap ? [x.decoy.text, x.piece.text] : [x.piece.text, x.decoy.text];
  const styleIs = swap ? 'B' : 'A';
  const p = prompt(e, a, b);
  const out = {};
  await Promise.all(Object.entries(JUDGES).map(async ([who, call]) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await call(p);
      const j = parse(r.stdout);
      if (j && (j.match === 'A' || j.match === 'B') && j.scores?.A && j.scores?.B) {
        const mine = j.scores[styleIs];
        const theirs = j.scores[styleIs === 'A' ? 'B' : 'A'];
        out[who] = { picked: j.match === styleIs, why: j.why, piece: mine, decoy: theirs, pieceMean: mean(POINTS.map((k) => mine[k])), decoyMean: mean(POINTS.map((k) => theirs[k])), leak: Boolean(j.topicLeak?.[styleIs]) };
        return;
      }
      out[who] = { error: (r.error?.message ?? '').slice(0, 200) || r.stdout.slice(-300) };
    }
  }));
  return { styleWas: styleIs, judges: out };
}
const mean = (xs) => Math.round((xs.reduce((s, v) => s + Number(v), 0) / xs.length) * 10) / 10;

if (import.meta.url === `file://${process.argv[1]}`) for (const label of process.argv.slice(2)) {
  const dir = path.join(HARNESS, 'runs', label);
  const result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'));
  const file = path.join(dir, 'judged.json');
  const judged = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  await Promise.all(examples.filter((e) => result.examples[e.id]?.piece?.text && result.examples[e.id]?.decoy?.text && !(judged[e.id]?.judges?.claude?.piece && judged[e.id]?.judges?.codex?.piece)).map(async (e) => {
    judged[e.id] = await judgeOne(e, result.examples[e.id]);
    console.log(label, e.id, JSON.stringify(Object.fromEntries(Object.entries(judged[e.id].judges).map(([k, v]) => [k, v.error ? 'ERROR' : `${v.picked ? 'picked' : 'MISSED'} ${v.pieceMean} vs ${v.decoyMean}`]))));
    fs.writeFileSync(file, JSON.stringify(judged, null, 2));
  }));
}
if (import.meta.url === `file://${process.argv[1]}`) process.exit(0);
