// How a piece gets made, as the studio shows it: the steps of its workflow under the four views they fill, the step
// that comes next, the comments waiting, and what the right pane is showing.
import { useSyncExternalStore } from 'react';

import type { Doc, Step } from '@studio/shared/domain';
import { hasLegacyArticleFrames } from '@studio/shared/article';
import { placesOf } from '@studio/shared/media';
import { formatMakes, formatsFor, sameMaking } from '@studio/shared/formats';
import { viewsOf, workflowsFor } from '@studio/shared/workflows';
import { useDoc, useDocs } from '../lib/store.ts';
import type { StepStatus } from '../workflows/live.ts';
import { editedDraft, editOf, hasEdit } from './edit.ts';
import { finalOf, finalWs, isFinalStep, useFinalVersion } from './Final.tsx';
import { goTo, usePiece, useView } from './piece.ts';
import { useVersions } from './versions.ts';

export type View = 'board' | 'drafts' | 'edit' | 'final';
export const VIEWS: View[] = ['board', 'drafts', 'edit', 'final'];
export const VIEW_NAME: Record<View, string> = { board: 'Board', drafts: 'Drafts', edit: 'Edit', final: 'Final' };
/** A view opened before anything is on it. */
export const emptyWs = (view: View) => `view:${view}`;
export const emptyView = (ws: string): View | null => (ws.startsWith('view:') && VIEWS.includes(ws.slice(5) as View) ? ws.slice(5) as View : null);

const LIVE = new Set(['running', 'waiting']);

/**
 * The run a piece is following now, and the format it is made in. A piece's workflow is its format's workflow: the two
 * are one key, so they are never changed apart.
 */
export function useRunOf(workspace: Doc<'workspace'>, project: Doc<'project'> | null | undefined) {
  const all = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const formats = formatsFor(all, useDocs('contentFormat', workspace.id), workspace.id);
  const current = useDoc('workflowRun', project?.data.runId);
  const key = project?.data.workflowKey ?? '';
  const format = formats.find((f) => f.key === key);
  // A run started before formats arrived keeps its own steps, so the workflow shown is the run's.
  const workflow = all.find((w) => w.key === key);
  const run = current && project && (sameMaking(current.data.workflowKey, project.data) || LIVE.has(current.data.status)) ? current : null;
  return { all, key, workflow, run, format, formats, fits: project ? formats.filter((f) => f.active && formatMakes(f, project.data)) : [] };
}

/** One step of a piece's workflow, by id: which step it is, and whether it is running. */
export function useStep(workspace: Doc<'workspace'>, project: Doc<'project'> | null | undefined, stepId: string) {
  const { workflow, run } = useRunOf(workspace, project);
  if (!project) return null;
  const steps = run?.data.steps ?? workflow?.steps ?? [];
  const at = steps.findIndex((s) => s.id === stepId);
  if (at < 0) return null;
  const status: StepStatus = run?.data.states[stepId]?.status ?? 'todo';
  const title = run?.data.title ?? workflow?.title ?? '';
  return { step: steps[at]!, status, running: status === 'running', says: `Runs step ${at + 1} of ${steps.length} of ${title}: ${steps[at]!.title}` };
}

/** How a step's dot looks: done, not yet, waiting for the person, or running. */
export type Look = 'done' | 'todo' | 'wait' | 'run';
export type Dot = { step: Step; n: number; view: View; status: StepStatus; look: Look };
export type Round = Doc<'project'>['data']['rounds'][number];

const LOOK: Record<StepStatus, Look> = { done: 'done', skipped: 'done', running: 'run', waiting: 'wait', failed: 'wait', todo: 'todo' };
export const LOOK_WORD: Record<Look, string> = { done: 'Done', todo: 'Not yet', wait: 'Your turn', run: 'Working' };

/** Where the person is looking, by piece, for a comment made anywhere on screen. */
const looking = new Map<string, View>();
export const viewNow = (projectId: string): View | undefined => looking.get(projectId);

