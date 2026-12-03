// The one way research reaches the web. Pages and video sites are read through this small proxy on
// this computer, which resolves each name itself and connects only to the address it just checked,
// so a redirect, an embedded request or a name that changes its answer can't reach the home network.
import dns from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';

import { isPrivateAddress } from './fetch.ts';

/** Gives the address to connect to for a host, or refuses. */
export type Resolve = (host: string) => Promise<string>;

export const resolvePublic: Resolve = async (host) => {
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true });
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new Error('not a public address');
  return addresses[0]!.address;
};

const bare = (host: string) => host.replace(/^\[|\]$/g, '');

/** The host and port a CONNECT names. Both are required: a URL parser would drop an explicit :80. */
export function authority(named: string): { host: string; port: number } {
  const parts = /^(\[[^\]]+\]|[^\s:/@?#[\]]+):(\d{1,5})$/.exec(named);
  if (!parts) throw new Error('not a host and port');
  return { host: bare(new URL(`http://${parts[1]}`).hostname), port: Number(parts[2]) };
}

export class Egress {
  #resolve: Resolve;
  #server: http.Server | null = null;
  #starting: Promise<string> | null = null;
  #sockets = new Set<net.Socket>();

  constructor(resolve: Resolve = resolvePublic) {
    this.#resolve = resolve;
  }

  /** The proxy's address, starting it on first use. */
  url(): Promise<string> {
    this.#starting ??= new Promise((done, failed) => {
      const server = http.createServer((request, response) => void this.#plain(request, response));
      server.on('connect', (request, socket, head) => void this.#tunnel(request, socket as net.Socket, head));
      server.on('connection', (socket) => {
        this.#sockets.add(socket);
        socket.on('close', () => this.#sockets.delete(socket));
      });
      server.once('error', failed);
      server.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(server.address() as net.AddressInfo).port}`));
      server.unref();
      this.#server = server;
    });
    return this.#starting;
  }

  async #plain(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    try {
      const target = new URL(request.url ?? '');
      if (target.protocol !== 'http:') throw new Error('only web addresses');
      const address = await this.#resolve(bare(target.hostname));
      const headers = { ...request.headers };
      delete headers['proxy-connection'];
      const upstream = http.request({ host: address, port: target.port || 80, method: request.method, path: `${target.pathname}${target.search}`, headers: { ...headers, host: target.host } }, (reply) => {
        response.writeHead(reply.statusCode ?? 502, reply.headers);
        reply.pipe(response);
      });
      upstream.on('error', () => response.destroy());
      request.pipe(upstream);
    } catch {
      response.writeHead(403, { 'content-type': 'text/plain' }).end('Blocked: not a public web address.');
    }
  }

  async #tunnel(request: http.IncomingMessage, client: net.Socket, head: Buffer): Promise<void> {
    client.on('error', () => client.destroy());
    try {
      const target = authority(request.url ?? '');
      const address = await this.#resolve(target.host);
      const upstream = net.connect(target.port, address, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      this.#sockets.add(upstream);
      upstream.on('close', () => (this.#sockets.delete(upstream), client.destroy()));
      upstream.on('error', () => client.destroy());
      client.on('close', () => upstream.destroy());
    } catch {
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  }

  async close(): Promise<void> {
    for (const socket of this.#sockets) socket.destroy();
    const server = this.#server;
    this.#server = null;
    this.#starting = null;
    if (server) await new Promise((done) => server.close(done));
  }
}
