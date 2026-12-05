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

// This computer, the local network, and ranges nothing public lives in. An IPv4 address written
// as IPv6 (::ffff:7f00:1) is matched against the IPv4 rules.
const BLOCKED = new net.BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) {
  BLOCKED.addSubnet(address, prefix, 'ipv4');
}
// The last few only wrap an IPv4 address inside an IPv6 one, so they could carry any of the above.
for (const [address, prefix] of [['::', 96], ['100::', 64], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['::ffff:0:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001::', 32], ['2002::', 16]] as const) {
  BLOCKED.addSubnet(address, prefix, 'ipv6');
}

/** True for anything that isn't plainly a public address. */
export function isPrivateAddress(address: string): boolean {
  const bare = address.split('%')[0]!;
  const family = net.isIP(bare);
  return !family || BLOCKED.check(bare, family === 4 ? 'ipv4' : 'ipv6');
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

function open(url: URL, headers: Record<string, string>, signal: AbortSignal): Promise<http.IncomingMessage> {
  return new Promise((done, failed) => {
    const get = url.protocol === 'https:' ? https.get : http.get;
    get(url, { agent: false, lookup: publicLookup, signal, headers: { 'user-agent': 'node', accept: '*/*', 'accept-encoding': 'gzip, br', ...headers } }, done).on('error', failed);
  });
}

function decoded(response: http.IncomingMessage): Readable {
  const encoding = response.headers['content-encoding'];
  const unpack = encoding === 'gzip' ? zlib.createGunzip() : encoding === 'br' ? zlib.createBrotliDecompress() : null;
  if (!unpack) return response;
  response.on('error', (error) => unpack.destroy(error));
  return response.pipe(unpack);
}

export async function fetchRemote(address: string, headers: Record<string, string> = {}, signal = AbortSignal.timeout(180_000)): Promise<{ bytes: Buffer; name: string }> {
  let url = new URL(address);
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const response = await open(url, headers, signal);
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
