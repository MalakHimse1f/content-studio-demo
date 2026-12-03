// Sorts what is stored about one thing into requests and what came of each.
import type { Doc } from '@studio/shared/domain';

export type Result = Doc<'message'> | Doc<'note'>;
export type Request = { id: string; asked: Doc<'message'> | null; results: Result[]; queued: boolean; at: string; latest: string };

const when = (m: Doc<'message'>) => m.data.readAt || m.createdAt;
const stamp = (r: Result) => (r.kind === 'note' ? (r as Doc<'note'>).data.threadAt || r.createdAt : when(r as Doc<'message'>));

export function requests(messages: Doc<'message'>[], notes: Doc<'note'>[]): Request[] {
  const read = messages.filter((m) => !m.data.queued).sort((a, b) => when(a).localeCompare(when(b)));
  const list: Request[] = [];
  const open = (m: Doc<'message'>, asked: boolean) => list.push({ id: m.id, asked: asked ? m : null, results: asked ? [] : [m], queued: false, at: when(m), latest: when(m) });
  for (const m of read) {
    // A decision on a spend carries on the request that led to it.
    if (m.data.role === 'user') open(m, true);
    else if (list.length) list.at(-1)!.results.push(m);
    else open(m, false);
  }
  for (const note of notes) {
    const at = note.data.threadAt || note.createdAt;
    const owner = [...list].reverse().find((r) => r.at <= at) ?? list[0];
    owner?.results.push(note);
  }
  for (const request of list) {
    request.results.sort((a, b) => stamp(a).localeCompare(stamp(b)));
    for (const r of request.results) if (stamp(r) > request.latest) request.latest = stamp(r);
  }
  const waiting = messages.filter((m) => m.data.queued).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [...list, ...waiting.map((m) => ({ id: m.id, asked: m, results: [], queued: true, at: m.createdAt, latest: m.createdAt }))];
}

export const words = (m: Doc<'message'> | null) => m?.data.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ') ?? '';

/** What came of a request, in a line, so two presses of the same button can be told apart. */
export function outcome(request: Request): string {
  const note = request.results.find((r) => r.kind === 'note') as Doc<'note'> | undefined;
  if (note) return `Saved: ${note.data.text}`;
  const said = request.results.flatMap((r) => (r.kind === 'message' && (r as Doc<'message'>).data.role === 'agent' ? [words(r as Doc<'message'>)] : []))
    .join(' ').replace(/[*_#>`]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return /^.{12,}?[.!?](?=\s|$)/.exec(said)?.[0] ?? (said.slice(0, 120) || words(request.asked) || 'Earlier work');
}
