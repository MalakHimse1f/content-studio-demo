// The edit of a video made of shots: what there is to use on the left, the video in the middle, and the
// time line under both. What is picked here is described, and changed, in the pane beside it.
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type MouseEvent as Click, type PointerEvent as Press } from 'react';

import type { Doc } from '@studio/shared/domain';
import { atTime, excerptIssues, missingRecordings } from '@studio/shared/production';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { cutSettings, cutState, PIXELS, postedGaps, screenWords, shotMedia, slotOf, stillShots, stillWords, unfilledShots } from '@studio/shared/media';
import { useChoice } from '../lib/ask.ts';
import { useStudio } from '../lib/store.ts';
import { CommentPop, type Anchor, type Target } from './CommentPop.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Dock } from './Dock.tsx';
import { bring, changeEdit, clockWords, DRAG, headOf, join, putMedia, setHead, useHead, useJoin, useRunning, useWave } from './edit.ts';
import { Lightbox } from './Lightbox.tsx';
import { Arriving } from './Place.tsx';
import { lengthOf, Preview, useShotTimes } from './Preview.tsx';
import { download, makeMedia, shownFiles, stateOf, useDrawing, usePreview, useWaiting } from './versions.ts';

type Version = Doc<'version'>;
type Draft = Doc<'draft'>;
type Props = { workspace: Doc<'workspace'>; project: Doc<'project'>; drafts: Draft[]; versions: Version[]; draft: Draft; version: Version };

const carries = (e: DragEvent) => e.dataTransfer.types.includes(DRAG) || e.dataTransfer.types.includes('Files');

/** Somewhere a bin item, or a file from the computer, can be let go. */
const target = (open: boolean, take: (media: string) => unknown) => (open ? {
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

function Wave({ media }: { media: string }) {
  const peaks = useWave(media);
  return (
    <svg viewBox={`0 0 ${peaks.length || 1} 100`} preserveAspectRatio="none" aria-hidden="true">
      {peaks.map((p, i) => <rect key={i} x={i + 0.18} width={0.64} y={50 - Math.max(2, p * 43)} height={Math.max(4, p * 86)} />)}
    </svg>
  );
}

const kindWords = (mime: string | undefined, seconds: number | null | undefined) => (mime?.startsWith('video/') ? `clip${seconds ? ` · ${seconds.toFixed(1)} s` : ''}` : 'still');

/** One thing there is to use, which can be dragged onto the time line. */
function BinItem({ media, name, note, on, onClick }: { media: string; name: string; note: string; on?: boolean; onClick: () => void }) {
  const sound = useStudio((s) => s.media.get(media)?.mime.startsWith('audio/'));
  return (
    <button type="button" className={`bi${on ? ' sel' : ''}`} draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG, media); e.dataTransfer.effectAllowed = 'copy'; }} onClick={onClick}>
      {sound ? <span className="wv"><Wave media={media} /></span> : <Arriving media={media} />}
      <b>{name}</b><small>{note}</small>
    </button>
  );
}

