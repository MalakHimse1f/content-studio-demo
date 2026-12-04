// A campaign's days, which are plain calendar days in the workspace's own zone.
import { held, type Piece } from '@studio/shared/campaign';
import { dateIn, dayIn, weekdayIn } from '../schedule/when.ts';

export const noon = (day: string) => `${day}T12:00:00Z`;
export const short = (day: string) => `${weekdayIn(noon(day), 'UTC')} ${dateIn(noon(day), 'UTC')}`;
export const range = (from: string, to: string) => `${dateIn(noon(from), 'UTC')} – ${dateIn(noon(to), 'UTC')}`;
export const days = (from: string, to: string) => {
  const out: string[] = [];
  for (let d = new Date(noon(from)); d.toISOString().slice(0, 10) <= to && out.length < 130; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};
/** The day a piece really sits on: when it went out or is timed to, otherwise the day planned. */
export const shownDay = (p: Piece, zone: string) => (p.slot && held(p) ? dayIn(p.slot.data.postedAt ?? p.slot.data.at, zone) : p.day);
