// Downloads a file an agent points at. Refuses addresses on this machine or the local network,
// both before asking and again for the exact address each connection is made to.
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';

import { StoreError } from '../store/store.ts';
import { MAX_MEDIA_BYTES } from '../media/media.ts';

export function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const [a, b] = address.split('.').map(Number) as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v6 = address.toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateAddress(v6.slice(7));
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80');
}

export async function assertPublic(url: URL): Promise<void> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new StoreError('invalid', 'Only web addresses can be fetched.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new StoreError('invalid', `${host} could not be found.`);
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new StoreError('invalid', 'That address is on this computer or your local network.');
}

const publicLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { all: true }).then((addresses) => {
    if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) return callback(new StoreError('invalid', 'That address is on this computer or your local network.'), '', 4);
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  }, (error) => callback(error, '', 4));
};

function open(url: URL): Promise<http.IncomingMessage> {
  return new Promise((done, failed) => {
    const get = url.protocol === 'https:' ? https.get : http.get;
    get(url, { agent: false, lookup: publicLookup, signal: AbortSignal.timeout(180_000), headers: { 'user-agent': 'node', accept: '*/*', 'accept-encoding': 'gzip, br' } }, done).on('error', failed);
  });
}

function decoded(response: http.IncomingMessage): Readable {
  const encoding = response.headers['content-encoding'];
  const unpack = encoding === 'gzip' ? zlib.createGunzip() : encoding === 'br' ? zlib.createBrotliDecompress() : null;
  if (!unpack) return response;
  response.on('error', (error) => unpack.destroy(error));
  return response.pipe(unpack);
}

export async function fetchRemote(address: string): Promise<{ bytes: Buffer; name: string }> {
  let url = new URL(address);
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const response = await open(url);
    const status = response.statusCode ?? 0;
    if (status >= 300 && status < 400 && response.headers.location) {
      response.destroy();
      url = new URL(response.headers.location, url);
      continue;
    }
    if (status < 200 || status >= 300) {
      response.destroy();
      throw new StoreError('invalid', `The download failed (${status}).`);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of decoded(response) as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_MEDIA_BYTES) throw new StoreError('invalid', 'The file is larger than 600 MB.');
      chunks.push(chunk);
    }
    const disposition = /filename="?([^";]+)"?/.exec(response.headers['content-disposition'] ?? '')?.[1];
    return { bytes: Buffer.concat(chunks), name: disposition ?? (path.basename(url.pathname) || 'download') };
  }
  throw new StoreError('invalid', 'Too many redirects.');
}
