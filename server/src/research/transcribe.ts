// What was said: from the captions a site offers, or by listening with speech-to-text on this computer.
import fs from 'node:fs';
import path from 'node:path';

import type { Config } from '../config.ts';
import { StoreError } from '../store/store.ts';
import { runProcess } from '../util/proc.js';
import { venvPython } from './tools.ts';

export type Line = { t: number; text: string };

const seconds = (stamp: string) => stamp.replace(',', '.').split(':').reduce((total, part) => total * 60 + Number(part), 0);

/** Reads a WebVTT caption file. Automatic captions repeat each line as it scrolls; each is kept once. */
export function parseVtt(vtt: string): Line[] {
  const lines: Line[] = [];
  let seen: string[] = [];
  for (const block of vtt.replace(/\r/g, '').split(/\n{2,}/)) {
    const rows = block.split('\n');
    const at = rows.findIndex((r) => r.includes('-->'));
    if (at < 0) continue;
    const start = seconds(rows[at]!.split('-->')[0]!.trim());
    const said = rows.slice(at + 1)
      .map((r) => r.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, '’').replace(/&quot;/g, '"').trim())
      .filter(Boolean);
    const fresh = said.filter((r) => !seen.includes(r));
    seen = said;
    if (fresh.length && Number.isFinite(start)) lines.push({ t: Math.round(start * 100) / 100, text: fresh.join(' ').slice(0, 1000) });
  }
  return lines.slice(0, 2000);
}

const LISTEN = `
import json, sys, wave
import numpy
from faster_whisper import WhisperModel

# ffmpeg already made this 16 kHz mono, so it is read directly rather than through another audio library.
with wave.open(sys.argv[1], "rb") as source:
    sound = numpy.frombuffer(source.readframes(source.getnframes()), numpy.int16).astype(numpy.float32) / 32768.0

def listen(device, kind):
    model = WhisperModel("small", device=device, compute_type=kind, download_root=sys.argv[2])
    segments, _ = model.transcribe(sound, vad_filter=True)
    return [{"t": round(s.start, 2), "text": s.text.strip()} for s in segments]

try:
    said = listen("cuda", "float16")
except Exception:
    said = listen("cpu", "int8")
sys.stdout.reconfigure(encoding="utf-8")
print("RESULT " + json.dumps(said, ensure_ascii=False))
`;

export async function listen(config: Config, sound: string, signal: AbortSignal): Promise<Line[]> {
  const dir = path.join(config.home, 'venv');
  const script = path.join(dir, 'listen.py');
  fs.writeFileSync(script, LISTEN);
  let said: Line[] | null = null;
  const result = await runProcess({
    command: { file: venvPython(config), prefixArgs: [] },
    args: ['-I', script, sound, path.join(dir, 'models')],
    cwd: dir,
    signal,
    maxLineBytes: 8 * 1024 * 1024,
    onLine: (line: string) => {
      if (line.startsWith('RESULT ')) said = JSON.parse(line.slice(7));
    },
  });
  signal.throwIfAborted();
  if (!said) throw new StoreError('invalid', `Speech-to-text failed. ${result.stderr.trim().split('\n').pop()?.slice(0, 200) ?? ''}`);
  return (said as Line[]).filter((l) => l.text).slice(0, 2000);
}
