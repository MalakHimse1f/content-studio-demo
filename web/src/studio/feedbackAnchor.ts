import { commentTarget } from '@studio/shared/commentTarget';
import type { Doc, MediaInfo } from '@studio/shared/domain';
import { finalReview, LANE_NAMES } from '@studio/shared/finalReview';
import { editOf, hasEdit } from './edit.ts';
import { finalWs } from './Final.tsx';
import type { CommentGoal, Piece } from './piece.ts';

type Comment = Doc<'comment'>;

export function finalRange(anchor: Comment['data']['anchor']) {
  const range = anchor.review;
  if (!range) return `comment at ${anchor.t ?? 0}s`;
  const { lane, start, end } = range;
  return `${LANE_NAMES[lane]} · ${start === end ? `${start}s` : `${start}–${end}s`}`;
}

export function feedbackAnchor(
  piece: Piece, comment: Comment, versions: Doc<'version'>[], media: ReadonlyMap<string, MediaInfo>, legacyAbout?: string,
) {
  const { anchor, versionLabel } = comment.data;
  const { targetId, kind, stage, review } = anchor;
  const item = piece.board.find((i) => i.id === targetId);
  const version = versions.find((v) => v.id === anchor.versionId);
  const draft = piece.drafts.find((d) => d.id === targetId || d.data.frames.some((f) => f.id === targetId) || d.data.video?.shots.some((s) => s.id === targetId));
  const videoDraft = piece.drafts.find((d) => d.id === version?.data.draftId);
  const canvas = item ? piece.drafts.find((d) => d.id === item.data.space) : draft;
  const versionName = versionLabel ?? version?.data.label;
  const about = comment.data.about || legacyAbout || (review ? finalRange(anchor)
    : anchor.quote ? `“${anchor.quote.slice(0, 80)}”`
    : item ? item.data.title || `the ${item.data.kind}`
    : kind === 'time' ? `${targetId === 'voice' || targetId === 'music' ? targetId : 'video'} at ${anchor.t ?? 0}s`
    : draft ? `Draft ${draft.data.label}` : versionName ? `Version ${versionName}` : 'the original item');
  const finishing = Boolean(review || stage === 'final'
    || (!stage && kind === 'time' && anchor.x === null && !['voice', 'music'].includes(targetId)));
  const editing = stage === 'edit' || (!stage && kind === 'time' && !finishing);
  const where = finishing ? 'Final' : editing ? 'Edit'
    : stage === 'drafts' || canvas || kind === 'frame' || kind === 'text' ? 'Drafts' : 'Board';
  const label = `${where} · ${about}${versionName && !about.includes(versionName) ? ` · ${versionName}` : ''}`;
  const route = (ws: string, place: Omit<CommentGoal, 'id' | 'restore'>, versionId?: string) =>
    ({ ws, place, versionId, label });
  const saved = route(canvas?.id ?? videoDraft?.id ?? 'board', { stage: 'saved', bid: '', about });
  if (anchor.versionId && !version) return saved;
  if (finishing && version && videoDraft?.data.video) {
    const current = finalReview(videoDraft.data, version.data, (id) => media.get(id));
    const file = review?.cutId.startsWith('media:') ? review.cutId.slice(6) : '';
    const changed = review && (current.cutId !== review.cutId || (review.sourceId && current.sourceId !== review.sourceId));
    const earlierFilm = changed && media.get(file)?.mime.startsWith('video/') ? file : undefined;
    if (review && (changed || (current.film && !media.has(current.film))) && !earlierFilm) return saved;
    return route(finalWs(version.id), { stage: 'final', bid: '', about, earlierFilm });
  }
  if (editing && version && videoDraft && hasEdit(videoDraft)
    && (targetId === 'voice' || targetId === 'music' || targetId === videoDraft.id || draft?.id === videoDraft.id)) {
    return route(editOf(videoDraft.id), { stage: 'edit', bid: '', about }, version.id);
  }
  if (!item && !draft) return saved;
  if (kind === 'time' || !commentTarget({ ...piece, versions }, anchor)) return saved;
  if (item && canvas && ['blog_post', 'text_post'].includes(piece.project?.data.format ?? '')) return saved;
  const bid = anchor.card ?? (version && targetId === draft?.id && draft.data.video ? `cut:${targetId}` : targetId);
  return route(canvas?.id ?? 'board', { stage: 'canvas', bid, about }, version?.id);
}
