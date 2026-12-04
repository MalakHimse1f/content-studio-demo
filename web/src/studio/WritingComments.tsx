import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { hasLegacyArticleFrames } from '@studio/shared/article';
import { commentTarget } from '@studio/shared/commentTarget';
import type { Doc } from '@studio/shared/domain';
import { CommentPop, type Anchor, type Target } from './CommentPop.tsx';
import { commentElement, highlightComment, isCommentKey, pickComment, quoteLabel, type PickedComment } from './commentMode.tsx';
import { closeComment, goTo, useView, type Piece } from './piece.ts';
import { useVersions } from './versions.ts';

export function WritingComments({ workspace, project, piece, draft, children }: {
  workspace: Doc<'workspace'>; project: Doc<'project'>; piece: Piece; draft: Doc<'draft'>;
  children: (mode: { active: boolean; annotate: boolean }) => ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const [active, setActive] = useState(false);
  const [local, setLocal] = useState<{ target: Target; at: DOMRect } | null>(null);
  const [composer, nextComposer] = useState(0);
  const view = useView(project.id);
  const goal = view.goal?.comment?.stage === 'canvas' ? view.goal : null;
  const reached = piece.comments.find((c) => c.id === goal?.comment?.id);
  const target = reached && goal?.comment
    ? { commentId: reached.id, anchor: reached.data.anchor, about: goal.comment.about, bid: draft.id }
    : local?.target;
  const thread = piece.comments.find((c) => c.id === target?.commentId) ?? null;
  const versions = useVersions(workspace.id, project.id);
  const unavailable = Boolean(target && !commentTarget({ ...piece, versions }, target.anchor));
  const [reachedAt, setReachedAt] = useState<DOMRect | null>(null);
  const close = () => {
    setLocal(null);
    if (goal) closeComment(project.id, goal.n);
    else requestAnimationFrame(() => (origin.current?.isConnected ? origin.current : button.current)?.focus({ preventScroll: true }));
  };
  const toggle = () => {
    if (target) close();
    setActive(!active);
    button.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isCommentKey(e)) { e.preventDefault(); toggle(); }
      if (e.key === 'Escape' && active && !target) { e.preventDefault(); toggle(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useLayoutEffect(() => {
    if (!target || unavailable) return;
    const el = commentElement(root.current, target.anchor);
    if (!el && reached && goal?.comment) {
      goTo(project.id, goal.ws, { comment: { ...goal.comment, stage: 'saved' } });
      return;
    }
    if (!el) return;
    if (reached) {
      if (el !== root.current) el.scrollIntoView({ block: 'nearest' });
      setReachedAt(el.getBoundingClientRect());
    }
    if (el !== root.current) return highlightComment(el, target.anchor.quote);
  }, [goal?.n, thread?.id, local, draft, active, unavailable]);
  const open = ({ el, at, field, label, quote, spot }: PickedComment) => {
    origin.current = el;
    nextComposer((n) => n + 1);
    if (goal) closeComment(project.id, goal.n, false);
    const anchor: Anchor = { kind: spot ? 'spot' : 'text', targetId: draft.id, stage: 'drafts', field, quote,
      x: spot?.x ?? null, y: spot?.y ?? null, t: null, versionId: (field === 'article' || field?.startsWith('figure:')) && hasLegacyArticleFrames(draft.data) ? draft.data.showing : null };
    if (spot) anchor.artwork = commentTarget({ ...piece, versions }, anchor)?.file ?? null;
    setLocal({ at, target: { commentId: null, bid: draft.id, about: quoteLabel(label, quote).slice(0, 200), anchor } });
  };
  const at = reached ? reachedAt : local?.at;
  return (
    <div className={'comment-page' + (active ? ' comment-page-on' : '')} ref={root}
      onClickCapture={(e) => { if (active) pickComment(e, open); }}
      onKeyDownCapture={(e) => { if (active) pickComment(e, open); }}>
      <button type="button" ref={button} className="btn sm comment-mode-button" aria-pressed={active} aria-keyshortcuts="C" onClick={toggle}
        onKeyDown={(e) => {
          if (active && e.key === 'Tab' && !e.shiftKey) {
            const first = root.current?.querySelector<HTMLElement>('[data-comment][tabindex="0"]');
            if (first) { e.preventDefault(); first.focus(); }
          }
        }}>Comment <kbd>C</kbd></button>
      {children({ active, annotate: active || Boolean(target) })}
      {piece.comments.some((c) => c.data.anchor.targetId === draft.id) && (
        <div className="tp-asked" aria-label="Comments on this draft">
          {piece.comments.filter((c) => c.data.anchor.targetId === draft.id).map((c) => (
            <button className="btn sm" type="button" key={c.id} onClick={(e) => {
              const restore = e.currentTarget;
              const about = c.data.about || quoteLabel('Draft ' + draft.data.label, c.data.anchor.quote);
              const stage = commentTarget({ ...piece, versions }, c.data.anchor) ? 'canvas' : 'saved';
              setLocal(null);
              goTo(project.id, draft.id, { comment: { id: c.id, about, bid: draft.id, stage, restore: () => restore.focus() } });
            }}>{c.data.about || quoteLabel('Draft ' + draft.data.label, c.data.anchor.quote)}</button>
          ))}
        </div>
      )}
      {target && <CommentPop key={goal ? 'goal:' + goal.n : 'local:' + composer} workspace={workspace} project={project} target={target} thread={thread}
        style={{ position: 'fixed', left: Math.max(8, Math.min(at?.left ?? innerWidth - 352, innerWidth - 352)),
          top: Math.max(8, Math.min((at?.bottom ?? 54) + 10, innerHeight - 320)), width: 'min(340px, calc(100vw - 16px))' }}
        saved={Boolean(thread && unavailable)} unavailable={unavailable && !thread}
        onMade={(id) => setLocal((current) => current && current.target === target ? { ...current, target: { ...target, commentId: id } } : current)}
        onClose={close} />}
    </div>
  );
}
