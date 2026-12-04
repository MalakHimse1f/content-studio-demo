// Joins a video's shots into one finished file with ffmpeg: trimmed, framed, with their words laid over
// and one soundtrack mixed under them. All on this computer, and free.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

import type { Data } from '@studio/shared/domain';
import { atTime } from '@studio/shared/production';
import { captionFile } from './captions.ts';
import { FPS, inFrames } from '@studio/shared/media';
import { ffmpeg, need } from '../research/tools.ts';
import { StoreError } from '../store/store.ts';
import { runProcess } from '../util/proc.js';
import { redact } from '../util/redact.js';

const run = promisify(execFile);

export { FPS };
/** The longest video the studio joins, in seconds. */
export const MOST_JOINED = 600;
const SHOTS_PER_SHEET = 4;
const MOST_SHEETS = 8;

export type JoinShot = {
  number: number;
  id?: string;
  file: string;
  still: boolean;
  /** Seconds into the clip where the shot starts. */
  from: number;
  seconds: number;
  framing: 'fill' | 'close' | 'whole';
  /** A still moves in slowly. */
  push: boolean;
  zoomIn?: boolean;
  /** A see-through picture of the shot's words, the size of the frame. */
  words: string | null;
  fadeWords: boolean;
  keepSound: boolean;
  /** A voice line or effect that starts with the shot. */
  sound: string | null;
  /** The source range fixes this shot's length. In a stack it is the second input. */
  excerpt?: { file: string; from: number; audio: boolean };
  exact?: boolean;
};

type MixCue = { file: string; shotId: string | null; at: number; from: number; seconds: number | null; volume: number; voice?: boolean };

export type JoinPlan = {
  width: number;
  height: number;
  shots: JoinShot[];
  voice: string | null;
  cues?: MixCue[];
  captions?: Data<'version'>['edit']['captions'];
  music: { file: string; volume: number; from: number } | null;
  dir: string;
  out: string;
  signal: AbortSignal;
  onProgress: (done: number) => void;
};

export type Joined = {
  /** How long each shot runs in the finished video. */
  lengths: number[];
  seconds: number;
  /** Where the result differs from what was asked. */
  notes: string[];
};

export type Clip = { duration: number; audio: boolean; width: number; height: number };

export async function probeClip(file: string): Promise<Clip> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,duration,width,height:stream_side_data=rotation:format=duration', '-of', 'json', file], { timeout: 30_000, windowsHide: true });
  const out = JSON.parse(stdout) as { streams?: Array<{ codec_type?: string; duration?: string; width?: number; height?: number; side_data_list?: Array<{ rotation?: number }> }>; format?: { duration?: string } };
  const video = out.streams?.find((s) => s.codec_type === 'video');
  const picture = Number(video?.duration);
  const whole = Number(out.format?.duration);
  // The picture can be shorter than the sound beside it, and the picture is what a shot needs.
  // A phone stores a portrait clip on its side with a note to turn it; ffmpeg turns it as it reads.
  const turned = Math.abs(video?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0) % 180 === 90;
  const [width, height] = [video?.width ?? 0, video?.height ?? 0];
  return { duration: Number.isFinite(picture) && picture > 0 ? picture : Number.isFinite(whole) ? whole : 0, audio: Boolean(out.streams?.some((s) => s.codec_type === 'audio')), width: turned ? height : width, height: turned ? width : height };
}

async function ff(args: string[], cwd: string, signal: AbortSignal, failed: string) {
  const result = await runProcess({ command: need(ffmpeg(), 'ffmpeg'), args: ['-hide_banner', '-nostdin', '-v', 'error', '-y', ...args], cwd, signal });
  signal.throwIfAborted();
  if (result.code !== 0) throw new StoreError('invalid', `${failed} ${redact(result.spawnError ?? result.stderr.trim().split('\n').slice(-3).join(' ')).slice(0, 300)}`);
}

const even = (n: number) => Math.round(n / 2) * 2;
const s = (n: number) => n.toFixed(3);

