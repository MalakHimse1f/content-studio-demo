// The studio's own browser: the Chrome or Edge already installed, with a profile only the studio uses.
// The person can sign in to a site there once. Their everyday browser and its cookies are never touched.
import fs from 'node:fs';
import path from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

import type { Config } from '../config.ts';
import { StoreError } from '../store/store.ts';
import { Egress } from '../util/egress.ts';
import { assertPublic } from '../util/fetch.ts';
import { browserPath } from './tools.ts';

export type PageRead = {
  title: string;
  description: string;
  author: string;
  publishedAt: string | null;
  text: string;
  comments: Array<{ author: string; text: string; likes: number | null }>;
  /** Addresses of videos linked from the page. */
  videos: string[];
  /** What is on screen first, and a taller look down the page. */
  first: Buffer | null;
  tall: Buffer | null;
  needsSignIn: boolean;
  /** Why the page could not be read properly; empty when it was. */
  problem: string;
};

const IDLE_MS = 60_000;
const WIDTH = 1280;
const HEIGHT = 900;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs inside the page, so it stands alone. */
function extract() {
  const meta = (name: string) => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content')?.trim() ?? '';
  const body = document.body?.innerText ?? '';
  const main = [...document.querySelectorAll('article, main, [role="main"]')].map((e) => (e as HTMLElement).innerText ?? '').sort((a, b) => b.length - a.length)[0] ?? '';
  const comments: Array<{ author: string; text: string; likes: number | null }> = [];
  const add = (author: string, text: string, likes: string) => {
    if (text.trim() && comments.length < 60) comments.push({ author: author.trim().slice(0, 120), text: text.trim().slice(0, 1500), likes: /^-?\d+$/.test(likes) ? Math.max(Number(likes), 0) : null });
  };
  // Reddit and TikTok mark their comments clearly enough to quote them.
  for (const c of document.querySelectorAll('shreddit-comment')) {
    add(c.getAttribute('author') ?? '', (c.querySelector('[slot="comment"]') as HTMLElement | null)?.innerText ?? '', c.getAttribute('score') ?? '');
  }
  for (const c of document.querySelectorAll('[data-e2e="comment-level-1"]')) {
    const wrap = c.closest('[class*="CommentItem"], [class*="CommentObjectWrapper"]') ?? c.parentElement;
    add(wrap?.querySelector('[data-e2e^="comment-username"]')?.textContent ?? '', (c as HTMLElement).innerText, '');
  }
  const post = (document.querySelector('shreddit-post [slot="text-body"]') as HTMLElement | null)?.innerText ?? '';
  return {
    title: meta('og:title') || document.title,
    description: meta('og:description') || meta('description'),
    author: meta('author') || meta('article:author') || meta('og:site_name'),
    publishedAt: meta('article:published_time') || document.querySelector('time[datetime]')?.getAttribute('datetime') || '',
    text: post || (main.length > 600 ? main : body),
    comments,
    videos: [...new Set([...document.querySelectorAll('a[href*="/video/"]')].map((a) => (a as HTMLAnchorElement).href))].slice(0, 12),
    passwordField: Boolean(document.querySelector('input[type="password"]')),
    length: body.length,
  };
}

