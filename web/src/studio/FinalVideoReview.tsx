import { useEffect, useLayoutEffect, useMemo, useRef, useState, type HTMLAttributes, type KeyboardEvent as Key, type PointerEvent as Press, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { finalReview, LANE_NAMES, reviewRange, type ReviewLane } from '@studio/shared/finalReview';
import { CUT, slotOf } from '@studio/shared/media';
import { useDocs, useStudio } from '../lib/store.ts';
import { useLeaving } from '../ui/ArrowPop.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { CommentPop, markerOf, type Target } from './CommentPop.tsx';
import { useRunning } from './edit.ts';
import { finalRange } from './feedbackAnchor.ts';
import { closeComment, useView } from './piece.ts';
import { arrived, Preview } from './Preview.tsx';
import { Timeline } from './Timeline.tsx';

type Comment = Doc<'comment'>;
type Revision = NonNullable<Comment['data']['messages'][number]['revision']>;
export type ReviewLink = Revision & { commentId: string; restore?: () => void };
type Selection = { lane: ReviewLane; origin: number; edge: number };
type Drag = { pointerId: number; x: number; selection: Selection | null };
type Props = {
  workspace: Doc<'workspace'>; project: Doc<'project'>; draft: Doc<'draft'>; version: Doc<'version'>;
  show: (player: ReactNode) => ReactNode; seek: { place: string; pause?: boolean }; follow: ReviewLink | null; onReview: (link: ReviewLink) => void;
};

const rangeLabel = (lane: ReviewLane, start: number, end: number) => `${LANE_NAMES[lane]} · ${start === end ? `${start}s` : `${start}–${end}s`}`;
const targetOf = (comment: Comment): Target => ({ commentId: comment.id, anchor: comment.data.anchor, about: comment.data.about || finalRange(comment.data.anchor), bid: '' });

export function FinalVideoReview({ workspace, project, draft, version, show, seek, follow, onReview }: Props) {
  const media = useStudio((s) => s.media);
  const comments = useDocs('comment', workspace.id);
  const view = useView(project.id);
  const goal = view.goal?.comment?.stage === 'final' && view.goal.ws === `final:${version.id}` ? view.goal : null;
  const earlierFilm = goal?.comment?.earlierFilm;
  const reached = goal?.comment && comments.find((c) => c.id === goal.comment?.id && c.data.projectId === project.id);
  const [meta, setMeta] = useState<{ film: string; duration: number } | null>(null);
  const { duration, sources, sourceId, times, film, cutId } = useMemo(() => {
    if (earlierFilm) return {
      film: earlierFilm, duration: meta?.film === earlierFilm ? meta.duration : media.get(earlierFilm)?.durationSec ?? 0,
      sources: false, sourceId: '', times: [], cutId: `media:${earlierFilm}`,
    };
    const length = meta && meta.film === slotOf(version.data, CUT)?.media ? meta.duration : undefined;
    return finalReview(draft.data, version.data, (id) => media.get(id), length);
  }, [draft.data, version.data, media, meta, earlierFilm]);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [selection, select] = useState<Selection | null>(null);
  const forwarded = follow?.versionId === version.id && follow.cutId === cutId
    ? comments.find((c) => c.id === follow.commentId && c.data.projectId === project.id) : undefined;
  const [local, setPop] = useState<Target | null>(() => forwarded ? targetOf(forwarded) : null);
  const [composer, nextComposer] = useState(0);
  const pop = reached && goal?.comment ? { ...targetOf(reached), about: goal.comment.about } : local;
  const thread = comments.find((c) => c.id === pop?.commentId) ?? null;
  const root = useRef<HTMLDivElement>(null);
  const commentButton = useRef<HTMLButtonElement>(null);
  const playerButton = useRef<HTMLButtonElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const drag = useRef<Drag | null>(null);
  const projectComments = useMemo(() => comments.filter((c) => c.data.projectId === project.id && c.data.anchor.kind === 'time'
    && (c.data.anchor.versionId === version.id || c.id === follow?.commentId || c.data.messages.some((m) => m.revision?.versionId === version.id))),
  [comments, project.id, version.id, follow?.commentId]);
  const matches = (anchor: Comment['data']['anchor']) => anchor.versionId === version.id && anchor.review?.cutId === cutId;
  const showingRevision = Boolean(goal?.comment?.revision || (forwarded && local?.commentId === forwarded.id && !restore.current));

  const seekTo = (time: number) => {
    const next = Math.max(0, Math.min(time, duration));
    setT(next);
    if (video.current && Math.abs(video.current.currentTime - next) > 0.001) video.current.currentTime = next;
  };
  const pause = () => {
    video.current?.pause();
    setPlaying(false);
  };
  const toggle = () => {
    if (commenting || duration <= 0) return;
    const element = video.current;
    if (element) {
      if (!element.paused) return pause();
      if (element.ended) seekTo(0);
      void element.play().catch(() => setPlaying(false));
    } else setPlaying((on) => !on);
  };
  useRunning(!film && playing, duration, setT);
  useEffect(() => {
    if (!film || !playing) return;
    let frame = requestAnimationFrame(function tick() {
      if (video.current) setT(video.current.currentTime);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [film, playing]);
  useLayoutEffect(() => {
    pause();
    setT(0);
    select(null);
    setCommenting(false);
    stopDrag();
    // A submitted thread stays open when a new render lands. An unsent range belongs to the old cut.
    setPop((open) => open?.commentId ? open : null);
  }, [cutId]);
  useLayoutEffect(() => {
    if (!reached && !forwarded) return;
    pause();
    leaveMode();
    if (reached) {
      setPop(null);
      const anchor = reached.data.anchor;
      if (!goal?.comment?.revision && matches(anchor) && anchor.review) seekTo(anchor.review.start);
    }
    if (showingRevision) {
      playerButton.current?.focus({ preventScroll: true });
      playerButton.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [goal?.n, reached?.id, forwarded?.id]);
  useEffect(() => {
    if (seek.pause) { pause(); return; }
    if (!sources || commenting || !seek.place) return;
    const shot = times.find((s) => s.id === seek.place);
    if (shot) { pause(); seekTo(shot.start); }
  }, [seek]);

  const stopDrag = () => {
    const id = drag.current?.pointerId;
    drag.current = null;
    const lane = root.current?.querySelector('.tl-lane');
    if (id !== undefined && lane?.hasPointerCapture(id)) lane.releasePointerCapture(id);
  };
  const leaveMode = () => {
    stopDrag();
    setCommenting(false);
    select(null);
  };
  const close = () => {
    setPop(null);
    leaveMode();
    if (goal) return closeComment(project.id, goal.n);
    if (showingRevision && follow?.restore) return follow.restore();
    requestAnimationFrame(() => {
      const target = restore.current?.isConnected ? restore.current : commentButton.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    });
  };
  const start = () => {
    if (commenting || pop) return close();
    if (duration <= 0 || earlierFilm) return;
    pause();
    restore.current = commentButton.current;
    setCommenting(true);
    requestAnimationFrame(() => {
      const row = root.current?.querySelector<HTMLElement>('[data-lane="video"]');
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: 'nearest' });
    });
  };
  const open = (pick: Selection, source: HTMLElement) => {
    const { start, end } = reviewRange(pick.origin, pick.edge, duration);
    const anchor: Target['anchor'] = {
      kind: 'time', versionId: version.id, targetId: draft.id, x: null, y: null, t: start, stage: 'final',
      review: { cutId, lane: pick.lane, start, end, ...(sources ? { sourceId } : {}) },
    };
    restore.current = source;
    setCommenting(false);
    select(pick);
    nextComposer((n) => n + 1);
    setPop({ commentId: null, anchor, about: finalRange(anchor), bid: '' });
  };
  const inspect = (comment: Comment, source: HTMLElement) => {
    if (goal) closeComment(project.id, goal.n, false);
    pause();
    leaveMode();
    restore.current = source;
    if (matches(comment.data.anchor) && comment.data.anchor.review) seekTo(comment.data.anchor.review.start);
    nextComposer((n) => n + 1);
    setPop(targetOf(comment));
  };
  const keyRow = (lane: ReviewLane, e: Key<HTMLDivElement>) => {
    if (!commenting || e.target !== e.currentTarget) return;
    const active = selection?.lane === lane ? selection : { lane, origin: t, edge: t };
    if (e.key === 'Enter') open(active, e.currentTarget);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const edge = Math.min(duration, Math.max(0, active.edge + (e.key === 'ArrowLeft' ? -0.1 : 0.1)));
      select({ lane, origin: e.shiftKey ? active.origin : edge, edge });
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as Element | null;
      if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey || target?.closest('dialog[open],[aria-modal="true"],.cpop')) return;
      if (e.key === 'Escape' && (commenting || pop)) close();
      else if (target?.closest('input,textarea,select,[contenteditable]')) return;
      else if (e.key.toLowerCase() === 'c' && !e.repeat) start();
      else if (!commenting && !pop && e.key === ' ' && !target?.closest('button,a')) toggle();
      else if (!commenting && !pop && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        pause();
        seekTo(t + (e.key === 'ArrowLeft' ? -0.5 : 0.5));
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const atPointer = (e: Press) => {
    const bounds = e.currentTarget.getBoundingClientRect();
    return Math.min(duration, Math.max(0, ((e.clientX - bounds.left) / Math.max(bounds.width, 1)) * duration));
  };
  const gestures: HTMLAttributes<HTMLDivElement> = {
    onPointerDown(e) {
      if (e.button !== 0 || !e.isPrimary || duration <= 0 || (e.target as Element).closest('.cpin')) return;
      const row = (e.target as Element).closest<HTMLElement>('[data-lane]');
      if (commenting && !row) return;
      const at = atPointer(e);
      pause();
      if (pop) { setPop(null); select(null); }
      const selection = commenting && row ? { lane: row.dataset.lane as ReviewLane, origin: at, edge: at } : null;
      drag.current = { pointerId: e.pointerId, x: e.clientX, selection };
      if (selection) { select(selection); row?.focus({ preventScroll: true }); }
      else seekTo(at);
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove(e) {
      const active = drag.current;
      if (active?.pointerId !== e.pointerId) return;
      if (active.selection) select({ ...active.selection, edge: atPointer(e) });
      else seekTo(atPointer(e));
    },
    onPointerUp(e) {
      const active = drag.current;
      if (active?.pointerId !== e.pointerId) return;
      drag.current = null;
      const range = active.selection;
      const row = range && e.currentTarget.querySelector<HTMLElement>(`[data-lane="${range.lane}"]`);
      if (range && row) open({ ...range, edge: Math.abs(e.clientX - active.x) < 3 ? range.origin : atPointer(e) }, row);
    },
    onLostPointerCapture(e) {
      if (drag.current?.pointerId !== e.pointerId) return;
      drag.current = null;
      select(null);
    },
  };
  const percent = (s: number) => `${Math.max(0, Math.min(100, duration ? 100 * s / duration : 0))}%`;
  const span = (start: number, end: number) => ({ left: percent(start), width: percent(end - start) });
  const active = selection && reviewRange(selection.origin, selection.edge, duration);
  // A comment being written is pinned at its moment until the saved one stands there.
  const [popped, leaving] = useLeaving(pop && { target: pop, thread, key: goal ? `goal:${goal.n}` : `local:${composer}` });
  const fresh = popped && !popped.thread && popped.target.anchor.review && matches(popped.target.anchor) ? popped.target.anchor.review : null;
  const marks = (lane: ReviewLane) => <>
    {active && selection.lane === lane && <i aria-hidden="true" className="fr-range selecting" style={span(active.start, active.end)} />}
    {fresh?.lane === lane && <i className="cpin fr-pin new" data-pin="new" style={{ left: `clamp(10px, ${percent(fresh.start)}, calc(100% - 10px))` }} aria-hidden="true"><Icon svg={IC.chat} /></i>}
    {projectComments.map((c, i) => {
      const range = c.data.anchor.review;
      if (!matches(c.data.anchor) || range?.lane !== lane || c.data.resolved) return null;
      return <div key={c.id}>
        <i aria-hidden="true" className="fr-range" style={span(range.start, range.end)} />
        <button type="button" className="cpin fr-pin" data-pin={c.id} aria-expanded={!leaving && popped?.target.commentId === c.id} style={{ left: `clamp(10px, ${percent(range.start)}, calc(100% - 10px))` }}
          title={c.data.messages[0]?.text} aria-label={`Comment ${i + 1} on ${finalRange(c.data.anchor)}`} onClick={(e) => inspect(c, e.currentTarget)}>{i + 1}</button>
      </div>;
    })}
  </>;
  const row = (lane: ReviewLane) => ({
    tabIndex: commenting ? 0 : -1, role: 'group', 'aria-label': `${LANE_NAMES[lane]} track`,
    onKeyDown: (e: Key<HTMLDivElement>) => keyRow(lane, e),
    onFocus: () => { if (commenting && selection?.lane !== lane) select({ lane, origin: t, edge: t }); },
  });
  const player = (
    <button type="button" ref={playerButton} className="lb-play" onClick={toggle} aria-label={playing ? 'Pause preview' : 'Play preview'} disabled={commenting}>
      {film ? <video key={film} ref={video} src={`/media/${film}`} playsInline preload="auto" loop onLoadedData={arrived}
        onLoadedMetadata={(e) => {
          if (!Number.isFinite(e.currentTarget.duration)) return;
          setMeta({ film, duration: e.currentTarget.duration });
          if (reached && !goal?.comment?.revision && matches(reached.data.anchor)) {
            const start = Math.min(e.currentTarget.duration, reached.data.anchor.review?.start ?? 0);
            e.currentTarget.currentTime = start;
            setT(start);
          }
        }}
        onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); if (video.current) setT(video.current.currentTime); }} />
        : <Preview draft={draft} version={version} film={null} t={t} playing={playing} />}
      {!playing && !commenting && <span className="lb-pause"><Icon svg={IC.play} /></span>}
    </button>
  );
  return (
    <div className="final-review" ref={root}>
      {show(player)}
      <div className="fr-dock">
        <Timeline project={project} draft={draft} version={version} film={film} commenting={commenting}
          review={{ t, playing, times, duration, sources, seek: (time) => { pause(); seekTo(time); }, toggle, gestures, row, marks,
            tools: <button type="button" className="btn sm" ref={commentButton} aria-pressed={commenting} aria-keyshortcuts="C"
              disabled={duration <= 0 || Boolean(earlierFilm)} onClick={start}>Comment <kbd>C</kbd></button>,
          }} />
        {commenting && <p className="fr-hint" role="status">{active && <b>{rangeLabel(selection.lane, active.start, active.end)}. </b>}Click or drag a track, or use Shift + ←/→ and Enter.</p>}
        {projectComments.length > 0 && <div className="fr-comments" aria-label="Review comments">
          {projectComments.map((c, i) => <button key={c.id} type="button" className="chip" onClick={(e) => inspect(c, e.currentTarget)}>
            {i + 1}. {finalRange(c.data.anchor)}{!c.data.anchor.review ? ' · Cut unknown' : !matches(c.data.anchor) ? ' · Original cut' : c.data.resolved ? ' · Resolved' : ''}
          </button>)}
        </div>}
        {popped && <CommentPop key={popped.key} workspace={workspace} project={project} target={popped.target} thread={popped.thread} focusReply={!showingRevision} leaving={leaving}
          at={() => markerOf(root.current, popped.target.commentId) ?? markerOf(root.current, null)} within={() => root.current} prefer="above"
          onMade={(id) => setPop((current) => current && !current.commentId ? { ...current, commentId: id } : current)} onClose={close}
          onReview={(revision) => {
            if (revision.versionId === version.id) { pause(); seekTo(0); }
            else if (popped.target.commentId) onReview({ ...revision, commentId: popped.target.commentId, restore: goal?.comment?.restore ?? follow?.restore });
          }} />}
      </div>
    </div>
  );
}
