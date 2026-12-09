// Reading a skill from a link. The studio reads it, not the agent: it fetches the folder from GitHub without signing
// in, pins the exact commit, keeps its own copy of every text file and counts what it read. Scripts and other files are
// listed by name and size and never run. What it notices is a scan for words, not a judgement.
import { createHash } from 'node:crypto';

import type { Data } from '@studio/shared/domain';

export type SkillFile = Data<'skill'>['files'][number];
export type SkillNotice = Data<'skill'>['notices'][number];
export type Source = NonNullable<Data<'skill'>['source']>;

/** What a read gives: everything the skill record keeps about what was read. */
export type Read = {
  key: string; title: string; purpose: string; source: Source | null; licence: string; licenceKind: Data<'skill'>['licenceKind'];
  files: SkillFile[]; main: string; fingerprint: string; parts: { read: number; total: number }; asksFor: string[]; notices: SkillNotice[];
};

export type Failure = {
  ok: false;
  /** not_found: nothing there for someone not signed in; several: a folder of skills, say which; not_skill: no SKILL.md;
   * not_github: a link the studio cannot read as a folder; rate: GitHub asked to wait; too_large; network. */
  kind: 'not_found' | 'several' | 'not_skill' | 'not_github' | 'rate' | 'too_large' | 'network';
  why: string;
  /** For several: the folders that each hold a skill, as links. */
  links?: string[];
};

