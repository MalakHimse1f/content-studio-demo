// The edit of a video made of shots: what there is to use on the left, the video in the middle, and the
// time line under both. What is picked here is described, and changed, in the pane beside it.
import { useEffect, useRef, type CSSProperties, type DragEvent, type PointerEvent as Press } from 'react';

import type { Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { cutSettings, cutState, PIXELS, postedGaps, screenWords, slotOf, stillShots, stillWords, unfilledShots } from '@studio/shared/media';
import { useChoice } from '../lib/ask.ts';
import { useStudio } from '../lib/store.ts';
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
  const filled = shots.flatMap((s, i) => { const item = slotOf(version.data, s.id); return item?.media ? [{ shot: s, number: i + 1, item }] : []; });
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
      {filled.map(({ shot, number, item }) => (
        <BinItem key={shot.id} media={item.media!} name={`${number} · ${shot.part || shot.sees}`} on={picked === shot.id}
          note={`${item.own ? 'yours · ' : ''}${kindWords(media.get(item.media!)?.mime, media.get(item.media!)?.durationSec)}`} onClick={() => look(shot.id)} />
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

function Timeline({ project, draft, version, locked, film }: { project: Doc<'project'>; draft: Draft; version: Version; locked: boolean; film: string | null }) {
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
  const { edit } = version.data;
  const scrubbing = useRef(false);
  const lane = useRef<HTMLDivElement>(null);
  const seek = (clientX: number) => {
    const r = lane.current!.getBoundingClientRect();
    setHead(version.id, { t: Math.min(total - 0.02, Math.max(0, ((clientX - r.left) / r.width) * total)) });
  };
  const down = (e: Press) => {
    if ((e.target as Element).closest('.cpin')) return;
    const block = (e.target as Element).closest<HTMLElement>('[data-shot]');
    setHead(version.id, { shot: block?.dataset.shot ?? '', playing: false });
    seek(e.clientX);
    scrubbing.current = true;
    lane.current!.setPointerCapture(e.pointerId);
  };
  const pins = [...comments.values()].flatMap((d) => {
    const c = d as Doc<'comment'>;
    return c.kind === 'comment' && c.data.anchor.kind === 'time' && c.data.anchor.versionId === version.id && c.data.anchor.t !== null && !c.data.resolved ? [c] : [];
  });
  const step = total > 40 ? 10 : total > 16 ? 5 : total > 8 ? 2 : 1;
  const ticks = Array.from({ length: Math.floor(total) + 1 }, (_, i) => i);
  const spoken = times.flatMap((s) => { const line = edit.shots[s.id]?.sound; return line ? [{ ...s, line, long: media.get(line)?.durationSec ?? s.length }] : []; });
  const files = shownFiles(version, draft);
  const summary = [`${times.length} shots`, edit.music ? 'music' : '', edit.voice || spoken.length ? 'voice and sound' : ''].filter(Boolean).join(' · ');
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
        {!locked && state !== 'current' && state !== 'whole' && (
          <button type="button" className="btn sm pri" disabled={empty.length > 0 || joining.running !== null} title={empty.length ? 'Fill every shot first' : 'Makes one video from these shots, free, on this computer'} onClick={() => void join(version)}>
            {state === 'behind' ? 'Join again' : 'Join the video'}
          </button>
        )}
        {film && <button type="button" className="btn sm" aria-label="Download" onClick={() => download(files, `${project.data.title.slice(0, 60).replace(/[^\w -]+/g, '')} ${version.data.label}`.trim(), (m) => media.get(m)?.mime ?? '')}><Icon svg={IC.dl} /><span>Download</span></button>}
      </div>
      <div className="tl-body">
        <div className="tl-lab"><span>Words</span><span>Video</span><span>Voice</span><span>Music</span></div>
        <div className="tl-lane" ref={lane} onPointerDown={down} onPointerMove={(e) => scrubbing.current && seek(e.clientX)} onPointerUp={() => (scrubbing.current = false)} onPointerCancel={() => (scrubbing.current = false)}>
          <div className="ruler">{ticks.map((s) => <i key={s} style={{ left: `${(s / total) * 100}%` }} />)}{ticks.filter((s) => s % step === 0 && s < total - step * 0.4).map((s) => <span key={`n${s}`} style={{ left: `${(s / total) * 100}%`, ...(s === 0 ? { transform: 'none', paddingLeft: 5 } : {}) }}>{s}s</span>)}</div>
          <div className="trk">{times.map((s) => {
            const item = slotOf(version.data, s.id);
            const set = cutSettings(draft.data, version.data, s.id);
            const words = set.words === 'off' ? '' : screenWords(item?.headline ?? '');
            return words ? <div key={s.id} data-shot={s.id} className={`blk txt${picked === s.id ? ' sel' : ''}`} style={across(s.start, s.length, total)} title={words}>{words}</div> : null;
          })}</div>
          <div className="trk">{times.map((s, i) => {
            const item = slotOf(version.data, s.id);
            const part = draft.data.video!.shots[i]!.part || `Shot ${i + 1}`;
            return (
              <div key={s.id} data-shot={s.id} className={`blk vid${item?.media ? '' : ' empty'}${picked === s.id ? ' sel' : ''}`} style={across(s.start, s.length, total)} title={`${part} · ${s.length.toFixed(1)} s`} {...target(!locked, (m) => putMedia(version, s.id, m))}>
                {item?.media && <Arriving key={item.media} media={item.media} turn={i} />}
                <span>{part}</span>
              </div>
            );
          })}</div>
          <div className="trk" {...target(!locked, (m) => changeEdit(version, { voice: m }))}>
            {edit.voice && <div className="blk aud" style={across(0, Math.min(total, media.get(edit.voice)?.durationSec ?? total), total)}><Wave media={edit.voice} /><span>{media.get(edit.voice)?.name}</span></div>}
            {spoken.map((s) => <div key={s.id} data-shot={s.id} className="blk aud" style={across(s.start, Math.min(s.long, total - s.start), total)}><Wave media={s.line} /><span>{media.get(s.line)?.name}</span></div>)}
          </div>
          <div className="trk" {...target(!locked, (m) => changeEdit(version, { music: m }))}>
            {edit.music && <div className="blk aud" style={across(0, total, total)}><Wave media={edit.music} /><span>{media.get(edit.music)?.name} · {Math.round(edit.musicVolume * 100)}%{edit.voice || spoken.length ? ' · dips under the voice' : ''}</span></div>}
          </div>
          {pins.map((c, n) => <button type="button" key={c.id} className="cpin tl-pin" style={{ left: `${(Math.min(c.data.anchor.t!, total) / total) * 100}%` }} title={c.data.messages.at(-1)?.text} aria-label={`Comment at ${c.data.anchor.t} seconds`} onClick={() => setHead(version.id, { t: c.data.anchor.t!, playing: false, shot: times.some((s) => s.id === c.data.anchor.targetId) ? c.data.anchor.targetId : '' })}>{n + 1}</button>)}
          <div className="phd" style={{ left: `${(Math.min(t, total) / total) * 100}%` }} />
        </div>
      </div>
    </div>
  );
}

export function EditView(props: Props) {
  const { workspace, project, drafts, versions, draft, version } = props;
  const times = useShotTimes(draft, version);
  const total = lengthOf(times);
  const playing = useHead(version.id, (h) => h.playing);
  const t = useHead(version.id, (h) => h.t);
  const picked = useHead(version.id, (h) => h.shot);
  const looking = usePreview(project.id);
  const waiting = useWaiting(workspace.id);
  const drawing = useDrawing(workspace.id);
  const state = stateOf(version, draft, project, waiting.has(version.id), drawing.has(version.id));
  const locked = state === 'final';
  const cut = cutState(draft.data, version.data);
  // The joined file is what plays while it still matches; otherwise the shots play as the edit has them.
  const film = cut === 'current' || cut === 'whole' ? slotOf(version.data, 'cut')!.media : null;
  const media = useStudio((s) => s.media);
  const stills = stillShots(draft.data, version.data, (m) => media.get(m)?.mime);
  const [choice] = useChoice(workspace.id, `project:${project.id}`);
  const joining = useJoin(version);
  const video = draft.data.video!;
  const frame = PIXELS[video.aspect];
  const shown = times.find((s) => t < s.start + s.length) ?? times.at(-1);

  useRunning(playing, total, (move) => setHead(version.id, { t: move(headOf(version.id).t) }));
  useEffect(() => () => setHead(version.id, { playing: false }), [version.id]);
  useEffect(() => { if (looking) setHead(version.id, { playing: false }); }, [looking]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (looking || (e.target as Element).closest?.('input,textarea,button,select,[contenteditable="true"]')) return;
      if (e.key === ' ') setHead(version.id, { playing: !headOf(version.id).playing });
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setHead(version.id, { playing: false, t: Math.min(Math.max(total - 0.02, 0), Math.max(0, headOf(version.id).t + (e.key === 'ArrowLeft' ? -0.5 : 0.5))) });
      else if (e.key === 'Escape') setHead(version.id, { shot: '' });
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const moveThem = () => void makeMedia(draft, choice, { versionId: version.id, places: stills.map((s) => s.id), moving: true });
  const blank = locked ? [] : postedGaps(draft.data, version.data).shots;
  return (
    <div className="editv">
      <div className="vep">
        <Bin draft={draft} version={version} locked={locked} />
        <div className="stage">
          <div className={`eframe${picked && shown?.id === picked ? ' sel' : ''}`} style={{ '--ar': `${frame.w / frame.h}` } as CSSProperties} {...target(!locked && Boolean(shown), (m) => putMedia(version, shown!.id, m))}>
            <button type="button" className="lb-play" onClick={() => setHead(version.id, { playing: !playing })} aria-label={playing ? 'Pause' : 'Play'}>
              <Preview draft={draft} version={version} t={t} playing={playing && !looking} film={film} />
              {!playing && <span className="lb-pause"><Icon svg={IC.play} /></span>}
            </button>
          </div>
          <span className="cap-u">{video.aspect} · {Math.round(total * 10) / 10} s · {PLATFORM_LABEL[project.data.platform]}</span>
          <div className="enotes">
            {state === 'making' && joining.running === null && <p className="enote" role="status">Shots are being made. They land here as they are ready.</p>}
            {joining.error && joining.running === null && <p className="enote warn" role="alert">{joining.error}</p>}
            {joining.notes.map((n) => <p className="enote" key={n}>{n}</p>)}
            {cut === 'behind' && joining.running === null && <p className="enote">Changed since it was joined. You are seeing the shots as they are now.</p>}
            {!locked && state !== 'making' && stills.length > 0 && (
              <p className="enote">{stillWords(stills, video.shots.length)} When {stills.length === 1 ? 'it looks' : 'they look'} right, <button type="button" className="lk" disabled={!choice.provider} onClick={moveThem} title="You see the price before anything is made">make {stills.length === 1 ? 'it' : 'them'} move</button></p>
            )}
            {blank.length > 0 && (
              <p className="enote warn">{blank.length === 1 ? `Shot ${blank[0]!.number} has a blank` : `${blank.length} shots have blanks`} to fill in. <button type="button" className="lk" onClick={() => setHead(version.id, { shot: blank[0]!.id, playing: false, t: times.find((s) => s.id === blank[0]!.id)?.start ?? 0 })}>{blank.length === 1 ? 'Fill it in' : 'Start with the first'}</button></p>
            )}
          </div>
        </div>
      </div>
      <Timeline project={project} draft={draft} version={version} locked={locked} film={film} />
      <Dock project={project} drafts={drafts} versions={versions} />
      <Lightbox workspace={workspace} project={project} drafts={drafts} versions={versions} />
    </div>
  );
}
