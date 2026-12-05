// Checks every saved competitor against the platform's own page: exists, active, numbers close to what was saved, best post recent.
import fs from 'node:fs';
const R = '/Users/lane/.t3/worktrees/content-studio-demo/t3-6649b378-592e4eb7ad57ec93/server/src';
const { readProfile, fillIn } = await import(`${R}/research/profiles.ts`);
const { recent } = await import(`${R}/research/ytdlp.ts`);
const { Egress } = await import(`${R}/util/egress.ts`);
const proxy = await new Egress().url();
const list = async (url, limit, signal) => fillIn(url, await recent(url, limit, { signal, cwd: '/tmp', proxy }), signal);
const cache = fs.existsSync('verify-cache.json') ? JSON.parse(fs.readFileSync('verify-cache.json', 'utf8')) : {};
const DAY = 86400000;
for (const label of process.argv.slice(2)) {
  const r = JSON.parse(fs.readFileSync(`runs/${label}/result.json`, 'utf8'));
  const ran = Date.parse(fs.statSync(`runs/${label}/result.json`).mtime);
  console.log(`\n# ${label} (${r.provider} ${r.model} ${r.effort})`);
  const summary = { label, provider: r.provider, brands: {} };
  for (const b of Object.values(r.brands)) {
    console.log(`## ${b.brand}: ${b.peers.length} peers, ${b.minutes} min, ${b.status}`);
    const out = summary.brands[b.brand] = { minutes: b.minutes, reply: b.reply, peers: [] };
    for (const p of b.peers) {
      const url = p.url || '';
      let v = cache[url];
      if (!v) {
        try { v = await readProfile(new URL(url), list, AbortSignal.timeout(90000)); } catch (e) { v = { error: e.message }; }
        if (!v.error || /No .* answers/.test(v.error)) cache[url] = v;
      }
      // LinkedIn: a post id holds its time (id >> 22 is ms since 1970); take the newest on the public company page.
      if (p.platform === 'linkedin' && !v.error && !v.lastPostAt) {
        const key = `li:${url}`;
        if (!(key in cache) || typeof cache[key] !== 'object') {
          const html = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36' } }).then((r) => r.text()).catch(() => '');
          const ids = [...html.matchAll(/activity[-:](\d{19})/g)].map((m) => BigInt(m[1]));
          // The company's own count is the one repeated on every post card; a lone count is someone else's.
          const counts = Object.entries([...html.matchAll(/([\d,]+) followers/g)].reduce((a, m) => ((a[m[1]] = (a[m[1]] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);
          cache[key] = { last: ids.length ? new Date(Number(ids.reduce((a, b) => (b > a ? b : a)) >> 22n)).toISOString() : null, followers: counts.length ? Number(counts[0][0].replace(/,/g, '')) : null };
        }
        v = { ...v, lastPostAt: cache[key].last ?? v.lastPostAt, followers: v.followers ?? cache[key].followers };
      }
      const caps = p.captureIds.map((id) => b.captures[id]).filter(Boolean);
      const best = caps.map((c) => c.postedAt).filter(Boolean).sort().at(-1);
      const flags = [];
      if (v.error) flags.push(`PROFILE ${v.error.slice(0, 80)}`);
      const lastAge = v.lastPostAt ? Math.round((ran - Date.parse(v.lastPostAt)) / DAY) : null;
      if (lastAge === null && !v.error) flags.push('last post unknown');
      else if (lastAge > 30) flags.push(`INACTIVE ${lastAge}d`);
      if (p.audience == null) flags.push('NO FOLLOWERS');
      else if (v.followers && Math.abs(p.audience - v.followers) / v.followers > 0.1) flags.push(`FOLLOWERS saved ${p.audience} vs read ${v.followers}`);
      if (!p.audienceFrom && p.audience != null) flags.push('no audienceFrom');
      const bestAge = best ? Math.round((ran - Date.parse(best)) / DAY) : null;
      if (!caps.length) flags.push('NO POST READ');
      else if (bestAge === null) flags.push('POST READ WITHOUT A DATE');
      else if (bestAge > 60) flags.push(`OLD POST ${bestAge}d`);
      if (p.platform === 'linkedin' && lastAge === null && bestAge !== null && bestAge <= 30) flags.splice(flags.indexOf('last post unknown'), 1);
      out.peers.push({ name: p.name, platform: p.platform, url, audience: p.audience, flags });
      console.log(`- ${p.name} | ${p.platform} ${url} | saved ${p.audience} (${p.audienceFrom}) | read ${v.followers ?? '-'} ${v.followersShown ?? ''} | last ${v.lastPostAt?.slice(0, 10) ?? '-'} | post ${best?.slice(0, 10) ?? '-'} | pw ${p.perWeek} | ${flags.join('; ') || 'ok'}`);
      console.log(`    fit: ${p.fit.slice(0, 220)}`);
    }
    if (!b.peers.length) console.log(`  reply: ${b.reply.replace(/\s+/g, ' ').slice(-300)}`);
  }
  fs.writeFileSync(`runs/${label}/verify.json`, JSON.stringify(summary, null, 1));
}
fs.writeFileSync('verify-cache.json', JSON.stringify(cache));
process.exit(0);
