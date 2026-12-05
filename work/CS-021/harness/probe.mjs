// Reads candidate examples with capture_url, as the person would, and prints what the studio got.
// node probe.mjs <port> <url>...
import fs from 'node:fs';
import path from 'node:path';
import { startStudio, HARNESS, BRANDS } from './studio.mjs';
const [port, ...urls] = process.argv.slice(2);
const out = path.join(HARNESS, 'runs', 'probe');
fs.mkdirSync(out, { recursive: true });
const st = await startStudio({ out, port: Number(port), providers: [] });
const found = {};
await Promise.all(urls.map(async (url) => {
  try {
    const c = await st.op('capture_url', { workspaceId: BRANDS.empty, url }, BRANDS.empty);
    const r = await st.op('capture_get', { id: c.id, wait: true }, BRANDS.empty);
    const r2 = r.status === 'reading' ? await st.op('capture_get', { id: c.id, wait: true }, BRANDS.empty) : r;
    found[url] = { status: r2.status, kind: r2.kind, platform: r2.platform, account: r2.account, problem: r2.problem, missing: r2.missing, caption: r2.caption, textLen: r2.text?.length, shape: r2.shape };
  } catch (e) { found[url] = { error: e.message }; }
  st.log(url, JSON.stringify({ ...found[url], caption: found[url].caption?.slice(0, 160) }));
}));
fs.writeFileSync(path.join(out, `probe-${Date.now()}.json`), JSON.stringify(found, null, 1));
st.stop(); process.exit(0);
