// Video sites, read with yt-dlp: the numbers, captions, comments and the video itself.
// Only known video hosts go here; every other address is opened in the browser, which checks each request.
import fs from 'node:fs';
import path from 'node:path';

import { StoreError } from '../store/store.ts';
import { runProcess } from '../util/proc.js';
import { redact } from '../util/redact.js';
import { need, ytdlp } from './tools.ts';

export type Platform = 'instagram' | 'tiktok' | 'youtube' | 'linkedin' | 'x' | 'facebook' | 'web';

const HOSTS: Array<[RegExp, Platform]> = [
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'youtube'],
  [/(^|\.)tiktok\.com$/, 'tiktok'],
  [/(^|\.)instagram\.com$/, 'instagram'],
  [/(^|\.)(x\.com|twitter\.com)$/, 'x'],
  [/(^|\.)(facebook\.com|fb\.watch)$/, 'facebook'],
  [/(^|\.)linkedin\.com$/, 'linkedin'],
];

export const platformOf = (url: URL): Platform => HOSTS.find(([host]) => host.test(url.hostname.toLowerCase()))?.[1] ?? 'web';

/** Addresses worth asking yt-dlp about: a single video or post, not a profile or an article. */
export function looksLikeVideo(url: URL): boolean {
  const where = url.pathname;
  switch (platformOf(url)) {
    case 'youtube': return url.hostname.endsWith('youtu.be') || /^\/(watch|shorts|live)\b/.test(where);
    case 'tiktok': return /\/video\/\d+/.test(where) || /^\/t\/\w+/.test(where) || /^v[mt]\.tiktok\.com$/.test(url.hostname);
    case 'instagram': return /^\/(reel|reels|p|tv)\//.test(where) || /^\/[^/]+\/(reel|p)\//.test(where);
    case 'x': return /\/status\/\d+/.test(where);
    case 'facebook': return /\/(videos|reel|watch)\b/.test(where) || url.hostname.endsWith('fb.watch');
    // A LinkedIn post is read from its page first: most are words, and the page says when there is a video.
    case 'linkedin': return false;
    default: return /(^|\.)vimeo\.com$/.test(url.hostname) && /^\/\d+/.test(where);
  }
}

export class ReadError extends StoreError {
  readonly needsSignIn: boolean;
  constructor(message: string, needsSignIn = false) {
    super('invalid', message);
    this.needsSignIn = needsSignIn;
  }
}

const SIGN_IN = /log ?in|sign ?in|cookies|private|members-only|confirm you.re not a bot|rate-limit reached/i;

export function explain(stderr: string): ReadError {
  const line = redact(stderr.split('\n').filter((l) => l.startsWith('ERROR:')).pop() ?? stderr.trim().split('\n').pop() ?? '')
    .replace(/^ERROR:\s*(\[[^\]]+\]\s*)?([\w-]+:\s*)?/, '').replace(/\s*(Use --cookies|See\s+https?:).*$/s, '').trim().slice(0, 300);
  return new ReadError(line || 'The video site gave no answer.', SIGN_IN.test(stderr));
}

/** `proxy` is the studio's filter: the video reader may only reach the public web. */
type Options = { signal: AbortSignal; cwd: string; proxy: string; cookies?: string | null };

async function json(args: string[], url: string, options: Options): Promise<Record<string, any>> {
  let text = '';
  const result = await runProcess({
    command: need(ytdlp(), 'yt-dlp'),
    args: ['--ignore-config', '--no-warnings', '--proxy', options.proxy, ...(options.cookies ? ['--cookies', options.cookies] : []), ...args, '-J', '--', url],
    cwd: options.cwd,
    signal: options.signal,
    maxLineBytes: 64 * 1024 * 1024,
    onLine: (line: string) => {
      if (line.startsWith('{')) text = line;
    },
  });
  options.signal.throwIfAborted();
  if (result.code !== 0 || !text) throw explain(result.spawnError ?? result.stderr);
  return JSON.parse(text);
}

export type Video = {
  title: string;
  account: string;
  accountUrl: string;
  audience: number | null;
  postedAt: string | null;
  durationSec: number | null;
  stats: { views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null };
  caption: string;
  comments: Array<{ author: string; text: string; likes: number | null }>;
  /** Caption files the site offers in the video's own language, best first. */
  captions: Array<{ url: string; source: string }>;
  live: boolean;
  /** The sound as the site names it, when it does. */
  track: { title: string; artist: string } | null;
};

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

function captionsOf(info: Record<string, any>): Video['captions'] {
  const language = String(info.language ?? 'en').toLowerCase().split('-')[0]!;
  const pick = (tracks: Record<string, any[]> | undefined, wanted: (key: string) => boolean, source: string) =>
    Object.entries(tracks ?? {}).filter(([key]) => wanted(key.toLowerCase()))
      .flatMap(([, list]) => list.filter((t) => t.ext === 'vtt' && t.url).slice(0, 1).map((t) => ({ url: String(t.url), source })));
  const spoken = (key: string) => key === language || key.startsWith(`${language}-`) || key.startsWith(`${language}_`) || key.startsWith('eng');
  return [
    ...pick(info.subtitles, (k) => spoken(k) && k !== 'live_chat', 'captions on the post'),
    // Automatic captions are offered translated into every language; only the original is what was said.
    ...pick(info.automatic_captions, (k) => k === `${language}-orig`, 'automatic captions'),
    ...pick(info.automatic_captions, (k) => k === language, 'automatic captions'),
  ].slice(0, 3);
}

