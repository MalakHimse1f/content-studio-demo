// Draws graphics that were made in code: a web page becomes a still picture or a video, on this
// computer, for nothing. It uses a throwaway browser with no sign-ins and no way out to the network,
// because the page was written by an agent that may have read anything.
import path from 'node:path';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

import { browserPath, ffmpeg, need } from '../research/tools.ts';
import { StoreError } from '../store/store.ts';
import { killTree, spawnCommand } from '../util/proc.js';
import { redact } from '../util/redact.js';

export type Size = { width: number; height: number };
export type Motion = Size & {
  seconds: number;
  fps: number;
  /** A sound file to lay under it. */
  audio?: string | null;
  out: string;
  signal: AbortSignal;
  onProgress: (done: number) => void;
  /** Moments, in seconds, to hand back as pictures so the maker can check them. */
  look: number[];
  /** Told what a person would catch at those moments. */
  onIssues?: (issues: string[]) => void;
};

export type Renderer = {
  still(html: string, size: Size, onIssues?: (issues: string[]) => void, options?: { clear?: boolean }): Promise<Buffer>;
  motion(html: string, motion: Motion): Promise<Buffer[]>;
  /** Which of these font families a graphic can use on this computer. */
  fonts(families: readonly string[]): Promise<string[]>;
  close(): Promise<void>;
};

const IDLE_MS = 30_000;
const STEP_MS = 30_000;

/** Runs inside the page, so it stands alone: puts every animation at one moment. */
async function seek(seconds: number) {
  const page = window as unknown as { __held?: Set<Animation>; seek?: (s: number) => unknown };
  const held = (page.__held ??= new Set<Animation>());
  for (const animation of document.getAnimations()) {
    if (held.has(animation)) continue;
    animation.pause();
    held.add(animation);
  }
  for (const animation of held) animation.currentTime = seconds * 1000;
  for (const svg of document.querySelectorAll('svg')) {
    if (svg.ownerSVGElement) continue;
    svg.pauseAnimations();
    svg.setCurrentTime(seconds);
  }
  if (typeof page.seek === 'function') await page.seek(seconds);
  await new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted)));
}

/** Families worth asking after: what Windows and macOS ship, and free ones people commonly add. */
export const KNOWN_FONTS = [
  'Arial', 'Arial Black', 'Arial Narrow', 'Bahnschrift', 'Book Antiqua', 'Bookman Old Style', 'Calibri', 'Cambria', 'Candara', 'Century Gothic', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel', 'Courier New',
  'Franklin Gothic Medium', 'Garamond', 'Georgia', 'Impact', 'Ink Free', 'Lucida Sans Unicode', 'Palatino Linotype', 'Rockwell', 'Segoe Print', 'Segoe Script', 'Segoe UI', 'Sitka Text', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
  'American Typewriter', 'Avenir', 'Avenir Next', 'Baskerville', 'Bodoni 72', 'Charter', 'Chalkboard', 'Cochin', 'Copperplate', 'Didot', 'Futura', 'Geneva', 'Gill Sans', 'Helvetica', 'Helvetica Neue', 'Hoefler Text', 'Iowan Old Style', 'Marker Felt', 'Menlo', 'New York', 'Optima', 'Palatino', 'SF Pro Display',
  'Alegreya', 'Anton', 'Archivo', 'Bebas Neue', 'Bitter', 'Cabin', 'Caveat', 'Cormorant Garamond', 'Crimson Text', 'DM Sans', 'DM Serif Display', 'EB Garamond', 'Fira Sans', 'Fraunces', 'IBM Plex Mono', 'IBM Plex Sans', 'IBM Plex Serif', 'Inter', 'JetBrains Mono', 'Karla', 'Lato', 'Libre Baskerville', 'Libre Franklin', 'Lora', 'Manrope', 'Merriweather', 'Montserrat', 'Noto Sans', 'Noto Serif', 'Nunito', 'Open Sans', 'Oswald', 'Outfit', 'Playfair Display', 'Poppins', 'PT Sans', 'PT Serif', 'Raleway', 'Roboto', 'Roboto Slab', 'Rubik', 'Source Sans 3', 'Source Serif 4', 'Space Grotesk', 'Work Sans',
] as const;

/** Runs inside the page: a family is there when it changes the width of the same words over two different fallbacks. */
function installed(families: string[]) {
  const pen = document.createElement('canvas').getContext('2d')!;
  const wide = (font: string) => ((pen.font = `72px ${font}`), pen.measureText('Handgloves & ampersands 0123456789 WMilqg').width);
  const bare = ['monospace', 'serif'].map((fallback) => [fallback, wide(fallback)] as const);
  return families.filter((family) => bare.some(([fallback, width]) => wide(`"${family}", ${fallback}`) !== width));
}

