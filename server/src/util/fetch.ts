// Downloads a file an agent points at. Refuses addresses on this machine or the local network.
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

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

export async function fetchRemote(address: string): Promise<{ bytes: Buffer; name: string }> {
  let url = new URL(address);
  for (let hop = 0; hop < 6; hop++) {
    await assertPublic(url);
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(180_000) });
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      url = new URL(response.headers.get('location')!, url);
      continue;
    }
    if (!response.ok || !response.body) throw new StoreError('invalid', `The download failed (${response.status}).`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_MEDIA_BYTES) throw new StoreError('invalid', 'The file is larger than 600 MB.');
      chunks.push(chunk);
    }
    const disposition = /filename="?([^";]+)"?/.exec(response.headers.get('content-disposition') ?? '')?.[1];
    return { bytes: Buffer.concat(chunks), name: disposition ?? (path.basename(url.pathname) || 'download') };
  }
  throw new StoreError('invalid', 'Too many redirects.');
}
