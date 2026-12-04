// A copy of every file in the person's own bucket, and, once a post has gone out, the only copy.
// Nothing leaves this computer until the stored copy has been read back and found identical.
import fs from 'node:fs';
import path from 'node:path';

import type { Media } from '../media/media.ts';
import { now, StoreError, type Store } from '../store/store.ts';
import { mediaIn, released } from './release.ts';
import { BucketError, call, sha256, type Bucket } from './s3.ts';

export type Settings = Bucket & { freeUp: boolean };

export type BackupStatus = {
  on: boolean;
  /** Remove files from this computer once the post that used them is out. */
  freeUp: boolean;
  endpoint: string;
  bucket: string;
  /** The end of the key id, enough to tell which one is in use. The secret is never given out. */
  keyEnds: string;
  files: number;
  copied: number;
  /** Held only in the bucket now, and how much room that freed. */
  away: number;
  freed: number;
  working: boolean;
  error: string;
  lastAt: string;
  /** Names of files that were only in the bucket and that it no longer has. */
  lost: string[];
};

export type Asked = { account: string; bucket: string; accessKeyId: string; secretAccessKey?: string; freeUp: boolean };

const SOON_MS = 3000;
const AGAIN_MS = 10 * 60_000;
/** A file something has just asked for stays at least this long: whoever asked may still be reading it. */
const QUIET_MS = 15 * 60_000;
/** How long a file waits after posting before it goes, so taking the mark back costs nothing. */
const SETTLE_MS = 5 * 60_000;
/** How often a file held only in the bucket is checked to still be there. */
const LOOK_AGAIN_MS = 24 * 60 * 60_000;
/** Failures that will fail the same way for every other file. */
const stops = (error: unknown) => error instanceof BucketError && [0, 401, 403].includes(error.status);

/** The address of the person's storage, from their Cloudflare account id or the S3 endpoint it shows. */
export function endpointOf(account: string): string {
  const given = account.trim();
  if (/^[a-f0-9]{32}$/i.test(given)) return `https://${given.toLowerCase()}.r2.cloudflarestorage.com`;
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new StoreError('invalid', 'Give the Cloudflare account ID (32 letters and numbers) or the S3 address it shows.');
  }
  const local = url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost');
  if (url.protocol !== 'https:' && !local) throw new StoreError('invalid', 'The storage address starts with https.');
  if (url.username || url.password || url.search || url.hash || url.pathname.replace(/\/+$/, '') !== '') throw new StoreError('invalid', 'Give the address only, without the bucket or anything after it.');
  return url.origin;
}

export class Backup {
  #store: Store;
  #media: Media;
  #file: string;
  #settings: Settings | null = null;
  #chain: Promise<unknown> = Promise.resolve();
  #soon: NodeJS.Timeout | null = null;
  #again: NodeJS.Timeout | null = null;
  #waking: NodeJS.Timeout | null = null;
  #fetching = new Map<string, Promise<void>>();
  #stop = new AbortController();
  #working = false;
  #error = '';
  #lastAt = '';
  #off: Array<() => void> = [];
  /** The copying pass under way, so a change of settings can cut it short. */
  #pass: AbortController | null = null;
  #changing = 0;
  #used = new Map<string, number>();
  #looked = new Map<string, number>();
  /** Since when each file has been free to leave. */
  #freeSince = new Map<string, number>();
  /** The files each held page or drawing names; a file's bytes never change, so once is enough. */
  #named = new Map<string, Set<string>>();
  #busy: () => boolean;
  quietMs = QUIET_MS;
  settleMs = SETTLE_MS;

