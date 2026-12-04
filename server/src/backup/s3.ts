// The few calls made to an S3-compatible store such as Cloudflare R2, signed by hand so nothing new
// has to be trusted with the keys.
import { createHash, createHmac } from 'node:crypto';

export type Bucket = { endpoint: string; bucket: string; accessKeyId: string; secretAccessKey: string };

export const sha256 = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest();

/** AWS Signature Version 4 over the headers given. Returns the Authorization header. */
export function authorization(asked: { method: string; path: string; headers: Record<string, string>; payloadHash: string; accessKeyId: string; secretAccessKey: string; region: string; amzDate: string }): string {
  const names = Object.keys(asked.headers).map((n) => n.toLowerCase()).sort();
  const lower = new Map(Object.entries(asked.headers).map(([k, v]) => [k.toLowerCase(), v.trim()]));
  const signed = names.join(';');
  const canonical = [asked.method, asked.path, '', ...names.map((n) => `${n}:${lower.get(n)}`), '', signed, asked.payloadHash].join('\n');
  const day = asked.amzDate.slice(0, 8);
  const scope = `${day}/${asked.region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', asked.amzDate, scope, sha256(canonical)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${asked.secretAccessKey}`, day), asked.region), 's3'), 'aws4_request');
  return `AWS4-HMAC-SHA256 Credential=${asked.accessKeyId}/${scope},SignedHeaders=${signed},Signature=${createHmac('sha256', key).update(toSign).digest('hex')}`;
}

const encoded = (part: string) => encodeURIComponent(part).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/** What went wrong, in words that carry no keys. */
export class BucketError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const WHY: Record<number, string> = {
  401: 'The keys were refused.', 403: 'The keys were refused: they may not reach this bucket, or this computer’s clock is wrong.', 404: 'There is no such bucket or file.',
};

export async function call(to: Bucket, method: 'GET' | 'PUT' | 'HEAD' | 'DELETE', key: string, options: { body?: Buffer; type?: string; range?: string; signal?: AbortSignal } = {}): Promise<Response> {
  const url = new URL(`${to.endpoint.replace(/\/+$/, '')}/${to.bucket}/${key.split('/').map(encoded).join('/')}`);
  const payloadHash = sha256(options.body ?? '');
  const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const headers: Record<string, string> = { host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  if (options.type) headers['content-type'] = options.type;
  if (options.range) headers.range = options.range;
  const auth = authorization({ method, path: url.pathname, headers, payloadHash, accessKeyId: to.accessKeyId, secretAccessKey: to.secretAccessKey, region: 'auto', amzDate });
  const { host: _host, ...sent } = headers;
  let response: Response;
  try {
    response = await fetch(url, {
      method, headers: { ...sent, authorization: auth }, body: options.body ? new Uint8Array(options.body.buffer as ArrayBuffer, options.body.byteOffset, options.body.byteLength) : undefined,
      // A redirect would take the signed request somewhere that wasn't chosen.
      redirect: 'error', signal: options.signal ?? AbortSignal.timeout(10 * 60_000),
    });
  } catch (error) {
    // A file too slow to send says nothing about the others; a line that is down does.
    if ((error as Error)?.name === 'TimeoutError') throw new BucketError(408, 'The storage took too long.');
    throw new BucketError(0, 'The storage couldn’t be reached.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new BucketError(response.status, WHY[response.status] ?? `The storage answered ${response.status}.`);
  }
  return response;
}
