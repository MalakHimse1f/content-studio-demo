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
  const anchor = ctx.store.list('comment', ctx.workspaceId)
    .find((doc) => doc.data.anchor.review && doc.data.messages.some((message) => message.by === 'user' && message.requestId === requestId))?.data.anchor;
  if (!anchor?.review) return;
  const original = anchor.versionId && ctx.store.find('version', anchor.versionId);
  const draft = original && original.data.draftId && ctx.store.find('draft', original.data.draftId);
  if (op === 'version_start' && draft && (input.draftId === draft.id || input.from === original.id)) {
    const review = finalReview(draft.data, original.data, (file) => ctx.media.find(file));
    if (input.from !== original.id || review.cutId !== anchor.review.cutId) {
      throw new StoreError('conflict', 'Start from the exact cut in the Final comment. If it changed, ask for the moment on the current cut.');
    }
    if (review.film && (!review.sources || review.sourceId !== anchor.review.sourceId) && !input.remake?.includes(CUT)) {
      throw new StoreError('conflict', 'Start with remake ["cut"] and use the exact finished file. The current shot tracks are not a timing reference for it.');
    }
    return;
  }
  if ((anchor.versionId && input.versionId === anchor.versionId) || (op === 'version_remove' && input.id === anchor.versionId)
    || (draft && (op === 'draft_save' || op === 'draft_remove') && input.id === draft.id)) {
    throw new StoreError('conflict', 'Keep the reviewed cut and its draft intact. Make the change in a new version.');
  }
}
