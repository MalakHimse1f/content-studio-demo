import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { ffmpeg, need } from '../research/tools.ts';
import { runProcess } from '../util/proc.js';
import { StoreError } from '../store/store.ts';
import { probeClip } from './join.ts';
import type { Media } from './media.ts';

const run = promisify(execFile);
type Stream = { codec_type: string; codec_name?: string; color_transfer?: string; disposition?: { attached_pic?: number } };

export async function playableCopy(media: Media, work: string, original: string, kind: 'voice' | 'camera', needsSound: boolean) {
  const input = await media.local(original);
  const details = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,color_transfer:stream_disposition=attached_pic:format=duration', '-of', 'json', input],
    { timeout: 30_000, windowsHide: true }).then(({ stdout }) => JSON.parse(stdout) as { streams?: Stream[]; format?: { duration?: string } }).catch(() => null);
  const picture = details?.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const hasSound = Boolean(details?.streams?.some((s) => s.codec_type === 'audio'));
  const duration = Number(details?.format?.duration);
  if (!Number.isFinite(duration) || duration < 0.1) throw new StoreError('invalid', 'This recording could not be read. Choose another file.');
  if (kind === 'camera' && !picture) throw new StoreError('invalid', 'This request needs a video file.');
  if ((kind === 'voice' || needsSound) && !hasSound) throw new StoreError('invalid', 'This request needs a recording with an audio track.');
  if (kind === 'voice' && picture) throw new StoreError('invalid', 'Choose an audio file for this recording.');
  if (kind === 'camera' && duration < 0.3) throw new StoreError('invalid', 'This camera take is shorter than 0.3 seconds.');

  const info = media.get(original);
  const dir = await fs.mkdtemp(path.join(work, 'playable-'));
  const name = path.parse(info.name).name + (kind === 'camera' ? '.mp4' : '.m4a');
  const out = path.join(dir, kind === 'camera' ? 'playable.mp4' : 'playable.m4a');
  const hdr = picture?.color_transfer === 'smpte2084' || picture?.color_transfer === 'arib-std-b67';
  const scale = "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2";
  const colour = hdr ? ',zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=2,zscale=t=bt709:m=bt709:r=tv' : '';
  const video = kind === 'camera' ? ['-map', '0:V:0', '-vf', scale + colour + ',format=yuv420p', '-c:v', 'libx264', '-threads', '4', '-preset', 'veryfast', '-crf', '18',
    ...(hdr ? ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'] : [])] : ['-vn'];
  try {
    const result = await runProcess({ command: need(ffmpeg(), 'ffmpeg'), cwd: dir,
      args: ['-v', 'error', '-nostdin', '-y', '-i', input, ...video, '-map', '0:a:0?', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out],
      signal: AbortSignal.timeout(20 * 60_000) });
    if (result.code !== 0) throw new StoreError('invalid', 'The studio kept the original but could not make a playable copy. Try another file.');
    const pictureSeconds = kind === 'camera' ? (await probeClip(out)).duration : null;
    if (pictureSeconds !== null && pictureSeconds < 0.3) throw new StoreError('invalid', 'This camera take has less than 0.3 seconds of picture.');
    const playable = await media.addFile(out, name, [original]);
    return { playable: playable.id, seconds: pictureSeconds ?? playable.durationSec ?? duration, hasSound };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
