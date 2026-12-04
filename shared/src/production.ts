import type { Data, Doc } from './domain.ts';
import { CUT, cutSettings, cutState, excerptLength, inFrames, productionEdits, shotTimes, slotOf } from './media.ts';

type Draft = Pick<Data<'draft'>, 'video' | 'preset'>;
type Version = Pick<Data<'version'>, 'items' | 'edit'>;
type Time = { id: string; start: number; length: number };

export function missingRecordings(draft: Draft, version?: Version) {
  return (draft.video?.shots ?? []).filter((shot) => {
    if (!shot.recording) return false;
    if (shot.recording.kind === 'camera' && version?.edit.excerpts?.[shot.id]?.layout === 'source') return false;
    const take = version?.edit.takes[shot.id];
    return !take || take.kind !== shot.recording.kind || (shot.recording.needsSound && !take.hasSound)
      || (take.kind === 'camera' && slotOf(version!, shot.id)?.media !== take.media);
  });
}

export const EXCERPT_AUDIO = { host: 'Host microphone', source: 'Source sound', silent: 'Both clips muted' } as const;
export const EXCERPT_RIGHTS = { cleared: 'Cleared for reuse', unreviewed: 'Reuse unreviewed', restricted: 'Reuse restricted' } as const;

export function activeExcerpts(draft: Draft, version?: Version) {
  return Object.fromEntries((draft.video?.shots ?? []).flatMap((shot) => {
    const excerpt = version?.edit.excerpts?.[shot.id];
    return excerpt ? [[shot.id, excerpt] as const] : [];
  }));
}

export function excerptIssues(draft: Draft, version: Version | undefined, takeSeconds: (takeId: string) => number | undefined) {
  return (draft.video?.shots ?? []).flatMap((shot, i) => {
    const excerpt = version?.edit.excerpts?.[shot.id];
    const name = shot.part || `Shot ${i + 1}`;
    const issue = (message: string) => [{ shotId: shot.id, message: `${name}: ${message}` }];
    if (!excerpt) return shot.excerpt ? issue('Attach the requested source excerpt.') : [];
    if (excerpt.rights === 'restricted') return issue('Replace the source excerpt or review its reuse decision.');
    if (excerpt.layout !== 'stacked') return [];
    if (shot.recording?.kind !== 'camera') return issue('Add a camera request for the host in Recordings.');
    const host = version!.edit.takes[shot.id];
    if (host?.kind !== 'camera' || slotOf(version!, shot.id)?.media !== host.media) return issue('Choose the host camera take in Recordings.');
    if (excerpt.audio === 'host' && !host.hasSound) return issue('Choose a host take with microphone audio or change the audio choice.');
    const duration = takeSeconds(host.takeId);
    if (duration && duration - cutSettings(draft, version, shot.id).from + 0.001 < excerptLength(excerpt)) {
      return issue('Shorten the source range, start the host earlier or choose a longer host take.');
    }
    return [];
  });
}

export function excerptApprovalIssue(draft: Draft, version: Version) {
  if (cutState(draft, version) === 'whole') return null;
  const shots = draft.video?.shots ?? [];
  const index = shots.findIndex((shot) => version.edit.excerpts?.[shot.id]?.rights !== undefined && version.edit.excerpts[shot.id]!.rights !== 'cleared');
  return index < 0 ? null : { shotId: shots[index]!.id, message: `Review reuse for ${shots[index]!.part || `shot ${index + 1}`} in Source clips before approving.` };
}

export function atTime(cue: { shotId: string | null; at: number }, times: Time[]) {
  const shot = cue.shotId ? times.find((t) => t.id === cue.shotId) : undefined;
  if (cue.shotId && !shot) return null;
  const end = shot ? shot.start + shot.length : (times.at(-1)?.start ?? 0) + (times.at(-1)?.length ?? 0);
  const start = (shot?.start ?? 0) + cue.at;
  return start < end ? { start, end } : null;
}

