// One piece being made, as the studio holds it, and where the person is looking on its canvas.
import { useMemo, useSyncExternalStore } from 'react';

import type { Doc } from '@studio/shared/domain';
import { useDocs, useStudio } from '../lib/store.ts';

export function usePiece(workspaceId: string, projectId: string) {
  const docs = useStudio((s) => s.docs);
  const items = useDocs('boardItem', workspaceId);
  const connectors = useDocs('connector', workspaceId);
  const drafts = useDocs('draft', workspaceId);
  const comments = useDocs('comment', workspaceId);
  return useMemo(() => {
    const found = docs.get(projectId);
    const project = found?.kind === 'project' ? (found as Doc<'project'>) : null;
    const mine = <T extends { data: { projectId: string } }>(list: T[]) => list.filter((d) => d.data.projectId === projectId);
    const board = mine(items);
    const lines = mine(connectors);
    const added = board.filter((i) => !i.data.sent && (i.data.author === 'user' || i.data.edited) && (i.data.title.trim() || i.data.text.trim() || i.data.url || i.data.media || i.data.refId));
    const drawn = lines.filter((c) => c.data.author === 'user' && !c.data.sent && !added.some((i) => i.id === c.data.from || i.id === c.data.to));
    return {
      project,
      idea: project?.data.conceptId ? ((docs.get(project.data.conceptId) as Doc<'concept'> | undefined) ?? null) : null,
      board,
      connectors: lines,
      drafts: mine(drafts).sort((a, b) => a.data.label.localeCompare(b.data.label)),
      comments: mine(comments).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      /** What has been added or changed on the board since it was last sent. */
      unsent: added.length + drawn.length,
    };
  }, [docs, items, connectors, drafts, comments, projectId]);
}

export type Piece = ReturnType<typeof usePiece>;

/** Where on a piece the person is: which part of the canvas, and what they asked to be taken to. */
export type CommentGoal = {
  id: string; about: string; bid: string; stage: 'canvas' | 'edit' | 'final' | 'saved';
  earlierFilm?: string; revision?: boolean; restore: () => void;
};
type Destination = { comment?: CommentGoal; cards?: string[]; versionId?: string };
type View = { ws: string; goal: ({ ws: string; n: number } & Destination) | null };
let views: ReadonlyMap<string, View> = new Map();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const NOWHERE: View = { ws: '', goal: null };

function put(projectId: string, view: View) {
  views = new Map(views).set(projectId, view);
  for (const l of listeners) l();
}

export const useView = (projectId: string) => useSyncExternalStore(subscribe, () => views.get(projectId) ?? NOWHERE);
export const goTo = (projectId: string, ws: string, destination?: Destination) =>
  put(projectId, { ws, goal: { ws, n: (views.get(projectId)?.goal?.n ?? 0) + 1, ...destination } });
export function closeComment(projectId: string, n: number, restore = true) {
  const view = views.get(projectId);
  if (view?.goal?.n !== n || !view.goal.comment) return;
  const { comment, ...goal } = view.goal;
  put(projectId, { ...view, goal });
  if (restore) comment.restore();
}
/** Pieces where the person asked for another draft, so the canvas takes them to it when it lands. */
export const wanted = new Set<string>();
export const arrived = (projectId: string, ws: string) => {
  const view = views.get(projectId) ?? NOWHERE;
  if (view.ws !== ws) put(projectId, { ...view, ws });
};