/**
 * Runs inside the page, so it stands alone: what a person would catch on a phone. Type too small to
 * read, a stripe down one side of a box, and on tall video, words where the app puts its own.
 */
function inspect() {
  const floor = (32 * Math.min(innerWidth, innerHeight)) / 1080;
  const shown = (element: Element) => {
    for (let e: Element | null = element; e; e = e.parentElement) {
      const style = getComputedStyle(e);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.2) return false;
    }
    return true;
  };
  const quote = (all: string[]) => `${all.slice(0, 4).join(', ')}${all.length > 4 ? ` and ${all.length - 4} more` : ''}`;
  const small = new Map<string, number>();
  const covered = new Set<string>();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const words = node.textContent!.replace(/\s+/g, ' ').trim();
    const element = node.parentElement;
    if (!words || !element || element.closest('script,style,title') || !shown(element)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const line = range.getClientRects()[0];
    if (!line || !line.height || line.bottom <= 0 || line.top >= innerHeight || line.right <= 0 || line.left >= innerWidth) continue;
    // A line of type stands about 1.2 times its size, however the page scaled it.
    const size = line.height / 1.2;
    const named = `“${words.slice(0, 30)}”`;
    if (size < floor * 0.92) small.set(named, Math.round(size));
    if (innerHeight / innerWidth > 1.5 && (line.top < innerHeight * 0.12 || line.bottom > innerHeight * 0.8)) covered.add(named);
  }
  const bare = (color: string) => color === 'transparent' || color === 'rgba(0, 0, 0, 0)';
  let striped = 0;
  for (const element of document.body.querySelectorAll('*')) {
    if (!(element instanceof HTMLElement) || !shown(element)) continue;
    const box = element.getBoundingClientRect();
    if (box.height < floor * 1.5) continue;
    const style = getComputedStyle(element);
    const left = parseFloat(style.borderLeftWidth);
    if (left >= 3 && style.borderLeftStyle !== 'none' && !bare(style.borderLeftColor) && box.width > left * 20
      && parseFloat(style.borderTopWidth) < left / 2 && parseFloat(style.borderRightWidth) < left / 2) striped++;
    for (const which of ['::before', '::after']) {
      const mark = getComputedStyle(element, which);
      const wide = parseFloat(mark.width);
      if (mark.content !== 'none' && mark.position === 'absolute' && parseFloat(mark.left) === 0 && wide >= 3 && wide <= floor * 0.6
        && parseFloat(mark.height) >= box.height * 0.6 && box.width > wide * 20 && !bare(mark.backgroundColor)) striped++;
    }
    const host = element.parentElement && element.parentElement !== document.body ? element.parentElement.getBoundingClientRect() : null;
    if (host && box.width >= 3 && box.width <= floor * 0.6 && box.height >= host.height * 0.6 && Math.abs(box.left - host.left) <= 2
      && host.width > box.width * 20 && !bare(style.backgroundColor)) striped++;
  }
  const found: string[] = [];
  if (small.size) found.push(`Type too small for a phone (nothing under ${Math.round(floor)}px): ${quote([...small].map(([words, size]) => `${words} is about ${size}px`))}.`.slice(0, 400));
  if (striped) found.push(`A coloured stripe runs down one side of ${striped === 1 ? 'a box' : `${striped} boxes`}. Take it off.`);
  if (covered.size) found.push(`Words where the app puts its own buttons and captions (top 12%, bottom 20%): ${quote([...covered])}.`.slice(0, 400));
  return found;
}

export class ChromeRenderer implements Renderer {
  #browser: Promise<Browser> | null = null;
  #using = 0;
  #idle: NodeJS.Timeout | null = null;
  /** A page failed while others were drawing; the browser is replaced once they are done. */
  #spoiled = false;

