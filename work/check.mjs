// Checks BACKLOG.md against work/CS-###/ folders. Run: node work/check.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const work = path.join(root, 'work');
const errors = [];
const fail = (m) => errors.push(m);

const TYPES = {
  'Bug': { files: ['item.md'], heads: ['Current behavior', 'Desired behavior', 'Definition of done'] },
  'Enhancement': { files: ['item.md', 'wireframe.html'], heads: ['Desired behavior', 'Desired user experience and UI', 'Definition of done'] },
  'UI refactor': { files: ['item.md', 'current.html', 'wireframe.html'], heads: ['Intent', 'Definition of done'] },
};
const STATUSES = ['Queued', 'In progress', 'Needs decision', 'Done', 'Installed', 'Deployed'];
const FINISHED = ['Done', 'Installed', 'Deployed'];

// work/<ID>/decisions/D-##.md: one file per question, shape in BACKLOG.md. Returns the number of Open decisions.
function checkDecisions(id, dir) {
  const ddir = path.join(dir, 'decisions');
  if (!fs.existsSync(ddir)) return 0;
  let open = 0;
  for (const f of fs.readdirSync(ddir)) {
    const where = `${id}/decisions/${f}`;
    const n = f.match(/^D-(\d{2})\.md$/)?.[1];
    if (!n) { fail(`${where}: not named D-##.md`); continue; }
    const text = fs.readFileSync(path.join(ddir, f), 'utf8');
    if (text.includes('\u2014')) fail(`${where}: contains an em dash`);
    const title = text.match(/^# D-(\d{2}): \S.*\n/);
    if (!text.startsWith('# ') || !title) { fail(`${where}: first line is not "# D-${n}: <title>"`); continue; }
    if (title[1] !== n) fail(`${where}: title says D-${title[1]}`);
    const status = text.match(/^Status: (.*)$/m)?.[1];
    if (!['Open', 'Decided'].includes(status)) fail(`${where}: Status is not Open or Decided`);
    const heads = [...text.matchAll(/^##\s+(.+)$/gm)].map((h) => h[1].trim());
    if (heads.join(',') !== 'Question,Options,Answer') fail(`${where}: sections are not ## Question, ## Options, ## Answer in that order`);
    const part = (h) => text.split(/^## /m).find((s) => s.startsWith(h + '\n'))?.slice(h.length) ?? '';
    if (!part('Question').trim()) fail(`${where}: empty Question`);
    const letters = [...part('Options').matchAll(/^- ([A-Z]): \S/gm)].map((m) => m[1]);
    if (letters.length < 2) fail(`${where}: fewer than two "- A: ..." options`);
    if (new Set(letters).size !== letters.length) fail(`${where}: an option letter is used twice`);
    const rec = part('Options').match(/^Recommendation: ([A-Z]|none)\b/m)?.[1];
    if (!rec) fail(`${where}: no "Recommendation: <letter or none>" line under Options`);
    else if (rec !== 'none' && !letters.includes(rec)) fail(`${where}: Recommendation ${rec} is not an option`);
    const answer = part('Answer');
    const choice = answer.match(/^Choice: (.+)$/m)?.[1].trim();
    if (status === 'Open') { open++; if (answer.trim()) fail(`${where}: Open but Answer is not empty`); }
    if (status === 'Decided') {
      if (!choice) fail(`${where}: Decided but no "Choice:" line`);
      else if (/^[A-Z]$/.test(choice) && !letters.includes(choice)) fail(`${where}: Choice ${choice} is not an option`);
      if (!/^Decided: \d{4}-\d{2}-\d{2}$/m.test(answer)) fail(`${where}: Decided but no "Decided: YYYY-MM-DD" line`);
    }
  }
  return open;
}

const backlog = fs.readFileSync(path.join(root, 'BACKLOG.md'), 'utf8');
const header = backlog.split('\n').find((l) => /^\|\s*ID\s*\|/.test(l)) ?? '';
if (header.split('|').map((c) => c.trim()).filter(Boolean).join(',') !== 'ID,Title,Type,Status') fail('table header is not | ID | Title | Type | Status |');
const rows = backlog.split('\n').filter((l) => /^\|\s*\[CS-/.test(l));
const ids = new Set();

for (const row of rows) {
  const cells = row.split('|').map((c) => c.trim()).slice(1, -1);
  if (cells.length !== 4) { fail(`row has ${cells.length} columns, not 4: ${row}`); continue; }
  const [idCell, title, type, status] = cells;
  const m = idCell.match(/^\[(CS-\d{3})\]\(work\/(CS-\d{3})\/\)$/);
  if (!m || m[1] !== m[2]) { fail(`bad ID cell: ${idCell}`); continue; }
  const id = m[1];
  if (ids.has(id)) fail(`${id}: listed twice`);
  ids.add(id);
  if (!title) fail(`${id}: no title`);
  if (!TYPES[type]) fail(`${id}: unknown type "${type}"`);
  if (!STATUSES.includes(status)) fail(`${id}: unknown status "${status}"`);

  const dir = path.join(work, id);
  if (!fs.existsSync(dir)) { fail(`${id}: no folder work/${id}/`); continue; }
  const item = fs.existsSync(path.join(dir, 'item.md')) ? fs.readFileSync(path.join(dir, 'item.md'), 'utf8') : '';
  const noUI = /No UI change/.test(item);
  for (const f of TYPES[type]?.files ?? []) {
    if (f === 'wireframe.html' && type === 'Enhancement' && noUI) continue;
    if (!fs.existsSync(path.join(dir, f))) fail(`${id}: missing ${f}`);
  }
  const heads = [...item.matchAll(/^##\s+(.+)$/gm)].map((h) => h[1].trim());
  for (const h of TYPES[type]?.heads ?? []) if (!heads.includes(h)) fail(`${id}: item.md has no "## ${h}"`);
  if (/^#+\s.*\b(Plan|Steps)\b/m.test(item)) fail(`${id}: item.md has a Plan or Steps heading`);
  if (!item.startsWith(`# ${id}: ${title}\n`)) fail(`${id}: item.md title does not match the table`);
  if (!item.includes(`\n${type}\n`)) fail(`${id}: item.md type does not match the table`);
  const open = checkDecisions(id, dir);
  if (status === 'Needs decision' && !open) fail(`${id}: Needs decision but no Open decision in decisions/`);
  if (status !== 'Needs decision' && !FINISHED.includes(status) && open) fail(`${id}: has an Open decision but status is ${status}, not Needs decision`);
  if (!/```gherkin[\s\S]*?Given[\s\S]*?When[\s\S]*?Then/.test(item)) fail(`${id}: no Gherkin scenario`);
  for (const f of fs.readdirSync(dir)) {
    const text = /\.(md|html)$/.test(f) ? fs.readFileSync(path.join(dir, f), 'utf8') : '';
    if (text.includes('\u2014')) fail(`${id}/${f}: contains an em dash`);
    for (const [, src] of text.matchAll(/<img[^>]+src="([^"]+)"/g)) if (!fs.existsSync(path.join(dir, src))) fail(`${id}/${f}: missing image ${src}`);
  }
}

for (const d of fs.readdirSync(work)) {
  if (/^CS-\d{3}$/.test(d) && !ids.has(d)) fail(`work/${d}/ is not in BACKLOG.md`);
}
if (backlog.includes('\u2014')) fail('BACKLOG.md contains an em dash');

if (errors.length) { console.error(errors.join('\n')); console.error(`\n${errors.length} problem(s)`); process.exit(1); }
console.log(`OK: ${rows.length} items, every row has a folder and every folder is listed.`);
