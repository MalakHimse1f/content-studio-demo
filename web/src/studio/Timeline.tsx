import { useRef, useState, type CSSProperties, type DragEvent, type HTMLAttributes, type PointerEvent as Press, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { LANE_NAMES, RENDER_LANES, SOURCE_LANES, type ReviewLane } from '@studio/shared/finalReview';
import { cutSettings, cutState, screenWords, shotMedia, slotOf, unfilledShots } from '@studio/shared/media';
import { atTime, missingRecordings } from '@studio/shared/production';
import { useStudio } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';
import type { Anchor } from './CommentPop.tsx';
import { bring, changeEdit, clockWords, DRAG, join, putMedia, setHead, useHead, useJoin, useWave } from './edit.ts';
import { Arriving } from './Place.tsx';
import { lengthOf, useShotTimes } from './Preview.tsx';
import { useExcerptIssues } from './Production.tsx';
import { replaceMedia } from './replace.tsx';
import { download, shownFiles } from './versions.ts';

type Version = Doc<'version'>;
type Draft = Doc<'draft'>;
const carries = (e: DragEvent) => e.dataTransfer.types.includes(DRAG) || e.dataTransfer.types.includes('Files');

/** Somewhere a bin item, or a file from the computer, can be let go. */
export const target = (open: boolean, take: (media: string) => unknown) => (open ? {
  onDragOver: (e: DragEvent) => { if (!carries(e)) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.classList.add('drop'); },
  onDragLeave: (e: DragEvent) => e.currentTarget.classList.remove('drop'),
  onDrop: (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.classList.remove('drop');
    const media = e.dataTransfer.getData(DRAG);
    if (media) void take(media);
    else void bring(e.dataTransfer.files[0], take);
  },
} : {});

export function Wave({ media }: { media: string }) {
  const peaks = useWave(media);
  return (
    <svg viewBox={`0 0 ${peaks.length || 1} 100`} preserveAspectRatio="none" aria-hidden="true">
      {peaks.map((p, i) => <rect key={i} x={i + 0.18} width={0.64} y={50 - Math.max(2, p * 43)} height={Math.max(4, p * 86)} />)}
    </svg>
  );
}

const across = (start: number, length: number, total: number) => ({ left: `calc(${(start / total) * 100}% + 1px)`, width: `calc(${(length / total) * 100}% - 2px)` }) as CSSProperties;

export type Spot = (anchor: Pick<Anchor, 'targetId' | 'x' | 'y' | 't'>, about: string, commentId?: string) => void;
type Trim = { id: string; side: 'l' | 'r'; x: number; seconds: number; from: number; clip: number | null; by: number };

/** What dragging an edge of a shot makes of it. */
function trimmed({ side, seconds, from, clip, by }: Trim) {
  const tenth = (n: number) => Math.round(n * 10) / 10;
  if (side === 'r') return { from, seconds: tenth(Math.min(clip === null ? 120 : clip - from, Math.max(0.5, seconds + by))) };
  const start = Math.min(Math.max(0, from + by), from + seconds - 0.5);
  return { from: tenth(start), seconds: tenth(seconds - (start - from)) };
}

type Review = {
  times: ReturnType<typeof useShotTimes>; duration: number; sources: boolean;
  t: number; playing: boolean; seek: (t: number) => void; toggle: () => void;
  tools: ReactNode; gestures: HTMLAttributes<HTMLDivElement>;
  row: (lane: ReviewLane) => HTMLAttributes<HTMLDivElement>;
  marks: (lane: ReviewLane) => ReactNode;
};

type Props = { project: Doc<'project'>; draft: Draft; version: Version; film: string | null; commenting: boolean }
  & ({ review: Review; locked?: never; making?: never; onSpot?: never; pending?: never; opened?: never }
    | { review?: never; locked: boolean; making: boolean; onSpot: Spot;
      /** The moment of a comment being written, and the comment open now, if any. */
      pending: number | null; opened: string | null });

export function Timeline({ project, draft, version, film, commenting, review, locked, making, onSpot, pending = null, opened = null }: Props) {
  const editTimes = useShotTimes(draft, version);
  const times = review?.times ?? editTimes;
  const total = Math.max(review?.duration ?? lengthOf(times), 0.001);
  const editTime = useHead(version.id, (h) => h.t);
  const editPlaying = useHead(version.id, (h) => h.playing);
  const editPicked = useHead(version.id, (h) => h.shot);
  const t = review?.t ?? editTime;
  const playing = review?.playing ?? editPlaying;
  const picked = review ? '' : editPicked;
  const sources = review?.sources ?? true;
  const editable = !review && !locked;
  const media = useStudio((s) => s.media);
  const comments = useStudio((s) => s.docs);
  const state = cutState(draft.data, version.data);
  const joining = useJoin(version);
  const empty = unfilledShots(draft.data, version.data);
  const sourceIssue = useExcerptIssues(draft, version)[0];
  const { edit } = version.data;
  const scrubbing = useRef(false);
  const [trim, setTrim] = useState<Trim | null>(null);
  const lane = useRef<HTMLDivElement>(null);
  const timeAt = (clientX: number) => {
    const r = lane.current!.getBoundingClientRect();
    return Math.min(total - 0.02, Math.max(0, ((clientX - r.left) / r.width) * total));
  };
  const seek = (clientX: number) => setHead(version.id, { t: timeAt(clientX) });
  const down = (e: Press) => {
    const on = e.target as Element;
    if (on.closest('.cpin')) return;
    const block = on.closest<HTMLElement>('[data-shot]');
    const sound = on.closest<HTMLElement>('[data-sound]')?.dataset.sound;
    if (commenting && sound && onSpot) {
      const t = Math.round(timeAt(e.clientX) * 10) / 10;
      setHead(version.id, { t, playing: false, shot: '' });
      return onSpot({ targetId: sound, x: null, y: null, t }, `the ${sound} of ${version.data.label}, at ${t}s`);
    }
    const edge = on.closest<HTMLElement>('[data-trim]')?.dataset.trim as Trim['side'] | undefined;
    if (edge && block) {
      const id = block.dataset.shot!;
      const set = cutSettings(draft.data, version.data, id);
      const held = media.get(slotOf(version.data, id)?.media ?? '');
      const clip = held?.mime.startsWith('video/') ? held.durationSec ?? null : null;
      setHead(version.id, { shot: id, playing: false, t: times.find((s) => s.id === id)!.start });
      setTrim({ id, side: edge, x: e.clientX, seconds: times.find((s) => s.id === id)!.length, from: set.from, clip, by: 0 });
      return lane.current!.setPointerCapture(e.pointerId);
    }
    setHead(version.id, { shot: block?.dataset.shot ?? '', playing: false });
    seek(e.clientX);
    scrubbing.current = true;
    lane.current!.setPointerCapture(e.pointerId);
  };
  const move = (e: Press) => {
    if (trim) setTrim({ ...trim, by: ((e.clientX - trim.x) / lane.current!.getBoundingClientRect().width) * total });
    else if (scrubbing.current) seek(e.clientX);
  };
  const up = () => {
    scrubbing.current = false;
    if (!trim) return;
    const next = trimmed(trim);
    if (Math.abs(trim.by) > 0.04) void changeEdit(version, { shot: { id: trim.id, seconds: next.seconds, ...(trim.side === 'l' ? { from: next.from } : {}) } });
    setTrim(null);
  };
  const pins = review ? [] : [...comments.values()].flatMap((d) => {
    const c = d as Doc<'comment'>;
    if (!(c.kind === 'comment' && c.data.anchor.kind === 'time' && !c.data.anchor.review && c.data.anchor.versionId === version.id && c.data.anchor.t !== null && !c.data.resolved)) return [];
    // A comment on a shot stays with its shot when the ones before it change length.
    const span = times.find((s) => s.id === c.data.anchor.targetId);
    const t = c.data.anchor.t;
    return [{ c, at: !span || (t >= span.start && t < span.start + span.length) ? Math.min(t, total) : span.start }];
  });
  const step = total > 100 ? Math.ceil(total / 100) * 5 : total > 40 ? 10 : total > 16 ? 5 : total > 8 ? 2 : 1;
  const minor = Math.max(1, Math.floor(step / 5));
  const ticks = Array.from({ length: Math.floor(total / minor) + 1 }, (_, i) => i * minor);
  const spoken = times.flatMap((s) => { const line = edit.shots[s.id]?.sound; return line ? [{ ...s, line, long: media.get(line)?.durationSec ?? s.length }] : []; });
  const files = shownFiles(version, draft);
  const summary = [`${times.length} ${times.length === 1 ? 'shot' : 'shots'}`, edit.music ? 'music' : '', edit.voice || spoken.length ? 'voice and sound' : ''].filter(Boolean).join(' · ');
  const row = (id: ReviewLane, body: ReactNode, events?: HTMLAttributes<HTMLDivElement> & { 'data-sound'?: string }) => (
    <div className="trk" data-lane={id} {...events} {...review?.row(id)}>{body}{review?.marks(id)}</div>
  );
  const videoRows = times.map((s, i) => {
    const file = shotMedia(version.data, s.id);
    const shot = draft.data.video!.shots[i]!;
    const part = shot.part || `Shot ${i + 1}`;
    const trimHere = editable && !edit.excerpts[s.id] && !shot.excerpt;
    return (
      <div key={s.id} data-shot={s.id} className={`blk vid${file ? '' : ' empty'}${picked === s.id ? ' sel' : ''}`} style={across(s.start, trim?.id === s.id ? trimmed(trim).seconds : s.length, total)} title={`${part} · ${s.length.toFixed(1)} s`} {...target(trimHere, (m) => putMedia(version, s.id, m))}>
        {file && <Arriving key={file} media={file} turn={i} />}
        <span>{trim?.id === s.id ? `${trimmed(trim).seconds.toFixed(1)} s` : part}</span>
        {trimHere && <i className="trim r" data-trim="r" title="Drag to trim" />}
        {trimHere && media.get(file ?? '')?.mime.startsWith('video/') && <i className="trim l" data-trim="l" title="Drag to start later" />}
      </div>
    );
  });
  return (
    <div className="tline on" aria-label="Time line">
      <div className="tl-h">
        <button type="button" className="icon-btn" disabled={Boolean(review && commenting)} onClick={() => review ? review.seek(0) : setHead(version.id, { t: 0 })} title="Back to the start" aria-label="Back to the start"><Icon svg={IC.back} /></button>
        <button type="button" className="icon-btn pri" disabled={Boolean(review && commenting)} onClick={() => review ? review.toggle() : setHead(version.id, { playing: !playing })} title="Play or pause (Space)" aria-label={playing ? 'Pause' : 'Play'}><Icon svg={playing ? IC.pause : IC.play} /></button>
        <span className="tl-time">{clockWords(t)} <em>/ {clockWords(total)}</em></span>
        <span className="grow card-m">{sources ? summary : ''}</span>
        {review?.tools}
        {joining.running !== null
          ? <span className="tl-note" role="status">Joining · {joining.running}%</span>
          : state === 'current' ? <span className="tl-note">Joined</span> : null}
        {/* With no shot picked, the pane beside carries this button. */}
        {editable && picked && state !== 'current' && (
          <button type="button" className="btn sm pri" disabled={Boolean(sourceIssue) || empty.length > 0 || joining.running !== null || making || missingRecordings(draft.data, version.data).length > 0} title={sourceIssue?.message ?? (empty.length ? 'Fill every shot first' : making ? 'Shots are still being made' : 'Makes one video from these shots, free, on this computer')} onClick={() => void join(version)}>
            {state === 'behind' ? 'Join again' : state === 'whole' ? 'Join the shots' : 'Join the video'}
          </button>
        )}
        {!review && film && <button type="button" className="btn sm" aria-label="Download" onClick={() => download(files, `${project.data.title.slice(0, 60).replace(/[^\w -]+/g, '')} ${version.data.label}`.trim(), (m) => media.get(m)?.mime ?? '')}><Icon svg={IC.dl} /><span>Download</span></button>}
      </div>
      <div className="tl-body">
        <div className="tl-lab">{(sources ? SOURCE_LANES : RENDER_LANES).map((id) => <span key={id}>{LANE_NAMES[id]}</span>)}</div>
        <div className={`tl-lane${commenting ? ' say' : ''}`} ref={lane} {...(review?.gestures ?? { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up })}>
          <div className="ruler">{ticks.map((s) => <i key={s} style={{ left: `${(s / total) * 100}%` }} />)}{ticks.filter((s) => s % step === 0 && s < total - step * 0.4).map((s) => <span key={`n${s}`} style={{ left: `${(s / total) * 100}%`, ...(s === 0 ? { transform: 'none', paddingLeft: 5 } : {}) }}>{s}s</span>)}</div>
          {sources && row('words', <>{times.map((s) => {
            const item = slotOf(version.data, s.id);
            const set = cutSettings(draft.data, version.data, s.id);
            const words = set.words === 'off' ? '' : screenWords(item?.headline ?? '');
            return words ? <div key={s.id} data-shot={s.id} className={`blk txt${picked === s.id ? ' sel' : ''}`} style={across(s.start, s.length, total)} title={words}>{words}</div> : null;
          })}{edit.captions.map((cue) => {
            const at = atTime(cue, times);
            return at && <div key={cue.id} className="blk txt" style={across(at.start, Math.min(cue.seconds, at.end - at.start), total)} title={cue.words}>{cue.words}</div>;
          })}</>)}
          {row('video', sources ? videoRows : film && <div className="blk vid" style={across(0, total, total)}><span>Finished video</span></div>)}
          {sources && row('voice', <>
            {edit.voice && <div className="blk aud" style={across(0, Math.min(total, media.get(edit.voice)?.durationSec ?? total), total)}><Wave media={edit.voice} /><span>{media.get(edit.voice)?.name}</span></div>}
            {times.map((s) => {
              const take = edit.takes[s.id];
              return take?.kind === 'voice' ? <div key={take.takeId} data-shot={s.id} className="blk aud"
                style={across(s.start, Math.min(s.length, media.get(take.media)?.durationSec ?? s.length), total)}><Wave media={take.media} /><span>Recorded voice</span></div> : null;
            })}
            {edit.cues.map((cue) => {
              const at = atTime(cue, times);
              const length = Math.min(cue.seconds ?? Infinity, (media.get(cue.media)?.durationSec ?? total) - cue.from);
              return at && length > 0 && <div key={cue.id} className="blk aud" style={across(at.start, Math.min(length, at.end - at.start), total)}><span>{media.get(cue.media)?.name ?? 'Sound cue'}</span></div>;
            })}
            {spoken.map((s) => <div key={s.id} data-shot={s.id} className="blk aud" style={across(s.start, Math.min(s.long, total - s.start), total)}><Wave media={s.line} /><span>{media.get(s.line)?.name}</span></div>)}
          </>, { 'data-sound': 'voice', ...target(editable, (m) => replaceMedia(draft, version.id, 'voice', m)) })}
          {sources && row('music', <>
            {edit.music && <div className="blk aud" style={across(0, total, total)}><Wave media={edit.music} /><span>{media.get(edit.music)?.name} · {Math.round(edit.musicVolume * 100)}%{edit.voice || spoken.length ? ' · dips under the voice' : ''}</span></div>}
          </>, { 'data-sound': 'music', ...target(editable, (m) => replaceMedia(draft, version.id, 'music', m)) })}
          {!sources && row('mixed', film && <div className="blk aud" style={across(0, total, total)}><span>Audio in the finished video</span></div>)}
          {pins.map(({ c, at }, n) => <button type="button" key={c.id} className="cpin tl-pin" data-pin={c.id} aria-expanded={opened === c.id} style={{ left: `${(at / total) * 100}%` }} title={c.data.messages.at(-1)?.text} aria-label={`Comment ${n + 1}, at ${Math.round(at * 10) / 10} seconds`}
            onClick={() => {
              setHead(version.id, { t: at, playing: false, shot: times.some((s) => s.id === c.data.anchor.targetId) ? c.data.anchor.targetId : '' });
              onSpot?.(c.data.anchor, c.data.about || `the moment at ${Math.round(at * 10) / 10}s`, c.id);
            }}>{n + 1}</button>)}
          {pending !== null && <i className="cpin tl-pin new" data-pin="new" style={{ left: `${(Math.min(pending, total) / total) * 100}%` }} aria-hidden="true"><Icon svg={IC.chat} /></i>}
          <div className="phd" style={{ left: `${(Math.min(t, total) / total) * 100}%` }} />
        </div>
      </div>
    </div>
  );
}
