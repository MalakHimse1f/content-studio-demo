import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

export const studioUrl = (port: number) => `http://127.0.0.1:${port}`;

// SQLite releases the lock on exit, including after a crash. Keep it separate from studio.db
// so normal writes can continue while the process owns the data directory.
export function lockStudio(home: string): DatabaseSync | null {
  fs.mkdirSync(home, { recursive: true });
  const lock = new DatabaseSync(path.join(home, 'studio-launch.db'));
  try {
    lock.exec('BEGIN IMMEDIATE');
    return lock;
  } catch (error) {
    lock.close();
    if ((error as { errcode?: number }).errcode === 5) return null; // SQLITE_BUSY
    throw error;
  }
}

export function rememberPort(home: string, port: number) {
  fs.writeFileSync(path.join(home, 'studio-port'), `${port}\n`, { mode: 0o600 });
}

// The port file can survive a crash. Verify the existing page belongs to this data directory
// before opening it, and never send the local token to the service on the other end.
export async function existingStudio(home: string, requestedPort: number, wait: boolean) {
  const read = (name: string) => {
    try {
      return fs.readFileSync(path.join(home, name), 'utf8').trim();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
      throw error;
    }
  };
  const deadline = Date.now() + (wait ? 8000 : 0);
  do {
    const token = read('web-token');
    const ports = new Set([Number(read('studio-port')), requestedPort]);
    if (token) for (const port of ports) {
      if (!Number.isInteger(port) || port < 1 || port > 65535) continue;
      try {
        const response = await fetch(studioUrl(port), {
          method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(500),
        });
        const cookie = `studio_${port}=${token};`;
        if (response.ok && response.headers.getSetCookie().some((value) => value.startsWith(cookie))) return port;
      } catch {
        // Nothing answering on this port yet.
      }
    }
    if (!wait) break;
    await delay(200);
  } while (Date.now() < deadline);
  return null;
}

export function openStudio(port: number) {
  if (process.env.STUDIO_NO_BROWSER === '1') return;
  const url = studioUrl(port);
  const windows = process.platform === 'win32';
  const command = windows ? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'rundll32.exe') : '/usr/bin/open';
  const args = windows ? ['url.dll,FileProtocolHandler', url] : [url];
  const browser = spawn(command, args, { stdio: 'ignore', windowsHide: true });
  browser.once('error', () => console.log(`Open ${url} in your browser.`));
  browser.once('exit', (code) => {
    if (code !== 0) console.log(`Open ${url} in your browser.`);
  });
  browser.unref();
}
