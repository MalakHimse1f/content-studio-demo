import os from 'node:os';

import { resolveCommand, runProcess } from '../util/proc.js';

/** An async queue an agent SDK can read from for as long as a conversation lasts. */
export class Queue<T> implements AsyncIterable<T> {
  #items: T[] = [];
  #waiting: Array<(r: IteratorResult<T>) => void> = [];
  #closed = false;

  push(item: T): void {
    const next = this.#waiting.shift();
    if (next) next({ value: item, done: false });
    else this.#items.push(item);
  }

  close(): void {
    this.#closed = true;
    for (const next of this.#waiting.splice(0)) next({ value: undefined, done: true });
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.#items.shift();
        if (item !== undefined) return Promise.resolve({ value: item, done: false });
        if (this.#closed) return Promise.resolve({ value: undefined, done: true });
        return new Promise((resolve) => this.#waiting.push(resolve));
      },
    };
  }
}

export async function commandVersion(name: string): Promise<string> {
  const command = resolveCommand(name);
  if (!command) return '';
  let text = '';
  await runProcess({ command, args: ['--version'], cwd: os.tmpdir(), signal: AbortSignal.timeout(15_000), onLine: (l: string) => (text += `${l}\n`) });
  return /\d+\.\d+\.\d+[\w.-]*/.exec(text)?.[0] ?? '';
}