export const licenceLabel = (rights?: Data<'soundAsset'>['rights']) =>
  rights === 'cleared' ? 'Cleared' : rights === 'restricted' ? 'Restricted' : 'Licence unreviewed';

export function soundForMedia(library: Doc<'soundAsset'>[], media: string) {
  const matches = library.filter((sound) => sound.data.original === media || sound.data.media === media);
  return matches.find((sound) => sound.data.rights === 'restricted') ?? matches[0];
}

export function usedSounds(draft: Draft, version: Version) {
  if (cutState(draft, version) === 'whole' && slotOf(version, CUT)?.media) return [];
  const fromShots = (draft.video?.shots ?? []).map((s) => cutSettings(draft, version, s.id).sound);
  return [...new Set([version.edit.music, ...fromShots, ...productionEdits(draft, version).cues.map((c) => c.media)].filter((m): m is string => Boolean(m)))];
}

export function adSoundAllowed(library: Doc<'soundAsset'>[], media: string, music = false) {
  const sound = soundForMedia(library, media)?.data;
  return sound?.role === (music ? 'music' : 'light_whoosh') && sound.rights !== 'restricted';
}

/** Captions and recorded speech can end up outside the joined timing after a trim or a take change. */
export function productionTimingIssues(draft: Draft, version: Version, media: (id: string) => { mime: string; durationSec: number | null } | null | undefined) {
  const times = shotTimes(draft, version, (id) => {
    const info = media(id);
    return info?.mime.startsWith('video/') ? info.durationSec : null;
  });
  const { captions, takes } = productionEdits(draft, version);
  const joined = version.edit.joined;
  const duration = joined ? media(joined.media)?.durationSec : null;
  const savedLengths = joined?.shotLengths?.length === times.length;
  const last = times.at(-1);
  const estimated = last ? last.start + last.length : 0;
  // Old cuts can tell us the total, even when they did not keep the individual shot lengths.
  if (!savedLengths && duration && times.length === 1) times[0]!.length = Math.min(inFrames(duration + 0.005), times[0]!.length);
  const length = !savedLengths && duration ? duration : (last ? last.start + last.length : 0);
  const uncertain = !savedLengths && duration && times.length > 1 && Math.abs(estimated - duration) > 0.1
    && (captions.some((cue) => cue.shotId) || Object.values(takes).some((take) => take.kind === 'voice'));
  const clipped = captions.flatMap((cue) => {
    const timing = cue.shotId ? atTime(cue, times) : cue.at < length ? { start: cue.at, end: length } : null;
    if (timing && timing.end - timing.start >= cue.seconds - 0.05) return [];
    const detail = timing ? 'ends early' : 'falls outside the cut';
    return [{ id: cue.id, shotId: cue.shotId, start: times.find((time) => time.id === cue.shotId)?.start ?? 0, message: `Caption “${cue.words}” ${detail}.` }];
  });
  const speech = times.flatMap((time, index) => {
    const take = takes[time.id];
    const duration = take?.kind === 'voice' ? media(take.media)?.durationSec : null;
    if (!take || !duration || duration - take.from <= time.length + 0.15) return [];
    const name = draft.video?.shots[index]?.part || `Shot ${index + 1}`;
    return [{ id: take.takeId, shotId: time.id, start: time.start, message: `${name} uses ${time.length.toFixed(1)} s of ${(duration - take.from).toFixed(1)} s of voice.` }];
  });
  const wholeVoice = version.edit.voice && media(version.edit.voice)?.durationSec;
  const voice = wholeVoice && wholeVoice > length + 0.3
    ? [{ id: 'whole-voice', shotId: null, start: 0, message: `The video uses ${length.toFixed(1)} s of ${wholeVoice.toFixed(1)} s of voice.` }]
    : [];
  return [
    ...(uncertain ? [{ id: 'earlier-timings', shotId: null, start: 0, message: 'Check the captions and voice in this older cut. Join again to see the exact timing for each shot.' }] : []),
    ...clipped, ...speech, ...voice,
  ];
}
