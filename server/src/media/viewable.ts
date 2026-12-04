// A picture sized for an agent to look at: at most 1600 px, JPEG. Videos show their first frame.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import type { Media } from './media.ts';

const run = promisify(execFile);
const DIRECT = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export async function viewable(media: Media, id: string): Promise<{ file: string; mime: string } | null> {
  const info = media.find(id);
  if (!info) return null;
  const small = info.bytes < 900_000 && (info.width ?? 0) <= 1600 && (info.height ?? 0) <= 2000;
  // One held only in backup that can't be fetched has no picture to show.
  const here = () => media.local(id).catch(() => null);
  if (DIRECT.has(info.mime) && small) {
    const file = await here();
    return file && fs.existsSync(file) ? { file, mime: info.mime } : null;
  }
  if (!info.mime.startsWith('image/') && !info.mime.startsWith('video/')) return null;
  const dir = path.join(media.dir, 'view');
  await fs.promises.mkdir(dir, { recursive: true });
  const out = path.join(dir, `${id}.jpg`);
  if (!fs.existsSync(out)) {
    const file = await here();
    if (!file) return null;
    try {
      await run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-frames:v', '1', '-vf', "scale='min(1600,iw)':-2", '-q:v', '4', out], { timeout: 60_000, windowsHide: true });
    } catch {
      return null;
    }
  }
  return { file: out, mime: 'image/jpeg' };
}
