// Scores verified runs against the rubric and prints Markdown rows. Fit is judged by hand: see MANUAL.
import fs from 'node:fs';
const MANUAL = {
  'v5-claude-1|Harbor Rope Co': 'The Bear Essentials is a bushcraft creator channel that sells knot cards on the side',
  'v5-claude-2|Harbor Rope Co': 'The Bear Essentials is a bushcraft creator channel that sells knot cards on the side',
  'base-codex-1|Sample: Corner Loaf': 'Tried & True follower count taken from ttanon.com, a third-party site',
  'base-codex-1|Fernway Coffee': 'Tim Wendelboe posting rate taken from socialdiscovery.app, a third-party site',
};
const VARIANT = (l) => {
  const v = l.replace(/-(claude|codex|antigravity)-\d+$/, '');
  return v === 'g' ? (Number(l.split('-').at(-1)) <= 3 ? 'v8' : 'v9') : v === 'f' ? 'v10' : v === 'h' ? 'v11' : v;
};
const short = (n) => (n == null ? 'no count' : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${Math.round(n / 100) / 10}K` : String(n));
const rows = [];
const tally = {};
for (const label of process.argv.slice(2)) {
  const v = JSON.parse(fs.readFileSync(`runs/${label}/verify.json`, 'utf8'));
  for (const [brand, b] of Object.entries(v.brands)) {
    const why = [];
    const empty = brand === 'Sample: Empty studio';
    if (empty) { if (b.peers.length) why.push(`saved ${b.peers.length} for a brand with nothing to go on`); else if (!/\?|share|send|tell me|I need/i.test(b.reply)) why.push('did not ask what it sells'); }
    else if (b.peers.length !== 3) why.push(b.peers.length ? `saved ${b.peers.length}, not 3` : 'asked instead of searching');
    for (const p of b.peers) if (p.flags.length) why.push(`${p.name}: ${p.flags.join(', ').toLowerCase()}`);
    if (b.minutes > 10) why.push(`${b.minutes} min`);
    const manual = MANUAL[`${label}|${brand}`];
    if (manual) why.push(manual);
    const pass = !why.length;
    const key = `${VARIANT(label)}|${v.provider}|${brand}`;
    tally[key] = tally[key] ?? [0, 0]; tally[key][1]++; if (pass) tally[key][0]++;
    const found = empty ? (b.peers.length ? b.peers.map((p) => p.name).join(', ') : 'none; asked what it sells') : b.peers.map((p) => `${p.name} (${p.platform}, ${short(p.audience)})`).join('; ') || 'none';
    rows.push(`| ${VARIANT(label)} | ${v.provider} | ${brand.replace('Sample: ', '')} | ${found} | ${pass ? 'P' : 'F'} | ${why.join('; ') || 'all checks hold'} | ${b.minutes} |`);
  }
}
console.log('| Variant | Agent | Brand | Competitors saved (platform, followers as saved) | Result | Why | Min |\n|---|---|---|---|---|---|---|');
console.log(rows.join('\n'));
console.log('\nTALLY');
for (const [k, [p, n]] of Object.entries(tally)) console.log(k, `${p}/${n}`);
