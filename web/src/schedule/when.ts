// Times as the workspace reads them. A client in another time zone is scheduled in theirs.
import type { Doc } from '@studio/shared/domain';

export const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const zoneOf = (workspace: Doc<'workspace'> | undefined) => workspace?.data.timezone || myZone();

const part = (iso: string | number, timeZone: string, options: Intl.DateTimeFormatOptions) => {
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat('en-US', options).format(new Date(iso));
  }
};

export const timeIn = (iso: string, zone: string) => part(iso, zone, { hour: 'numeric', minute: '2-digit' });
export const weekdayIn = (iso: string, zone: string) => part(iso, zone, { weekday: 'short' });
export const dateIn = (iso: string, zone: string) => part(iso, zone, { month: 'short', day: 'numeric' });
export const fullIn = (iso: string, zone: string) => `${weekdayIn(iso, zone)}, ${dateIn(iso, zone)} · ${timeIn(iso, zone)}`;

/** "2026-03-07T09:30" as a clock on the wall in that zone. */
export function wallIn(iso: string | number, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

/** The moment a wall-clock time in that zone happens. */
export function fromWall(wall: string, zone: string): string {
  const meant = Date.parse(`${wall}:00Z`);
  const off = (at: number) => Date.parse(`${wallIn(at, zone)}:00Z`) - Math.floor(at / 60_000) * 60_000;
  const first = meant - off(meant);
  return new Date(meant - off(first)).toISOString();
}

export const dayIn = (iso: string | number, zone: string) => wallIn(iso, zone).slice(0, 10);

/** Monday of the week a day falls in, as a day. */
export function weekOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function offsetWords(hours: number): string {
  if (hours === 0) return 'at once';
  if (hours < 1) return `+${Math.round(hours * 60)} min`;
  if (hours < 48) return `+${+hours.toFixed(1)} h`;
  return `+${+(hours / 24).toFixed(1)} days`;
}
