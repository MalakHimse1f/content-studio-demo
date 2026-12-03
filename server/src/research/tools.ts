// The programs research relies on, found on this computer. Nothing here is bundled with the studio.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { Config } from '../config.ts';
import { StoreError } from '../store/store.ts';
import { resolveCommand, runProcess, type Command } from '../util/proc.js';

export type ToolStatus = {
  video: boolean;
  frames: boolean;
  browser: boolean;
  /** Turns speech into text for videos that have no captions. */
  transcription: 'ready' | 'installing' | 'missing' | 'no_python';
  /** What to run to get whatever is missing. */
  fix: Array<{ what: string; command: string }>;
};

const WINDOWS = process.platform === 'win32';

export const ytdlp = () => resolveCommand('yt-dlp');
export const ffmpeg = () => resolveCommand('ffmpeg');
export const python = () => resolveCommand(WINDOWS ? 'python' : 'python3') ?? resolveCommand('python');

export function browserPath(): string | null {
  if (process.env.STUDIO_BROWSER) return process.env.STUDIO_BROWSER;
  const roots = WINDOWS
    ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter((r): r is string => Boolean(r))
    : [];
  const candidates = WINDOWS
    ? roots.flatMap((root) => [path.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')])
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
      : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return candidates.find((file) => fs.existsSync(file)) ?? null;
}

/** The studio's own Python, so installing transcription touches nothing else on the computer. */
export const venvPython = (config: Config) => path.join(config.home, 'venv', WINDOWS ? 'Scripts/python.exe' : 'bin/python');
const readyMark = (config: Config) => path.join(config.home, 'venv', 'transcription-ready');
export const canTranscribe = (config: Config) => fs.existsSync(readyMark(config)) && fs.existsSync(venvPython(config));

export function need(command: Command | null, name: string): Command {
  if (!command) throw new StoreError('invalid', `${name} is not installed on this computer, so this can't be read.`);
  return command;
}

const INSTALL = WINDOWS
  ? { 'yt-dlp': 'winget install yt-dlp.yt-dlp', ffmpeg: 'winget install Gyan.FFmpeg', Chrome: 'winget install Google.Chrome', Python: 'winget install Python.Python.3.13' }
  : { 'yt-dlp': 'brew install yt-dlp', ffmpeg: 'brew install ffmpeg', Chrome: 'brew install --cask google-chrome', Python: 'brew install python' };

export class Tools {
  #config: Config;
  #installing: Promise<void> | null = null;
  constructor(config: Config) {
    this.#config = config;
  }

  status(): ToolStatus {
    const found = { video: Boolean(ytdlp()), frames: Boolean(ffmpeg()), browser: Boolean(browserPath()) };
    const transcription = this.#installing ? 'installing' : canTranscribe(this.#config) ? 'ready' : python() ? 'missing' : 'no_python';
    const fix = [
      !found.video && { what: 'yt-dlp', command: INSTALL['yt-dlp'] },
      !found.frames && { what: 'ffmpeg', command: INSTALL.ffmpeg },
      !found.browser && { what: 'Chrome', command: INSTALL.Chrome },
      transcription === 'no_python' && { what: 'Python', command: INSTALL.Python },
    ].filter((f): f is { what: string; command: string } => Boolean(f));
    return { ...found, transcription, fix };
  }

  /** Installs speech-to-text into the studio's folder. Takes a few minutes and about 300 MB. */
  installTranscription(): Promise<void> {
    this.#installing ??= this.#install().finally(() => (this.#installing = null));
    return this.#installing;
  }

  async #install(): Promise<void> {
    const system = need(python(), 'Python');
    const venv = path.join(this.#config.home, 'venv');
    const run = async (command: Command, args: string[], what: string) => {
      const result = await runProcess({ command, args, cwd: this.#config.home, signal: AbortSignal.timeout(20 * 60_000) });
      if (result.code !== 0) throw new StoreError('invalid', `${what} failed. ${(result.spawnError ?? result.stderr).trim().split('\n').slice(-3).join(' ').slice(0, 400)}`);
    };
    await run(system, ['-m', 'venv', venv], 'Setting up Python');
    const own: Command = { file: venvPython(this.#config), prefixArgs: [] };
    await run(own, ['-m', 'pip', 'install', '--disable-pip-version-check', 'faster-whisper'], 'Installing speech-to-text');
    await run(own, ['-c', 'import faster_whisper'], 'Checking speech-to-text');
    fs.writeFileSync(readyMark(this.#config), '');
  }
}