function Bin({ draft, version, locked }: { draft: Draft; version: Version; locked: boolean }) {
  const media = useStudio((s) => s.media);
  const picked = useHead(version.id, (h) => h.shot);
  const times = useShotTimes(draft, version);
  const shots = draft.data.video!.shots;
  const filled = shots.flatMap((shot, i) => {
    const file = shotMedia(version.data, shot.id);
    return file ? [{ shot, number: i + 1, file, own: slotOf(version.data, shot.id)?.own }] : [];
  });
  const takes = shots.flatMap((s, i) => (slotOf(version.data, s.id)?.earlier ?? []).map((m) => ({ shot: s, number: i + 1, media: m }))).reverse();
  const { edit } = version.data;
  const sounds = [
    ...(edit.music ? [{ media: edit.music, note: 'music, under everything' }] : []),
    ...(edit.voice ? [{ media: edit.voice, note: 'voice, over the whole video' }] : []),
    ...shots.flatMap((s, i) => { const line = edit.shots[s.id]?.sound; return line ? [{ media: line, note: `with shot ${i + 1}` }] : []; }),
  ];
  const file = useRef<HTMLInputElement>(null);
  const voice = useRef<HTMLInputElement>(null);
  const look = (shot: string) => setHead(version.id, { shot, t: times.find((s) => s.id === shot)?.start ?? 0, playing: false });
  return (
    <div className="bin">
      <h5>Shots <span>{filled.length} of {shots.length}</span></h5>
      {filled.map(({ shot, number, file, own }) => (
        <BinItem key={shot.id} media={file} name={`${number} · ${shot.part || shot.sees}`} on={picked === shot.id}
          note={edit.excerpts[shot.id] ? edit.excerpts[shot.id]!.layout === 'stacked' ? 'Source and host' : 'Source excerpt'
            : `${own ? 'yours · ' : ''}${kindWords(media.get(file)?.mime, media.get(file)?.durationSec)}`} onClick={() => look(shot.id)} />
      ))}
      {filled.length === 0 && <p className="bin-none">Nothing yet. Shots appear here as they are made, or drop your own files on the time line.</p>}
      {takes.length > 0 && <h5>Earlier takes <span>{takes.length}</span></h5>}
      {takes.map((take) => (
        <BinItem key={`${take.shot.id}${take.media}`} media={take.media} name={`${take.number} · ${take.shot.part || take.shot.sees}`}
          note={kindWords(media.get(take.media)?.mime, media.get(take.media)?.durationSec)} onClick={() => look(take.shot.id)} />
      ))}
      <h5>Music and voice <span>{sounds.length || ''}</span></h5>
      {sounds.map((s) => <BinItem key={`${s.note}${s.media}`} media={s.media} name={media.get(s.media)?.name ?? 'Sound'} note={s.note} onClick={() => setHead(version.id, { shot: '' })} />)}
      {!locked && (
        <div className="bin-add">
          <button type="button" className="btn sm" onClick={() => file.current?.click()}>{edit.music ? 'Change music' : 'Add music'}</button>
          <button type="button" className="btn sm" onClick={() => voice.current?.click()}>{edit.voice ? 'Change voice' : 'Add voice'}</button>
          <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => { void bring(e.target.files?.[0], (m) => changeEdit(version, { music: m })); e.target.value = ''; }} />
          <input ref={voice} type="file" accept="audio/*" hidden onChange={(e) => { void bring(e.target.files?.[0], (m) => changeEdit(version, { voice: m })); e.target.value = ''; }} />
        </div>
      )}
    </div>
  );
}

const across = (start: number, length: number, total: number) => ({ left: `calc(${(start / total) * 100}% + 1px)`, width: `calc(${(length / total) * 100}% - 2px)` }) as CSSProperties;

type Spot = (anchor: Pick<Anchor, 'targetId' | 'x' | 'y' | 't'>, about: string, at: { x: number; y: number }, commentId?: string) => void;
type Trim = { id: string; side: 'l' | 'r'; x: number; seconds: number; from: number; clip: number | null; by: number };

/** What dragging an edge of a shot makes of it. */
function trimmed({ side, seconds, from, clip, by }: Trim) {
  const tenth = (n: number) => Math.round(n * 10) / 10;
  if (side === 'r') return { from, seconds: tenth(Math.min(clip === null ? 120 : clip - from, Math.max(0.5, seconds + by))) };
  const start = Math.min(Math.max(0, from + by), from + seconds - 0.5);
  return { from: tenth(start), seconds: tenth(seconds - (start - from)) };
}

