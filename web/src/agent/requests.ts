// Sorts what is stored about one thing into requests and what came of each.
import type { Doc } from '@studio/shared/domain';

export type Result = Doc<'message'> | Doc<'note'>;
export type Request = { id: string; asked: Doc<'message'> | null; results: Result[]; queued: boolean; at: string };

const when = (m: Doc<'message'>) => m.data.readAt || m.createdAt;
/** The person's words, a button they pressed, or a decision they made. */
const asks = (m: Doc<'message'>) => m.data.role === 'user' || (m.data.role === 'event' && Boolean(m.data.prompt));

export function requests(messages: Doc<'message'>[], notes: Doc<'note'>[]): Request[] {
  const read = messages.filter((m) => !m.data.queued).sort((a, b) => when(a).localeCompare(when(b)));
  const list: Request[] = [];
  for (const m of read) {
    if (asks(m)) list.push({ id: m.id, asked: m, results: [], queued: false, at: when(m) });
    else if (list.length) list.at(-1)!.results.push(m);
    else list.push({ id: m.id, asked: null, results: [m], queued: false, at: when(m) });
  }
  for (const note of notes) {
    const at = note.data.threadAt || note.createdAt;
    const owner = [...list].reverse().find((r) => r.at <= at) ?? list[0];
    owner?.results.push(note);
  }
  const order = (r: Result) => (r.kind === 'note' ? (r as Doc<'note'>).data.threadAt || r.createdAt : when(r as Doc<'message'>));
  for (const request of list) request.results.sort((a, b) => order(a).localeCompare(order(b)));
  const waiting = messages.filter((m) => m.data.queued).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return [...list, ...waiting.map((m) => ({ id: m.id, asked: m, results: [], queued: true, at: m.createdAt }))];
}

export const words = (m: Doc<'message'> | null) => m?.data.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ') ?? '';
