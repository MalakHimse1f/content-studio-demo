// The studio's tools over stdio, for agents that can't use MCP over HTTP (Antigravity's ACP server,
// and outside agents that prefer a command). Relays JSON-RPC untouched, as T3 Code's ACP bridge does.
// Usage: STUDIO_MCP_URL=… STUDIO_MCP_KEY=… node bridge.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';

const home = process.env.STUDIO_HOME ?? path.join(os.homedir(), '.content-studio');
const url = process.env.STUDIO_MCP_URL ?? `http://127.0.0.1:${process.env.STUDIO_PORT ?? 4317}/mcp?agent=${encodeURIComponent(process.env.STUDIO_AGENT_NAME ?? 'outside agent')}`;
const key = process.env.STUDIO_MCP_KEY ?? (() => {
  try {
    return fs.readFileSync(path.join(home, 'agent-token'), 'utf8').trim();
  } catch {
    return '';
  }
})();

const write = (message: unknown) => process.stdout.write(`${JSON.stringify(message)}\n`);

async function relay(message: { id?: unknown; method?: string }) {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${key}` },
      body: JSON.stringify(message),
    });
    if (message.id === undefined) return void (await response.body?.cancel());
    const text = await response.text();
    if (!response.ok) {
      let detail = text;
      try {
        detail = JSON.parse(text).error ?? text;
      } catch {
        // keep the text
      }
      return write({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: `Content Studio: ${detail}` } });
    }
    write(JSON.parse(text));
  } catch (error) {
    if (message.id !== undefined) write({ jsonrpc: '2.0', id: message.id, error: { code: -32000, message: `Content Studio is not reachable at ${new URL(url).host}. Is it running? (${(error as Error).message})` } });
  }
}

let pending = 0;
let ended = false;
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  pending++;
  void relay(message).finally(() => {
    pending--;
    if (ended && pending === 0) process.exit(0);
  });
}).on('close', () => {
  ended = true;
  if (pending === 0) process.exit(0);
});
