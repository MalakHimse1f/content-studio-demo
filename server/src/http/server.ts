// The local web server. Listens on this computer only, and only answers its own page and agents with a key.
import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { WebSocketServer } from 'ws';

import type { ServerEvent, Snapshot } from '@studio/shared/protocol';
import type { Backup } from '../backup/backup.ts';
import type { Config } from '../config.ts';
import { buildMcpServer, handleMcp } from '../mcp/server.ts';
import type { Tokens } from '../mcp/tokens.ts';
import { MAX_MEDIA_BYTES } from '../media/media.ts';
import type { Registry, Services } from '../ops/registry.ts';
import { StoreError } from '../store/store.ts';
import { inside } from '../util/paths.ts';
import type { Hub } from './hub.ts';

const STATIC_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon',
};
const MAX_JSON = 2 * 1024 * 1024;

export type HttpDeps = {
  config: Config;
  services: Services;
  registry: Registry;
  tokens: Tokens;
  hub: Hub;
  snapshot: () => Snapshot;
  /** Extra routes under /api, tried first. */
  routes: Map<string, (body: any) => Promise<unknown> | unknown>;
};

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'That is too large.');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(request: IncomingMessage): Promise<unknown> {
  const bytes = await readBody(request, MAX_JSON);
  if (!bytes.length) return {};
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request was not valid JSON.');
  }
}

function send(response: ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(data);
}

function cookie(request: IncomingMessage, name: string): string {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return '';
}

function serveFile(request: IncomingMessage, response: ServerResponse, file: string, type: string, cache: string, extra: Record<string, string> = {}): void {
  const size = fs.statSync(file).size;
  const headers: Record<string, string | number> = { 'content-type': type, 'cache-control': cache, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', ...extra };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      response.writeHead(416, { 'content-range': `bytes */${size}` });
      response.end();
      return;
    }
    response.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(response);
    return;
  }
  response.writeHead(200, { ...headers, 'content-length': size });
  if (request.method === 'HEAD') response.end();
  else fs.createReadStream(file).pipe(response);
}

