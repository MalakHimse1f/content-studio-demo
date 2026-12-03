// A video as it will play: the joined file, or the shots as the edit has them, with their words and sound.
import { useEffect, useRef, type CSSProperties, type RefObject, type SyntheticEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { cutSettings, screenWords, shotTimes, slotOf, wordsClass, WORDS_CSS } from '@studio/shared/media';
import { useStudio } from '../lib/store.ts';

type Version = Doc<'version'>;
type Draft = Doc<'draft'>;

/** The prototype keeps a video unseen until it has a frame to show. */
export const arrived = (e: SyntheticEvent<HTMLVideoElement>) => e.currentTarget.classList.add('on');

/** Holds a player to the studio's own playhead. `at` is null when its moment hasn't come or has gone. */
function useFollow(player: RefObject<HTMLMediaElement | null>, at: number | null, playing: boolean, volume = 1) {
  useEffect(() => {
    const el = player.current;
    if (!el) return;
    el.volume = Math.min(1, Math.max(0, volume));
    if (at === null || (el.duration && at >= el.duration)) return el.pause();
    if (Math.abs(el.currentTime - at) > (playing ? 0.3 : 0.04)) el.currentTime = at;
    if (playing && el.paused) void el.play().catch(() => {});
    if (!playing && !el.paused) el.pause();
  });
}

function Sound({ media, at, playing, volume, loop = false }: { media: string; at: number | null; playing: boolean; volume: number; loop?: boolean }) {
  const player = useRef<HTMLAudioElement>(null);
  const length = useStudio((s) => s.media.get(media)?.durationSec ?? 0);
  useFollow(player, at !== null && loop && length ? at % length : at, playing, volume);
  return <audio ref={player} src={`/media/${media}`} preload="auto" />;
}

export const useShotTimes = (draft: Draft, version: Version) => {
  const media = useStudio((s) => s.media);
  return shotTimes(draft.data, version.data, (id) => media.get(id)?.durationSec);
};

export const lengthOf = (times: Array<{ start: number; length: number }>) => times.reduce((n, s) => n + s.length, 0);

type Props = { draft: Draft; version: Version; t: number; playing: boolean; /** The finished file to play, if that is what to show. */ film: string | null };

export function Preview({ draft, version, t, playing, film }: Props) {
  const times = useShotTimes(draft, version);
  const video = draft.data.video!;
  const now = times.find((s) => t < s.start + s.length) ?? times.at(-1);
  const shot = video.shots.find((s) => s.id === now?.id);
  const item = shot && slotOf(version.data, shot.id);
  const set = shot && cutSettings(draft.data, version.data, shot.id);
  const mime = useStudio((s) => (item?.media ? s.media.get(item.media)?.mime : undefined));
  const whole = useStudio((s) => (film ? s.media.get(film)?.durationSec : null));
  const player = useRef<HTMLVideoElement>(null);
  const into = now ? Math.max(0, t - now.start) : 0;
  const moving = Boolean(item?.media && mime?.startsWith('video/'));
  useFollow(player, film ? Math.min(t, (whole ?? Infinity) - 0.03) : moving ? set!.from + into : null, playing);

  if (film) return <video ref={player} key={film} src={`/media/${film}`} playsInline preload="auto" onLoadedData={arrived} />;
  if (!shot || !now || !set) return null;
  const style = { transform: `scale(${(set.framing === 'close' ? 1.25 : 1) * (set.push && !moving ? 1 + 0.055 * Math.min(1, into / now.length) : 1)})`, objectFit: set.framing === 'whole' ? 'contain' : 'cover' } as CSSProperties;
  const words = set.words === 'off' ? '' : screenWords(item?.headline ?? '');
  const speaking = Boolean(version.data.edit.voice) || times.some((s) => {
    const line = cutSettings(draft.data, version.data, s.id).sound;
    return line && t >= s.start && t < s.start + s.length;
  });
  return (
    <div className="pv">
      <style>{WORDS_CSS}</style>
      {item?.media && set.framing === 'whole' && (moving ? null : <img className="pv-soft" src={`/media/${item.media}`} alt="" />)}
      {item?.media
        ? moving
          ? <video ref={player} key={`${shot.id}${item.media}`} className="on" style={style} src={`/media/${item.media}`} muted={!set.keepSound} playsInline preload="auto" />
          : <img key={`${shot.id}${item.media}`} style={style} src={`/media/${item.media}`} alt={shot.sees} />
        : <span className="lb-none"><span>{shot.part || 'Empty shot'}</span><small>{shot.sees}</small></span>}
      {words && <div className={wordsClass(draft.data, set.words)}><p><span>{words}</span></p></div>}
      {version.data.edit.voice && <Sound media={version.data.edit.voice} at={t} playing={playing} volume={1} />}
      {times.map((s) => {
        const line = cutSettings(draft.data, version.data, s.id).sound;
        return line ? <Sound key={s.id} media={line} at={t >= s.start ? t - s.start : null} playing={playing} volume={1} /> : null;
      })}
      {/* The finished file ducks the music properly; here it is simply turned down while someone speaks. */}
      {version.data.edit.music && <Sound media={version.data.edit.music} at={version.data.edit.musicFrom + t} playing={playing} volume={version.data.edit.musicVolume * (speaking ? 0.45 : 1)} loop />}
    </div>
  );
}
