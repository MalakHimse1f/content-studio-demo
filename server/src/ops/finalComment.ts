import { finalReview } from '@studio/shared/finalReview';
import { CUT } from '@studio/shared/media';
import { StoreError, type Writer } from '../store/store.ts';
import type { OpContext } from './registry.ts';

export function endCommentRequest(w: Writer, workspaceId: string | null, requestId: string, outcome: 'done' | 'failed' | 'stopped') {
  for (const doc of w.list('comment', workspaceId)) {
    if (!doc.data.messages.some((message) => message.by === 'user' && message.requestId === requestId)) continue;
    w.update('comment', doc.id, { messages: doc.data.messages.map((message) => message.by === 'user' && message.requestId === requestId ? { ...message, outcome } : message) });
  }
}

/** Edits requested in Final happen in a copy of exactly the reviewed cut. */
export function protectReviewedCut(ctx: OpContext, op: string, input: { id?: string; draftId?: string; versionId?: string; from?: string; remake?: string[] }) {
  const requestId = ctx.threadId && ctx.agents.current(ctx.threadId);
  if (!requestId) return;
  const thread = ctx.store.list('comment', ctx.workspaceId)
    .find((doc) => doc.data.anchor.review && doc.data.messages.some((message) => message.by === 'user' && message.requestId === requestId));
  if (!thread) return;
  const { anchor, projectId } = thread.data;
  const reviewed = anchor.review;
  if (!reviewed) return;
  const original = anchor.versionId ? ctx.store.find('version', anchor.versionId) : null;
  const draftId = original?.data.draftId ?? anchor.targetId;
  const draft = ctx.store.find('draft', draftId);
  if (op === 'version_start' && (input.draftId === draftId || (anchor.versionId && input.from === anchor.versionId))) {
    const review = original && draft && finalReview(draft.data, original.data, (file) => ctx.media.find(file));
    if (!original || !review || input.from !== original.id || review.cutId !== reviewed.cutId) {
      throw new StoreError('conflict', 'Start from the exact cut in the Final comment. If it changed, ask for the moment on the current cut.');
    }
    if (review.film && (!review.sources || review.sourceId !== reviewed.sourceId) && !input.remake?.includes(CUT)) {
      throw new StoreError('conflict', 'Start with remake ["cut"] and use the exact finished file. The current shot tracks are not a timing reference for it.');
    }
    return original;
  }
  const restoringPlan = op === 'restore' && input.id && (input.id === projectId || ctx.store.find('slot', input.id)?.data.projectId === projectId);
  if ((anchor.versionId && (input.versionId === anchor.versionId || input.id === anchor.versionId))
    || input.draftId === draftId || input.id === draftId || restoringPlan) {
    throw new StoreError('conflict', 'Keep the reviewed cut and its draft intact. Make the change in a new version.');
  }
}
