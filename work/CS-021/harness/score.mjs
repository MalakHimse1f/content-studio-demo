// Scores judged rounds and prints Markdown. A run passes when every judge picks the piece made with the style,
// the judges' mean score for it is 7 or more of 10, and the style holds none of the example's topic words or phrases.
// node score.mjs <label>...
import fs from 'node:fs';
import path from 'node:path';
import { HARNESS } from './studio.mjs';
import { POINTS } from './judge.mjs';
import { textMeasures } from '../../../shared/src/posts.ts';

const originals = JSON.parse(fs.readFileSync(path.join(HARNESS, 'originals.json'), 'utf8'));
const { examples } = JSON.parse(fs.readFileSync(path.join(HARNESS, 'examples.json'), 'utf8'));
const words = (s) => s.toLowerCase().match(/[\p{L}\d']+/gu) ?? [];

/** The example's topic words found in the style, and any run of six words copied from the example. */
export function leaks(e, body) {
  const said = new Set(words(body));
  const found = e.topicWords.filter((w) => said.has(w.toLowerCase()));
  const src = words(originals[e.id].text);
  const text = ` ${words(body).join(' ')} `;
  const copied = new Set();
  for (let i = 0; i + 6 <= src.length; i++) { const run = src.slice(i, i + 6).join(' '); if (text.includes(` ${run} `)) copied.add(run); }
  // A link or source id is not topic, but it lets the next agent open the example: reported, not failed.
  const ref = /\bcap_[a-z0-9]{6,}|linkedin\.com\/posts|twitter\.com\/|x\.com\/|instagram\.com\/(p|reel)/i.test(body);
  return { words: found, copied: [...copied], ref };
}

/** How close the piece's measured shape is to the original's: share of checks inside tolerance. */
export function measuredMatch(e, piece) {
  const a = textMeasures(originals[e.id].text, e.platform);
  const b = textMeasures(piece, e.platform);
  const near = (x, y, rel, abs) => Math.abs(x - y) <= Math.max(abs, rel * Math.max(x, y));
  const checks = {
    chars: near(a.chars, b.chars, 0.35, 40),
    lines: near(a.lines, b.lines, 0.3, 2),
    blocks: near(a.paragraphs, b.paragraphs, 0.3, 1),
    wordsPerLine: near(a.wordsPerLine.median, b.wordsPerLine.median, 0.35, 2),
    firstLine: near(a.firstLine.words, b.firstLine.words, 0.4, 3),
    list: (a.listLines > 1) === (b.listLines > 1),
    emoji: (a.emoji > 0) === (b.emoji > 0),
    hashtags: (a.hashtags > 0) === (b.hashtags > 0),
  };
  const ok = Object.values(checks).filter(Boolean).length;
  return { share: Math.round((ok / Object.keys(checks).length) * 100), off: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k) };
}

export function scoreRound(label) {
  const dir = path.join(HARNESS, 'runs', label);
  const result = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8'));
  const judged = fs.existsSync(path.join(dir, 'judged.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'judged.json'), 'utf8')) : {};
  return examples.filter((e) => result.examples[e.id]).map((e) => {
    const x = result.examples[e.id];
    const j = judged[e.id]?.judges ?? {};
    const js = Object.values(j).filter((v) => v.piece);
    const why = [];
    if (!x.style) why.push('no style saved');
    if (!x.piece?.text) why.push('no piece');
    const leak = x.style ? leaks(e, `${x.style.title}\n${x.style.purpose}\n${x.style.body}`) : { words: [], copied: [] };
    if (leak.words.length) why.push(`topic words in style: ${leak.words.join(', ')}`);
    if (leak.copied.length) why.push(`${leak.copied.length} phrase(s) copied into style`);
    if (js.length < 2) why.push(`${js.length} judge(s) answered`);
    const missed = Object.entries(j).filter(([, v]) => v.piece && !v.picked).map(([k]) => k);
    if (missed.length) why.push(`picked the decoy: ${missed.join(', ')}`);
    const points = Object.fromEntries(POINTS.map((p) => [p, js.length ? Math.round((js.reduce((s, v) => s + Number(v.piece[p]), 0) / js.length) * 10) / 10 : null]));
    const score = js.length ? Math.round((js.reduce((s, v) => s + v.pieceMean, 0) / js.length) * 10) / 10 : null;
    const decoy = js.length ? Math.round((js.reduce((s, v) => s + v.decoyMean, 0) / js.length) * 10) / 10 : null;
    if (score !== null && score < 7) why.push(`score ${score} under 7`);
    const notes = [];
    if (leak.ref) notes.push('style links the example');
    const pieceLeak = Object.entries(j).filter(([, v]) => v.leak).map(([k]) => k);
    if (pieceLeak.length) notes.push(`judge saw borrowing in the piece (${pieceLeak.join(', ')})`);
    const measured = x.piece?.text ? measuredMatch(e, x.piece.text) : null;
    return { label, variant: result.variant, example: e.id, maker: x.study.provider, follower: x.piece?.provider, studyMin: x.study.minutes, styleChars: x.style?.body.length ?? 0, usedShape: x.study.tools.some((t) => /text_shape/.test(t)), score, decoy, points, measured, pass: !why.length, why, notes };
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = process.argv.slice(2).flatMap(scoreRound);
  console.log(`| Round | Variant | Example | Maker | Follower | Result | Score /10 | Decoy /10 | ${POINTS.join(' | ')} | Measured | Why |`);
  console.log(`|${'---|'.repeat(11 + POINTS.length)}`);
  for (const r of rows) console.log(`| ${r.label} | ${r.variant} | ${r.example} | ${r.maker} | ${r.follower ?? '-'} | ${r.pass ? 'P' : 'F'} | ${r.score ?? '-'} | ${r.decoy ?? '-'} | ${POINTS.map((p) => r.points[p] ?? '-').join(' | ')} | ${r.measured ? `${r.measured.share}%` : '-'} | ${[...r.why, ...r.notes.map((n) => `(${n})`)].join('; ') || 'holds'} |`);
  const tally = {};
  for (const r of rows) { const k = `${r.variant} ${r.maker}`; tally[k] ??= { pass: 0, n: 0, score: [] }; tally[k].n++; if (r.pass) tally[k].pass++; if (r.score !== null) tally[k].score.push(r.score); }
  console.log('\n| Variant, maker | Passed | Mean score |\n|---|---|---|');
  for (const [k, v] of Object.entries(tally)) console.log(`| ${k} | ${v.pass}/${v.n} | ${v.score.length ? (v.score.reduce((a, b) => a + b, 0) / v.score.length).toFixed(1) : '-'} |`);
}
