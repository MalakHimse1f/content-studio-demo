// Words and steps for real start photos and screen-recording shots, shared by the app and its agents.
import type { Data } from './domain.ts';

export const REUSE_WORDS: Record<Data<'startPhoto'>['reuse'], string> = {
  own: 'Your own photo',
  free: 'Free to reuse and change',
  ask: 'Licence unclear: check before posting',
  no: 'May not be reused or changed',
};

export const DEVICE_NAMES: Record<Data<'screenDemo'>['device'], string> = { phone: 'Phone', laptop: 'Laptop', desktop: 'Desktop' };

/** What looks wrong about a recording for the device in the shot, judged by its size. Only a warning: the person decides. */
export function recordingWarning(device: Data<'screenDemo'>['device'], recording: { width: number | null; height: number | null } | null | undefined): string | null {
  const w = recording?.width, h = recording?.height;
  if (!w || !h) return null;
  if (device !== 'phone') return h > w ? `This recording is upright (${w}×${h}), and a ${device} screen is wide. Record the app on a computer.` : null;
  if (w / h > 0.66) return `This recording is ${w}×${h}, which isn’t the shape of an upright phone screen. Record it on a phone, in the real mobile app.`;
  if (w < 700) return `This recording is only ${w} px wide. A phone’s own screen recorder gives more, so check it came from the real mobile app on a phone.`;
  return null;
}

export type ScreenStep = 'recording' | 'photo' | 'plate' | 'laying' | 'failed' | 'stale' | 'done';
type Stretch = { from: number; to: number };
type Report = NonNullable<Data<'screenDemo'>['report']>;

const secs = (n: number) => `${n.toFixed(1)} s`;

/** One sentence on a stretch where the clip lost its green, the same in the job, for agents and on screen. */
export function lostWords(l: Stretch, seconds: number, device: Data<'screenDemo'>['device'] = 'phone'): string {
  const when = `from ${secs(l.from)} to ${secs(l.to)}`;
  if (l.from <= 0.05 && l.to < seconds - 0.05) return `The clip lost its green ${when}, at the start. There the screen follows how the ${device} moved just after, and fingers go behind the recording.`;
  if (l.to >= seconds - 0.05 && l.from > 0.05) return `The clip lost its green ${when}, at the end. There the screen carries on the way the ${device} was moving, and fingers go behind the recording.`;
  return `The clip lost its green ${when}. The recording is laid over the whole screen there, so fingers go behind it.`;
}

/** Where the screen runs off the picture, in the same words everywhere. */
export const edgeWords = (e: Stretch) => `The screen runs off the picture from ${secs(e.from)} to ${secs(e.to)}. Its shape is kept and the picture cuts it off.`;

/** The second to start the shot at when the clip lost its green only at its start, or null. */
export function leadIn(report: Report | null): number | null {
  if (!report || report.lost.length !== 1) return null;
  const [l] = report.lost;
  return l!.from <= 0.05 && l!.to < report.seconds - 0.3 ? l!.to : null;
}

/** What a lay was made from, so a change to any of it shows as not laid yet. */
export const inputsOf = (d: Data<'screenDemo'>) => `${d.plate}|${d.recording}|${d.device === 'phone' ? '' : `${d.device}|`}${JSON.stringify(d.settings)}`.slice(0, 200);

/** The last overlay no longer matches what the shot is set up with: another recording, or another clip, device
 * or setting that hasn't been laid yet. */
export const overlayBehind = (d: Data<'screenDemo'>) => Boolean(d.result && d.laidWith && (d.recording !== d.laidWith.recording || (d.plate && d.laid !== inputsOf(d))));

/** The step a screen-recording shot is at: the first thing it still needs. */
export function screenStep(d: Data<'screenDemo'>, extra: { job: Data<'job'> | null }): ScreenStep {
  if (extra.job?.status === 'running') return 'laying';
  if (!d.recording) return 'recording';
  if (!d.plate && !d.photoId) return 'photo';
  if (!d.plate) return 'plate';
  if (extra.job?.status === 'failed' && d.laid !== inputsOf(d)) return 'failed';
  if (!d.result) return 'stale';
  if (d.laid !== inputsOf(d)) return 'stale';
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
    default: {
      const start = leadIn(d.report);
      if (start !== null) return `Laid, but the clip lost its green at the start, up to ${secs(start)}. Start the shot there (video_edit from ${start}, free), or green the start frame and make the clip again.`;
      return d.report?.lost.length ? 'Laid, but the clip lost its green in places. Check those frames and keep the good part.' : 'Laid and in the shot. Check it frame by frame.';
    }
  }
}