  /** `busy` says whether anything here is working, and so may be reading files: nothing is removed then. */
  constructor(store: Store, media: Media, home: string, busy: () => boolean = () => false) {
    this.#store = store;
    this.#media = media;
    this.#busy = busy;
    this.#file = path.join(home, 'backup.json');
    store.db.exec('CREATE TABLE IF NOT EXISTS media_backup (id TEXT NOT NULL, target TEXT NOT NULL, bytes INTEGER NOT NULL, at TEXT NOT NULL, PRIMARY KEY (id, target))');
    store.db.exec('CREATE TABLE IF NOT EXISTS media_lost (id TEXT NOT NULL, target TEXT NOT NULL, PRIMARY KEY (id, target))');
    try {
      this.#settings = JSON.parse(fs.readFileSync(this.#file, 'utf8')) as Settings;
    } catch {
      // not set up
    }
    media.fetchBack = (id) => this.fetch(id);
    this.#off.push(store.onCommit(() => this.#later()));
    media.onAdd(() => this.#later());
  }

  start(): void {
    this.#again = setInterval(() => void this.run(), AGAIN_MS);
    this.#again.unref();
    this.#later();
  }

  async close(): Promise<void> {
    this.#stop.abort();
    for (const off of this.#off) off();
    if (this.#soon) clearTimeout(this.#soon);
    if (this.#again) clearInterval(this.#again);
    if (this.#waking) clearTimeout(this.#waking);
    this.#soon = this.#again = this.#waking = null;
    await Promise.race([this.#chain.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000).unref())]);
  }

  status(): BackupStatus {
    const s = this.#settings;
    const files = this.#media.list();
    const copies = s ? this.#copies(s) : new Set<string>();
    const away = files.filter((m) => copies.has(m.id) && !fs.existsSync(this.#media.file(m.id)));
    const lost = s ? this.#lost(s) : new Set<string>();
    return {
      on: Boolean(s), freeUp: s?.freeUp ?? true, endpoint: s?.endpoint ?? '', bucket: s?.bucket ?? '', keyEnds: s ? s.accessKeyId.slice(-4) : '',
      files: files.length, copied: files.filter((m) => copies.has(m.id)).length, away: away.length, freed: away.reduce((sum, m) => sum + m.bytes, 0),
      working: this.#working, error: this.#error, lastAt: this.#lastAt,
      lost: away.filter((m) => lost.has(m.id)).map((m) => m.name),
    };
  }

  /** Saves where to copy to, after writing, reading and removing a small file there. */
  async save(asked: Asked): Promise<BackupStatus> {
    const bucket = asked.bucket.trim();
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new StoreError('invalid', 'A bucket name is 3 to 63 lowercase letters, numbers, dots or dashes.');
    const id = asked.accessKeyId.trim();
    const next: Settings = {
      endpoint: endpointOf(asked.account), bucket, accessKeyId: id, freeUp: asked.freeUp,
      secretAccessKey: asked.secretAccessKey?.trim() || (this.#settings?.accessKeyId === id ? this.#settings.secretAccessKey : ''),
    };
    if (!next.accessKeyId || !next.secretAccessKey) throw new StoreError('invalid', 'Give both the access key ID and the secret access key.');
    const probe = Buffer.from(`content-studio ${now()}`);
    try {
      await call(next, 'PUT', 'content-studio/connection-check.txt', { body: probe, type: 'text/plain' });
      const back = Buffer.from(await (await call(next, 'GET', 'content-studio/connection-check.txt')).arrayBuffer());
      if (!back.equals(probe)) throw new BucketError(502, 'The storage gave back something else than was put there.');
      await call(next, 'DELETE', 'content-studio/connection-check.txt');
    } catch (error) {
      throw new StoreError('invalid', (error as Error).message);
    }
    await this.#change(async () => {
      const before = this.#settings;
      if (before && target(before) !== target(next)) {
        if (this.status().away) throw new StoreError('conflict', 'Some files are only in the current bucket. Stop backing up first, which brings them back, then set up the new one.');
        this.#forget(before);
      }
      this.#write(next);
    });
    void this.run();
    return this.status();
  }

  /** Turns moving posted files off this computer on or off; off brings them back. */
  async setFreeUp(freeUp: boolean): Promise<BackupStatus> {
    await this.#change(async () => {
      if (!this.#settings) throw new StoreError('invalid', 'Set up the backup first.');
      this.#write({ ...this.#settings, freeUp });
    });
    void this.run();
    return this.status();
  }

  /**
   * Stops backing up. Every file held only in the bucket is brought back first, and if one can't be,
   * nothing changes. `withoutLost` is the person's word that files the bucket no longer has are given up.
   */
  async off(withoutLost = false): Promise<BackupStatus> {
    await this.#change(async () => {
      const s = this.#settings;
      if (!s) return;
      let gone = 0;
      for (const id of this.#copies(s)) {
        if (!this.#media.find(id)) continue;
        try {
          await this.#restore(s, id);
        } catch (error) {
          if (!(error instanceof BucketError && error.status === 404)) throw error;
          // Every other file still comes home before anything is said.
          if (!withoutLost) gone++;
        }
      }
      if (gone) throw new BucketError(404, `${gone === 1 ? 'One file is' : `${gone} files are`} no longer in the bucket. Stop without ${gone === 1 ? 'it' : 'them'} to finish.`);
      fs.rmSync(this.#file, { force: true });
      this.#settings = null;
      this.#error = '';
      // What is noted as copied says nothing about the bucket once nobody is looking after it.
      this.#forget(s);
    }).catch((error) => { throw new StoreError('conflict', `A file couldn’t be brought back, so backup is still on. ${(error as Error).message}`); });
    return this.status();
  }

  /** Copies what isn't copied, and moves off or brings back whatever posting has changed. */
  run(): Promise<void> {
    return this.#queue(() => this.#sweep()).catch((error) => { this.#error = (error as Error).message; });
  }

  /** Whether a file is only in the bucket. */
  away(id: string): boolean {
    return Boolean(this.#settings && this.#media.find(id) && !fs.existsSync(this.#media.file(id)) && this.#copies(this.#settings).has(id));
  }

  /** A file's bytes straight from the bucket, so looking at an old post doesn't put it back on this computer. */
  read(id: string, method: 'GET' | 'HEAD', range?: string): Promise<Response> {
    const s = this.#settings;
    if (!s) throw new StoreError('not_found', 'That file is not on this computer.');
    return call(s, method, this.#key(id), { range });
  }

  /** Puts a file back on this computer, for work that needs it here, and with it any files it names. */
  async fetch(id: string, seen: Set<string> = new Set()): Promise<void> {
    if (!this.#settings || seen.has(id) || !this.#media.find(id)) return;
    seen.add(id);
    // Noted before looking, so a copy being checked right now doesn't remove it afterwards.
    this.touch(id);
    if (this.away(id)) await this.#restore(this.#settings, id);
    for (const named of this.#inside(id)) await this.fetch(named, seen);
  }

  /** Something is using this file. */
  touch(id: string): void {
    this.#used.set(id, Date.now());
  }

  #later(): void {
    if (!this.#settings || this.#stop.signal.aborted) return;
    if (this.#soon) clearTimeout(this.#soon);
    this.#soon = setTimeout(() => void this.run(), SOON_MS);
    this.#soon.unref();
  }

  /** Looks again once a waiting file may go. */
  #wake(ms: number): void {
    if (this.#waking || this.#stop.signal.aborted) return;
    this.#waking = setTimeout(() => {
      this.#waking = null;
      void this.run();
    }, ms + 1000);
    this.#waking.unref();
  }

  #queue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.#chain.catch(() => {}).then(work);
    this.#chain = next;
    return next;
  }

  /** A change of settings: never made while files are being copied or removed under the old ones. */
  async #change<T>(work: () => Promise<T>): Promise<T> {
    this.#changing++;
    this.#pass?.abort();
    try {
      return await this.#queue(work);
    } finally {
      this.#changing--;
    }
  }

  #write(next: Settings): void {
    fs.writeFileSync(this.#file, JSON.stringify(next), { mode: 0o600 });
    this.#settings = next;
    this.#error = '';
  }

  #copies(s: Settings): Set<string> {
    return new Set((this.#store.db.prepare('SELECT id FROM media_backup WHERE target = ?').all(target(s)) as Array<{ id: string }>).map((r) => r.id));
  }

  #forget(s: Settings, id?: string): void {
    for (const table of ['media_backup', 'media_lost']) {
      if (id) this.#store.db.prepare(`DELETE FROM ${table} WHERE id = ? AND target = ?`).run(id, target(s));
      else this.#store.db.prepare(`DELETE FROM ${table} WHERE target = ?`).run(target(s));
    }
  }

  #lost(s: Settings): Set<string> {
    return new Set((this.#store.db.prepare('SELECT id FROM media_lost WHERE target = ?').all(target(s)) as Array<{ id: string }>).map((r) => r.id));
  }

  #missing(s: Settings, id: string, missing: boolean): void {
    // A lost file is looked for again every time, so putting it back is noticed at once.
    if (missing) this.#looked.delete(id);
    this.#store.db.prepare(missing ? 'INSERT OR IGNORE INTO media_lost(id, target) VALUES(?, ?)' : 'DELETE FROM media_lost WHERE id = ? AND target = ?').run(id, target(s));
  }

  #key(id: string): string {
    return `content-studio/media/${path.basename(this.#media.file(id))}`;
  }

  /** The files a web page or drawing names inside it. */
  #inside = (id: string): Set<string> => {
    const m = this.#media.find(id);
    if (!m || !/^(text\/|image\/svg)/.test(m.mime) || m.bytes > 2_000_000) return new Set();
    const known = this.#named.get(id);
    if (known) return known;
    try {
      const named = mediaIn(fs.readFileSync(this.#media.file(id), 'utf8'));
      named.delete(id);
      this.#named.set(id, named);
      return named;
    } catch {
      return new Set();
    }
  };

  /** The files that may leave now. */
  #free(s: Settings): Set<string> {
    return s.freeUp ? released(this.#store.all(), this.#inside) : new Set();
  }

  #inUse(id: string): boolean {
    return this.#busy() || Date.now() - (this.#used.get(id) ?? -Infinity) < this.quietMs;
  }

  async #sweep(): Promise<void> {
    const s = this.#settings;
    if (!s || this.#changing || this.#stop.signal.aborted) return;
    const pass = new AbortController();
    this.#pass = pass;
    this.#working = true;
    let failure = '';
    const cut = () => pass.signal.aborted || this.#stop.signal.aborted;
    const attempt = async (work: () => Promise<unknown>) => {
      try {
        await work();
      } catch (error) {
        failure = (error as Error).message;
        if (cut() || stops(error)) throw error;
      }
    };
    try {
      const copies = this.#copies(s);
      for (const m of this.#media.list()) {
        if (cut()) return;
        if (!copies.has(m.id) && fs.existsSync(this.#media.file(m.id))) await attempt(() => this.#upload(s, m.id, pass.signal).then(() => copies.add(m.id)));
      }
      const held = [...copies].filter((id) => this.#media.find(id));
      // What unfinished work points at again comes home first: a drawing that is back says which pictures it uses.
      const wanted = this.#free(s);
      for (const id of held) {
        if (cut()) return;
        if (!wanted.has(id) && !fs.existsSync(this.#media.file(id))) await attempt(() => this.#restore(s, id));
      }
      const free = this.#free(s);
      for (const id of this.#freeSince.keys()) if (!free.has(id)) this.#freeSince.delete(id);
      for (const id of free) if (!this.#freeSince.has(id)) this.#freeSince.set(id, Date.now());
      for (const id of held) {
        if (cut()) return;
        if (!free.has(id)) continue;
        if (!fs.existsSync(this.#media.file(id))) await attempt(() => this.#stillThere(s, id, pass.signal));
        else if (Date.now() - this.#freeSince.get(id)! < this.settleMs) this.#wake(this.settleMs);
        else if (!this.#inUse(id)) await attempt(() => this.#moveOff(s, id, pass.signal));
      }
      this.#lastAt = now();
    } catch (error) {
      failure = (error as Error).message;
    } finally {
      this.#working = false;
      // A pass cut short has nothing to report.
      if (!cut()) this.#error = failure;
    }
  }

  async #upload(s: Settings, id: string, pass: AbortSignal): Promise<void> {
    const bytes = await fs.promises.readFile(this.#media.file(id));
    if (!matches(id, bytes)) throw new StoreError('conflict', `${this.#media.get(id).name} has changed on disk since it was added, so it wasn’t copied.`);
    await call(s, 'PUT', this.#key(id), { body: bytes, type: this.#media.get(id).mime, signal: this.#signal(id, pass) });
    const stored = await call(s, 'HEAD', this.#key(id), { signal: this.#signal(id, pass) });
    const size = Number(stored.headers.get('content-length'));
    if (size !== bytes.length) throw new BucketError(502, 'The stored copy is a different size, so it doesn’t count.');
    this.#store.db.prepare('INSERT OR REPLACE INTO media_backup(id, target, bytes, at) VALUES(?, ?, ?, ?)').run(id, target(s), bytes.length, now());
  }

  async #download(s: Settings, id: string, signal: AbortSignal): Promise<Buffer> {
    const here = () => fs.existsSync(this.#media.file(id));
    let bytes: Buffer;
    try {
      bytes = Buffer.from(await (await call(s, 'GET', this.#key(id), { signal })).arrayBuffer());
    } catch (error) {
      // Gone from the bucket while the file is still here: the next run sends it again. Otherwise it is lost.
      if (error instanceof BucketError && error.status === 404) {
        if (here()) this.#forget(s, id);
        else this.#missing(s, id, true);
      }
      throw error instanceof BucketError ? error : new BucketError(408, 'The storage stopped part way through a file.');
    }
    if (!matches(id, bytes)) {
      // The copy there is no good; the next run sends it again if the file is still here.
      if (here()) this.#forget(s, id);
      throw new BucketError(502, 'The stored copy doesn’t match the file.');
    }
    this.#missing(s, id, false);
    return bytes;
  }

  /** Reads the stored copy back, and only then removes the one here. */
  async #moveOff(s: Settings, id: string, pass: AbortSignal): Promise<void> {
    await this.#download(s, id, this.#signal(id, pass));
    // Reading it back takes a while. Look again, then remove with nothing able to happen in between.
    if (this.#settings !== s || this.#inUse(id) || !this.#free(s).has(id)) return;
    fs.rmSync(this.#media.file(id), { force: true });
    this.#looked.set(id, Date.now());
  }

  /** A file that is only in the bucket had better still be there. */
  async #stillThere(s: Settings, id: string, pass: AbortSignal): Promise<void> {
    if (Date.now() - (this.#looked.get(id) ?? 0) < LOOK_AGAIN_MS) return;
    try {
      await call(s, 'HEAD', this.#key(id), { signal: this.#signal(id, pass) });
    } catch (error) {
      if (!(error instanceof BucketError && error.status === 404)) throw error;
      this.#missing(s, id, true);
      throw new BucketError(404, `${this.#media.get(id).name} was only in your backup, and the bucket no longer has it.`);
    }
    this.#missing(s, id, false);
    this.#looked.set(id, Date.now());
  }

  #restore(s: Settings, id: string): Promise<void> {
    const under = this.#fetching.get(id);
    if (under) return under;
    const file = this.#media.file(id);
    if (fs.existsSync(file)) return Promise.resolve();
    const work = (async () => {
      const bytes = await this.#download(s, id, this.#signal(id));
      await fs.promises.writeFile(`${file}.part`, bytes);
      await fs.promises.rename(`${file}.part`, file);
    })().finally(() => this.#fetching.delete(id));
    this.#fetching.set(id, work);
    return work;
  }

  /** Ten minutes, and longer for a big file on a slow line. */
  #signal(id: string, pass?: AbortSignal): AbortSignal {
    const long = AbortSignal.timeout(10 * 60_000 + Math.ceil(this.#media.get(id).bytes / 50));
    return AbortSignal.any([this.#stop.signal, long, ...(pass ? [pass] : [])]);
  }
}

const target = (s: Settings) => `${s.endpoint}/${s.bucket}`;
/** A file's id is the start of its hash, so any copy can be checked against it. */
const matches = (id: string, bytes: Buffer) => sha256(bytes).slice(0, 24) === id.slice(2);
