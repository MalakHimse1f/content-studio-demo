// Every idea of a workspace as one line: where it stands, when it goes out, and what it is.
import type { Data, Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL, STAGE_LABEL } from '@studio/shared/labels';

export type Stand = 'decide' | 'making' | 'approved' | 'scheduled' | 'posted' | 'turned' | 'archived';

export const STANDS: Array<[Stand | '', string]> = [['', 'All'], ['decide', 'To decide'], ['making', 'Making'], ['approved', 'Approved'], ['scheduled', 'Scheduled'], ['posted', 'Posted'], ['turned', 'Turned down'], ['archived', 'Archived']];

/** Put away: only shown when asked for. */
export const isAway = (stand: Stand) => stand === 'turned' || stand === 'archived';

export type Row = {
  id: string;
  concept: Doc<'concept'> | null;
  project: Doc<'project'> | null;
  slot: Doc<'slot'> | null;
  title: string;
  platform: Data<'concept'>['platform'];
  format: Data<'concept'>['format'];
  accountId: string | null;
  stand: Stand;
  label: string;
  /** How far along, for sorting. */
  step: number;
  /** When it goes out, or went. */
  when: string | null;
  updated: string;
};

const MAKING: Record<Data<'project'>['stage'], number> = { todo: 1, board: 2, draft: 3, media: 4, done: 5 };
const AFTER: Record<Exclude<Stand, 'decide' | 'making'>, [number, string]> = { approved: [5, 'Approved'], scheduled: [6, 'Scheduled'], posted: [7, 'Posted'], turned: [8, 'Turned down'], archived: [9, 'Archived'] };

function standOf(concept: Doc<'concept'> | null, project: Doc<'project'> | null, slot: Doc<'slot'> | null): Stand {
  if (concept?.data.status === 'rejected') return 'turned';
  if (project?.data.record === 'archived') return 'archived';
  if (concept?.data.status === 'new' && (!project || project.data.stage === 'todo')) return 'decide';
  if (slot && slot.data.status !== 'posted') return 'scheduled';
  if (slot || project?.data.record === 'posted') return 'posted';
  return project?.data.stage === 'done' ? 'approved' : 'making';
}

function row(concept: Doc<'concept'> | null, project: Doc<'project'> | null, slots: Doc<'slot'>[]): Row {
  const mine = project ? slots.filter((s) => s.data.projectId === project.id && s.data.status !== 'skipped').sort((a, b) => b.data.at.localeCompare(a.data.at)) : [];
  // A time still ahead of it says more than a post already out.
  const slot = mine.find((s) => s.data.status !== 'posted') ?? mine[0] ?? null;
  const stand = standOf(concept, project, slot);
  const what = (project ?? concept)!.data;
  const [step, label] = stand === 'decide' ? [0, 'To decide']
    : stand === 'making' ? (project ? [MAKING[project.data.stage], STAGE_LABEL[project.data.stage]] : [1, 'Kept'])
    : stand === 'scheduled' && slot?.data.status === 'proposed' ? [6, 'Needs your yes']
    : AFTER[stand];
  return {
    id: concept?.id ?? project!.id, concept, project, slot,
    title: what.title, platform: what.platform, format: what.format, accountId: what.accountId,
    stand, label: label as string, step: step as number,
    when: stand === 'scheduled' ? slot!.data.at : stand === 'posted' && slot ? slot.data.postedAt ?? slot.data.at : null,
    updated: [concept?.updatedAt, project?.updatedAt, slot?.updatedAt].filter(Boolean).sort().at(-1)!,
  };
}

export function rowsOf(concepts: Doc<'concept'>[], projects: Doc<'project'>[], slots: Doc<'slot'>[]): Row[] {
  const taken = new Set<string>();
  const rows = concepts.map((c) => {
    const project = projects.find((p) => p.data.conceptId === c.id) ?? null;
    if (project) taken.add(project.id);
    return row(c, project, slots);
  });
  // A piece started without an idea, or whose idea was removed, is still here to be managed.
  return [...rows, ...projects.filter((p) => !taken.has(p.id)).map((p) => row(null, p, slots))];
}

export type Sort = { by: 'title' | 'format' | 'stage' | 'when' | 'updated'; down: boolean };

export const kindOf = (r: Row) => `${PLATFORM_LABEL[r.platform]} · ${FORMAT_LABEL[r.format]}`;

export function sorted(rows: Row[], { by, down }: Sort): Row[] {
  const key = (r: Row) => (by === 'title' ? r.title : by === 'format' ? `${FORMAT_LABEL[r.format]} ${PLATFORM_LABEL[r.platform]}` : by === 'stage' ? String(r.step) : by === 'when' ? r.when ?? '' : r.updated);
  return [...rows].sort((a, b) => {
    // Whichever way the dates run, a line without one goes last.
    if (by === 'when' && Boolean(a.when) !== Boolean(b.when)) return a.when ? -1 : 1;
    const order = key(a).localeCompare(key(b), undefined, { sensitivity: 'base', numeric: true });
    return (down ? -order : order) || b.updated.localeCompare(a.updated) || a.id.localeCompare(b.id);
  });
}
