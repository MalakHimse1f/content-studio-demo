// Everything the app does goes through the same actions agents use.
import type { MediaInfo } from '@studio/shared/domain';

async function post<T>(url: string, body: BodyInit, json: boolean): Promise<T> {
  const response = await fetch(url, { method: 'POST', headers: { 'x-studio': '1', ...(json ? { 'content-type': 'application/json' } : {}) }, body });
  const reply = (await response.json().catch(() => null)) as { ok: boolean; result: T; error?: string } | null;
  if (!reply?.ok) throw new Error(reply?.error ?? `The studio did not answer (${response.status}).`);
  return reply.result;
}

/** An error from an action, with the action's name, so an agent's errors can be said in the Agent popover. */
export type OpError = Error & { op?: string };

export const op = <T = unknown>(name: string, input: unknown = {}, workspaceId: string | null = null) =>
  post<T>(`/api/op/${name}`, JSON.stringify({ input, workspaceId }), true)
    .catch((error: unknown) => { throw Object.assign(error instanceof Error ? error : new Error(String(error)), { op: name }); });

export const upload = (file: File) => post<MediaInfo>(`/api/upload?name=${encodeURIComponent(file.name || 'pasted image')}`, file, false);