function trackOf(info: Record<string, any>): Video['track'] {
  const title = typeof info.track === 'string' ? info.track.trim() : '';
  if (!title) return null;
  const artists = Array.isArray(info.artists) ? info.artists.filter((a: unknown) => typeof a === 'string') : [];
  return { title: title.slice(0, 300), artist: String(artists.join(', ') || info.artist || '').slice(0, 200) };
}

export function videoFrom(info: Record<string, any>): Video {
  const posted = typeof info.timestamp === 'number' ? new Date(info.timestamp * 1000).toISOString()
    : /^\d{8}$/.test(info.upload_date ?? '') ? `${info.upload_date.slice(0, 4)}-${info.upload_date.slice(4, 6)}-${info.upload_date.slice(6)}` : null;
  return {
    title: String(info.title ?? '').slice(0, 500),
    account: String(info.channel ?? info.uploader ?? info.creator ?? '').slice(0, 200),
    accountUrl: String(info.channel_url ?? info.uploader_url ?? ''),
    audience: count(info.channel_follower_count),
    postedAt: posted,
    durationSec: count(info.duration),
    stats: { views: count(info.view_count), likes: count(info.like_count), comments: count(info.comment_count), shares: count(info.repost_count), saves: count(info.save_count) },
    caption: String(info.description ?? '').slice(0, 8000),
    comments: (Array.isArray(info.comments) ? info.comments : [])
      .filter((c: any) => c?.text && (c.parent ?? 'root') === 'root')
      .map((c: any) => ({ author: String(c.author ?? '').slice(0, 120), text: String(c.text).slice(0, 1500), likes: count(c.like_count) }))
      .sort((a: any, b: any) => (b.likes ?? 0) - (a.likes ?? 0))
      .slice(0, 60),
    captions: captionsOf(info),
    live: info.is_live === true,
    track: trackOf(info),
  };
}

export async function readVideo(url: URL, options: Options): Promise<Video> {
  return videoFrom(await json(['--no-playlist'], url.href, options));
}

/** The most-liked comments. Asked for separately: asking along with the rest replaces the true comment count with how many were fetched. */
export async function readComments(url: URL, options: Options): Promise<Video['comments']> {
  if (platformOf(url) !== 'youtube') return [];
  return videoFrom(await json(['--no-playlist', '--write-comments', '--extractor-args', 'youtube:max_comments=60,60,0,0;comment_sort=top'], url.href, options)).comments;
}

export async function download(url: URL, dir: string, options: Options & { onProgress: (percent: number) => void }): Promise<string> {
  const result = await runProcess({
    command: need(ytdlp(), 'yt-dlp'),
    args: [
      '--ignore-config', '--no-warnings', '--proxy', options.proxy, '--no-playlist', '--newline', '--progress-template', 'download:%(progress._percent_str)s',
      ...(options.cookies ? ['--cookies', options.cookies] : []),
      '-f', 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/bv*[height<=720]+ba/b[height<=720]/b',
      '--max-filesize', '300M', '--merge-output-format', 'mp4', '-o', path.join(dir, 'video.%(ext)s'), '--', url.href,
    ],
    cwd: dir,
    signal: options.signal,
    onLine: (line: string) => {
      const percent = Number.parseFloat(line);
      if (Number.isFinite(percent)) options.onProgress(percent);
    },
  });
  options.signal.throwIfAborted();
  const file = fs.readdirSync(dir).find((name) => /^video\.(mp4|webm|mov|mkv)$/.test(name));
  if (result.code !== 0 || !file) throw explain(result.spawnError ?? result.stderr);
  return path.join(dir, file);
}

export type Listed = { url: string; title: string; account: string; views: number | null; durationSec: number | null; postedAt: string | null; reactions?: number | null; comments?: number | null };

const listed = (entry: any, account: string): Listed => ({
  url: String(entry.url ?? entry.webpage_url ?? ''),
  title: String(entry.title ?? entry.description ?? '').slice(0, 300),
  account: String(entry.channel ?? entry.uploader ?? account ?? ''),
  views: count(entry.view_count),
  durationSec: count(entry.duration),
  postedAt: typeof entry.timestamp === 'number' ? new Date(entry.timestamp * 1000).toISOString() : null,
});

/** The recent posts of one account, newest first. */
export async function recent(url: URL, limit: number, options: Options): Promise<{ account: string; audience: number | null; channelId: string; posts: Listed[] }> {
  const platform = platformOf(url);
  if (platform !== 'youtube' && platform !== 'tiktok') throw new ReadError('Only YouTube and TikTok accounts can be listed. Open other profiles with capture_url.');
  const target = new URL(url);
  const tab = platform === 'youtube' && !/\/(shorts|videos|streams)\/?$/.test(target.pathname);
  if (tab) target.pathname = `${target.pathname.replace(/\/$/, '')}/shorts`;
  const list = (address: string) => json(['--flat-playlist', '--playlist-end', String(limit)], address, options);
  // A channel with no Shorts has no Shorts tab: its long videos are what it posts.
  const info = await list(target.href).catch((error) => {
    if (!tab) throw error;
    target.pathname = target.pathname.replace(/\/shorts$/, '/videos');
    return list(target.href);
  });
  const account = String(info.channel ?? info.uploader ?? info.title ?? '');
  return { account, audience: count(info.channel_follower_count), channelId: String(info.channel_id ?? ''), posts: (info.entries ?? []).map((e: unknown) => listed(e, account)).filter((p: Listed) => p.url) };
}

export async function search(query: string, limit: number, options: Options): Promise<Listed[]> {
  const info = await json(['--flat-playlist'], `ytsearch${limit}:${query}`, options);
  return (info.entries ?? []).map((e: unknown) => listed(e, '')).filter((p: Listed) => p.url);
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}
