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

/** What came of a request, in a line, so two presses of the same button can be told apart. */
export function outcome(request: Request): string {
  const asked = request.results.find((r) => r.kind === 'suggestion') as Doc<'suggestion'> | undefined;
  if (asked) return `${asked.data.status === 'open' ? 'Waiting for your OK' : asked.data.status === 'done' ? 'You said yes' : 'You said no'}: ${asked.data.summary}`;
  const made = request.results.find((r) => r.kind === 'concept' || r.kind === 'recipe') as Doc<'concept'> | Doc<'recipe'> | undefined;
  if (made?.kind === 'concept') return `${made.createdAt >= request.at ? 'Pitched' : 'Revised'}: ${(made as Doc<'concept'>).data.title}`;
  if (made) return `Format: ${(made as Doc<'recipe'>).data.name}`;
  const book = request.results.find((r) => r.kind === 'playbook') as Doc<'playbook'> | undefined;
  if (book) return `Playbook changed: ${book.data.title}`;
  const sheet = request.results.find((r) => r.kind === 'libraryItem') as Doc<'libraryItem'> | undefined;
  if (sheet) return `Sheet: ${sheet.data.name}`;
  const proposed = request.results.find((r) => r.kind === 'proposal') as Doc<'proposal'> | undefined;
  if (proposed) return `Strategy change: ${proposed.data.summary}`;
  if (request.results.some((r) => r.kind === 'strategy')) return 'Strategy drafted';
  const watched = request.results.filter((r) => r.kind === 'peer') as Doc<'peer'>[];
  if (watched.length) return watched.length === 1 ? `Read ${watched[0]!.data.name}` : `Added ${watched.length} to watch`;
  const note = request.results.find((r) => r.kind === 'note') as Doc<'note'> | undefined;
  if (note) return `${note.data.proposed ? 'Waiting for your OK' : 'Saved'}: ${note.data.text}`;
  const said = request.results.flatMap((r) => (r.kind === 'message' && (r as Doc<'message'>).data.role === 'agent' ? [words(r as Doc<'message'>)] : []))
    .join(' ').replace(/[*_#>`]+/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  return /^.{12,}?[.!?](?=\s|$)/.exec(said)?.[0] ?? (said.slice(0, 120) || words(request.asked) || 'Earlier work');
}
