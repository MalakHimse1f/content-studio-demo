// One round: every example is studied into a style in the real app (How things get made, "Make a style from an example"),
// then a fresh agent on the other provider follows each style on a new topic for another sample brand, and
// also makes the decoy: the same new topic in the nearest other example's style.
// node run.mjs <label> <port> --variant <v> --maker <claude|codex|split> [--repo path] [--only id,id] [--minutes n]
import fs from 'node:fs';
import path from 'node:path';
import { startStudio, HARNESS, BRANDS, REPO } from './studio.mjs';
import { studyTask } from './variants.mjs';

const argv = process.argv.slice(2);
const flag = (name, d) => { const i = argv.indexOf(name); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const variant = flag('--variant', 'base');
const maker = flag('--maker', 'split');
const repo = flag('--repo', undefined);
const only = flag('--only', '');
const minutes = Number(flag('--minutes', '25'));
const remake = argv.includes('--remake') && argv.splice(argv.indexOf('--remake'), 1);
const [label, portArg] = argv;
if (!label || !portArg) throw new Error('usage: run.mjs <label> <port> --variant v --maker claude|codex|split');

const { examples: all } = JSON.parse(fs.readFileSync(path.join(HARNESS, 'examples.json'), 'utf8'));
const examples = only ? all.filter((e) => only.split(',').includes(e.id)) : all;
const other = (p) => (p === 'claude' ? 'codex' : 'claude');
// split: the first half studied by Claude, the rest by Codex, so a screening round sees both.
const makerOf = (e) => (maker === 'split' ? (all.indexOf(e) % 2 === 0 ? 'claude' : 'codex') : maker);
const PLATFORM = { linkedin: 'LinkedIn post', x: 'post on X (the opening post of a thread)', instagram: 'Instagram caption' };

const out = path.join(HARNESS, 'runs', label);
// --remake keeps the round's studio and styles and makes the pieces again.
const kept = remake ? JSON.parse(fs.readFileSync(path.join(out, 'result.json'), 'utf8')) : null;
if (!remake) fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const st = await startStudio({ out, port: Number(portArg), reuse: Boolean(remake), repo: repo ?? (kept && kept.repo !== 'branch' ? kept.repo : undefined) });
st.log('variant', variant, 'maker', maker);
const snap0 = await st.snapshot();
const before = new Set(snap0.docs.filter((d) => d.kind === 'playbook').map((d) => d.id));
const empty = snap0.docs.find((d) => d.id === BRANDS.empty);

// "shipped" sends exactly what the app's button sends today, from the repo the studio runs.
const shipped = variant === 'shipped' ? (await import(path.join(repo ?? REPO, 'web/src/lib/tasks.ts'))).styleFromExample : null;
const result = kept ?? { label, variant, maker, repo: repo ?? 'branch', examples: {} };
const attempt = (kept?.makes ?? (kept ? 1 : 0)) + 1;
result.makes = attempt;
const save = () => fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 2));

// 1. Study, all at once.
if (!kept) await Promise.all(examples.map(async (e) => {
  const task = (shipped ?? studyTask.bind(null, variant))(empty, { links: [e.url], files: 0, type: '', typeName: '', note: e.note ?? '', brandOnly: false });
  const r = await st.runTask({ workspaceId: BRANDS.empty, place: `how:${e.id}`, text: task.text, label: task.label, provider: makerOf(e), minutes });
  // A style saved after reading the web waits for the person's OK, and is then saved outside the thread.
  const keys = new Set(r.snap.docs.filter((d) => d.kind === 'suggestion' && d.data.threadId === r.threadId && d.data.op === 'playbook_save' && d.data.status === 'done').map((d) => d.data.input.key));
  const styles = r.snap.docs.filter((d) => d.kind === 'playbook' && !before.has(d.id) && !d.data.off && (d.data.threadId === r.threadId || keys.has(d.data.key)));
  const style = styles.at(-1);
  result.examples[e.id] = {
    study: { provider: r.provider, model: r.model, effort: r.effort, status: r.status, error: r.error, minutes: r.minutes, tools: r.tools, reply: r.reply, task: task.text },
    style: style ? { key: style.data.key, type: style.data.type, title: style.data.title, purpose: style.data.purpose, body: style.data.body } : null,
  };
  st.log('studied', e.id, r.provider, `${r.minutes}m`, style ? `${style.data.key} (${style.data.body.length} chars)` : 'NO STYLE');
  save();
}));

// 2. Make the piece and the decoy, on the other provider, all at once.
const makeTask = (e, style) => `Write one ${PLATFORM[e.platform]} for ${'{brand}'} about this: ${e.topic}. Follow the style “${style.title}” exactly (playbook_get ${style.key}). These facts are true and you may use them; make up nothing beyond them: ${e.facts} Write it finished, ready to post: where the style wants a detail the facts do not give, leave that part out, with no [brackets] and no questions back. Words only; if the style calls for pictures, leave them out. Save nothing. Reply with only the finished post, with a line of five hyphens (-----) before it and another after it.`;
const pieceOf = (reply) => {
  const m = reply.match(/-----\s*\n([\s\S]*?)\n\s*-----/);
  return (m ? m[1] : reply).trim();
};
await Promise.all(examples.flatMap((e) => {
  const mine = result.examples[e.id].style;
  const decoyStyle = result.examples[e.decoy]?.style;
  const brand = BRANDS[e.brand];
  const follower = other(makerOf(e));
  const jobs = [['piece', mine], ['decoy', decoyStyle]].filter(([, s]) => s);
  return jobs.map(async ([kind, s]) => {
    const name = snap0.docs.find((d) => d.id === brand).data.name;
    const text = makeTask(e, s).replace('{brand}', name);
    const r = await st.runTask({ workspaceId: brand, place: `write${attempt > 1 ? attempt : ''}:${e.id}-${kind}`, text, label: `Write a post in ${s.title}`, provider: follower, minutes: 15 });
    result.examples[e.id][kind] = { provider: r.provider, model: r.model, style: s.key, from: kind === 'piece' ? e.id : e.decoy, status: r.status, minutes: r.minutes, tools: r.tools, text: pieceOf(r.reply), reply: r.reply };
    st.log('made', e.id, kind, r.provider, `${r.minutes}m`, `${result.examples[e.id][kind].text.length} chars`);
    save();
  });
}));

save();
st.log('finished');
st.stop();
process.exit(0);
