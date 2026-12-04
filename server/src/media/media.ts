// Files the studio holds: uploads, captures, generated media. Content-addressed, so a file is stored once.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import type { MediaInfo } from '@studio/shared/domain';
import type { Store } from '../store/store.ts';
import { now, StoreError } from '../store/store.ts';

const run = promisify(execFile);

const TYPES: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf',
  '.txt': 'text/plain', '.md': 'text/markdown', '.json': 'application/json', '.pdf': 'application/pdf', '.vtt': 'text/vtt', '.html': 'text/html',
};
const EXTENSION = new Map(Object.entries(TYPES).reverse().map(([ext, mime]) => [mime, ext]));
export const MAX_MEDIA_BYTES = 600 * 1024 * 1024;

/** The real type of the bytes, so a renamed file can't pose as an image. */
export function sniff(head: Buffer): string | null {
  const ascii = head.subarray(0, 16).toString('latin1');
  if (head.length > 8 && head[0] === 0x89 && ascii.slice(1, 4) === 'PNG') return 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8) return 'image/jpeg';
  if (ascii.startsWith('GIF8')) return 'image/gif';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return 'image/webp';
  if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WAVE') return 'audio/wav';
  if (ascii.slice(4, 8) === 'ftyp') return ascii.slice(8, 11) === 'M4A' ? 'audio/mp4' : ascii.slice(8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
  if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) return 'video/webm';
  if (ascii.startsWith('ID3') || (head[0] === 0xff && (head[1]! & 0xe0) === 0xe0)) return 'audio/mpeg';
  if (ascii.startsWith('OggS')) return 'audio/ogg';
  if (ascii.startsWith('%PDF')) return 'application/pdf';
  if (ascii.startsWith('wOF2')) return 'font/woff2';
  if (ascii.startsWith('wOFF')) return 'font/woff';
  if (ascii.startsWith('OTTO')) return 'font/otf';
  if (head.length > 12 && head.readUInt32BE(0) === 0x00010000) return 'font/ttf';
  return null;
}

async function probe(file: string, mime: string): Promise<{ width: number | null; height: number | null; durationSec: number | null }> {
  const none = { width: null, height: null, durationSec: null };
  if (!/^(image|video|audio)\//.test(mime) || mime === 'image/svg+xml') return none;
  try {
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height:stream_side_data=rotation:format=duration', '-of', 'json', file], { timeout: 20_000, windowsHide: true });
    const out = JSON.parse(stdout);
    const video = (out.streams ?? []).find((s: { width?: number }) => s.width);
    const duration = Number(out.format?.duration);
    // A video stored on its side is as wide as it is seen.
    const turned = Math.abs(Number(video?.side_data_list?.find((d: { rotation?: number }) => d.rotation !== undefined)?.rotation ?? 0)) % 180 === 90;
    return {
      width: (turned ? video?.height : video?.width) ?? null,
      height: (turned ? video?.width : video?.height) ?? null,
      durationSec: !mime.startsWith('image/') && Number.isFinite(duration) ? Math.round(duration * 100) / 100 : null,
    };
  } catch {
    return none;
  }
}

type Row = { id: string; mime: string; bytes: number; name: string; width: number | null; height: number | null; duration: number | null; created_at: string };
const info = (r: Row): MediaInfo => ({ id: r.id, mime: r.mime, bytes: r.bytes, name: r.name, width: r.width, height: r.height, durationSec: r.duration, createdAt: r.created_at });

export class Media {
  readonly store: Store;
  readonly dir: string;
  #listeners = new Set<(m: MediaInfo) => void>();
  /** Notes that a file is about to be read, putting one held only in backup back on disk; set by the backup. */
  fetchBack: (id: string) => Promise<void> = async () => {};

  constructor(store: Store, dir: string) {
    this.store = store;
    this.dir = dir;
  }

  onAdd(listener: (m: MediaInfo) => void) {
    this.#listeners.add(listener);
  }

  list(): MediaInfo[] {
    return (this.store.db.prepare('SELECT * FROM media ORDER BY created_at').all() as Row[]).map(info);
  }

  find(id: string): MediaInfo | null {
    const row = this.store.db.prepare('SELECT * FROM media WHERE id = ?').get(id) as Row | undefined;
    return row ? info(row) : null;
  }

  get(id: string): MediaInfo {
    const found = this.find(id);
    if (!found) throw new StoreError('not_found', `There is no media file with id ${id}.`);
    return found;
  }

  file(id: string): string {
    const m = this.get(id);
    return path.join(this.dir, m.id + (EXTENSION.get(m.mime) ?? ''));
  }

  /** The file's path, once it is on this computer: one held only in backup is brought back first. */
  async local(id: string): Promise<string> {
    const file = this.file(id);
    await this.fetchBack(id);
    return file;
  }

  /** The words of a web page or text file the studio holds. */
  text(id: string): string {
    const m = this.get(id);
    if (!m.mime.startsWith('text/')) throw new StoreError('invalid', `${m.name} is not a text file.`);
    if (m.bytes > 2_000_000) throw new StoreError('invalid', `${m.name} is over 2 MB.`);
    return fs.readFileSync(this.file(id), 'utf8');
  }

  async add(bytes: Buffer, name: string): Promise<MediaInfo> {
    if (!bytes.length) throw new StoreError('invalid', 'The file is empty.');
    if (bytes.length > MAX_MEDIA_BYTES) throw new StoreError('invalid', 'The file is larger than 600 MB.');
    const byName = TYPES[path.extname(name).toLowerCase()];
    const sniffed = sniff(bytes.subarray(0, 32));
    const textual = byName && /^(text\/|application\/json|image\/svg)/.test(byName);
    const mime = sniffed ?? (textual ? byName : null);
    if (!mime) throw new StoreError('invalid', `${name}: only images, video, audio, fonts, PDF and text files can be added.`);
    const id = `m_${createHash('sha256').update(bytes).digest('hex').slice(0, 24)}`;
    const existing = this.find(id);
    if (existing) {
      // Handed the same bytes again after they were moved to backup: here they are.
      const file = this.file(id);
      if (!fs.existsSync(file)) {
        // Whole or not at all: unfinished work reads whatever is at that path.
        await fs.promises.writeFile(`${file}.new`, bytes);
        await fs.promises.rename(`${file}.new`, file);
      }
      return existing;
    }
    const file = path.join(this.dir, id + (EXTENSION.get(mime) ?? ''));
    await fs.promises.writeFile(file, bytes);
    const meta = await probe(file, mime);
    this.store.db.prepare('INSERT OR IGNORE INTO media(id, mime, bytes, name, width, height, duration, created_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, mime, bytes.length, path.basename(name).slice(0, 200), meta.width, meta.height, meta.durationSec, now());
    const added = this.get(id);
    for (const listener of this.#listeners) listener(added);
    return added;
  }

  async addFile(file: string, name = path.basename(file)): Promise<MediaInfo> {
    const stat = await fs.promises.stat(file).catch(() => null);
    if (!stat?.isFile()) throw new StoreError('not_found', `No file at ${file}.`);
    if (stat.size > MAX_MEDIA_BYTES) throw new StoreError('invalid', 'The file is larger than 600 MB.');
    return this.add(await fs.promises.readFile(file), name);
  }
}