/** Fits what comes in to a frame: cropped to fill it, cropped closer, or whole over a soft copy of itself. */
export function framed(framing: JoinShot['framing'], width: number, height: number): string {
  const cover = (w: number, h: number) => `scale=${w}:${h}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${w}:${h}`;
  if (framing === 'whole') {
    return `split[back][front];[back]${cover(width, height)},gblur=sigma=${Math.round(width / 28)},eq=brightness=-0.14[soft];`
      + `[front]scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2[sharp];[soft][sharp]overlay=(W-w)/2:(H-h)/2`;
  }
  if (framing === 'close') return `scale=${even(width * 1.25)}:${even(height * 1.25)}:force_original_aspect_ratio=increase:force_divisible_by=2,crop=${width}:${height}`;
  return cover(width, height);
}

/** One shot as a file of exactly its own length, in the finished video's size and sound. */
async function segment(plan: JoinPlan, shot: JoinShot, out: string, notes: string[]): Promise<number> {
  const { width, height } = plan;
  const failed = `Shot ${shot.number} couldn’t be joined.`;
  const clip = shot.still ? null : await probeClip(shot.file).catch(() => { throw new StoreError('invalid', `${failed} Its file couldn’t be read.`); });
  let seconds = shot.seconds;
  if (clip) {
    const has = clip.duration - shot.from;
    if (shot.exact && has + 0.001 < seconds) throw new StoreError('invalid', `Shot ${shot.number} is longer than its ${shot.excerpt ? 'host take' : 'source video'}. Check the source range and clip start.`);
    if (!shot.exact && has < 0.3) throw new StoreError('invalid', `Shot ${shot.number} starts at ${shot.from}s, but its clip is only ${clip.duration.toFixed(1)}s long.`);
    if (has < seconds - 0.15) notes.push(`Shot ${shot.number} runs ${has.toFixed(1)}s, not ${seconds.toFixed(1)}s: that is all its clip has.`);
    if (!shot.exact) seconds = Math.min(seconds, has);
  }
  const length = inFrames(seconds);
  const frames = Math.round(length * FPS);

  const inputs = clip ? ['-ss', s(shot.from), '-i', shot.file] : ['-i', shot.file];
  let next = 1;
  let picture: string;
  if (shot.excerpt) {
    const { file, from, audio } = shot.excerpt;
    const source = await probeClip(file).catch(() => { throw new StoreError('invalid', `Shot ${shot.number}'s source video couldn’t be read.`); });
    if (source.duration - from + 0.001 < length || (audio && !source.audio)) {
      throw new StoreError('invalid', `Check the source range and audio choice for shot ${shot.number}.`);
    }
    const top = even(height / 2);
    const bottom = height - top;
    inputs.push('-ss', s(from), '-i', file);
    picture = `[1:v]fps=${FPS},scale=${width}:${top}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${top}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p[src];`
      + `[0:v]fps=${FPS},${framed(shot.framing, width, bottom)},setsar=1,format=yuv420p[host];[src][host]vstack=inputs=2:shortest=1`;
    next++;
  } else if (clip) {
    picture = `[0:v]fps=${FPS},${framed(shot.framing, width, height)},setsar=1`;
  } else {
    // Worked at twice the size, so a slow move doesn't shiver from one whole pixel to the next.
    const zoom = shot.push ? `1+0.055*on/${frames}` : '1';
    picture = `[0:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,${framed(shot.framing, width * 2, height * 2)},setsar=1,`
      + `zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${FPS}`;
  }

  if (shot.zoomIn) {
    const zoom = `1+0.055*max(0,1-on/7)`;
    picture += `,zoompan=z='${zoom}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=1:s=${width}x${height}:fps=${FPS}`;
  }
  const filters: string[] = [];
  if (shot.words) {
    inputs.push('-loop', '1', '-framerate', String(FPS), '-t', s(length), '-i', shot.words);
    const arrive = shot.fadeWords ? ',fade=t=in:st=0.1:d=0.3:alpha=1' : '';
    filters.push(`${picture}[base]`, `[${next}:v]format=rgba${arrive}[words]`, '[base][words]overlay=0:0,format=yuv420p[v]');
    next++;
  } else {
    filters.push(`${picture},format=yuv420p[v]`);
  }
  const audible = shot.excerpt?.audio ? 1 : clip?.audio && shot.keepSound ? 0 : null;
  if (audible !== null) {
    // Eased in and out by a hair, so a cut doesn't click.
    filters.push(`[${audible}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${s(length)},afade=t=in:d=0.012,afade=t=out:st=${s(Math.max(0, length - 0.025))}:d=0.025[a]`);
  } else {
    inputs.push('-f', 'lavfi', '-t', s(length), '-i', 'anullsrc=r=48000:cl=stereo');
    filters.push(`[${next}:a]anull[a]`);
  }
  await ff([...inputs, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-frames:v', String(frames), '-t', s(length),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-r', String(FPS), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', out], plan.dir, plan.signal, failed);
  return length;
}

const level = 'aresample=48000,aformat=channel_layouts=stereo';

export async function joinShots(plan: JoinPlan): Promise<Joined> {
  const total = plan.shots.reduce((n, shot) => n + shot.seconds, 0);
  if (!plan.shots.length) throw new StoreError('invalid', 'There are no shots to join.');
  if (total > MOST_JOINED) throw new StoreError('invalid', `The studio joins videos up to ${MOST_JOINED / 60} minutes. This one runs ${Math.round(total)}s.`);
  const notes: string[] = [];
  const lengths: number[] = [];
  const parts: string[] = [];
  for (const [i, shot] of plan.shots.entries()) {
    const part = path.join(plan.dir, `shot-${i}.mkv`);
    lengths.push(await segment(plan, shot, part, notes));
    parts.push(part);
    plan.onProgress((0.85 * (i + 1)) / plan.shots.length);
  }
  const seconds = lengths.reduce((a, b) => a + b, 0);
  let elapsed = 0;
  const times = plan.shots.map((shot, i) => {
    const length = lengths[i]!;
    const time = { id: shot.id ?? String(i), start: elapsed, length };
    elapsed += length;
    return time;
  });
  const captions = captionFile(plan.captions ?? [], times, plan.width, plan.height);
  if (captions.count) fs.writeFileSync(path.join(plan.dir, 'captions.ass'), captions.contents);
  if (captions.count < (plan.captions?.length ?? 0)) notes.push('Some captions start after their shot or video ends.');
  const list = path.join(plan.dir, 'shots.txt');
  fs.writeFileSync(list, parts.map((p) => `file '${path.basename(p)}'\n`).join(''));
  const strung = path.join(plan.dir, 'strung.mkv');
  await ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', strung], plan.dir, plan.signal, 'The shots couldn’t be joined.');

  // The shots' own sound, then the voice and each shot's sound laid over it, and the music ducked under all of that.
  const inputs = ['-i', strung];
  const filters: string[] = [];
  const front = ['[0:a]'];
  let next = 1;
  if (plan.voice) {
    inputs.push('-i', plan.voice);
    filters.push(`[${next}:a]${level}[voice]`);
    front.push('[voice]');
    next++;
    const voice = await probeClip(plan.voice).catch(() => null);
    if (voice && voice.duration > seconds + 0.3) notes.push(`The voice runs ${voice.duration.toFixed(1)}s but the video only ${seconds.toFixed(1)}s, so its end is cut off.`);
  }
  let start = 0;
  for (const [i, shot] of plan.shots.entries()) {
    if (shot.sound) {
      inputs.push('-i', shot.sound);
      filters.push(`[${next}:a]${level},adelay=${Math.round(start * 1000)}:all=1[line${next}]`);
      front.push(`[line${next}]`);
      next++;
    }
    start += lengths[i]!;
  }
  for (const cue of plan.cues ?? []) {
    const timing = atTime(cue, times);
    if (!timing) {
      notes.push('A sound cue starts after its shot or video ends.');
      continue;
    }
    const length = Math.min(cue.seconds ?? Infinity, timing.end - timing.start);
    if (cue.voice) {
      const source = await probeClip(cue.file).catch(() => null);
      if (source && source.duration - cue.from > length + 0.15) notes.push('A voice take was cut at the end of its shot. Give it more time if the end is needed.');
    }
    inputs.push('-ss', s(cue.from), '-i', cue.file);
    filters.push(`[${next}:a]${level},atrim=0:${s(length)},asetpts=PTS-STARTPTS,volume=${cue.volume.toFixed(3)},adelay=${Math.round(timing.start * 1000)}:all=1[line${next}]`);
    front.push(`[line${next}]`);
    next++;
  }
  let mix = front[0]!;
  if (front.length > 1) {
    filters.push(`${front.join('')}amix=inputs=${front.length}:duration=first:normalize=0[front]`);
    mix = '[front]';
  }
  if (plan.music) {
    inputs.push('-stream_loop', '-1', '-ss', s(plan.music.from), '-i', plan.music.file);
    const out = Math.max(0, seconds - 1.2);
    filters.push(
      `[${next}:a]${level},volume=${plan.music.volume.toFixed(3)},atrim=0:${s(seconds)},afade=t=in:d=0.15,afade=t=out:st=${s(out)}:d=${s(seconds - out)}[bed]`,
      `${mix}asplit[over][key]`,
      '[bed][key]sidechaincompress=threshold=0.025:ratio=6:attack=25:release=420[ducked]',
      '[over][ducked]amix=inputs=2:duration=first:normalize=0[withmusic]',
    );
    mix = '[withmusic]';
  }
  // Brought to the loudness platforms play at only when a soundtrack was made; room sound alone is left as it was.
  const made = Boolean(plan.voice || plan.music || plan.cues?.length || plan.shots.some((shot) => shot.sound));
  filters.push(`${mix}${made ? 'loudnorm=I=-15:TP=-1.5:LRA=11,' : ''}alimiter=limit=0.95,aresample=48000[a]`);
  await ff([...inputs, '-filter_complex', filters.join(';'), '-map', '0:v', '-map', '[a]',
    ...(captions.count ? ['-vf', 'ass=captions.ass', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18'] : ['-c:v', 'copy']), '-c:a', 'aac', '-b:a', '192k', '-t', s(seconds), '-movflags', '+faststart', plan.out],
    plan.dir, plan.signal, 'The soundtrack couldn’t be mixed.');
  plan.onProgress(0.95);
  return { lengths, seconds, notes };
}

/** A good stretch of one clip: from a moment to another, or to its end. */
export type Stretch = { file: string; from: number; to: number | null };

/**
 * Good stretches of several clips, one after another, as one clip: how footage already paid for is kept
 * when only part of it went wrong. Everything takes the first part's size.
 */
export async function spliceClips(stretches: Stretch[], dir: string, out: string, signal: AbortSignal): Promise<{ seconds: number; seams: number[]; notes: string[] }> {
  const clips: Clip[] = [];
  for (const [i, part] of stretches.entries()) clips.push(await probeClip(part.file).catch(() => { throw new StoreError('invalid', `Part ${i + 1} couldn’t be read.`); }));
  const width = even(clips[0]!.width);
  const height = even(clips[0]!.height);
  if (!width || !height) throw new StoreError('invalid', 'Part 1 has no picture.');
  const notes: string[] = [];
  const lengths: number[] = [];
  const files: string[] = [];
  for (const [i, part] of stretches.entries()) {
    const clip = clips[i]!;
    const to = part.to ?? clip.duration;
    if (to > clip.duration + 0.05) throw new StoreError('invalid', `Part ${i + 1} runs to ${to}s, but its clip is only ${clip.duration.toFixed(2)}s long.`);
    const asked = Math.min(to, clip.duration) - part.from;
    if (asked < 0.1) throw new StoreError('invalid', `Part ${i + 1} has nothing in it: from ${part.from}s to ${to.toFixed(2)}s.`);
    if (Math.abs(clip.width / clip.height - width / height) > 0.02) notes.push(`Part ${i + 1} is a different shape and was cropped to part 1’s.`);
    else if (clip.width < width * 0.9) notes.push(`Part ${i + 1} is smaller than part 1 and was enlarged.`);
    const length = inFrames(asked);
    const inputs = ['-ss', s(part.from), '-i', part.file];
    const filters = [`[0:v]fps=${FPS},${framed('fill', width, height)},setsar=1,format=yuv420p[v]`];
    if (clip.audio) filters.push(`[0:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${s(length)},afade=t=in:d=0.012,afade=t=out:st=${s(Math.max(0, length - 0.025))}:d=0.025[a]`);
    else {
      if (clips.some((c) => c.audio)) notes.push(`Part ${i + 1} has no sound, so the clip goes quiet there.`);
      inputs.push('-f', 'lavfi', '-t', s(length), '-i', 'anullsrc=r=48000:cl=stereo');
      filters.push('[1:a]anull[a]');
    }
    const file = path.join(dir, `part-${i}.mkv`);
    await ff([...inputs, '-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-frames:v', String(Math.round(length * FPS)), '-t', s(length),
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-r', String(FPS), '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', file], dir, signal, `Part ${i + 1} couldn’t be cut.`);
    lengths.push(length);
    files.push(file);
  }
  const list = path.join(dir, 'parts.txt');
  fs.writeFileSync(list, files.map((f) => `file '${path.basename(f)}'\n`).join(''));
  const sound = clips.some((c) => c.audio) ? ['-c:a', 'aac', '-b:a', '192k'] : ['-an'];
  await ff(['-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'copy', ...sound, '-movflags', '+faststart', out], dir, signal, 'The parts couldn’t be joined.');
  const seams: number[] = [];
  lengths.slice(0, -1).reduce((at, length) => (seams.push(Math.round((at + length) * 1000) / 1000), at + length), 0);
  return { seconds: Math.round(lengths.reduce((a, b) => a + b, 0) * 1000) / 1000, seams, notes };
}

/** A row for each seam: two frames before it and two after, to see whether it shows. */
export async function seamSheet(file: string, seams: number[], dir: string, signal: AbortSignal): Promise<string> {
  const length = (await probeClip(file)).duration;
  const frames: string[] = [];
  for (const [r, seam] of seams.entries()) {
    for (const [c, at] of [seam - 0.2, seam - 0.05, seam, seam + 0.15].entries()) {
      const out = path.join(dir, `seam-${r}-${c}.jpg`);
      // A very short last part ends before the later frame would be.
      await grab(file, Math.max(0, Math.min(at, length - 1.5 / FPS)), out, signal);
      frames.push(out);
    }
  }
  const out = path.join(dir, 'seams.jpg');
  await sheetOf(frames, 4, out, signal);
  return out;
}

/** One frame of a video, at a moment or the very last one. */
export async function grab(file: string, at: number | 'last', out: string, signal: AbortSignal): Promise<void> {
  const failed = 'That moment couldn’t be read from the video.';
  if (at === 'last') {
    // Every frame of the last second written over the same file leaves the final one.
    await ff(['-sseof', '-1', '-i', file, '-update', '1', '-q:v', '2', out], path.dirname(out), signal, failed);
  } else {
    await ff(['-ss', s(Math.max(0, at)), '-i', file, '-frames:v', '1', '-update', '1', '-q:v', '2', out], path.dirname(out), signal, failed);
  }
  if (!fs.existsSync(out)) throw new StoreError('invalid', failed);
}

/** Frames side by side on white, left to right and top to bottom. */
export async function sheetOf(frames: string[], columns: number, out: string, signal: AbortSignal): Promise<void> {
  const dir = path.dirname(out);
  const list = `${out}.txt`;
  fs.writeFileSync(list, frames.map((f) => `file '${path.relative(dir, f).replaceAll('\\', '/')}'\nduration 1\n`).join(''));
  const rows = Math.ceil(frames.length / columns);
  await ff(['-f', 'concat', '-safe', '0', '-i', list, '-vf', `scale=300:-2,tile=${columns}x${rows}:padding=8:color=white`, '-frames:v', '1', '-update', '1', '-q:v', '3', out], dir, signal, 'The frames couldn’t be laid out.');
}

/**
 * The joined video laid out for checking: a row for each shot with its first, middle and last frame,
 * so what should stay the same can be compared across every cut.
 */
export async function continuitySheets(file: string, lengths: number[], dir: string, signal: AbortSignal): Promise<string[]> {
  const rows: number[][] = [];
  let start = 0;
  for (const length of lengths) {
    rows.push([start + 0.04, start + length / 2, start + Math.max(length - 0.09, 0.04)]);
    start += length;
  }
  const sheets: string[] = [];
  for (let first = 0; first < rows.length && sheets.length < MOST_SHEETS; first += SHOTS_PER_SHEET) {
    const frames: string[] = [];
    for (const [r, row] of rows.slice(first, first + SHOTS_PER_SHEET).entries()) {
      for (const [c, at] of row.entries()) {
        const out = path.join(dir, `look-${first + r}-${c}.jpg`);
        await grab(file, at, out, signal);
        frames.push(out);
      }
    }
    const out = path.join(dir, `rows-${sheets.length}.jpg`);
    await sheetOf(frames, 3, out, signal);
    sheets.push(out);
  }
  return sheets;
}
