// Reading one source from start to finish. Everything saved here was read by a tool; what couldn't be
// read is listed as missing rather than filled in.
import fs from 'node:fs';
import path from 'node:path';

import type { Data, Doc } from '@studio/shared/domain';
import type { Actor } from '@studio/shared/protocol';
import type { Config } from '../config.ts';
import type { Media } from '../media/media.ts';
import { now, StoreError, type Store } from '../store/store.ts';
import { fetchRemote } from '../util/fetch.ts';
import { redact } from '../util/redact.js';
import { Browsing, type PagePost } from './browser.ts';
import { fillIn, postedFromId } from './profiles.ts';
import { canTranscribe, Tools } from './tools.ts';
import { listen, parseVtt, type Line } from './transcribe.ts';
import { readHearing, soundPicture } from './hearing.ts';
import { readMotion, trailAt } from './motion.ts';
import { contactSheet, findCuts, frameAt, frameTimes, soundOf } from './video.ts';
import { download, looksLikeVideo, median, platformOf, ReadError, readComments, readVideo, recent, type Video } from './ytdlp.ts';

const AT_ONCE = 2;
/** Fewest other posts of an account that say what is usual for it. */
const USUAL_FROM = 4;

/** The number LinkedIn gives every post (urn:li:activity:N), to tell one post from another whatever its address says. */
export const activityOf = (address: string) => /activity[-:](\d{10,})/.exec(address)?.[1] ?? '';

/** The post a page is about: the one with this address, or the only one. */
export function postIn(posts: PagePost[], url: URL): PagePost | null {
  const id = activityOf(url.href);
  return (id ? posts.find((p) => activityOf(p.url) === id) : null) ?? (posts.length === 1 ? posts[0]! : null);
}

/** A LinkedIn page that lists an organisation's posts to anyone. A person's profile asks visitors to sign in. */
export const linkedinListable = (url: string) => /linkedin\.com\/(company|showcase|school)\/[^/?#]+/i.test(url);
const LONGEST_VIDEO = 15 * 60;
const FILE = /\.(mp4|mov|webm|jpe?g|png|webp|gif|mp3|m4a|wav|pdf)$/i;

/** One address for one thing, so the same post isn't read and suggested twice. */
export function canonical(address: string): URL {
  const url = new URL(/^[a-z]+:\/\//i.test(address.trim()) ? address.trim() : `https://${address.trim()}`);
  url.hash = '';
  url.hostname = url.hostname.toLowerCase();
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid|gclid|igsh|si$|feature$|is_from_webapp|sender_device|_r$|_t$)/.test(key)) url.searchParams.delete(key);
  }
  if (platformOf(url) === 'youtube') {
    const short = url.hostname === 'youtu.be' ? url.pathname.slice(1) : /^\/(?:shorts|live)\/([\w-]+)/.exec(url.pathname)?.[1];
    const video = short || (url.pathname === '/watch' ? url.searchParams.get('v') : null);
    if (video) return new URL(`https://www.youtube.com/watch?v=${video}`);
  }
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}

export function samePost(address: string, url: URL): boolean {
  try {
    return canonical(address).href === url.href;
  } catch {
    return false;
  }
}

type Patch = Partial<Data<'capture'>>;

type Job = {
  id: string;
  signal: AbortSignal;
  dir: string;
  missing: string[];
  set: (patch: Patch) => void;
  step: (text: string) => void;
};

export class Research {
  readonly tools: Tools;
  readonly browsing: Browsing;
  #config: Config;
  #store: Store;
  #media: Media;
  #waiting: Array<() => void> = [];
  #running = 0;
  #jobs = new Map<string, { abort: AbortController; done: Promise<void> }>();
  #closed = false;

  /** Whether anything is being read right now. */
  busy(): boolean {
    return this.#jobs.size > 0;
  }

  constructor(deps: { config: Config; store: Store; media: Media; browsing?: Browsing }) {
    this.#config = deps.config;
    this.#store = deps.store;
    this.#media = deps.media;
    this.tools = new Tools(deps.config);
    this.browsing = deps.browsing ?? new Browsing(deps.config);
    this.#recover();
  }

