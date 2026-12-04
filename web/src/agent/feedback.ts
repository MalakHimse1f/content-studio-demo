import type { Doc } from '@studio/shared/domain';
import { requests, stamp, words, type Request, type Saved } from './requests.ts';

type Message = Doc<'message'>;
type Comment = Doc<'comment'>;
type Review = Doc<'review'>;
type Row = { id: string; at: string };
type Entry = Row & { thread: Doc<'thread'>; request: Request; asked: Message | null; activeAt: string; lastReply: string | undefined; anchored?: boolean };

export type FeedbackRow =
  | Row & { kind: 'comment'; comment: Comment; index: number; about?: string; request?: Message }
  | Row & { kind: 'review'; review: Review }
  | Entry & { kind: 'request' | 'result'; board?: { cards: string[] }; review?: Review };

/** The historical request mentions the comment and project IDs in the server's own prompt. */
function legacyComment(ask: Message, commentId: string, projectId: string, body: string) {
  const prompt = ask.data.prompt;
  const end = prompt.indexOf(`: "${body}"\nRead project_get.`);
  return end >= 0 && ask.data.role === 'user'
    && (prompt.startsWith(`A comment (${commentId}) on `) || prompt.startsWith(`A Final comment (${commentId}) in `))
    && prompt.slice(0, end).includes(`(project ${projectId}, `);
}

const labelOf = (ask: Message, body: string) => {
  const shown = words(ask);
  // The server caps the display label but keeps the full comment in its private prompt.
  if (!shown.startsWith('On ')) return;
  for (const match of shown.matchAll(/: /g)) {
    const end = match.index;
    if (`${shown.slice(0, end + 2)}${body}`.slice(0, 300) === shown) return shown.slice(3, end);
  }
};

export function feedbackRows(
  project: Doc<'project'>, threads: Doc<'thread'>[], messages: Message[], saved: Saved[], comments: Comment[], reviews: Review[],
): FeedbackRow[] {
  const mine = (doc: { workspaceId: string | null; data: { projectId: string } }) => doc.workspaceId === project.workspaceId && doc.data.projectId === project.id;
  const places = threads.filter((t) => t.workspaceId === project.workspaceId && t.data.place === `project:${project.id}`);
  const threadIds = new Set(places.map((t) => t.id));
  const mail = messages.filter((m) => m.workspaceId === project.workspaceId && threadIds.has(m.data.threadId));
  const byId = new Map(mail.filter((m) => m.data.role === 'user').map((m) => [m.id, m]));
  const linked = new Map<string, Comment>();
  const here = comments.filter(mine);
  const looks = reviews.filter(mine);
  const shownReviews = new Set<string>();
  const rows: FeedbackRow[] = [];

  // Reserve exact links before matching any legacy message. Identical comments stay independent.
  for (const c of here) for (const m of c.data.messages) {
    if (m.by === 'user' && m.requestId && byId.has(m.requestId)) linked.set(m.requestId, c);
  }
  for (const stored of here) {
    let comment = stored;
    let about = comment.data.about || undefined;
    const entries = comment.data.messages.map((m) => {
      if (m.by !== 'user') return;
      if (m.requestId) return byId.get(m.requestId);
      const request = mail.find((ask) => !linked.has(ask.id) && legacyComment(ask, comment.id, project.id, m.text));
      if (request) linked.set(request.id, comment);
      return request;
    });
    // Prefer the original label even when a later reply used a shorter one.
    about ??= entries.flatMap((ask, i) => ask ? [labelOf(ask, comment.data.messages[i]!.text)] : []).find(Boolean);
    if (comment.data.resolved && !comment.data.anchor.versionId) {
      // Old removals cleared the version ID from the comment. Recover it from the original task.
      const original = entries.flatMap((ask, i) => {
        const body = stored.data.messages[i]!.text;
        if (!ask || !legacyComment(ask, stored.id, project.id, body)) return [];
        const task = ask.data.prompt.split(`: "${body}"\nRead project_get.`, 2)[1] ?? '';
        const version = / They said it looking at version ([^(]+) \(([^)]+)\)\. If only words the studio set over a picture/.exec(task);
        return version ? [{ label: version[1]!, id: version[2]! }] : [];
      })[0];
      if (original) comment = { ...stored, data: {
        ...stored.data, versionLabel: original.label, anchor: { ...stored.data.anchor, versionId: original.id },
      } };
    }
    comment.data.messages.forEach((m, index) => rows.push({
      kind: 'comment', id: `${comment.id}:${index}`, at: m.at || comment.createdAt,
      comment, index, about, request: entries[index],
    }));
  }

  for (const thread of places) {
    const list = requests(mail.filter((m) => m.data.threadId === thread.id),
      saved.filter((d) => d.workspaceId === project.workspaceId && d.data.threadId === thread.id));
    for (const request of list) {
      const { asked } = request;
      const comment = asked && linked.get(asked.id);
      const review = thread.data.aside ? looks.find((r) => r.data.threadId === thread.id && r.data.messageId === request.id) : undefined;
      const board = asked && (asked.data.boardSend ?? (asked.data.prompt.startsWith('Their changes to ')
        && asked.data.prompt.includes(`(project ${project.id}, `)
        && asked.data.prompt.includes('\nRead project_get. A sticky or note connected to something') ? { cards: [] } : undefined));
      // A reply can say the same thing in the comment and in the agent's message. Keep other text,
      // attachments, errors and decisions from that request.
      const replies = comment?.data.messages.filter((m) => m.by === 'agent' && (!m.requestId || m.requestId === request.id)) ?? [];
      const results = request.results.flatMap((result) => {
        if (result.kind !== 'message' || (result as Message).data.role !== 'agent') return [result];
        const message = result as Message;
        const parts = message.data.parts.filter((p) => p.type !== 'text' || !replies.some((m) => m.text.trim() === p.text.trim()));
        return parts.length ? [{ ...message, data: { ...message.data, parts } }] : [];
      });
      const lastReply = results.findLast((r) => r.kind === 'message' && (r as Message).data.role === 'agent')?.id;
      const activeAt = lastReply ?? request.id;
      if (asked && !comment) rows.push({
        kind: 'request', id: request.id, at: asked.createdAt, thread, asked, activeAt, lastReply,
        request: { ...request, at: asked.createdAt, results: [] }, board: board || undefined, review,
      });
      if (asked && review) shownReviews.add(review.id);
      for (const result of results) rows.push({
        kind: 'result', id: result.id, at: result.kind === 'message' ? result.createdAt : stamp(result), thread, asked, activeAt, lastReply, anchored: Boolean(comment),
        request: { ...request, asked: null, results: [result] },
      });
    }
  }
  for (const review of looks) {
    if (review.data.status === 'looking' && shownReviews.has(review.id)) continue;
    rows.push({ kind: 'review', id: review.id, at: review.updatedAt, review });
  }
  // Keep submissions ordered by when the owner sent them, including after a queued turn starts.
  const order = new Map(mail.map((m, i) => [m.id, i]));
  const sequence = (r: FeedbackRow) => order.get(r.kind === 'comment' ? r.request?.id ?? '' : r.id) ?? mail.length;
  return rows.sort((a, b) => a.at.localeCompare(b.at) || sequence(a) - sequence(b) || a.id.localeCompare(b.id, undefined, { numeric: true }));
}
