import type { z } from 'zod';

import type { Data, MediaInfo, reviewLane } from './domain.ts';
import { CUT, cutMark, cutState, FPS, mediaMark, shotTimes, slotOf } from './media.ts';

export type ReviewLane = z.infer<typeof reviewLane>;
export const SOURCE_LANES = ['words', 'video', 'voice', 'music'] as const;
export const RENDER_LANES = ['video', 'mixed'] as const;
export const LANE_NAMES: Record<ReviewLane, string> = { words: 'Words', video: 'Video', voice: 'Voice', music: 'Music', mixed: 'Mixed audio' };

type Media = (id: string) => Pick<MediaInfo, 'durationSec' | 'mime'> | undefined | null;

/** The cut Final actually plays, including an old render while a new edit is underway. */
export function finalReview(draft: Data<'draft'>, version: Data<'version'>, media: Media, playerDuration?: number) {
  const film = slotOf(version, CUT)?.media ?? null;
  const times = shotTimes(draft, version, (id) => media(id)?.durationSec);
  const shotLength = times.reduce((sum, shot) => sum + shot.length, 0);
  const state = cutState(draft, version);
  const duration = film ? playerDuration ?? media(film)?.durationSec ?? (state === 'current' ? shotLength : 0) : shotLength;
  // Without render timings the individual boundaries can't be verified from the file's duration alone.
  const sources = times.length > 0 && (!film || (state === 'current' && version.edit.joined?.shotLengths?.length === times.length
    && Math.abs(duration - shotLength) <= 1 / FPS + 0.001));
  const sourceId = `shots:${cutMark(draft, version)}:${mediaMark(JSON.stringify(times))}`;
  const cutId = film ? `media:${film}` : sourceId;
  return { cutId, sourceId, film, times, duration, sources, state, lanes: sources ? SOURCE_LANES : RENDER_LANES };
}

export function reviewRange(start: number, end: number, duration: number) {
  const clamp = (time: number) => Math.min(duration, Math.max(0, Math.round(time * 1000) / 1000));
  return { start: clamp(Math.min(start, end)), end: clamp(Math.max(start, end)) };
}

export function reviewRevisionReady(draft: Data<'draft'>, version: Data<'version'>, media: Media) {
  if (!draft.video || version.making) return null;
  const review = finalReview(draft, version, media);
  return review.film && media(review.film)?.mime.startsWith('video/') && review.duration > 0
    && (review.state === 'current' || review.state === 'whole') ? review.cutId : null;
}
