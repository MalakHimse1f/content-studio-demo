// Roles on a piece: which Brand asset fills each role its format names. They are picked on the Board, on the slots
// (Slots.tsx), never in a dialog or the pane. A required role still open, or picks not yet confirmed, stop the making:
// the studio takes the person to the Board, where the open slots are yellow and the next step says what is missing.
import type { Doc } from '@studio/shared/domain';
import { castHold, castOf, type Role } from '@studio/shared/roles';
import { workflowsFor } from '@studio/shared/workflows';
import { useDocs } from '../lib/store.ts';
import { goTo } from './piece.ts';

/** The roles of a piece's format, what fills each, and why nothing can be made yet (or ''). */
export function useCast(project: Doc<'project'>) {
  const ws = project.workspaceId!;
  const flow = workflowsFor(useDocs('workflow', ws), ws).find((w) => w.key === project.data.workflowKey);
  const assets = useDocs('libraryItem', ws).filter((a) => a.workspaceId === ws);
  const roles: Role[] = flow?.roles ?? [];
  const cast = castOf(project.data);
  return { roles, cast, assets, format: flow?.title ?? '', hold: castHold(roles, cast, flow?.title ?? '') };
}

/**
 * Runs `then` once the piece's roles are filled and confirmed: straight away when they are. When not, it opens the
 * Board, where the slots wait in yellow and the top right says what is missing, and nothing is made.
 */
export function whenCast(project: { id: string } | undefined, hold: string, then: () => void, cancel: () => void = () => {}): void {
  if (!project || !hold) return then();
  goTo(project.id, 'board');
  cancel();
}

/** The roles used to be asked for in a dialog. They are on the Board now; this stays so the shell need not change. */
export function CastHost() {
  return null;
}
