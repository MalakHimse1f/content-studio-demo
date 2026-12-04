// What on the schedule waits on the person: an approved piece with no time, a time an agent suggested,
// a time that passed without being marked, and a check-in that wants a screenshot or a look at its numbers.
import type { Doc } from '@studio/shared/domain';

export type Need =
  | { kind: 'late'; id: string; project: Doc<'project'> | undefined; slot: Doc<'slot'> }
  | { kind: 'yes'; id: string; project: Doc<'project'> | undefined; slot: Doc<'slot'> }
  | { kind: 'check'; id: string; project: Doc<'project'> | undefined; slot: Doc<'slot'>; checkin: Doc<'checkin'> }
  | { kind: 'time'; id: string; project: Doc<'project'> };

export const checkinDue = (c: Doc<'checkin'>, now = Date.now()) => c.data.status === 'review' || (c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= now);

export function needsOf(projects: Doc<'project'>[], slots: Doc<'slot'>[], checkins: Doc<'checkin'>[], now = Date.now()): Need[] {
  const live = slots.filter((s) => s.data.status !== 'skipped').sort((a, b) => a.data.at.localeCompare(b.data.at));
  const project = (id: string) => projects.find((p) => p.id === id);
  const late = live.filter((s) => s.data.status === 'scheduled' && Date.parse(s.data.at) < now).map((slot) => ({ kind: 'late' as const, id: slot.id, slot, project: project(slot.data.projectId) }));
  const yes = live.filter((s) => s.data.status === 'proposed').map((slot) => ({ kind: 'yes' as const, id: slot.id, slot, project: project(slot.data.projectId) }));
  // One line per post: the check-in that asks most (numbers to look at before a screenshot), then the oldest.
  const asking = checkins.filter((c) => checkinDue(c, now)).sort((a, b) => Number(b.data.status === 'review') - Number(a.data.status === 'review') || a.data.dueAt.localeCompare(b.data.dueAt));
  const check = asking.filter((c, i) => asking.findIndex((d) => d.data.slotId === c.data.slotId) === i).flatMap((checkin) => {
    const slot = live.find((s) => s.id === checkin.data.slotId);
    return slot ? [{ kind: 'check' as const, id: checkin.id, slot, checkin, project: project(slot.data.projectId) }] : [];
  });
  const time = projects
    .filter((p) => p.data.stage === 'done' && p.data.record !== 'archived' && p.data.record !== 'posted' && !live.some((s) => s.data.projectId === p.id))
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .map((p) => ({ kind: 'time' as const, id: p.id, project: p }));
  return [...late, ...yes, ...check, ...time];
}
