// Which files may leave this computer: those only posted work still points at. Anything that something
// unfinished, reusable or unaccounted for points at stays.
import type { Doc } from '@studio/shared/domain';

const MEDIA = /^m_[0-9a-f]{24}$/;
const MENTIONED = /\bm_[0-9a-f]{24}\b/g;

/** Every media id anywhere in a record, as a value or inside its words (a motion graphic names its pictures). */
export function mediaIn(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (typeof value === 'string') {
    if (MEDIA.test(value)) into.add(value);
    else for (const found of value.match(MENTIONED) ?? []) into.add(found);
  } else if (value && typeof value === 'object') for (const part of Object.values(value)) mediaIn(part, into);
  return into;
}

type Fields = Record<string, unknown>;
const field = (doc: Doc, name: string) => (doc.data as Fields)[name];

/** Pieces that have gone out and aren't being worked on again. */
export function gone(docs: Doc[]): Set<string> {
  const slots = docs.filter((d) => d.kind === 'slot');
  return new Set(docs.filter((d) => {
    if (d.kind !== 'project' || field(d, 'stage') !== 'done') return false;
    const mine = slots.filter((s) => field(s, 'projectId') === d.id && field(s, 'status') !== 'skipped');
    // Another time still ahead means it goes out again.
    if (mine.some((s) => field(s, 'status') !== 'posted')) return false;
    return mine.length > 0 || field(d, 'record') === 'posted';
  }).map((d) => d.id));
}

const INSPIRATION = /^(captureIds?|contrastIds|recipeId|campaignId|trendId|suggestionId|proposalId)$/;

/** The sources a record names, and the records it builds on. */
function references(value: unknown, into = new Set<string>()): Set<string> {
  if (value && typeof value === 'object') {
    for (const [name, part] of Object.entries(value)) {
      if (INSPIRATION.test(name)) {
        for (const id of [part].flat()) if (typeof id === 'string') into.add(id);
      } else references(part, into);
    }
  }
  return into;
}

/** `inside` names the files a held web page or drawing uses. */
export function released(docs: Doc[], inside: (id: string) => Iterable<string> = () => []): Set<string> {
  const out = gone(docs);
  if (!out.size) return new Set();
  const byId = new Map(docs.map((d) => [d.id, d]));
  const projects = docs.filter((d) => d.kind === 'project');
  const pieceOf = (conceptId: unknown) => projects.find((p) => field(p, 'conceptId') === conceptId)?.id;
  const placed = (place: unknown) => {
    const [page, id = ''] = String(place ?? '').split(':');
    if (page === 'project') return id;
    if (page === 'schedule') return byId.get(id) ? String(field(byId.get(id)!, 'projectId') ?? '') : '';
    return page === 'backlog' || page === 'deck' ? pieceOf(id) ?? '' : '';
  };
  /** The piece a record belongs to, if it belongs to one. */
  const owner = (d: Doc): string => {
    if (d.kind === 'project') return d.id;
    if (d.kind === 'concept') return pieceOf(d.id) ?? '';
    // A check-in comes after the post, and its screenshot is still being read.
    if (d.kind === 'checkin') return '';
    if (d.kind === 'thread') return placed(field(d, 'place'));
    const thread = d.kind === 'message' ? byId.get(String(field(d, 'threadId'))) : undefined;
    if (thread) return placed(field(thread, 'place'));
    return String(field(d, 'projectId') ?? '');
  };

  // A source goes with the posts that learned from it, once nothing unposted is still leaning on it.
  const users = new Map<string, boolean>();
  const uses = (captureId: string, piece: string) => users.set(captureId, out.has(piece) && users.get(captureId) !== false);
  const dependencies = (d: Doc) => {
    const refs = references(d.data);
    const ref = d.kind === 'boardItem' ? field(d, 'refId') : null;
    if (typeof ref === 'string') refs.add(ref);
    return refs;
  };
  const accountFor = (d: Doc, piece: string) => {
    const refs = dependencies(d);
    for (const id of refs) {
      const ref = byId.get(id);
      if (!ref || ref.workspaceId !== d.workspaceId) continue;
      if (ref.kind === 'capture') uses(id, piece);
      else if (['recipe', 'campaign', 'trend', 'suggestion', 'proposal'].includes(ref.kind)) {
        for (const nested of dependencies(ref)) refs.add(nested);
      }
    }
  };
  for (const d of docs) {
    const piece = owner(d);
    if (d.kind === 'concept') {
      if (field(d, 'status') !== 'rejected' || piece) accountFor(d, piece);
    } else if (d.kind === 'suggestion' && field(d, 'status') === 'done') {
      const suggestion = (d as Doc<'suggestion'>).data;
      const thread = suggestion.threadId ? byId.get(suggestion.threadId) : undefined;
      const pieces = new Set(thread ? [owner(thread)] : []);
      for (const target of suggestion.targets) {
        const doc = byId.get(target.id);
        if (doc) pieces.add(owner(doc));
      }
      for (const target of pieces) if (out.has(target) || byId.get(target)?.kind === 'project') accountFor(d, target);
    } else if (piece && d.kind !== 'message' && d.kind !== 'suggestion') {
      accountFor(d, piece);
    }
  }
  const goes = (d: Doc) => d.kind === 'capture' ? users.get(d.id) === true : out.has(owner(d));

  const free = new Set<string>();
  const held = new Set<string>();
  for (const d of docs) mediaIn(d.data, goes(d) ? free : held);
  // A set grows as it is walked, so what a held file names is held too, and so on down.
  for (const id of held) for (const named of inside(id)) held.add(named);
  for (const id of held) free.delete(id);
  return free;
}