/** A file held only in backup, passed straight through without putting it back on disk. */
async function serveAway(request: IncomingMessage, response: ServerResponse, backup: Backup, id: string, type: string, extra: Record<string, string>): Promise<void> {
  const method = request.method === 'HEAD' ? 'HEAD' : 'GET';
  const range = /^bytes=(\d+-\d*|-\d+)$/.test(request.headers.range ?? '') ? request.headers.range : undefined;
  const got = await backup.read(id, method, range).catch((error: Error & { status?: number }) => {
    throw new HttpError(error.status === 416 ? 416 : 502, `That file is only in your backup. ${error.message}`);
  });
  const headers: Record<string, string> = { 'content-type': type, 'cache-control': 'private, max-age=3600', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', ...extra };
  for (const name of ['content-length', 'content-range']) {
    const value = got.headers.get(name);
    if (value) headers[name] = value;
  }
  response.writeHead(got.status === 206 ? 206 : 200, headers);
  if (method === 'HEAD' || !got.body) response.end();
  else await pipeline(Readable.fromWeb(got.body as never), response).catch(() => response.destroy());
}

export function createHttpServer(deps: HttpDeps) {
  const { config, services, registry, tokens, hub } = deps;
  let port = config.port;

  const hosts = () => [`127.0.0.1:${port}`, `localhost:${port}`];
  const goodHost = (request: IncomingMessage) => hosts().includes(request.headers.host ?? '');
  const goodOrigin = (request: IncomingMessage) => {
    const origin = request.headers.origin;
    return !origin || hosts().some((h) => origin === `http://${h}`) || (process.env.STUDIO_DEV_ORIGIN !== undefined && origin === process.env.STUDIO_DEV_ORIGIN);
  };
  const signedIn = (request: IncomingMessage) => cookie(request, `studio_${port}`) === config.webToken;

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    // A different Host means a web page elsewhere is trying to reach this server by a trick of DNS.
    if (!goodHost(request) || !goodOrigin(request)) throw new HttpError(403, 'This server only answers its own page.');
    const url = new URL(request.url ?? '/', `http://${request.headers.host}`);
    const route = url.pathname;

    if (route === '/mcp') {
      const bearer = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1] ?? url.searchParams.get('key') ?? '';
      const name = url.searchParams.get('agent') ?? '';
      const workspaceId = url.searchParams.get('workspace');
      if (!tokens.resolve(bearer, name, workspaceId)) throw new HttpError(401, 'A studio agent key is needed.');
      if (request.method !== 'POST') {
        response.writeHead(405, { allow: 'POST' });
        response.end();
        return;
      }
      const body = await readJson(request);
      const server = buildMcpServer(registry, services, () => {
        const caller = tokens.resolve(bearer, name, workspaceId);
        if (!caller) throw new Error('This agent session has ended.');
        return caller;
      }, (tool, caller) => {
        if (caller.actor.type === 'outside') hub.publish({ type: 'outside', name: caller.actor.name, at: Date.now(), tool });
      });
      await handleMcp(request, response, server, body);
      return;
    }

    if (route.startsWith('/api/') || route.startsWith('/media/')) {
      if (!signedIn(request)) throw new HttpError(401, 'Open the studio page first.');
    }

    if (route.startsWith('/media/') && (request.method === 'GET' || request.method === 'HEAD')) {
      const id = route.slice('/media/'.length);
      const info = services.media.find(id);
      if (!info) throw new HttpError(404, 'No such file.');
      // Agent-made HTML and SVG must never run as part of the studio.
      const sandbox: Record<string, string> = /html|svg/.test(info.mime) ? { 'content-security-policy': 'sandbox; default-src \'none\'; style-src \'unsafe-inline\'; img-src data:' } : {};
      const download = url.searchParams.get('download');
      if (download) sandbox['content-disposition'] = `attachment; filename="${download.replace(/[^\w .-]+/g, '_')}"`;
      const file = services.media.file(id);
      if (fs.existsSync(file)) serveFile(request, response, file, info.mime, 'private, max-age=31536000, immutable', sandbox);
      else if (services.backup.away(id)) await serveAway(request, response, services.backup, id, info.mime, sandbox);
      else throw new HttpError(404, 'That file is no longer on this computer.');
      return;
    }

    if (route.startsWith('/api/')) {
      if (request.method === 'GET' && route === '/api/snapshot') return send(response, 200, deps.snapshot());
      if (request.method !== 'POST') throw new HttpError(405, 'Use POST.');
      if (request.headers['x-studio'] !== '1') throw new HttpError(403, 'This request did not come from the studio page.');
      if (route === '/api/upload') {
        if (Number(request.headers['content-length']) > MAX_MEDIA_BYTES) throw new HttpError(413, 'The file is larger than 600 MB.');
        return send(response, 200, { ok: true, result: await services.media.addStream(request, url.searchParams.get('name') ?? 'upload') });
      }
      const body = await readJson(request);
      const extra = deps.routes.get(route.slice('/api/'.length));
      if (extra) return send(response, 200, { ok: true, result: (await extra(body)) ?? null });
      if (route.startsWith('/api/op/')) {
        const { input, workspaceId } = body as { input?: unknown; workspaceId?: string | null };
        const result = await registry.call(route.slice('/api/op/'.length), input, { ...services, actor: { type: 'user' }, workspaceId: workspaceId ?? null, threadId: null });
        return send(response, 200, { ok: true, result: result ?? null });
      }
      throw new HttpError(404, 'No such address.');
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') throw new HttpError(405, 'Use GET.');
    const wanted = path.join(config.webDir, decodeURIComponent(route));
    const isAsset = inside(config.webDir, wanted) && fs.existsSync(wanted) && fs.statSync(wanted).isFile();
    if (isAsset && path.extname(wanted) !== '.html') {
      serveFile(request, response, wanted, STATIC_TYPES[path.extname(wanted)] ?? 'application/octet-stream', route.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
      return;
    }
    if (route.startsWith('/assets/')) throw new HttpError(404, 'No such file.');
    const index = path.join(config.webDir, 'index.html');
    if (!fs.existsSync(index)) throw new HttpError(503, 'The web app is not built yet. Run: pnpm build');
    serveFile(request, response, index, STATIC_TYPES['.html']!, 'no-store', {
      'set-cookie': `studio_${port}=${config.webToken}; Path=/; HttpOnly; SameSite=Strict`,
      'x-frame-options': 'DENY',
    });
  }

  const server = http.createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      if (response.headersSent) return response.destroy();
      if (error instanceof HttpError) return send(response, error.status, { ok: false, error: error.message });
      if (error instanceof StoreError) return send(response, error.code === 'not_found' ? 404 : error.code === 'conflict' ? 409 : 400, { ok: false, error: error.message, code: error.code });
      console.error(error);
      send(response, 500, { ok: false, error: (error as Error).message });
    });
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (request, socket, head) => {
    if (new URL(request.url ?? '/', 'http://x').pathname !== '/ws' || !goodHost(request) || !goodOrigin(request) || !signedIn(request)) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => {
      const remove = hub.add((data) => ws.readyState === ws.OPEN && ws.send(data));
      ws.on('close', remove);
      ws.on('error', remove);
      ws.send(JSON.stringify({ type: 'hello', seq: services.store.seq() } satisfies ServerEvent));
    });
  });

  return {
    server,
    async listen(): Promise<number> {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, '127.0.0.1', () => resolve());
      });
      const address = server.address();
      port = typeof address === 'object' && address ? address.port : config.port;
      return port;
    },
    port: () => port,
    async close(): Promise<void> {
      for (const ws of sockets.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
