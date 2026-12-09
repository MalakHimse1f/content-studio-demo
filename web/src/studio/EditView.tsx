// The edit of a video made of shots: what there is to use on the left, the video in the middle, and the
// time line under both. What is picked here is described, and changed, in the pane beside it.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as Click } from 'react';

import type { Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { cutState, PIXELS, postedGaps, shotMedia, slotOf, stillShots, stillWords, yoursSound } from '@studio/shared/media';
import { useChoice } from '../lib/ask.ts';
import { useStudio } from '../lib/store.ts';
import { useLeaving } from '../ui/ArrowPop.tsx';
import { CommentPop, markerOf, type Target } from './CommentPop.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Dock } from './Dock.tsx';
import { bring, changeEdit, DRAG, headOf, putMedia, setHead, useHead, useJoin, useRunning } from './edit.ts';
import { Lightbox } from './Lightbox.tsx';
import { closeComment, useView } from './piece.ts';
import { Arriving } from './Place.tsx';
import { lengthOf, Preview, useShotTimes } from './Preview.tsx';
import { Timeline, Wave, target, type Spot } from './Timeline.tsx';
import { makeMedia, stateOf, useDrawing, usePreview, useWaiting } from './versions.ts';
import { replaceWith, ReplaceButton } from './replace.tsx';

type Version = Doc<'version'>;
type Draft = Doc<'draft'>;
type Props = { workspace: Doc<'workspace'>; project: Doc<'project'>; drafts: Draft[]; versions: Version[]; draft: Draft; version: Version };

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
    ...(edit.music ? [{ media: edit.music, note: `${yoursSound(version.data, 'music') ? 'yours · ' : ''}music, under everything` }] : []),
    ...(edit.voice ? [{ media: edit.voice, note: `${yoursSound(version.data, 'voice') ? 'yours · ' : ''}voice, over the whole video` }] : []),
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
          {edit.music ? <ReplaceButton draft={draft} version={version} place="music" label="the music" />
            : <button type="button" className="btn sm" onClick={() => file.current?.click()}>Add music</button>}
          {edit.voice ? <ReplaceButton draft={draft} version={version} place="voice" label="the voice" />
            : <button type="button" className="btn sm" onClick={() => voice.current?.click()}>Add voice</button>}
          <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void replaceWith(draft, version.id, 'music', f); }} />
          <input ref={voice} type="file" accept="audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void replaceWith(draft, version.id, 'voice', f); }} />
        </div>
      )}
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
  const [local, setPop] = useState<{ target: Target } | null>(null);
  const [composer, nextComposer] = useState(0);
  const restore = useRef<HTMLElement | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const comments = useStudio((s) => s.docs);
  const view = useView(project.id);
  const goal = view.goal?.comment?.stage === 'edit' ? view.goal : null;
  const reached = goal?.comment && comments.get(goal.comment.id) as Doc<'comment'> | undefined;
  const pop = reached && goal?.comment ? {
    target: { commentId: reached.id, anchor: reached.data.anchor, about: goal.comment.about, bid: '' },
  } : local;
  const open = pop?.target.commentId ? (comments.get(pop.target.commentId) as Doc<'comment'> | undefined) ?? null : null;
  useEffect(() => { setCommenting(false); setPop(null); }, [version.id]);
  useLayoutEffect(() => {
    if (!reached) return;
    const { t, targetId } = reached.data.anchor;
    const shot = times.find((s) => s.id === targetId);
    const moment = shot && (t === null || t < shot.start || t >= shot.start + shot.length) ? shot.start : t ?? 0;
    setCommenting(false);
    setPop(null);
    setHead(version.id, { playing: false, shot: shot?.id ?? '', t: Math.min(moment, Math.max(total - 0.02, 0)) });
  }, [goal?.n, reached?.id]);
  const spot: Spot = (anchor, about, commentId) => {
    restore.current = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    nextComposer((n) => n + 1);
    setCommenting(false);
    if (goal) closeComment(project.id, goal.n, false);
    setPop({ target: { commentId: commentId ?? null, anchor: { kind: 'time', versionId: version.id, stage: 'edit', ...anchor }, bid: '', about } });
  };
  const frameClick = (e: Click) => {
    if (!commenting || !shown) return setHead(version.id, { playing: !playing });
    const r = e.currentTarget.getBoundingClientRect();
    const within = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000;
    const when = Math.round(headOf(version.id).t * 10) / 10;
    spot({ targetId: shown.id, x: within((e.clientX - r.left) / r.width), y: within((e.clientY - r.top) / r.height), t: when }, `shot ${shownNumber} of ${version.data.label}, at ${when}s`);
  };
  // A comment being written shows its marker until the saved one stands in its place.
  const [popped, leaving] = useLeaving(pop && { target: pop.target, thread: open, key: goal ? `goal:${goal.n}` : `local:${composer}` });
  const closeLocal = () => {
    setPop(null);
    requestAnimationFrame(() => restore.current?.isConnected && restore.current.focus({ preventScroll: true }));
  };
  const fresh = popped && !(popped.target.commentId && comments.has(popped.target.commentId)) ? popped.target.anchor : null;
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
            {spots.map((c, n) => <button type="button" key={c.id} className="cpin" data-pin={c.id} aria-expanded={!leaving && popped?.target.commentId === c.id} style={{ left: `${c.data.anchor.x! * 100}%`, top: `${c.data.anchor.y! * 100}%` }} aria-label={`Comment ${n + 1} on this shot`}
              onClick={() => spot(c.data.anchor, `shot ${shownNumber} of ${version.data.label}`, c.id)}>{n + 1}</button>)}
            {fresh && fresh.x !== null && <i className="cpin new" data-pin="new" style={{ left: `${fresh.x * 100}%`, top: `${(fresh.y ?? 0) * 100}%` }} aria-hidden="true"><Icon svg={IC.chat} /></i>}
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
      <Timeline project={project} draft={draft} version={version} locked={locked} film={film} making={state === 'making'} commenting={commenting} onSpot={spot}
        pending={fresh?.t ?? null} opened={leaving ? null : popped?.target.commentId ?? null} />
      {popped && <CommentPop key={popped.key} workspace={workspace} project={project} target={popped.target} thread={popped.thread} leaving={leaving}
        at={() => markerOf(root.current, popped.target.commentId) ?? markerOf(root.current, null)} within={() => root.current}
        prefer={popped.target.anchor.x === null ? 'above' : 'below'}
        onMade={(id) => { if (!goal) setPop((current) => current && { target: { ...current.target, commentId: id } }); }} onClose={() => goal ? closeComment(project.id, goal.n) : closeLocal()} />}
      <Dock project={project} drafts={drafts} versions={versions} />
      <Lightbox workspace={workspace} project={project} drafts={drafts} versions={versions} />
    </div>
  );
}