function Timeline({ project, draft, version, locked, film, making, commenting, onSpot }: { project: Doc<'project'>; draft: Draft; version: Version; locked: boolean; film: string | null; making: boolean; commenting: boolean; onSpot: Spot }) {
  const times = useShotTimes(draft, version);
  const total = Math.max(lengthOf(times), 0.1);
  const t = useHead(version.id, (h) => h.t);
  const playing = useHead(version.id, (h) => h.playing);
  const picked = useHead(version.id, (h) => h.shot);
  const media = useStudio((s) => s.media);
  const comments = useStudio((s) => s.docs);
  const state = cutState(draft.data, version.data);
  const joining = useJoin(version);
  const empty = unfilledShots(draft.data, version.data);
  const sourceIssue = excerptIssues(draft.data, version.data, (id) => media.get(id)?.durationSec)[0];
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
    if (commenting && sound) {
      const t = Math.round(timeAt(e.clientX) * 10) / 10;
      setHead(version.id, { t, playing: false, shot: '' });
      return onSpot({ targetId: sound, x: null, y: null, t }, `the ${sound} of ${version.data.label}, at ${t}s`, { x: e.clientX, y: e.clientY });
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
  const pins = [...comments.values()].flatMap((d) => {
    const c = d as Doc<'comment'>;
    if (!(c.kind === 'comment' && c.data.anchor.kind === 'time' && c.data.anchor.versionId === version.id && c.data.anchor.t !== null && !c.data.resolved)) return [];
    // A comment on a shot stays with its shot when the ones before it change length.
    const span = times.find((s) => s.id === c.data.anchor.targetId);
    const t = c.data.anchor.t;
    return [{ c, at: !span || (t >= span.start && t < span.start + span.length) ? Math.min(t, total) : span.start }];
  });
  const step = total > 40 ? 10 : total > 16 ? 5 : total > 8 ? 2 : 1;
  const ticks = Array.from({ length: Math.floor(total) + 1 }, (_, i) => i);
  const spoken = times.flatMap((s) => { const line = edit.shots[s.id]?.sound; return line ? [{ ...s, line, long: media.get(line)?.durationSec ?? s.length }] : []; });
  const files = shownFiles(version, draft);
  const summary = [`${times.length} ${times.length === 1 ? 'shot' : 'shots'}`, edit.music ? 'music' : '', edit.voice || spoken.length ? 'voice and sound' : ''].filter(Boolean).join(' · ');
  return (
    <div className="tline on" aria-label="Time line">
      <div className="tl-h">
        <button type="button" className="icon-btn" onClick={() => setHead(version.id, { t: 0 })} title="Back to the start" aria-label="Back to the start"><Icon svg={IC.back} /></button>
        <button type="button" className="icon-btn pri" onClick={() => setHead(version.id, { playing: !playing })} title="Play or pause (Space)" aria-label={playing ? 'Pause' : 'Play'}><Icon svg={playing ? IC.pause : IC.play} /></button>
        <span className="tl-time">{clockWords(t)} <em>/ {clockWords(total)}</em></span>
        <span className="grow card-m">{summary}</span>
        {joining.running !== null
          ? <span className="tl-note" role="status">Joining · {joining.running}%</span>
          : state === 'current' ? <span className="tl-note">Joined</span> : null}
        {/* With no shot picked, the pane beside carries this button. */}
        {!locked && picked && state !== 'current' && (
          <button type="button" className="btn sm pri" disabled={Boolean(sourceIssue) || empty.length > 0 || joining.running !== null || making || missingRecordings(draft.data, version.data).length > 0} title={sourceIssue?.message ?? (empty.length ? 'Fill every shot first' : making ? 'Shots are still being made' : 'Makes one video from these shots, free, on this computer')} onClick={() => void join(version)}>
            {state === 'behind' ? 'Join again' : state === 'whole' ? 'Join the shots' : 'Join the video'}
          </button>
        )}
        {film && <button type="button" className="btn sm" aria-label="Download" onClick={() => download(files, `${project.data.title.slice(0, 60).replace(/[^\w -]+/g, '')} ${version.data.label}`.trim(), (m) => media.get(m)?.mime ?? '')}><Icon svg={IC.dl} /><span>Download</span></button>}
      </div>
      <div className="tl-body">
        <div className="tl-lab"><span>Words</span><span>Video</span><span>Voice</span><span>Music</span></div>
        <div className={`tl-lane${commenting ? ' say' : ''}`} ref={lane} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <div className="ruler">{ticks.map((s) => <i key={s} style={{ left: `${(s / total) * 100}%` }} />)}{ticks.filter((s) => s % step === 0 && s < total - step * 0.4).map((s) => <span key={`n${s}`} style={{ left: `${(s / total) * 100}%`, ...(s === 0 ? { transform: 'none', paddingLeft: 5 } : {}) }}>{s}s</span>)}</div>
          <div className="trk">{times.map((s) => {
            const item = slotOf(version.data, s.id);
            const set = cutSettings(draft.data, version.data, s.id);
            const words = set.words === 'off' ? '' : screenWords(item?.headline ?? '');
            return words ? <div key={s.id} data-shot={s.id} className={`blk txt${picked === s.id ? ' sel' : ''}`} style={across(s.start, s.length, total)} title={words}>{words}</div> : null;
          })}{edit.captions.map((cue) => {
            const at = atTime(cue, times);
            return at && <div key={cue.id} className="blk txt" style={across(at.start, Math.min(cue.seconds, at.end - at.start), total)} title={cue.words}>{cue.words}</div>;
          })}</div>
          <div className="trk">{times.map((s, i) => {
            const file = shotMedia(version.data, s.id);
            const shot = draft.data.video!.shots[i]!;
            const part = shot.part || `Shot ${i + 1}`;
            const excerpt = edit.excerpts[s.id];
            const editable = !locked && !excerpt && !shot.excerpt;
            return (
              <div key={s.id} data-shot={s.id} className={`blk vid${file ? '' : ' empty'}${picked === s.id ? ' sel' : ''}`} style={across(s.start, trim?.id === s.id ? trimmed(trim).seconds : s.length, total)} title={`${part} · ${s.length.toFixed(1)} s`} {...target(editable, (m) => putMedia(version, s.id, m))}>
                {file && <Arriving key={file} media={file} turn={i} />}
                <span>{trim?.id === s.id ? `${trimmed(trim).seconds.toFixed(1)} s` : part}</span>
                {editable && <i className="trim r" data-trim="r" title="Drag to trim" />}
                {editable && media.get(file ?? '')?.mime.startsWith('video/') && <i className="trim l" data-trim="l" title="Drag to start later" />}
              </div>
            );
          })}</div>
          <div className="trk" data-sound="voice" {...target(!locked, (m) => changeEdit(version, { voice: m }))}>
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
          </div>
          <div className="trk" data-sound="music" {...target(!locked, (m) => changeEdit(version, { music: m }))}>
            {edit.music && <div className="blk aud" style={across(0, total, total)}><Wave media={edit.music} /><span>{media.get(edit.music)?.name} · {Math.round(edit.musicVolume * 100)}%{edit.voice || spoken.length ? ' · dips under the voice' : ''}</span></div>}
          </div>
          {pins.map(({ c, at }, n) => <button type="button" key={c.id} className="cpin tl-pin" style={{ left: `${(at / total) * 100}%` }} title={c.data.messages.at(-1)?.text} aria-label={`Comment at ${Math.round(at * 10) / 10} seconds`} onClick={() => setHead(version.id, { t: at, playing: false, shot: times.some((s) => s.id === c.data.anchor.targetId) ? c.data.anchor.targetId : '' })}>{n + 1}</button>)}
          <div className="phd" style={{ left: `${(Math.min(t, total) / total) * 100}%` }} />
        </div>
      </div>
    </div>
  );
}

export function EditView(props: Props) {
  const { workspace, project, drafts, versions, draft, version } = props;
  const times = useShotTimes(draft, version);
  const playing = useHead(version.id, (h) => h.playing);
  const t = useHead(version.id, (h) => h.t);
  const picked = useHead(version.id, (h) => h.shot);
  const old = useHead(version.id, (h) => h.look);
  const oldLength = useStudio((s) => (old ? s.media.get(old)?.durationSec : null));
  const total = old && oldLength ? oldLength : lengthOf(times);
  const looking = usePreview(project.id);
  const waiting = useWaiting(workspace.id);
  const drawing = useDrawing(workspace.id);
  const state = stateOf(version, draft, project, waiting.has(version.id), drawing.has(version.id));
  const locked = state === 'final';
  const cut = cutState(draft.data, version.data);
  // The finished file plays while it still matches the shots; a file that never came from them plays until
  // a shot is picked. An earlier cut plays while it is being looked at.
  const film = old || (cut === 'current' || (cut === 'whole' && !picked) ? slotOf(version.data, 'cut')!.media : null);
  const media = useStudio((s) => s.media);
  const stills = stillShots(draft.data, version.data, (m) => media.get(m)?.mime);
  const [choice] = useChoice(workspace.id, `project:${project.id}`);
  const joining = useJoin(version);
  const video = draft.data.video!;
  const frame = PIXELS[video.aspect];
  const shown = times.find((s) => t < s.start + s.length) ?? times.at(-1);
  const shownNumber = times.findIndex((s) => s.id === shown?.id) + 1;
  const [commenting, setCommenting] = useState(false);
  const [pop, setPop] = useState<{ target: Target; style: CSSProperties } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const comments = useStudio((s) => s.docs);
  const open = pop?.target.commentId ? (comments.get(pop.target.commentId) as Doc<'comment'> | undefined) ?? null : null;
  useEffect(() => { setCommenting(false); setPop(null); }, [version.id]);
  const spot: Spot = (anchor, about, at, commentId) => {
    const box = root.current!.getBoundingClientRect();
    const left = at.x - box.left + 18;
    setCommenting(false);
    setPop({
      target: { commentId: commentId ?? null, anchor: { kind: 'time', versionId: version.id, ...anchor }, bid: '', about },
      style: { left: Math.max(8, left + 316 > box.width - 8 ? at.x - box.left - 334 : left), top: Math.max(8, Math.min(at.y - box.top - 30, box.height - 360)) },
    });
  };
  const frameClick = (e: Click) => {
    if (!commenting || !shown) return setHead(version.id, { playing: !playing });
    const r = e.currentTarget.getBoundingClientRect();
    const within = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
    const when = Math.round(headOf(version.id).t * 10) / 10;
    spot({ targetId: shown.id, x: within((e.clientX - r.left) / r.width), y: within((e.clientY - r.top) / r.height), t: when }, `shot ${shownNumber} of ${version.data.label}, at ${when}s`, { x: e.clientX, y: e.clientY });
  };
  const spots = old ? [] : [...comments.values()].flatMap((d) => {
    const c = d as Doc<'comment'>;
    return c.kind === 'comment' && c.data.anchor.versionId === version.id && c.data.anchor.targetId === shown?.id && c.data.anchor.x !== null && !c.data.resolved ? [c] : [];
  });

  useRunning(playing, total, (move) => setHead(version.id, { t: move(headOf(version.id).t) }));
  useEffect(() => () => setHead(version.id, { playing: false }), [version.id]);
  useEffect(() => { if (looking) setHead(version.id, { playing: false }); }, [looking]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (looking || (e.target as Element).closest?.('input,textarea,button,select,[contenteditable="true"]')) return;
      if (e.key === ' ') setHead(version.id, { playing: !headOf(version.id).playing });
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setHead(version.id, { playing: false, t: Math.min(Math.max(total - 0.02, 0), Math.max(0, headOf(version.id).t + (e.key === 'ArrowLeft' ? -0.5 : 0.5))) });
      else if (e.key === 'Escape') { if (commenting || pop) { setCommenting(false); setPop(null); } else setHead(version.id, { shot: '' }); }
      else if (e.key === 'c' && !locked) setCommenting((on) => !on);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const moveThem = () => void makeMedia(draft, choice, { versionId: version.id, places: stills.map((s) => s.id), moving: true });
  const blank = locked ? [] : postedGaps(draft.data, version.data).shots;
  return (
    <div className="editv" ref={root}>
      <div className="vep">
        <Bin draft={draft} version={version} locked={locked} />
        <div className="stage">
          <div className={`eframe${commenting ? ' say' : ''}`} style={{ '--ar': `${frame.w / frame.h}` } as CSSProperties} {...target(!locked && Boolean(shown), (m) => putMedia(version, shown!.id, m))}>
            <button type="button" className="lb-play" onClick={frameClick} aria-label={commenting ? 'Comment on this spot' : playing ? 'Pause' : 'Play'}>
              <Preview draft={draft} version={version} t={t} playing={playing && !looking} film={film} />
              {!playing && !commenting && <span className="lb-pause"><Icon svg={IC.play} /></span>}
            </button>
            {spots.map((c, n) => <button type="button" key={c.id} className="cpin" style={{ left: `${c.data.anchor.x! * 100}%`, top: `${c.data.anchor.y! * 100}%` }} aria-label={`Comment ${n + 1} on this shot`}
              onClick={(e) => spot(c.data.anchor, `shot ${shownNumber} of ${version.data.label}`, { x: e.clientX, y: e.clientY }, c.id)}>{n + 1}</button>)}
          </div>
          <div className="eunder">
            <span className="cap-u">{video.aspect} · {Math.round(total * 10) / 10} s · {PLATFORM_LABEL[project.data.platform]}</span>
            {!locked && !old && <button type="button" className={`chip${commenting ? ' on' : ''}`} aria-pressed={commenting} title="Comment on a spot in the picture, or on the sound (C)" onClick={() => { setPop(null); setCommenting(!commenting); setHead(version.id, { playing: false }); }}>{commenting ? 'Click the picture or a sound' : 'Comment on a spot'}</button>}
          </div>
          <div className="enotes">
            {old && <p className="enote warn">An earlier cut. {!locked && <button type="button" className="lk" onClick={() => { void putMedia(version, 'cut', old); setHead(version.id, { look: '', t: 0 }); }}>Put it back</button>} <button type="button" className="lk" onClick={() => setHead(version.id, { look: '', t: 0, playing: false })}>Back to the edit</button></p>}
            {cut === 'whole' && picked && !old && <p className="enote">You are seeing the shot. The finished video in place is a separate file.</p>}
            {state === 'making' && joining.running === null && <p className="enote" role="status">Shots are being made. They land here as they are ready.</p>}
            {joining.error && joining.running === null && <p className="enote warn" role="alert">{joining.error}</p>}
            {joining.notes.map((n) => <p className="enote" key={n}>{n}</p>)}
            {cut === 'behind' && !old && joining.running === null && <p className="enote">Changed since it was joined. You are seeing the shots as they are now.</p>}
            {!locked && !old && state !== 'making' && stills.length > 0 && (
              <p className="enote">{stillWords(stills, video.shots.length)} When {stills.length === 1 ? 'it looks' : 'they look'} right, <button type="button" className="lk" disabled={!choice.provider} onClick={moveThem} title="You see the price before anything is made">make {stills.length === 1 ? 'it' : 'them'} move</button></p>
            )}
            {!old && blank.length > 0 && (
              <p className="enote warn">{blank.length === 1 ? `Shot ${blank[0]!.number} has a blank` : `${blank.length} shots have blanks`} to fill in. <button type="button" className="lk" onClick={() => setHead(version.id, { shot: blank[0]!.id, playing: false, t: times.find((s) => s.id === blank[0]!.id)?.start ?? 0 })}>{blank.length === 1 ? 'Fill it in' : 'Start with the first'}</button></p>
            )}
          </div>
        </div>
      </div>
      <Timeline project={project} draft={draft} version={version} locked={locked} film={film} making={state === 'making'} commenting={commenting} onSpot={spot} />
      {pop && <CommentPop key={pop.target.commentId ?? `${pop.target.anchor.targetId}${pop.target.anchor.t}`} workspace={workspace} project={project} target={pop.target} thread={open} style={pop.style}
        onMade={(id) => setPop({ ...pop, target: { ...pop.target, commentId: id } })} onClose={() => setPop(null)} />}
      <Dock project={project} drafts={drafts} versions={versions} />
      <Lightbox workspace={workspace} project={project} drafts={drafts} versions={versions} />
    </div>
  );
}