export function wallProblem(seen: { status: number; path: string; asked: string; title: string; text: string; length: number; passwordField: boolean }): { problem: string; needsSignIn: boolean } {
  const gate = /\/(login|signin|sign-in|accounts\/login|authwall|checkpoint)\b/i;
  if (gate.test(seen.path) && !gate.test(seen.asked)) return { problem: 'The site sent the studio to its sign-in page.', needsSignIn: true };
  if (/^just a moment|attention required|access denied/i.test(seen.title) || (seen.length < 1500 && /verify (that )?you('| a)re (a )?human|are you a robot|unusual traffic|blocked by network security/i.test(seen.text))) {
    return { problem: 'The site asked to check that a person is visiting.', needsSignIn: true };
  }
  if (seen.status === 401 || seen.status === 403) return { problem: `The site refused to show this page (${seen.status}).`, needsSignIn: true };
  if (seen.status === 429) return { problem: 'The site is turning away visitors for now (429). Try again later.', needsSignIn: false };
  if (seen.status >= 400) return { problem: `The site answered with an error (${seen.status}).`, needsSignIn: false };
  if (seen.length < 700 && (seen.passwordField || /(log|sign) ?(in|up) to (continue|see|view)/i.test(seen.text))) return { problem: 'The site only shows this to signed-in visitors.', needsSignIn: true };
  return { problem: '', needsSignIn: false };
}

export class Browsing {
  /** Everything this browser and the video reader load goes through here. */
  readonly egress: Egress;
  readonly profile: string;
  readonly cookieFile: string;
  #check: (url: URL) => Promise<void>;
  #browser: Promise<Browser> | null = null;
  #window: Browser | null = null;
  #using = 0;
  #idle: NodeJS.Timeout | null = null;

  constructor(config: Config, check: (url: URL) => Promise<void> = assertPublic, egress = new Egress()) {
    this.egress = egress;
    this.profile = path.join(config.home, 'browser');
    this.cookieFile = path.join(config.home, 'browser-cookies.txt');
    this.#check = check;
  }

  get signingIn(): boolean {
    return this.#window !== null;
  }

  cookies(): string | null {
    return fs.existsSync(this.cookieFile) ? this.cookieFile : null;
  }

  async #launch(headless: boolean): Promise<Browser> {
    const proxy = await this.egress.url();
    const executablePath = browserPath();
    if (!executablePath) throw new StoreError('invalid', 'No Chrome or Edge was found on this computer, so pages can’t be opened.');
    return puppeteer.launch({
      executablePath, headless, userDataDir: this.profile, defaultViewport: headless ? { width: WIDTH, height: HEIGHT } : null,
      ignoreDefaultArgs: ['--enable-automation'],
      args: [
        '--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled', '--mute-audio',
        // Nothing may go around the filter: not this computer's own addresses, not QUIC, not peer connections.
        `--proxy-server=${proxy}`, '--proxy-bypass-list=<-loopback>', '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    });
  }

  async read(url: URL, signal: AbortSignal): Promise<PageRead> {
    if (this.#window) throw new StoreError('invalid', 'The sign-in window is still open. Close it, then read this again.');
    await this.#check(url);
    // Reddit's older design now asks everyone to sign in; the current one can be read.
    const target = new URL(url);
    if (target.hostname === 'old.reddit.com') target.hostname = 'www.reddit.com';
    if (this.#idle) clearTimeout(this.#idle);
    this.#using++;
    let page: Page | null = null;
    const stop = () => void page?.close().catch(() => {});
    try {
      this.#browser ??= this.#launch(true);
      const browser = await this.#browser.catch((error) => {
        this.#browser = null;
        throw error;
      });
      signal.throwIfAborted();
      page = await browser.newPage();
      signal.addEventListener('abort', stop, { once: true });
      await this.#guard(page);
      await page.setUserAgent({ userAgent: (await browser.userAgent()).replace('HeadlessChrome', 'Chrome') });
      let status = 200;
      try {
        status = (await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 45_000 }))?.status() ?? 200;
      } catch (error) {
        signal.throwIfAborted();
        throw new StoreError('invalid', `The page didn’t open. ${(error as Error).message.split('\n')[0]!.slice(0, 200)}`);
      }
      await page.waitForNetworkIdle({ idleTime: 800, timeout: 8000 }).catch(() => {});
      await page.evaluate(() => (document.querySelector('[data-e2e="comment-icon"]') as HTMLElement | null)?.click()).catch(() => {});
      const first = Buffer.from(await page.screenshot({ type: 'jpeg', quality: 76 }));
      // Pages often load the rest only as someone scrolls to it.
      for (let i = 1; i <= 3; i++) {
        await page.evaluate((y) => scrollTo(0, y), i * HEIGHT);
        await sleep(450);
      }
      signal.throwIfAborted();
      const seen = await page.evaluate(extract);
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.evaluate(() => scrollTo(0, 0));
      const tall = height > HEIGHT * 1.3
        ? Buffer.from(await page.screenshot({ type: 'jpeg', quality: 66, captureBeyondViewport: true, clip: { x: 0, y: 0, width: WIDTH, height: Math.min(height, HEIGHT * 3) } }))
        : null;
      const wall = wallProblem({ status, path: new URL(page.url()).pathname, asked: target.pathname, title: seen.title, text: seen.text, length: seen.length, passwordField: seen.passwordField });
      const posted = Date.parse(seen.publishedAt);
      return {
        title: seen.title.slice(0, 500), description: seen.description.slice(0, 8000), author: seen.author.slice(0, 200),
        publishedAt: Number.isFinite(posted) ? new Date(posted).toISOString() : null,
        text: wall.problem ? '' : seen.text.slice(0, 60_000), comments: seen.comments, videos: seen.videos, first, tall, ...wall,
      };
    } finally {
      signal.removeEventListener('abort', stop);
      await page?.close().catch(() => {});
      if (--this.#using === 0) this.#idle = setTimeout(() => void this.#shut(), IDLE_MS).unref();
    }
  }

  /** A page may not reach this computer or the home network, whatever it redirects to or embeds. */
  async #guard(page: Page): Promise<void> {
    const known = new Map<string, Promise<boolean>>();
    await page.setBypassServiceWorker(true);
    await page.setRequestInterception(true);
    page.on('request', (request) => {
      const address = request.url();
      if (/^(data|blob|about):/.test(address)) return void request.continue().catch(() => {});
      const url = new URL(address);
      let allowed = known.get(url.host);
      if (!allowed) known.set(url.host, (allowed = this.#check(url).then(() => true, () => false)));
      void allowed.then((ok) => (ok ? request.continue() : request.abort('blockedbyclient'))).catch(() => {});
    });
  }

  /** Opens a window for the person to sign in. What they sign in to stays in the studio's own profile. */
  async signIn(url: URL): Promise<void> {
    if (this.#window) throw new StoreError('invalid', 'The sign-in window is already open.');
    if (this.#using) throw new StoreError('invalid', 'A page is being read. Try again in a moment.');
    await this.#check(url);
    await this.#shut();
    const browser = await this.#launch(false);
    this.#window = browser;
    const keep = () => void browser.cookies().then((cookies) => this.#save(cookies)).catch(() => {});
    const timer = setInterval(keep, 1500);
    browser.once('disconnected', () => {
      clearInterval(timer);
      this.#window = null;
    });
    // Closing the last tab leaves some browsers running with nothing to show.
    browser.on('targetdestroyed', () => void browser.pages().then((pages) => (pages.length ? keep() : browser.close())).catch(() => {}));
    const page = (await browser.pages())[0] ?? (await browser.newPage());
    await page.goto(url.href, { waitUntil: 'domcontentloaded' }).catch(() => {});
  }

  /** The same sign-ins, in the form the video reader understands. */
  #save(cookies: Array<{ domain: string; path: string; secure: boolean; expires: number; name: string; value: string; httpOnly?: boolean }>): void {
    const rows = cookies.map((c) => [
      `${c.httpOnly ? '#HttpOnly_' : ''}${c.domain}`, c.domain.startsWith('.') ? 'TRUE' : 'FALSE', c.path, c.secure ? 'TRUE' : 'FALSE',
      Math.max(Math.floor(c.expires), 0), c.name, c.value,
    ].join('\t'));
    fs.writeFileSync(this.cookieFile, `# Netscape HTTP Cookie File\n${rows.join('\n')}\n`, { mode: 0o600 });
  }

  async #shut(): Promise<void> {
    const browser = this.#browser;
    this.#browser = null;
    if (this.#idle) clearTimeout(this.#idle);
    await browser?.then((b) => b.close()).catch(() => {});
  }

  async close(): Promise<void> {
    await this.#window?.close().catch(() => {});
    await this.#shut();
    await this.egress.close();
  }
}
