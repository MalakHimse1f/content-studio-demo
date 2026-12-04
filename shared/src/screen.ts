// Words and steps for real start photos and screen-recording shots, shared by the app and its agents.
import type { Data } from './domain.ts';

export const REUSE_WORDS: Record<Data<'startPhoto'>['reuse'], string> = {
  own: 'Your own photo',
  free: 'Free to reuse and change',
  ask: 'Licence unclear: check before posting',
  no: 'May not be reused or changed',
};

export const DEVICE_NAMES: Record<Data<'screenDemo'>['device'], string> = { phone: 'Phone', laptop: 'Laptop', desktop: 'Desktop' };

export type ScreenStep = 'recording' | 'photo' | 'plate' | 'laying' | 'failed' | 'stale' | 'done';

/** The step a screen-recording shot is at: the first thing it still needs. */
export function screenStep(d: Data<'screenDemo'>, extra: { job: Data<'job'> | null }): ScreenStep {
  if (extra.job?.status === 'running') return 'laying';
  if (!d.recording) return 'recording';
  if (!d.plate && !d.photoId) return 'photo';
  if (!d.plate) return 'plate';
  if (extra.job?.status === 'failed' && d.laid !== `${d.plate}|${d.recording}|${JSON.stringify(d.settings)}`.slice(0, 200)) return 'failed';
  if (!d.result) return 'stale';
  if (d.laid !== `${d.plate}|${d.recording}|${JSON.stringify(d.settings)}`.slice(0, 200)) return 'stale';
  return 'done';
}

export function screenNext(d: Data<'screenDemo'>, extra: { job: Data<'job'> | null }): string {
  switch (screenStep(d, extra)) {
    case 'laying': return 'The studio is laying the recording over the green screen.';
    case 'recording': return 'Waiting for their screen recording of the app.';
    case 'photo': return `Needs a real photo of someone using a ${d.device}, with no face in it (start_photo_save, then screen_set photoId).`;
    case 'plate': return 'Needs the green-screen clip made from the photo. It costs money: estimate_propose first.';
    case 'failed': return `Laying it failed: ${extra.job?.error ?? ''}`.trim();
    case 'stale': return 'Changed since it was laid: screen_lay lays it again, free.';
    default: return d.report?.lost.length ? 'Laid, but the clip lost its green in places. Check those frames and keep the good part.' : 'Laid and in the shot. Check it frame by frame.';
  }
}
