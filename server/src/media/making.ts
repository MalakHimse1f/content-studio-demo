// The studio's own making: lettering set on pictures, graphics drawn from code, and the long jobs
// that turn them into video. Nothing here costs anything or leaves this computer.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Doc } from '@studio/shared/domain';
import { edgeWords, lostWords } from '@studio/shared/screen';
import { missingRecordings } from '@studio/shared/production';
import { aspectOf, cutInputs, cutMark, cutSettings, excerptLength, PIXELS, productionEdits, screenWords, shotMedia, slideBase, slideHtml, slotOf, unfilledShots, wordsHtml } from '@studio/shared/media';
import type { Actor } from '@studio/shared/protocol';
import type { Config } from '../config.ts';
import { now, StoreError, type Store } from '../store/store.ts';
import { runProcess } from '../util/proc.js';
import { redact } from '../util/redact.js';
import { ffmpeg, need } from '../research/tools.ts';
import type { ScreenPlan, ScreenReport } from './screen-run.ts';
import type { ScreenSettings } from './screen.ts';
import { continuitySheets, grab, joinShots, probeClip, seamSheet, sheetOf, spliceClips, type JoinShot } from './join.ts';
import type { Media } from './media.ts';
import { ChromeRenderer, type Renderer, type Size } from './render.ts';

const SYSTEM: Actor = { type: 'system' };
const MOST_HTML = 2_000_000;
const MOST_INLINE = 80 * 1024 * 1024;
export const MOST_SECONDS = 90;

export type MotionAsk = Size & {
  projectId: string | null; label: string; targets: string[]; html: string; seconds: number; fps: number; audio: string | null; look: number[]; htmlMedia?: string | undefined;
  /** Puts the finished video where it was asked for. */
  then?: (media: string) => Promise<void> | void;
};

type Running = { abort: AbortController; done: Promise<void> };

const RUNNER = fileURLToPath(new URL('./screen-run.ts', import.meta.url));

export type ScreenAsk = {
  projectId: string | null; label: string; targets: string[]; plate: string; recording: string; settings: ScreenSettings; device: 'phone' | 'laptop' | 'desktop';
  /** Takes the finished clip, before the job is marked done. */
  then: (done: { media: string; report: ScreenReport; looks: string[] }) => Promise<void> | void;
};

const graphicSources = (html: string, file?: string) => [...(file ? [file] : []), ...Array.from(html.matchAll(/media:(m_[0-9a-f]{24})/g), ([, id]) => id!)];

const fileName = (words: string, otherwise: string) => words.replace(/[^\w -]+/g, '').trim() || otherwise;

export class Making {
  #config: Config;
  #store: Store;
  #media: Media;
  readonly renderer: Renderer;
  #jobs = new Map<string, Running>();
  #line: Promise<unknown> = Promise.resolve();
  #settling = new Set<Promise<unknown>>();
  #closed = false;

  constructor(deps: { config: Config; store: Store; media: Media; renderer?: Renderer }) {
    this.#config = deps.config;
    this.#store = deps.store;
    this.#media = deps.media;
    this.renderer = deps.renderer ?? new ChromeRenderer();
    this.#recover();
  }

  /** Whether anything is being made right now. */
  busy(): boolean {
    return this.#jobs.size > 0 || this.#settling.size > 0;
  }

