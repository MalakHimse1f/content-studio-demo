// Where the studio keeps its data, and the secrets that guard it.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type Config = {
  home: string;
  database: string;
  mediaDir: string;
  workDir: string;
  webDir: string;
  port: number;
  /** Given to the studio's own web page. */
  webToken: string;
  /** Given to agents the user connects from outside the app. */
  agentToken: string;
};

function secret(home: string, name: string): string {
  const file = path.join(home, name);
  try {
    const value = fs.readFileSync(file, 'utf8').trim();
    if (value.length >= 32) return value;
  } catch {
    // first start
  }
  const value = randomBytes(24).toString('hex');
  fs.writeFileSync(file, value, { mode: 0o600 });
  return value;
}

export function studioHome(override?: string): string {
  return path.resolve(override ?? process.env.STUDIO_HOME ?? path.join(os.homedir(), '.content-studio'));
}

export function loadConfig(overrides: { home?: string; port?: number } = {}): Config {
  const home = studioHome(overrides.home);
  const mediaDir = path.join(home, 'media');
  const workDir = path.join(home, 'work');
  for (const dir of [home, mediaDir, workDir]) fs.mkdirSync(dir, { recursive: true });
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  return {
    home,
    database: path.join(home, 'studio.db'),
    mediaDir,
    workDir,
    webDir: path.join(root, 'web', 'dist'),
    port: overrides.port ?? Number(process.env.STUDIO_PORT ?? 4317),
    webToken: secret(home, 'web-token'),
    agentToken: secret(home, 'agent-token'),
  };
}