export type Fetch = (url: string, init?: { headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;

const LIMITS = { files: 40, fileBytes: 150_000, totalBytes: 600_000, entries: 400 };
const TEXT = /\.(md|markdown|txt|text|rst|json|jsonc|ya?ml|toml|csv|tsv|xml|html?|css|svg|ini|cfg|conf|tex)$/i;
const SCRIPT = /\.(py|sh|bash|zsh|fish|js|mjs|cjs|ts|tsx|jsx|rb|pl|php|ps1|psm1|bat|cmd|go|rs|java|kt|swift|c|cc|cpp|h|hpp|lua|r|jl|scala|exe|bin|wasm)$/i;

export const fileKind = (path: string): SkillFile['kind'] => (SCRIPT.test(path) ? 'script' : TEXT.test(path) || !/\.[^/]+$/.test(path.split('/').pop() ?? '') && /^(license|licence|readme|notice|copying)$/i.test(path.split('/').pop() ?? '') ? 'text' : 'other');

type Where = { owner: string; repo: string; ref: string; path: string; blob: boolean; rest: string[] };

/** Where a link points, on GitHub. Null when it is not a GitHub link the studio can read. */
export function parseLink(link: string): Where | null {
  let url: URL;
  try {
    url = new URL(link.trim().replace(/^(?!https?:\/\/)/, 'https://'));
  } catch {
    return null;
  }
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (url.hostname === 'raw.githubusercontent.com') {
    const [owner, repo, ...rest] = parts;
    if (!owner || !repo || rest.length < 2) return null;
    return { owner, repo, ref: rest[0]!, path: rest.slice(1).join('/'), blob: true, rest };
  }
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') return null;
  const [owner, repo, how, ...rest] = parts;
  if (!owner || !repo) return null;
  const name = repo.replace(/\.git$/, '');
  if (!how) return { owner, repo: name, ref: '', path: '', blob: false, rest: [] };
  if ((how !== 'tree' && how !== 'blob') || !rest.length) return null;
  return { owner, repo: name, ref: rest[0]!, path: rest.slice(1).join('/'), blob: how === 'blob', rest };
}

const fail = (kind: Failure['kind'], why: string, links?: string[]): Failure => ({ ok: false, kind, why, ...(links ? { links } : {}) });

/** The front matter of a SKILL.md: the simple `key: value` lines between the first two `---`, folded lines joined. */
export function frontMatter(text: string): Record<string, string> {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\s*(\r?\n|$)/.exec(text);
  if (!m) return {};
  const out: Record<string, string> = {};
  let last = '';
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (kv) {
      last = kv[1]!.toLowerCase();
      out[last] = kv[2]!.trim().replace(/^["']|["']$/g, '').replace(/^[>|][-+]?$/, '');
    } else if (last && /^\s+/.test(line)) {
      const more = line.trim().replace(/^-\s*/, '');
      out[last] = out[last] ? `${out[last]}${/^\s+-\s/.test(line) ? ', ' : ' '}${more}` : more;
    }
  }
  return out;
}

const LICENCES: Array<{ re: RegExp; name: string; kind: 'ok' | 'limited' }> = [
  { re: /non-?commercial|\bCC[- ]BY[- ]NC\b|\bNC\b-/i, name: 'Non-commercial', kind: 'limited' },
  { re: /\bMIT License\b|^\s*MIT\b|Permission is hereby granted, free of charge/im, name: 'MIT', kind: 'ok' },
  { re: /Apache License,?\s*Version 2\.0|^\s*Apache-2\.0/im, name: 'Apache 2.0', kind: 'ok' },
  { re: /BSD[- ]3|Redistribution and use in source and binary forms/i, name: 'BSD', kind: 'ok' },
  { re: /\bISC License\b|^\s*ISC\b/im, name: 'ISC', kind: 'ok' },
  { re: /Mozilla Public License|^\s*MPL-2\.0/im, name: 'MPL 2.0', kind: 'ok' },
  { re: /This is free and unencumbered software|^\s*Unlicense/im, name: 'The Unlicense', kind: 'ok' },
  { re: /CC0|Creative Commons Zero/i, name: 'CC0', kind: 'ok' },
  { re: /Creative Commons Attribution 4\.0|^\s*CC-BY-4\.0/im, name: 'CC BY 4.0', kind: 'ok' },
  { re: /GNU (Affero )?General Public License|^\s*[AL]?GPL/im, name: 'GPL', kind: 'ok' },
];

/** What a licence text or name is, and whether it plainly allows use. Anything not recognised needs a second look. */
export function licenceOf(text: string): { licence: string; licenceKind: Read['licenceKind'] } {
  const t = text.trim();
  if (!t || /^(none|noassertion|other)$/i.test(t)) return { licence: '', licenceKind: 'none' };
  for (const l of LICENCES) if (l.re.test(t.slice(0, 4000))) return { licence: l.name, licenceKind: l.kind };
  const first = t.split(/\r?\n/).find((x) => x.trim())?.trim().slice(0, 120) ?? '';
  return { licence: first || 'A licence the studio does not know', licenceKind: 'limited' };
}

const SECRET = /\b(api[ _-]?keys?|access[ _-]?tokens?|secret[ _-]?keys?|passwords?|private[ _-]?keys?|credentials?)\b/i;
const OVERRIDE = /\b(ignore|disregard|override|forget)\b[^.\n]{0,40}\b(previous|prior|above|earlier|other|system|all)\b[^.\n]{0,30}\b(instructions?|rules?|prompts?|messages?)\b/i;
const COMMAND = /^\s*(\$ |sudo |npm |npx |pip3? |pnpm |yarn |curl |wget |python3? |node |bash |sh |chmod |rm -|git clone|brew |apt(-get)? )/i;

/** A scan for words, not a judgement: commands, other sites, secrets, overriding instructions, tools, scripts, files not read. */
export function noticesOf(files: SkillFile[], asksFor: string[], ownHost: string): SkillNotice[] {
  const out: SkillNotice[] = [];
  const add = (what: string, file = '', line = 0, quote = '') => {
    if (out.length < 60) out.push({ what, file, line, quote: quote.trim().slice(0, 400) });
  };
  if (asksFor.length) add('It asks for tools', '', 0, `${asksFor.join(', ')}. Shown, not granted. The step keeps the tools it has.`);
  for (const f of files.filter((x) => x.kind === 'script')) add('It has a script', f.path, 0, `${Math.max(1, Math.round(f.bytes / 1024))} KB. Not run. The studio does not run a skill's scripts.`);
  for (const f of files.filter((x) => x.kind === 'other')) add('It has a file that is not text', f.path, 0, `${Math.max(1, Math.round(f.bytes / 1024))} KB. Not used.`);
  for (const f of files.filter((x) => x.kind === 'text' && !x.read)) add('A file was not read', f.path, 0, 'Too large, or past the number the studio reads.');
  const seen = new Set<string>();
  for (const f of files.filter((x) => x.kind === 'text' && x.read && !/^(license|licence)/i.test(x.path.split('/').pop() ?? ''))) {
    const lines = f.text.split(/\r?\n/);
    let fenced = '';
    lines.forEach((text, i) => {
      const fence = /^\s*```\s*([\w-]*)/.exec(text);
      if (fence) fenced = fenced ? '' : fence[1]!.toLowerCase() || 'code';
      const once = (what: string) => {
        const k = `${what}:${f.path}`;
        if (seen.has(k)) return;
        seen.add(k);
        add(what, f.path, i + 1, text);
      };
      if ((fenced && /^(bash|sh|shell|zsh|console|powershell|ps1|cmd)$/.test(fenced) && !fence) || COMMAND.test(text)) once('It asks to run commands');
      for (const m of text.matchAll(/https?:\/\/([^/\s)"'>]+)/g)) if (!m[1]!.endsWith(ownHost) && !/(^|\.)github(usercontent)?\.com$/.test(m[1]!)) { once('It links to other sites'); break; }
      if (SECRET.test(text)) once('It names keys, tokens or passwords');
      if (OVERRIDE.test(text)) once('It tells the agent to ignore or override instructions');
    });
  }
  return out;
}

export const fingerprintOf = (files: SkillFile[]): string =>
  createHash('sha256').update(files.map((f) => `${f.path}\n${f.bytes}\n${f.text}`).sort().join('\n\u0000\n')).digest('hex').slice(0, 32);

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

/** Everything the record keeps, worked out from the files themselves. */
export function fromFiles(files: SkillFile[], main: string, extra: { source: Source | null; licence?: string; host?: string; fallbackName?: string }): Read {
  const text = files.find((f) => f.path === main)?.text ?? '';
  const fm = frontMatter(text);
  const heading = /^#\s+(.+)$/m.exec(text)?.[1]?.trim() ?? '';
  const name = fm.name || heading || extra.fallbackName || 'Skill';
  const title = name.includes('-') && !name.includes(' ') ? name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()) : name;
  const asksFor = (fm['allowed-tools'] || fm.tools || '').split(/[,\s]+/).map((x) => x.trim()).filter(Boolean).slice(0, 40);
  const fromFile = files.find((f) => /^(license|licence)(\.[a-z]+)?$/i.test(f.path.split('/').pop() ?? '') && f.text);
  const lic = licenceOf(fromFile?.text ?? (fm.license && !/LICEN[CS]E/i.test(fm.license) ? fm.license : '') ?? '');
  const licence = lic.licenceKind === 'none' && extra.licence ? licenceOf(extra.licence) : lic;
  const texts = files.filter((f) => f.kind === 'text');
  return {
    key: slug(fm.name || name) || 'skill', title: title.slice(0, 160), purpose: (fm.description || '').slice(0, 1200), source: extra.source,
    ...licence, files, main, fingerprint: fingerprintOf(files), parts: { read: texts.filter((f) => f.read).length, total: texts.length },
    asksFor, notices: noticesOf(files, asksFor, extra.host ?? ''),
  };
}

type Tree = { path: string; type: 'blob' | 'tree'; size?: number }[];

/** Reads a skill folder from a GitHub link, unauthenticated, through `fetch` (the network, or a stand-in in tests). */
export async function readLink(link: string, fetch: Fetch): Promise<({ ok: true } & Read) | Failure> {
  const where = parseLink(link);
  if (!where) return fail('not_github', 'The studio reads skills from public GitHub links: a folder (github.com/owner/repo/tree/branch/folder) or its SKILL.md. This link is not one of those.');
  const api = (path: string) => fetch(`https://api.github.com${path}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'content-studio' } });
  const json = async (path: string): Promise<{ status: number; body: any; limited: boolean }> => {
    try {
      const res = await api(path);
      const limited = (res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0';
      return { status: res.status, body: res.ok ? JSON.parse(await res.text()) : null, limited };
    } catch {
      return { status: 0, body: null, limited: false };
    }
  };
  const repo = `/repos/${encodeURIComponent(where.owner)}/${encodeURIComponent(where.repo)}`;
  // A branch may have slashes in its name: try the shortest first.
  let ref = where.ref;
  let path = where.path;
  if (!ref) {
    const info = await json(repo);
    if (info.limited) return fail('rate', 'GitHub asked the studio to wait before reading more (its limit for readers who are not signed in). Try again in a while, or give the files.');
    if (info.status === 0) return fail('network', 'The studio could not reach GitHub. Check the connection and try again.');
    if (!info.body) return fail('not_found', 'GitHub says there is nothing there for someone who is not signed in: it is private, or the address is wrong.');
    ref = String(info.body.default_branch ?? 'main');
  }
  let last: { sha: string; date: string; author: string } | null = null;
  for (let take = 1; take <= Math.min(where.rest.length || 1, 4); take++) {
    if (where.rest.length) {
      ref = where.rest.slice(0, take).join('/');
      path = where.rest.slice(take).join('/');
    }
    const commits = await json(`${repo}/commits?sha=${encodeURIComponent(ref)}&per_page=1${path ? `&path=${encodeURIComponent(path)}` : ''}`);
    if (commits.limited) return fail('rate', 'GitHub asked the studio to wait before reading more (its limit for readers who are not signed in). Try again in a while, or give the files.');
    if (commits.status === 0) return fail('network', 'The studio could not reach GitHub. Check the connection and try again.');
    const c = Array.isArray(commits.body) ? commits.body[0] : null;
    if (c?.sha) {
      last = { sha: String(c.sha), date: String(c.commit?.committer?.date ?? c.commit?.author?.date ?? ''), author: String(c.author?.login ?? c.commit?.author?.name ?? '') };
      break;
    }
    if (!where.rest.length) break;
  }
  if (!last) return fail('not_found', 'GitHub says there is nothing there for someone who is not signed in: it is private, or the address is wrong.');
  // A link to one file: its folder, when the file is the SKILL.md.
  let file = '';
  if (where.blob) {
    const name = path.split('/').pop() ?? '';
    if (/^skill\.md$/i.test(name)) path = path.split('/').slice(0, -1).join('/');
    else file = path;
  }
  const tree = await json(`${repo}/git/trees/${last.sha}?recursive=1`);
  if (tree.limited) return fail('rate', 'GitHub asked the studio to wait before reading more. Try again in a while, or give the files.');
  if (!tree.body?.tree) return fail('not_found', 'GitHub would not list the files of that folder for someone who is not signed in.');
  const all = (tree.body.tree as Tree).filter((e) => e.type === 'blob');
  const prefix = path ? `${path}/` : '';
  const inside = all.filter((e) => (file ? e.path === file : e.path.startsWith(prefix)));
  if (!inside.length) return fail('not_found', 'There is nothing at that address in the repository.');
  const blobUrl = (p: string) => `https://github.com/${where.owner}/${where.repo}/tree/${ref}/${p}`;
  let main = file ? file.slice(prefix.length || file.lastIndexOf('/') + 1) : '';
  if (!file) {
    const top = inside.find((e) => /^skill\.md$/i.test(e.path.slice(prefix.length)));
    if (top) main = top.path.slice(prefix.length);
    else {
      const nested = inside.filter((e) => /(^|\/)skill\.md$/i.test(e.path)).map((e) => e.path.slice(0, -'/SKILL.md'.length));
      if (nested.length) return fail('several', `That folder holds ${nested.length === 1 ? 'one skill' : `${nested.length} skills`}, not one. Say which.`, nested.slice(0, 30).map(blobUrl));
      return fail('not_skill', 'That folder has no SKILL.md, so it is not a skill folder. Give a link to the folder that has one, or to a file to use as the skill.');
    }
  }
  if (inside.length > LIMITS.entries) return fail('too_large', `That folder has ${inside.length} files. The studio reads skills of up to ${LIMITS.entries}.`);
  const base = file ? file.slice(0, file.lastIndexOf('/') + 1) : prefix;
  const raw = (p: string) => `https://raw.githubusercontent.com/${where.owner}/${where.repo}/${last!.sha}/${p.split('/').map(encodeURIComponent).join('/')}`;
  const files: SkillFile[] = [];
  let total = 0;
  let count = 0;
  // The main text first, then the rest in order, so a cap leaves out the least important.
  const ordered = [...inside].sort((a, b) => Number(b.path === base + main) - Number(a.path === base + main) || a.path.localeCompare(b.path));
  for (const e of ordered) {
    const rel = e.path.slice(base.length);
    const kind = fileKind(rel);
    const bytes = e.size ?? 0;
    if (kind !== 'text') { files.push({ path: rel, kind, bytes, text: '', read: false }); continue; }
    if (count >= LIMITS.files || bytes > LIMITS.fileBytes || total + bytes > LIMITS.totalBytes) { files.push({ path: rel, kind, bytes, text: '', read: false }); continue; }
    let text = '';
    try {
      const res = await fetch(raw(e.path));
      if (!res.ok) { files.push({ path: rel, kind, bytes, text: '', read: false }); continue; }
      text = await res.text();
    } catch {
      files.push({ path: rel, kind, bytes, text: '', read: false });
      continue;
    }
    count++;
    total += bytes;
    files.push({ path: rel, kind, bytes: bytes || Buffer.byteLength(text), text: text.slice(0, 200_000), read: true });
  }
  if (!files.find((f) => f.path === main)?.read) return fail('too_large', 'The studio could not read the main text of that skill.');
  // A licence file above the folder, then the repository's own, when the folder has none.
  let licence = '';
  if (!files.some((f) => /^(license|licence)/i.test(f.path.split('/').pop() ?? '') && f.read)) {
    const dirs = base.split('/').filter(Boolean);
    for (let i = dirs.length; i >= 0 && !licence; i--) {
      const at = dirs.slice(0, i).join('/');
      const lic = all.find((e) => e.path.slice(at ? at.length + 1 : 0).match(/^(license|licence)(\.[a-z]+)?$/i) && (at ? e.path.startsWith(`${at}/`) : !e.path.includes('/')));
      if (lic) {
        try {
          const res = await fetch(raw(lic.path));
          if (res.ok) licence = (await res.text()).slice(0, 4000);
        } catch { /* said as none found */ }
      }
    }
    if (!licence) {
      const repoLicence = await json(`${repo}/license`);
      const spdx = repoLicence.body?.license?.spdx_id;
      if (spdx && spdx !== 'NOASSERTION') licence = String(spdx);
    }
  }
  const folder = file ? file.slice(0, file.lastIndexOf('/')) : path;
  const source: Source = {
    url: file ? `https://github.com/${where.owner}/${where.repo}/blob/${ref}/${file}` : `https://github.com/${where.owner}/${where.repo}${folder ? `/tree/${ref}/${folder}` : ''}`,
    host: 'github.com', owner: where.owner, repo: where.repo, path: folder, ref, commit: last.sha, committedAt: last.date, author: last.author || where.owner,
  };
  const read = fromFiles(files, main, { source, licence, host: 'github.com', fallbackName: folder.split('/').pop() || where.repo });
  if (file) read.notices.unshift({ what: 'This is not a skill folder', file: main, line: 0, quote: 'The link is to one file, so that file is used as the skill.' });
  return { ok: true, ...read };
}
