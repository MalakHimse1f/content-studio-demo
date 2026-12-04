// Sorts what is stored about one thing into requests and what came of each.
import type { Doc } from '@studio/shared/domain';

/** Things a request left behind, each shown where it was asked. */
export type Saved = Doc<'note'> | Doc<'concept'> | Doc<'recipe'> | Doc<'suggestion'> | Doc<'libraryItem'> | Doc<'playbook'> | Doc<'strategy'> | Doc<'proposal'> | Doc<'peer'>;
export type Result = Doc<'message'> | Saved;
export type Request = { id: string; asked: Doc<'message'> | null; results: Result[]; queued: boolean; at: string; latest: string };

const when = (m: Doc<'message'>) => m.data.readAt || m.createdAt;
export const stamp = (r: Result) => (r.kind === 'message' ? when(r as Doc<'message'>) : (r as Saved).data.threadAt || r.createdAt);

export function requests(messages: Doc<'message'>[], saved: Saved[]): Request[] {
  const read = messages.filter((m) => !m.data.queued).sort((a, b) => when(a).localeCompare(when(b)));
  const list: Request[] = [];
  const open = (m: Doc<'message'>, asked: boolean) => list.push({ id: m.id, asked: asked ? m : null, results: asked ? [] : [m], queued: false, at: when(m), latest: when(m) });
  for (const m of read) {
    // A decision on a spend carries on the request that led to it.
    if (m.data.role === 'user') open(m, true);
    else if (list.length) list.at(-1)!.results.push(m);
    else open(m, false);
  }
  for (const doc of saved) {
    const at = stamp(doc);
    const owner = [...list].reverse().find((r) => r.at <= at) ?? list[0];
    owner?.results.push(doc);
  }
  for (const request of list) {
    request.results.sort((a, b) => stamp(a).localeCompare(stamp(b)));
    for (const r of request.results) if (stamp(r) > request.latest) request.latest = stamp(r);
  }
  const waiting = messages.filter((m) => m.data.queued).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [...list, ...waiting.map((m) => ({ id: m.id, asked: m, results: [], queued: true, at: m.createdAt, latest: m.createdAt }))];
}

export const words = (m: Doc<'message'> | null) => m?.data.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ') ?? '';