/** Everything the studio's bars and pane say about how a piece is being made. */
export function useMaking(workspace: Doc<'workspace'>, projectId: string) {
  const piece = usePiece(workspace.id, projectId);
  const { project, drafts, board, comments } = piece;
  const versions = useVersions(workspace.id, projectId);
  const { final } = useFinalVersion(project, versions);
  const view = useView(projectId);
  const following = useRunOf(workspace, project);
  const { run, workflow } = following;

  // Where the person is.
  const here = view.ws || drafts[0]?.id || 'board';
  const article = project?.data.format === 'blog_post';
  const finishing = isFinalStep(here);
  const edited = editedDraft(here, drafts);
  const spot = project && finishing ? finalOf(here, project, drafts, versions, final?.id ?? null).draft : edited ?? drafts.find((d) => d.id === here);
  const target = spot ?? drafts[0];
  const shown = versions.find((v) => v.id === target?.data.showing);
  const editable = drafts.filter((d) => hasEdit(d) && versions.some((v) => v.id === d.data.showing));
  const cutting = editable.find((d) => d.id === target?.id) ?? editable[0];
  const pictured = target ? article ? hasLegacyArticleFrames(target.data) : placesOf(target.data).length > 0 : false;
  const archive = article ? versions.findLast((v) => v.data.article) : undefined;
  const finishable = Boolean(final || shown || (target && (article || !pictured)) || archive);
  const viewing: View = emptyView(here) ?? (finishing ? 'final' : edited ? 'edit' : here === 'board' ? 'board' : 'drafts');
  looking.set(projectId, viewing);

  // The steps, each under the view it fills.
  const steps = run?.data.steps ?? workflow?.steps ?? [];
  const views = viewsOf(steps);
  const round: Round | null = project?.data.rounds.findLast((r) => r.status === 'acting') ?? null;
  // A piece made before runs has no states: what is already on a view says its steps are done.
  const has: Record<View, boolean> = { board: board.length > 0, drafts: drafts.length > 0, edit: versions.length > 0, final: Boolean(final) };
  const reached = (v: View) => VIEWS.slice(VIEWS.indexOf(v)).some((later) => has[later]);
  const dots: Dot[] = steps.map((step, i) => {
    const at = views[step.id] ?? 'edit';
    const known = run?.data.states[step.id]?.status;
    const status: StepStatus = known && known !== 'todo' ? known : !run && reached(at) ? 'done' : 'todo';
    const again = round?.steps.some((s) => s.stepId === step.id && s.status === 'running');
    return { step, n: i + 1, view: at, status, look: again ? 'run' : LOOK[status] };
  });
  const shownViews = VIEWS.filter((v) => v !== 'edit' || dots.some((d) => d.view === 'edit') || drafts.some(hasEdit));
  const waiting = comments.filter((c) => c.data.state === 'pending');
  const acting = comments.filter((c) => c.data.state === 'acting');
  const open = (c: Doc<'comment'>) => c.data.state === 'pending' || c.data.state === 'acting';
  const groups = shownViews.map((v) => {
    const mine = dots.filter((d) => d.view === v);
    const word = mine.some((d) => d.look === 'run') ? 'Working' : mine.length && mine.every((d) => d.look === 'done') ? 'Done' : mine.some((d) => d.look === 'wait') ? 'Your turn' : mine.length ? 'Not yet' : has[v] ? 'Done' : 'Not yet';
    return { view: v, name: VIEW_NAME[v], dots: mine, word, comments: comments.filter((c) => open(c) && c.data.view === v).length };
  });
  // The step that comes next: the one running, else the one waiting on the person, else the first not done.
  const current = dots.find((d) => d.look === 'run') ?? dots.find((d) => d.status === 'waiting') ?? dots.find((d) => d.status === 'failed') ?? (run?.data.status === 'done' ? undefined : dots.find((d) => d.status === 'todo'));

  const openView = (to: View) => {
    if (to === 'board') return goTo(projectId, 'board');
    if (to === 'drafts') return goTo(projectId, target?.id ?? emptyWs('drafts'));
    if (to === 'edit') return goTo(projectId, cutting ? editOf(cutting.id) : emptyWs('edit'));
    if (!finishable) return goTo(projectId, emptyWs('final'));
    goTo(projectId, finalWs(final?.id ?? (article ? target?.id ?? archive!.id : shown?.id ?? target!.id)));
  };
  /** Whether a view opened empty has since been filled. */
  const filled = (v: View) => (v === 'drafts' ? Boolean(target) : v === 'edit' ? Boolean(cutting) : v === 'final' ? finishable : true);

  return {
    piece, project, versions, final, here, viewing, article, finishing, edited, spot, target, shown, editable, cutting, pictured, finishable,
    ...following, steps, dots, groups, current, round, waiting, acting, openView, filled,
  };
}

export type Making = ReturnType<typeof useMaking>;

// ---- What the right pane shows for a piece: its Details, of the piece or of one step

export type Side = { tab: 'step' | 'piece'; stepId: string };
const FIRST: Side = { tab: 'piece', stepId: '' };
let sides: ReadonlyMap<string, Side> = new Map();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useSide = (projectId: string) => useSyncExternalStore(subscribe, () => sides.get(projectId) ?? FIRST);
export function setSide(projectId: string, change: Partial<Side>) {
  sides = new Map(sides).set(projectId, { ...(sides.get(projectId) ?? FIRST), ...change });
  for (const l of listeners) l();
}

export const counted = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