  /** Anything half read when the studio last closed is marked so, with a way to try again. */
  #recover(): void {
    const stuck = this.#store.list('capture').filter((c) => c.data.status === 'reading');
    if (!stuck.length) return;
    this.#store.write({ type: 'system' }, 'Marked interrupted reading', (w) => {
      for (const c of stuck) w.update('capture', c.id, { status: c.data.title ? 'partial' : 'blocked', step: '', problem: 'The studio closed while this was being read.' });
    });
  }

  /** What every call to the video reader needs. */
  async reader(cwd: string, signal: AbortSignal) {
    return { cwd, signal, proxy: await this.browsing.egress.url() };
  }

  /** The record of an address already read or being read in this workspace. */
  existing(workspaceId: string, url: URL): Doc<'capture'> | null {
    return this.#store.list('capture', workspaceId).find((c) => c.workspaceId === workspaceId && c.data.url === url.href) ?? null;
  }

  start(actor: Actor, workspaceId: string, url: URL): Doc<'capture'> {
    const found = this.existing(workspaceId, url);
    if (found) return found;
    const platform = platformOf(url);
    const video = looksLikeVideo(url);
    const doc = this.#store.write(actor, `Reading ${url.hostname}`, (w) => w.create('capture', {
      url: url.href, kind: video ? 'video' : platform === 'web' ? 'page' : 'post', platform, method: video ? 'video-tool' : 'browser',
      status: 'reading', step: 'Waiting its turn', capturedAt: now(),
    }, { workspaceId }));
    this.#queue(actor, doc.id, (job) => this.#fromAddress(job, url));
    return doc;
  }

  again(actor: Actor, id: string): Doc<'capture'> {
    const doc = this.#store.get('capture', id);
    if (this.#jobs.has(id)) return doc;
    const brought = doc.data.method === 'user-upload';
    const file = brought ? (doc.data.file ?? doc.data.video ?? doc.data.sheet ?? doc.data.thumb) : null;
    if (brought && !file) throw new StoreError('invalid', 'The original file wasn’t kept for this source. Add it again.');
    const next = this.#store.write(actor, 'Reading it again', (w) => w.update('capture', id, { status: 'reading', step: 'Waiting its turn', problem: '', missing: [], needsSignIn: false }));
    this.#queue(actor, id, (job) => (file ? this.#fromFile(job, file) : this.#fromAddress(job, new URL(doc.data.url))));
    return next;
  }

  /** A video, screenshot or document the person (or an agent) brought in by hand. */
  importFile(actor: Actor, workspaceId: string, mediaId: string, about: { title?: string; url?: string }): Doc<'capture'> {
    const info = this.#media.get(mediaId);
    const url = about.url ? canonical(about.url) : null;
    const kind = info.mime.startsWith('video/') ? 'video' : info.mime.startsWith('image/') ? 'screenshot' : 'file';
    const doc = this.#store.write(actor, 'Added a source', (w) => w.create('capture', {
      url: url?.href ?? '', kind, platform: url ? platformOf(url) : 'web', method: 'user-upload',
      status: 'reading', step: 'Waiting its turn', capturedAt: now(), title: about.title || info.name, file: mediaId,
      ...(kind === 'video' ? { video: mediaId } : { thumb: info.mime.startsWith('image/') ? mediaId : null }),
    }, { workspaceId }));
    this.#queue(actor, doc.id, (job) => this.#fromFile(job, mediaId));
    return doc;
  }

  /** The recent posts of an account. TikTok often won't say who a handle is until one of its videos has been read. */
  async accountPosts(url: URL, limit: number, signal: AbortSignal) {
    if (platformOf(url) === 'linkedin') return this.#linkedinPosts(url, limit, signal);
    const options = { ...(await this.reader(this.#config.workDir, signal)), cookies: this.browsing.cookies() };
    try {
      return await fillIn(url, await recent(url, limit, options), signal);
    } catch (error) {
      signal.throwIfAborted();
      if (platformOf(url) !== 'tiktok') throw error;
      const handle = url.pathname.split('/')[1] ?? '';
      const page = await this.browsing.read(url, signal);
      const own = page.videos.find((v) => v.includes(`/${handle}/video/`));
      if (!own) throw error;
      const video = await readVideo(new URL(own), options);
      return fillIn(url, await recent(new URL(video.accountUrl), limit, options), signal);
    }
  }

  /** An organisation's recent LinkedIn posts, as its public page lists them, with their reactions. */
  async #linkedinPosts(url: URL, limit: number, signal: AbortSignal) {
    if (!linkedinListable(url.href)) {
      throw new ReadError('LinkedIn shows a person’s posts only to signed-in visitors. Read their posts one at a time with capture_url (a public post’s address works), or ask the person to sign in to LinkedIn in the studio’s window.', true);
    }
    const page = await this.browsing.read(url, signal);
    if (page.problem) throw new ReadError(page.problem, page.needsSignIn);
    const followers = Number(/([\d,.]+)\s+followers/.exec(page.text)?.[1]?.replace(/[,.]/g, '') ?? NaN);
    const posts = page.posts.slice(0, limit).map((p) => ({
      url: p.url, title: p.text.trim().split('\n')[0]!.slice(0, 300), account: p.author, views: null, durationSec: null,
      postedAt: Number.isFinite(Date.parse(p.publishedAt)) ? new Date(p.publishedAt).toISOString() : null, reactions: p.likes, comments: p.comments,
    }));
    return { account: page.posts[0]?.author || page.title.replace(/\s*\|\s*LinkedIn.*$/i, ''), audience: page.posts[0]?.followers ?? (Number.isFinite(followers) ? followers : null), posts };
  }

  /** Resolves when the reading ends, or after `ms`. */
  async wait(id: string, ms: number): Promise<void> {
    const job = this.#jobs.get(id);
    if (!job) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([job.done, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
    clearTimeout(timer);
  }

  cancel(id: string): void {
    this.#jobs.get(id)?.abort.abort();
  }

  async close(): Promise<void> {
    this.#closed = true;
    for (const job of this.#jobs.values()) job.abort.abort();
    for (const start of this.#waiting.splice(0)) start();
    await Promise.allSettled([...this.#jobs.values()].map((j) => j.done));
    await this.browsing.close();
  }

  #queue(actor: Actor, id: string, work: (job: Job) => Promise<void>): void {
    const abort = new AbortController();
    const dir = path.join(this.#config.workDir, `read-${id}`);
    const set = (patch: Patch) => {
      if (abort.signal.aborted || !this.#store.find('capture', id)) return abort.abort();
      this.#store.write(actor, 'Read a source', (w) => w.update('capture', id, patch as never));
    };
    const missing: string[] = [];
    const job: Job = { id, signal: abort.signal, dir, missing, set, step: (step) => set({ step }) };
    const run = async () => {
      if (this.#running >= AT_ONCE) await new Promise<void>((start) => this.#waiting.push(start));
      else this.#running++;
      try {
        abort.signal.throwIfAborted();
        fs.mkdirSync(dir, { recursive: true });
        await work(job);
        const read = this.#store.get('capture', id).data;
        // A reader that failed part way can leave the date out; the post's own id still says when it was made.
        if (!read.postedAt && postedFromId(read.url)) set({ postedAt: postedFromId(read.url) });
        const nothing = !read.caption && !read.text && !read.frames.length && !read.transcript.length;
        set({ status: nothing ? 'blocked' : missing.length || read.problem ? 'partial' : 'read', step: '', missing });
      } catch (error) {
        if (this.#closed || !this.#store.find('capture', id)) return;
        const read = this.#store.get('capture', id).data;
        const problem = abort.signal.aborted ? 'Reading was stopped.' : redact((error as Error).message).slice(0, 600);
        if (!abort.signal.aborted && !(error instanceof ReadError) && (error as { code?: string }).code !== 'invalid') console.error('[research]', redact((error as Error).stack ?? ''));
        this.#store.write(actor, 'Couldn’t read a source', (w) => w.update('capture', id, {
          status: read.caption || read.text || read.frames.length ? 'partial' : 'blocked', step: '', problem, missing,
          needsSignIn: error instanceof ReadError && error.needsSignIn,
        }));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        const next = this.#waiting.shift();
        if (next) next();
        else this.#running--;
        this.#jobs.delete(id);
      }
    };
    // Started on the next tick so the record exists in the map before anything can finish.
    this.#jobs.set(id, { abort, done: Promise.resolve().then(run) });
  }

  async #fromAddress(job: Job, url: URL): Promise<void> {
    if (FILE.test(url.pathname) && platformOf(url) === 'web') {
      job.step('Downloading the file');
      const { bytes, name } = await fetchRemote(url.href);
      const info = await this.#media.add(bytes, name);
      job.set({ kind: info.mime.startsWith('video/') ? 'video' : info.mime.startsWith('image/') ? 'screenshot' : 'file', title: name, thumb: info.mime.startsWith('image/') ? info.id : null });
      return this.#fromFile(job, info.id);
    }
    if (!looksLikeVideo(url)) return this.#fromPage(job, url);

    job.step('Reading the post');
    const reader = await this.reader(job.dir, job.signal);
    let cookies: string | null = null;
    let video: Video;
    try {
      video = await readVideo(url, reader);
    } catch (error) {
      job.signal.throwIfAborted();
      if (!(error instanceof ReadError)) throw error;
      const signedIn = this.browsing.cookies();
      try {
        if (!error.needsSignIn || !signedIn) throw error;
        video = await readVideo(url, { ...reader, cookies: signedIn });
        cookies = signedIn;
      } catch (again) {
        job.signal.throwIfAborted();
        // A picture post, or a site that won't talk to the video reader: look at it in the browser instead.
        // A post that is only words has no video to miss.
        if (!/no video|there's no video|does not contain (a )?video/i.test((again as Error).message)) job.missing.push(`The video itself: ${(again as Error).message}`);
        await this.#fromPage(job, url);
        if (again instanceof ReadError && again.needsSignIn) job.set({ needsSignIn: true });
        return;
      }
    }
    job.set({
      title: video.title, account: video.account, audience: video.audience, postedAt: video.postedAt,
      durationSec: video.durationSec, stats: video.stats, caption: video.caption, comments: video.comments, track: video.track,
    });

    job.step('Reading what is said');
    let transcript: Line[] = [];
    for (const track of video.captions) {
      try {
        transcript = parseVtt((await fetchRemote(track.url)).bytes.toString('utf8'));
        if (transcript.length) {
          job.set({ transcript, transcriptSource: track.source });
          break;
        }
      } catch {
        job.signal.throwIfAborted();
      }
    }

    if (video.live) job.missing.push('It is still live, so the video was not downloaded.');
    else if ((video.durationSec ?? 0) > LONGEST_VIDEO) job.missing.push('It is longer than 15 minutes, so only its words and numbers were read.');
    else {
      try {
        job.step('Downloading the video');
        let shown = 0;
        const file = await download(url, job.dir, {
          ...reader, cookies,
          onProgress: (percent) => {
            if (percent - shown >= 20) job.step(`Downloading the video · ${Math.round((shown = percent))}%`);
          },
        });
        const info = await this.#media.addFile(file, `${job.id}.mp4`);
        job.set({ video: info.id, durationSec: video.durationSec ?? info.durationSec });
        await this.#watch(job, info.id, transcript.length > 0);
      } catch (error) {
        job.signal.throwIfAborted();
        job.missing.push(`The picture and sound: ${redact((error as Error).message).slice(0, 200)}`);
      }
    }
    if (!this.#store.get('capture', job.id).data.transcript.length && !this.#store.get('capture', job.id).data.video) {
      job.missing.push('What is said: there were no captions.');
    }

    if (video.stats.comments !== 0) {
      job.step('Reading the comments');
      let comments = video.comments;
      if (!comments.length) {
        comments = await readComments(url, { ...reader, cookies }).catch(() => []);
        job.signal.throwIfAborted();
      }
      if (comments.length) job.set({ comments });
      else await this.#commentsFromPage(job, url);
    }

    if (video.accountUrl && (platformOf(url) === 'youtube' || platformOf(url) === 'tiktok')) {
      job.step('Comparing with their usual posts');
      try {
        const account = new URL(video.accountUrl);
        if (platformOf(url) === 'youtube' && url.href.includes('watch') && (video.durationSec ?? 0) > 180) account.pathname = `${account.pathname.replace(/\/$/, '')}/videos`;
        const { posts, audience } = await recent(account, 21, { ...reader, cookies });
        // The post itself is not part of what is usual, however the listing writes its address.
        const views = posts.filter((p) => !samePost(p.url, url) && p.views !== null).map((p) => p.views!);
        const usual = views.length >= 5 ? median(views) : null;
        job.set({ ...(usual ? { baseline: { medianViews: usual, sample: views.length, measure: 'views' as const } } : {}), ...(video.audience === null && audience !== null ? { audience } : {}) });
        if (!usual) job.missing.push('What is usual for this account: too few recent posts showed view counts.');
      } catch {
        job.signal.throwIfAborted();
        job.missing.push('What is usual for this account: their recent posts could not be listed.');
      }
    }
  }

  async #commentsFromPage(job: Job, url: URL): Promise<void> {
    job.step('Looking for comments');
    try {
      const page = await this.browsing.read(url, job.signal);
      if (page.comments.length) return job.set({ comments: page.comments });
    } catch {
      job.signal.throwIfAborted();
    }
    job.missing.push('Comments: the site did not show them.');
  }

  async #fromPage(job: Job, url: URL): Promise<void> {
    job.step('Opening the page');
    const page = await this.browsing.read(url, job.signal);
    const picture = async (bytes: Buffer | null, name: string) => (bytes ? (await this.#media.add(bytes, name)).id : null);
    const first = await picture(page.first, `${job.id}-first.jpg`);
    const tall = await picture(page.tall, `${job.id}-page.jpg`);
    if (page.problem) {
      // A picture of the wall helps the person see what happened, but it is not the source.
      job.set({ method: 'browser', thumb: first, problem: page.problem, needsSignIn: page.needsSignIn, title: page.title });
      return;
    }
    const platform = platformOf(url);
    const post = postIn(page.posts, url);
    if (post && post.text.trim()) return this.#fromPost(job, url, post, { thumb: first, sheet: tall });
    job.set({
      method: 'browser', title: page.title, account: page.author, postedAt: page.publishedAt, caption: page.description,
      text: page.text, comments: page.comments, thumb: first, sheet: tall, frames: first ? [{ t: 0, media: first }] : [],
    });
    if (platform !== 'web') job.missing.push('Views, likes and shares: this page does not give them to a reader.');
    if (!page.comments.length && platform !== 'web') job.missing.push('Comments: the page did not show them.');
  }

  /** A post the page describes in its structured data: its words, who wrote it, its counts and its comments. */
  async #fromPost(job: Job, url: URL, post: PagePost, pictures: { thumb: string | null; sheet: string | null }): Promise<void> {
    const platform = platformOf(url);
    const posted = Date.parse(post.publishedAt);
    const firstLine = post.text.trim().split('\n')[0]!.slice(0, 200);
    job.set({
      kind: 'post', method: 'browser', title: firstLine, account: post.author, audience: post.followers,
      postedAt: Number.isFinite(posted) ? new Date(posted).toISOString() : null,
      stats: { views: null, likes: post.likes, comments: post.comments, shares: null, saves: null },
      caption: post.text, text: '', comments: post.said, thumb: pictures.thumb, sheet: pictures.sheet,
      frames: pictures.thumb ? [{ t: 0, media: pictures.thumb }] : [],
    });
    if (platform === 'linkedin') job.missing.push('Views: LinkedIn shows how many saw a post only to the person who posted it. Reactions are the measure here.');
    if (post.likes === null) job.missing.push('Reactions: the page did not give them.');
    if (post.comments && post.said.length < Math.min(post.comments, 10)) job.missing.push(`Most comments: the page showed ${post.said.length} of ${post.comments}.`);
    if (post.picture && !post.video) job.missing.push('The picture posted with it: only the words and counts were read.');
    if (post.video) {
      try {
        job.step('Downloading the video');
        const file = await download(url, job.dir, { ...(await this.reader(job.dir, job.signal)), cookies: this.browsing.cookies(), onProgress: () => {} });
        const info = await this.#media.addFile(file, `${job.id}.mp4`);
        job.set({ kind: 'video', video: info.id, durationSec: info.durationSec });
        await this.#watch(job, info.id, false);
      } catch (error) {
        job.signal.throwIfAborted();
        job.missing.push(`The video in it: ${redact((error as Error).message).slice(0, 200)}`);
      }
    }
    if (platform === 'linkedin' && post.likes !== null) await this.#usualOnLinkedIn(job, url, post);
  }

  /**
   * What is usual for the account, in reactions. An organisation's page lists its recent posts to anyone;
   * a person's doesn't, so for a person it is worked out from their other posts already read here.
   */
  async #usualOnLinkedIn(job: Job, url: URL, post: PagePost): Promise<void> {
    job.step('Comparing with their usual posts');
    let likes: number[] = [];
    let from = '';
    if (linkedinListable(post.authorUrl)) {
      try {
        const page = await this.browsing.read(new URL(post.authorUrl), job.signal);
        likes = page.posts.filter((p) => activityOf(p.url) !== activityOf(url.href) && p.likes !== null).map((p) => p.likes!);
        from = 'page';
      } catch {
        job.signal.throwIfAborted();
      }
    }
    if (likes.length < USUAL_FROM) {
      const me = this.#store.get('capture', job.id);
      const theirs = this.#store.list('capture', me.workspaceId).filter((c) => c.id !== me.id && c.workspaceId === me.workspaceId && c.data.platform === 'linkedin'
        && c.data.account.toLowerCase() === post.author.toLowerCase() && c.data.stats.likes !== null && activityOf(c.data.url) !== activityOf(url.href));
      if (theirs.length >= USUAL_FROM) {
        likes = theirs.map((c) => c.data.stats.likes!);
        from = 'library';
      }
    }
    const usual = likes.length >= USUAL_FROM ? median(likes) : null;
    if (from === 'library') this.#settleUsual(job.id, post.author);
    if (usual) return job.set({ baseline: { medianViews: usual, sample: likes.length, measure: 'reactions' } });
    job.missing.push(linkedinListable(post.authorUrl) || from === 'page'
      ? 'What is usual for this account: its page showed too few recent posts with reactions.'
      : `What is usual for this account: LinkedIn shows a person’s other posts only to signed-in visitors. Read ${USUAL_FROM} or more of their posts and the studio compares against those.`);
  }

  /** Once enough of a person's posts are read, the earlier ones learn what is usual for them too: each against the others. */
  #settleUsual(captureId: string, author: string): void {
    const me = this.#store.get('capture', captureId);
    const theirs = this.#store.list('capture', me.workspaceId).filter((c) => c.workspaceId === me.workspaceId && c.data.platform === 'linkedin'
      && c.data.account.toLowerCase() === author.toLowerCase() && c.data.stats.likes !== null);
    const lacking = theirs.filter((c) => c.id !== captureId && !c.data.baseline);
    if (!lacking.length) return;
    this.#store.write({ type: 'system' }, 'Worked out what is usual for an account', (w) => {
      for (const c of lacking) {
        const others = theirs.filter((o) => o.id !== c.id && activityOf(o.data.url) !== activityOf(c.data.url)).map((o) => o.data.stats.likes!);
        const usual = others.length >= USUAL_FROM ? median(others) : null;
        if (usual) w.update('capture', c.id, { baseline: { medianViews: usual, sample: others.length, measure: 'reactions' }, missing: c.data.missing.filter((m) => !m.startsWith('What is usual')) });
      }
    });
  }

  async #fromFile(job: Job, mediaId: string): Promise<void> {
    const info = this.#media.get(mediaId);
    if (info.mime.startsWith('video/')) {
      job.set({ video: info.id, durationSec: info.durationSec });
      return this.#watch(job, info.id, false);
    }
    if (info.mime.startsWith('image/')) return job.set({ thumb: info.id, sheet: info.id, frames: [{ t: 0, media: info.id }] });
    if (info.mime.startsWith('audio/')) return this.#hear(job, await this.#media.local(info.id), [], info.durationSec ?? 0, false, info.id);
    if (info.mime === 'application/pdf') {
      job.missing.push('The words inside the PDF. An agent can open the file itself.');
      return job.set({ text: `A PDF named ${info.name} (media ${info.id}).` });
    }
    job.set({ text: fs.readFileSync(await this.#media.local(info.id), 'utf8').slice(0, 60_000) });
  }

  /** Cuts, frames, a contact sheet, how it moves, how it sounds and, when nothing captioned it, the words. */
  async #watch(job: Job, mediaId: string, captioned: boolean): Promise<void> {
    const file = await this.#media.local(mediaId);
    const duration = this.#media.get(mediaId).durationSec ?? 0;
    job.step('Watching it');
    const cuts = await findCuts(file, job.dir, job.signal);
    const frames: Array<{ t: number; media: string }> = [];
    const files: string[] = [];
    for (const [i, t] of frameTimes(duration, cuts).entries()) {
      const out = path.join(job.dir, `frame_${String(i).padStart(2, '0')}.jpg`);
      if (!(await frameAt(file, t, out, job.signal))) continue;
      files.push(out);
      frames.push({ t, media: (await this.#media.addFile(out, `${job.id}-${t}s.jpg`, [mediaId])).id });
    }
    const sheet = await contactSheet(job.dir, files, job.signal);
    job.set({
      cuts, frames, thumb: frames[0]?.media ?? null,
      sheet: sheet ? (await this.#media.addFile(sheet, `${job.id}-sheet.jpg`, [mediaId])).id : null,
    });
    if (!frames.length) job.missing.push('Pictures from the video: none could be taken.');
    await this.#movement(job, file, duration, cuts, frames.map((f) => f.t), mediaId);
    await this.#hear(job, file, cuts, duration, captioned, mediaId);
  }

  /** How the picture moves, and the frame times again with movement left as a trail. */
  async #movement(job: Job, file: string, duration: number, cuts: number[], times: number[], mediaId: string): Promise<void> {
    job.step('Measuring how it moves');
    try {
      const motion = await readMotion(file, job.dir, duration, cuts, job.signal);
      if (!motion) throw new Error('no frames could be compared');
      const dir = path.join(job.dir, 'trails');
      fs.mkdirSync(dir, { recursive: true });
      const files: string[] = [];
      for (const [i, t] of times.entries()) {
        const out = path.join(dir, `trail_${String(i).padStart(2, '0')}.jpg`);
        if (await trailAt(file, t, out, job.signal)) files.push(out);
      }
      const sheet = await contactSheet(dir, files, job.signal);
      job.set({ motion: { ...motion, trails: sheet ? (await this.#media.addFile(sheet, `${job.id}-trails.jpg`, [mediaId])).id : null } });
    } catch (error) {
      job.signal.throwIfAborted();
      job.missing.push(`How it moves: ${redact((error as Error).message).slice(0, 200)}`);
    }
  }

  /** How it sounds, measured, and, when nothing captioned it, what is said. */
  async #hear(job: Job, file: string, cuts: number[], duration: number, captioned: boolean, mediaId: string): Promise<void> {
    job.step('Listening to it');
    const sound = await soundOf(file, job.dir, job.signal);
    if (!sound) {
      if (!captioned) job.set({ transcriptSource: 'no sound' });
      return;
    }
    try {
      const reading = readHearing(sound, cuts, duration);
      const picture = await soundPicture(file, job.dir, job.signal);
      job.set({ sound: { ...reading, picture: picture ? (await this.#media.addFile(picture, `${job.id}-sound.png`, [mediaId])).id : null } });
    } catch (error) {
      job.signal.throwIfAborted();
      job.missing.push(`How it sounds: ${redact((error as Error).message).slice(0, 200)}`);
    }
    if (captioned) return;
    if (!canTranscribe(this.#config)) {
      job.missing.push('What is said: there are no captions and speech-to-text is not set up.');
      return;
    }
    try {
      const said = await listen(this.#config, sound, job.signal);
      job.set({ transcript: said, transcriptSource: said.length ? 'speech-to-text' : 'no speech' });
    } catch (error) {
      job.signal.throwIfAborted();
      job.missing.push(`What is said: ${(error as Error).message.slice(0, 200)}`);
    }
  }
}