  /** Anything half made when the studio last closed is marked so, with a way to ask again. */
  #recover(): void {
    const jobs = this.#store.list('job').filter((j) => j.data.status === 'running');
    const versions = this.#store.list('version').filter((v) => v.data.making);
    if (!jobs.length && !versions.length) return;
    this.#store.write(SYSTEM, 'Marked interrupted making', (w) => {
      for (const job of jobs) w.update('job', job.id, { status: 'failed', error: 'The studio closed while this was being made.' });
      for (const version of versions) w.update('version', version.id, { making: false });
    });
  }

  /** A graphic as it can be drawn: files it names as media:ID are put inside it, since it can reach nothing. */
  inline(html: string): string {
    if (html.length > MOST_HTML) throw new StoreError('invalid', 'The graphic is over 2 MB of code. Put pictures in with media:ID instead of pasting them.');
    let size = 0;
    return html.replace(/media:(m_[0-9a-f]{24})/g, (_, id: string) => {
      const info = this.#media.get(id);
      if (/html|svg\+xml|^video\//.test(info.mime) && info.mime !== 'image/svg+xml') throw new StoreError('invalid', `${info.name}: a graphic can use pictures, fonts and drawings, not video or web pages.`);
      size += info.bytes;
      if (size > MOST_INLINE) throw new StoreError('invalid', 'The pictures in this graphic come to more than 80 MB.');
      const file = this.#media.file(id);
      if (!fs.existsSync(file)) {
        void this.#media.local(id).catch(() => {});
        throw new StoreError('conflict', `${info.name} is only in your backup just now. It is being fetched: try again in a moment.`);
      }
      return `data:${info.mime};base64,${fs.readFileSync(file).toString('base64')}`;
    });
  }

  async still(html: string, size: Size, name: string, htmlMedia?: string): Promise<{ media: string; issues: string[] }> {
    let issues: string[] = [];
    const picture = await this.renderer.still(this.inline(html), size, (found) => (issues = found));
    return { media: (await this.#media.add(picture, name, graphicSources(html, htmlMedia))).id, issues };
  }

  /**
   * Sets the words on every slide of a version that wants them and doesn't have them yet.
   * What changed while it was being drawn is left for the next pass.
   */
  async letter(versionId: string): Promise<void> {
    const version = this.#store.find('version', versionId);
    if (!version) return;
    const project = this.#store.find('project', version.data.projectId);
    const draft = version.data.draftId ? this.#store.find('draft', version.data.draftId) : null;
    if (!project || !draft || draft.data.video) return;
    const size = PIXELS[aspectOf(project.data, draft.data)];
    for (const item of version.data.items) {
      if (!item.typeset || !item.media || item.composed || !this.#media.find(item.media)?.mime.startsWith('image/')) continue;
      const first = draft.data.frames[0]?.id === item.frameId;
      const info = this.#media.get(item.media);
      const picture = `data:${info.mime};base64,${(await fs.promises.readFile(await this.#media.local(item.media))).toString('base64')}`;
      const typeface = version.data.typeface ?? '';
      const html = slideHtml({ picture, headline: item.headline, sub: item.sub, first, width: size.w, height: size.h, base: slideBase(draft.data.frames.length), typeface });
      const composed = (await this.#media.add(await this.renderer.still(html, { width: size.w, height: size.h }), `${draft.data.label}-slide.png`, [item.media])).id;
      if (this.#closed) return;
      this.#store.write(SYSTEM, 'Set the words on a slide', (w) => {
        const current = this.#store.find('version', versionId);
        if (!current || (current.data.typeface ?? '') !== typeface) return;
        const items = current.data.items.map((i) => (i.frameId === item.frameId && i.media === item.media && i.headline === item.headline && i.sub === item.sub ? { ...i, composed } : i));
        w.update('version', versionId, { items });
      });
    }
  }

  /** The same, without anyone waiting for it. A computer that can't draw leaves the picture and the words apart. */
  letterSoon(versionId: string): void {
    const work = this.#line.then(() => this.letter(versionId)).catch((error) => {
      if (!this.#closed) console.error('[making]', redact((error as Error).message));
    });
    this.#line = work;
    this.#settling.add(work);
    void work.finally(() => this.#settling.delete(work));
  }

  /** Starts a video drawn from code. */
  motion(actor: Actor, workspaceId: string, asked: MotionAsk): Doc<'job'> {
    const { width, height, seconds, fps } = asked;
    if (width % 2 || height % 2) throw new StoreError('invalid', 'Give an even width and height.');
    const html = this.inline(asked.html);
    if (asked.audio && !this.#media.get(asked.audio).mime.startsWith('audio/')) throw new StoreError('invalid', 'The sound has to be a sound file.');
    return this.#job(actor, workspaceId, { kind: 'render', projectId: asked.projectId, label: asked.label, targets: asked.targets }, 'Drawing was stopped.', async ({ dir, signal, progress }) => {
      const out = path.join(dir, 'video.mp4');
      // One line for each kind of trouble, from the first moment it shows.
      const issues = new Map<string, string>();
      const looked = await this.renderer.motion(html, {
        width, height, seconds, fps, audio: asked.audio ? await this.#media.local(asked.audio) : null, out, signal, look: asked.look, onProgress: progress,
        onIssues: (found) => { for (const line of found) if (!issues.has(line.slice(0, 20))) issues.set(line.slice(0, 20), line); },
      });
      signal.throwIfAborted();
      const result = (await this.#media.addFile(out, `${fileName(asked.label, 'motion')}.mp4`, [...graphicSources(asked.html, asked.htmlMedia), ...(asked.audio ? [asked.audio] : [])])).id;
      const looks: string[] = [];
      for (const [i, picture] of looked.entries()) looks.push((await this.#media.add(picture, `look-${i + 1}.jpg`, [result])).id);
      await asked.then?.(result);
      return { result, looks, issues: [...issues.values()].slice(0, 8) };
    });
  }

  /**
   * Starts joining a version's shots into its finished video, as they stand right now. What changes
   * while it runs shows afterwards as changed since the join.
   */
  join(actor: Actor, versionId: string, then: (joined: { media: string; mark: string; shotLengths: number[] }) => void): Doc<'job'> {
    const version = this.#store.get('version', versionId);
    const draft = this.#store.get('draft', version.data.draftId ?? '');
    const project = this.#store.get('project', version.data.projectId);
    const video = draft.data.video;
    if (!video) throw new StoreError('invalid', 'Only a video has shots to join.');
    const empty = unfilledShots(draft.data, version.data);
    if (empty.length) throw new StoreError('invalid', `${empty.length === 1 ? `Shot ${empty[0]!.number} is` : `Shots ${empty.map((e) => e.number).join(', ')} are`} still empty. Fill every shot, then join them.`);
    const missing = missingRecordings(draft.data, version.data);
    if (missing.length) throw new StoreError('invalid', `Choose a recording take for ${missing.map((s) => s.part || 'the requested shot').join(', ')} first.`);
    const size = PIXELS[video.aspect];
    const file = (id: string | null, kind: 'audio' | null = null) => {
      if (!id) return null;
      if (kind && !this.#media.get(id).mime.startsWith(`${kind}/`)) throw new StoreError('invalid', `${this.#media.get(id).name} is not a sound file.`);
      return this.#media.file(id);
    };
    const shots = video.shots.map((shot, i) => {
      const item = slotOf(version.data, shot.id);
      const set = cutSettings(draft.data, version.data, shot.id);
      const excerpt = version.data.edit.excerpts[shot.id];
      const sourceOnly = excerpt?.layout === 'source';
      const info = this.#media.get(shotMedia(version.data, shot.id)!);
      return {
        number: i + 1, id: shot.id, zoomIn: set.zoomIn, file: this.#media.file(info.id), still: info.mime.startsWith('image/'),
        from: sourceOnly ? excerpt.from : set.from, seconds: excerpt ? excerptLength(excerpt) : set.seconds,
        framing: sourceOnly ? 'whole' as const : set.framing, push: set.push,
        keepSound: excerpt ? excerpt.audio === (sourceOnly ? 'source' : 'host') : set.keepSound,
        exact: Boolean(excerpt),
        excerpt: excerpt?.layout === 'stacked' ? { file: this.#media.file(excerpt.media), from: excerpt.from, audio: excerpt.audio === 'source' } : undefined,
        sound: file(set.sound, 'audio'), words: set.words === 'off' ? '' : screenWords(item?.headline ?? shot.onScreen), at: set.words, fadeWords: video.style !== 'ugc',
      };
    });
    const edit = version.data.edit;
    const voice = file(edit.voice, 'audio');
    const music = edit.music ? { file: file(edit.music, 'audio')!, volume: edit.musicVolume, from: edit.musicFrom } : null;
    const production = productionEdits(draft.data, version.data);
    const cues = [
      ...production.cues.map((cue) => ({ ...cue, file: file(cue.media, 'audio')! })),
      ...video.shots.flatMap((shot) => {
        const take = edit.takes[shot.id];
        return take?.kind === 'voice' && shot.recording?.kind === 'voice'
          ? [{ file: file(take.media, 'audio')!, shotId: shot.id, at: 0, from: take.from, seconds: null, volume: 1, voice: true }]
          : [];
      }),
    ];
    const mark = cutMark(draft.data, version.data);
    const label = `Join ${version.data.label}`;
    const needed = cutInputs(draft.data, version.data);
    return this.#job(actor, version.workspaceId!, { kind: 'video', projectId: project.id, label, targets: [version.id, 'cut'] }, 'Joining was stopped.', async ({ dir, signal, progress }) => {
      for (const id of new Set(needed)) await this.#media.local(id);
      const ready: JoinShot[] = [];
      for (const [i, { words, at, ...shot }] of shots.entries()) {
        let picture: string | null = null;
        if (words && at !== 'off') {
          picture = path.join(dir, `words-${i}.png`);
          fs.writeFileSync(picture, await this.renderer.still(wordsHtml(draft.data, words, at, size.w, size.h), { width: size.w, height: size.h }, undefined, { clear: true }));
        }
        ready.push({ ...shot, words: picture });
        signal.throwIfAborted();
      }
      const out = path.join(dir, 'video.mp4');
      const joined = await joinShots({ width: size.w, height: size.h, shots: ready, voice, music, cues, captions: production.captions, dir, out, signal, onProgress: progress });
      const result = (await this.#media.addFile(out, `${fileName(`${project.data.title.slice(0, 60)} ${version.data.label}`, 'video')}.mp4`, needed)).id;
      const looks: string[] = [];
      for (const [i, sheet] of (await continuitySheets(out, joined.lengths, dir, signal)).entries()) looks.push((await this.#media.addFile(sheet, `rows-${i + 1}.jpg`, [result])).id);
      signal.throwIfAborted();
      then({ media: result, mark, shotLengths: joined.lengths });
      return { result, looks, issues: joined.notes.slice(0, 8) };
    });
  }

  /**
   * Lays a screen recording over the green screen of a clip, following it frame by frame. It runs in a
   * process of its own so the studio stays quick, and costs nothing.
   */
  screen(actor: Actor, workspaceId: string, ask: ScreenAsk): Doc<'job'> {
    for (const id of [ask.plate, ask.recording]) if (!this.#media.get(id).mime.startsWith('video/')) throw new StoreError('invalid', `${this.#media.get(id).name} is not a video.`);
    return this.#job(actor, workspaceId, { kind: 'video', projectId: ask.projectId, label: ask.label, targets: ask.targets }, 'Laying the recording was stopped.', async ({ dir, signal, progress }) => {
      const plate = await this.#media.local(ask.plate);
      const recording = await this.#media.local(ask.recording);
      const out = path.join(dir, 'screen.mp4');
      const reportFile = path.join(dir, 'report.json');
      const plan: ScreenPlan = { ffmpeg: need(ffmpeg(), 'ffmpeg'), ffprobe: 'ffprobe', plate, recording, out, report: reportFile, settings: ask.settings, device: ask.device };
      const planFile = path.join(dir, 'plan.json');
      fs.writeFileSync(planFile, JSON.stringify(plan));
      const ran = await runProcess({
        command: { file: process.execPath, prefixArgs: [] }, args: ['--no-warnings', RUNNER, planFile], cwd: dir, signal,
        onLine: (line) => { try { const said = JSON.parse(line) as { progress?: number }; if (typeof said.progress === 'number') progress(Math.min(0.95, said.progress * 0.95)); } catch { /* not a progress line */ } },
      });
      signal.throwIfAborted();
      if (ran.code !== 0 || !fs.existsSync(reportFile)) throw new StoreError('invalid', redact(ran.spawnError ?? (ran.stderr.trim().split(/\r?\n/).slice(-2).join(' ') || 'The recording couldn’t be laid over the clip.')).slice(0, 400));
      const report = JSON.parse(fs.readFileSync(reportFile, 'utf8')) as ScreenReport;
      const result = (await this.#media.addFile(out, `${fileName(ask.label, 'screen')}.mp4`, [ask.plate, ask.recording])).id;
      // Frames to check it by: spread over the whole clip, then around each stretch where the green was lost.
      const looks: string[] = [];
      const end = Math.max(0, report.seconds - 0.05);
      const spread = Array.from({ length: 8 }, (_, i) => Math.round(((end * i) / 7) * 100) / 100);
      const sheets: number[][] = [spread, ...report.lost.slice(0, 3).map((l) => [l.from - 0.2, l.from, (l.from + l.to) / 2, l.to - 0.04, l.to + 0.1].map((t) => Math.min(end, Math.max(0, Math.round(t * 100) / 100))))];
      for (const [n, moments] of sheets.entries()) {
        const files: string[] = [];
        for (const [i, t] of moments.entries()) { const f = path.join(dir, `l${n}-${i}.jpg`); await grab(out, t, f, signal); files.push(f); }
        const sheet = path.join(dir, `look-${n}.jpg`);
        await sheetOf(files, n === 0 ? 4 : 5, sheet, signal);
        looks.push((await this.#media.addFile(sheet, n === 0 ? 'screen-frames.jpg' : `green-lost-${n}.jpg`, [result])).id);
      }
      signal.throwIfAborted();
      await ask.then({ media: result, report, looks });
      const issues = [...report.lost.map((l) => lostWords(l, report.seconds, ask.device)), ...report.edges.map(edgeWords)];
      if (report.recordingEnds !== null) issues.push(`The recording runs out at ${report.recordingEnds.toFixed(1)} s and holds its last frame after that.`);
      return { result, looks, issues: issues.slice(0, 8) };
    });
  }

  /** Frames of a video the studio holds: at the moments asked for, or spread across it on one sheet. */
  async frames(id: string, ask: { at?: Array<number | 'first' | 'last'>; count: number }): Promise<{ frames: string[]; moments: Array<number | 'last'>; seconds: number }> {
    const info = this.#media.get(id);
    // A shot still waiting for footage holds a picture, and that is what there is to look at.
    if (info.mime.startsWith('image/')) return { frames: [id], moments: [], seconds: 0 };
    if (!info.mime.startsWith('video/')) throw new StoreError('invalid', `${info.name} is not a video.`);
    const file = await this.#media.local(id);
    const { duration } = await probeClip(file);
    const end = Math.max(0, duration - 0.05);
    const dir = fs.mkdtempSync(path.join(this.#config.workDir, 'frames-'));
    const signal = AbortSignal.timeout(120_000);
    try {
      const moments: Array<number | 'last'> = ask.at?.length
        ? ask.at.map((m) => (m === 'last' ? 'last' : m === 'first' ? 0 : Math.min(m, end)))
        : Array.from({ length: ask.count }, (_, i) => Math.round(((end * i) / Math.max(ask.count - 1, 1)) * 100) / 100);
      const files: string[] = [];
      for (const [i, moment] of moments.entries()) {
        const out = path.join(dir, `f-${i}.${ask.at?.length ? 'png' : 'jpg'}`);
        await grab(file, moment, out, signal);
        files.push(out);
      }
      let kept = files;
      if (!ask.at?.length) {
        kept = [];
        for (let first = 0; first < files.length; first += 16) {
          const out = path.join(dir, `sheet-${kept.length}.jpg`);
          await sheetOf(files.slice(first, first + 16), 4, out, signal);
          kept.push(out);
        }
      }
      const frames: string[] = [];
      for (const [i, f] of kept.entries()) frames.push((await this.#media.addFile(f, `frame-${i + 1}${path.extname(f)}`, [id])).id);
      return { frames, moments, seconds: duration };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /** Good stretches of clips the studio holds, joined into one, with a picture of every seam. */
  async splice(parts: Array<{ media: string; from: number; to?: number | undefined }>): Promise<{ media: string; seconds: number; seams: number[]; check: string; notes: string[] }> {
    const stretches = parts.map((p) => {
      const info = this.#media.get(p.media);
      if (!info.mime.startsWith('video/')) throw new StoreError('invalid', `${info.name} is not a video.`);
      return { id: p.media, file: this.#media.file(p.media), from: p.from, to: p.to ?? null };
    });
    for (const s of stretches) await this.#media.local(s.id);
    const dir = fs.mkdtempSync(path.join(this.#config.workDir, 'splice-'));
    const signal = AbortSignal.timeout(300_000);
    try {
      const out = path.join(dir, 'patched.mp4');
      const done = await spliceClips(stretches, dir, out, signal);
      const media = (await this.#media.addFile(out, 'patched.mp4', stretches.map((part) => part.id))).id;
      const check = await this.#media.addFile(await seamSheet(out, done.seams, dir, signal), 'seams.jpg', [media]);
      return { media, ...done, check: check.id };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /** A long piece of making. One runs at a time, and it can be stopped. */
  #job(
    actor: Actor, workspaceId: string, about: { kind: 'render' | 'video'; projectId: string | null; label: string; targets: string[] }, stopped: string,
    work: (run: { dir: string; signal: AbortSignal; progress: (done: number) => void }) => Promise<{ result: string; looks: string[]; issues: string[] }>,
  ): Doc<'job'> {
    const job = this.#store.write(actor, about.kind === 'video' ? `Started “${about.label}”` : `Started drawing “${about.label}”`, (w) => w.create('job', { ...about, status: 'running', progress: 0, startedAt: now() }, { workspaceId }));
    const abort = new AbortController();
    const set = (patch: Record<string, unknown>) => {
      if (this.#closed || !this.#store.find('job', job.id)) return abort.abort();
      this.#store.write(SYSTEM, 'Making a video', (w) => w.update('job', job.id, patch as never));
    };
    const dir = path.join(this.#config.workDir, `make-${job.id}`);
    const run = async () => {
      try {
        abort.signal.throwIfAborted();
        fs.mkdirSync(dir, { recursive: true });
        const made = await work({ dir, signal: abort.signal, progress: (done) => set({ progress: Math.round(done * 100) / 100 }) });
        set({ status: 'done', progress: 1, ...made });
      } catch (error) {
        const problem = abort.signal.aborted ? stopped : redact((error as Error).message).slice(0, 600);
        set({ status: 'failed', error: problem });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        this.#jobs.delete(job.id);
      }
    };
    const done = this.#line.then(run);
    this.#line = done.catch(() => {});
    this.#jobs.set(job.id, { abort, done });
    return job;
  }

  async wait(id: string, ms: number): Promise<Doc<'job'>> {
    const running = this.#jobs.get(id);
    if (running) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([running.done, new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
      clearTimeout(timer);
    }
    return this.#store.get('job', id);
  }

  stop(id: string): void {
    this.#jobs.get(id)?.abort.abort();
  }

  /** Resolves when the lettering asked for so far is done. */
  async settled(): Promise<void> {
    await Promise.all(this.#settling);
  }

  async close(): Promise<void> {
    this.#closed = true;
    for (const job of this.#jobs.values()) job.abort.abort();
    await this.#line.catch(() => {});
    await this.renderer.close();
  }
}
