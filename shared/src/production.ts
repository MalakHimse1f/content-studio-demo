import type { Data, Doc } from './domain.ts';
import { CUT, cutSettings, cutState, productionEdits, slotOf } from './media.ts';

type Draft = Pick<Data<'draft'>, 'video' | 'preset'>;
type Version = Pick<Data<'version'>, 'items' | 'edit'>;
type Time = { id: string; start: number; length: number };

export function missingRecordings(draft: Draft, version?: Version) {
  return (draft.video?.shots ?? []).filter((shot) => {
    if (!shot.recording) return false;
    const take = version?.edit.takes[shot.id];
    return !take || take.kind !== shot.recording.kind || (shot.recording.needsSound && !take.hasSound)
      || (take.kind === 'camera' && slotOf(version!, shot.id)?.media !== take.media);
  });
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

export function usedSounds(draft: Draft, version: Version) {
  if (cutState(draft, version) === 'whole' && slotOf(version, CUT)?.media) return [];
  const fromShots = (draft.video?.shots ?? []).map((s) => cutSettings(draft, version, s.id).sound);
  return [...new Set([version.edit.music, ...fromShots, ...productionEdits(draft, version).cues.map((c) => c.media)].filter((m): m is string => Boolean(m)))];
}

export function adSoundAllowed(library: Doc<'soundAsset'>[], media: string, music = false) {
  return library.some((s) => s.data.media === media && s.data.role === (music ? 'music' : 'light_whoosh'));
}