  async #open(): Promise<Browser> {
    const executablePath = browserPath();
    if (!executablePath) throw new StoreError('invalid', 'No Chrome or Edge was found on this computer, so graphics can’t be drawn.');
    const browser = await puppeteer.launch({
      executablePath, headless: true, protocolTimeout: STEP_MS,
      args: [
        '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars', '--force-color-profile=srgb',
        // Nothing leaves this computer: a proxy that isn't there, no names, no side doors.
        '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND', '--disable-quic',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      ],
    });
    // A drawing saves nothing on this computer by itself.
    const control = await browser.target().createCDPSession();
    await control.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    return browser;
  }

  async #page<T>(html: string, size: Size, work: (page: Page) => Promise<T>): Promise<T> {
    if (this.#idle) clearTimeout(this.#idle);
    this.#using++;
    let page: Page | null = null;
    try {
      this.#browser ??= this.#open();
      const browser = await this.#browser.catch((error) => {
        this.#browser = null;
        throw error;
      });
      page = await browser.newPage();
      await page.setViewport({ width: size.width, height: size.height });
      await page.setRequestInterception(true);
      page.on('request', (request) => void (/^(data|blob|about):/.test(request.url()) ? request.continue() : request.abort('blockedbyclient')).catch(() => {}));
      page.on('dialog', (dialog) => void dialog.dismiss().catch(() => {}));
      await page.setContent(html, { waitUntil: 'load', timeout: STEP_MS });
      await page.evaluate(async () => {
        await document.fonts.ready;
        await Promise.all([...document.images].map((image) => image.decode().catch(() => {})));
      });
      return await work(page);
    } catch (error) {
      if (error instanceof StoreError) throw error;
      // A page that never answers can take its browser with it. Others sharing it are left to finish.
      if (this.#using === 1) await this.#shut(true);
      else this.#spoiled = true;
      throw new StoreError('invalid', `The graphic couldn’t be drawn. ${redact((error as Error).message).split('\n')[0]!.slice(0, 200)}`);
    } finally {
      await Promise.race([page?.close().catch(() => {}), new Promise((given) => setTimeout(given, 5_000).unref())]);
      if (--this.#using === 0) {
        if (this.#spoiled) await this.#shut(true);
        else this.#idle = setTimeout(() => void this.#shut(false), IDLE_MS).unref();
      }
    }
  }

  still(html: string, size: Size, onIssues?: (issues: string[]) => void, options?: { clear?: boolean }): Promise<Buffer> {
    return this.#page(html, size, async (page) => {
      if (onIssues) onIssues(await page.evaluate(inspect));
      return Buffer.from(await page.screenshot({ type: 'png', omitBackground: options?.clear ?? false }));
    });
  }

  fonts(families: readonly string[]): Promise<string[]> {
    return this.#page('<!doctype html><meta charset="utf-8">', { width: 400, height: 400 }, (page) => page.evaluate(installed, [...families]));
  }

  motion(html: string, motion: Motion): Promise<Buffer[]> {
    const program = need(ffmpeg(), 'ffmpeg');
    const { width, height, fps, seconds, out, audio, signal, onProgress, look, onIssues } = motion;
    const total = Math.max(1, Math.round(seconds * fps));
    const wanted = new Set(look.map((s) => Math.min(total - 1, Math.max(0, Math.round(s * fps)))));
    return this.#page(html, { width, height }, async (page) => {
      const args = [
        '-y', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(fps), '-i', '-',
        ...(audio ? ['-i', audio, '-af', 'apad', '-c:a', 'aac', '-b:a', '192k'] : []),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-t', String(total / fps), '-movflags', '+faststart', out,
      ];
      const encoder = spawnCommand(program, args, { cwd: path.dirname(out) });
      encoder.stdout.resume();
      let said = '';
      encoder.stderr.on('data', (chunk) => (said = (said + chunk).slice(-1500)));
      encoder.stdin.on('error', () => {});
      const finished = new Promise<number | null>((done, failed) => {
        encoder.once('error', failed);
        encoder.once('close', done);
      });
      const looked: Buffer[] = [];
      try {
        for (let frame = 0; frame < total; frame++) {
          signal.throwIfAborted();
          await page.evaluate(seek, frame / fps);
          const picture = Buffer.from(await page.screenshot({ type: 'jpeg', quality: 94 }));
          if (wanted.has(frame)) {
            looked.push(picture);
            if (onIssues) onIssues(await page.evaluate(inspect));
          }
          if (encoder.exitCode !== null) break;
          if (!encoder.stdin.write(picture)) await Promise.race([new Promise((drained) => encoder.stdin.once('drain', drained)), finished]);
          if (frame % fps === 0) onProgress(frame / total);
        }
        encoder.stdin.end();
        if ((await finished) !== 0) throw new StoreError('invalid', `The video couldn’t be written. ${redact(said).slice(-300)}`);
        return looked;
      } finally {
        if (encoder.exitCode === null) await killTree(encoder);
      }
    });
  }

  async #shut(broken: boolean): Promise<void> {
    const browser = this.#browser;
    this.#browser = null;
    this.#spoiled = false;
    if (this.#idle) clearTimeout(this.#idle);
    await browser?.then((b) => {
      if (broken) b.process()?.kill();
      return b.close();
    }).catch(() => {});
  }

  close(): Promise<void> {
    return this.#shut(false);
  }
}
