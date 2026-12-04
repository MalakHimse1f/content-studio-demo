import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import type { Waiting } from '../lib/waiting.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { CommentStatus } from '../studio/CommentPop.tsx';
import { feedbackAnchor } from '../studio/feedbackAnchor.ts';
import { finalWs } from '../studio/Final.tsx';
import { goTo, usePiece } from '../studio/piece.ts';
import { PieceDetail } from '../studio/PieceDetail.tsx';
import { preview, useVersions } from '../studio/versions.ts';
import { feedbackRows } from './feedback.ts';
import { RequestView } from './RequestView.tsx';
import type { Saved } from './requests.ts';

type Props = {
  project: Doc<'project'>; workspace: Doc<'workspace'>; saved: Saved[]; messages: Doc<'message'>[];
  navigate: (source: HTMLButtonElement, dialog: boolean) => () => void;
  retry: (message: Doc<'message'>) => void;
  decision: Waiting | null; onDecision: () => void;
};

export function FeedbackRail({ project, workspace, saved, messages, navigate, retry, decision, onDecision }: Props) {
  const piece = usePiece(workspace.id, project.id);
  const versions = useVersions(workspace.id, project.id);
  const threads = useDocs('thread', workspace.id);
  const reviews = useDocs('review', workspace.id);
  const media = useStudio((s) => s.media);
  const activity = useStudio((s) => s.activity);
  const providers = useStudio((s) => s.providers);
  const rows = useMemo(() => feedbackRows(project, threads, messages, saved, piece.comments, reviews),
    [project, threads, messages, saved, piece.comments, reviews]);
  const [details, setDetails] = useState(false);
  const detailsId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const beforeDetails = useRef<{ top: number; following: boolean } | null>(null);
  const latest = () => {
    following.current = true;
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  };
  const showDetails = (open: boolean) => {
    if (open && !details) {
      beforeDetails.current = { top: scroller.current?.scrollTop ?? 0, following: following.current };
      following.current = false;
      scroller.current?.scrollTo({ top: 0 });
    }
    setDetails(open);
  };
  useLayoutEffect(() => {
    const before = beforeDetails.current;
    if (details || !before) return;
    beforeDetails.current = null;
    following.current = before.following;
    if (before.following) latest();
    else scroller.current?.scrollTo({ top: before.top });
  }, [details]);
  useLayoutEffect(() => {
    if (following.current) latest();
    const observer = new ResizeObserver(() => { if (following.current) latest(); });
    if (scroller.current && contents.current) {
      observer.observe(scroller.current);
      observer.observe(contents.current);
    }
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!decision || !box) return;
    const inThread = '[data-feedback-thread="' + CSS.escape(decision.key) + '"]';
    const pending = decision.decisionId ? '[data-pending-decision="' + CSS.escape(decision.decisionId) + '"]' : '[data-pending-decision]';
    const target = box.querySelector<HTMLButtonElement>(inThread + ' ' + pending + ' button:not(:disabled)');
    if (!target) return;
    following.current = false;
    const frame = requestAnimationFrame(() => {
      target.scrollIntoView({ block: 'center' });
      target.focus({ preventScroll: true });
      onDecision();
    });
    return () => cancelAnimationFrame(frame);
  }, [decision, rows, onDecision]);

  const openReview = (source: HTMLButtonElement, review: Doc<'review'>) => {
    const version = versions.find((v) => v.id === review.data.versionId);
    const draft = piece.drafts.find((d) => d.id === review.data.draftId);
    if (!draft) return;
    navigate(source, false);
    preview(project.id, null);
    goTo(project.id, version ? finalWs(version.id) : draft.id);
    if (!version) showDetails(true);
  };

  return (
    <>
      <header className="feedback-head">
        <h4>Feedback</h4>
        <button type="button" className="lk" aria-expanded={details} aria-controls={detailsId} onClick={() => showDetails(!details)}>Piece details</button>
        <button type="button" className="lk" onClick={latest}>Latest feedback</button>
      </header>
      <div className="ctx-b feedback-scroll" ref={scroller} tabIndex={0} aria-label="Feedback history" onScroll={(e) => {
        const box = e.currentTarget;
        following.current = box.scrollHeight - box.scrollTop - box.clientHeight <= 28;
      }} onWheel={(e) => { if (e.deltaY < 0) following.current = false; }}>
        <div ref={contents}>
          <div id={detailsId} hidden={!details}>{details && <PieceDetail project={project} />}</div>
          {rows.length === 0 && <p className="feedback-empty">Comments and requests for this piece will appear here.</p>}
          <ol className="feedback-list" aria-label="Feedback, oldest first">
            {rows.map((row) => {
              if (row.kind === 'comment') {
                const { comment, index } = row;
                const message = comment.data.messages[index]!;
                const anchor = feedbackAnchor(piece, comment, versions, media, row.about);
                return <li key={row.id} className="feedback-comment">
                  <button type="button" aria-haspopup="dialog" onClick={(e) => {
                    const restore = navigate(e.currentTarget, true);
                    preview(project.id, null);
                    goTo(project.id, anchor.ws, { comment: { ...anchor.place, id: comment.id, restore }, versionId: anchor.versionId });
                  }}>
                    <small>{anchor.label}{comment.data.resolved ? ' · Resolved' : ''}</small>
                    <span>{message.text}</span>
                    <small>{message.by === 'user' ? 'You' : 'Agent'} · <time dateTime={row.at}>{ago(row.at)}</time></small>
                  </button>
                  {message.by === 'user' && <div className="feedback-progress">
                    <CommentStatus message={message} messages={comment.data.messages} request={row.request} revision={Boolean(comment.data.anchor.review)} />
                  </div>}
                </li>;
              }
              if (row.kind === 'review') {
                const { review } = row;
                const status = review.data.status;
                const summary = status === 'looking' ? 'A fresh agent is looking.'
                  : status === 'failed' ? review.data.error || 'The review couldn’t finish.'
                  : review.data.summary || (review.data.passes ? 'Passed the review.' : 'The review flagged changes.');
                return <li key={row.id} className="rq feedback-review">
                  <small>{status === 'failed' ? 'Review ended' : 'Fresh-eyes review'} · <time dateTime={row.at}>{ago(row.at)}</time></small>
                  <p>{summary}</p>
                  {review.data.findings.length > 0 && <ul>{review.data.findings.map((f) => <li key={f.id}>{f.seen}</li>)}</ul>}
                  {piece.drafts.some((d) => d.id === review.data.draftId) && <button type="button" className="lk" onClick={(e) => openReview(e.currentTarget, review)}>Open reviewed draft</button>}
                </li>;
              }
              const live = activity.get(row.thread.id);
              const active = row.id === row.activeAt && live?.requestId === row.request.id ? live : undefined;
              const agent = providers.find((p) => p.id === (row.asked?.data.use?.provider ?? row.thread.data.provider))?.label ?? 'The agent';
              return <li key={row.id} data-feedback-thread={row.thread.id}><RequestView request={row.request} workspace={workspace} activity={active} agent={agent}
                retry={!row.anchored && !row.thread.data.aside && row.id === row.lastReply && row.asked ? () => retry(row.asked!) : undefined}
                extras={row.board ? <button type="button" className="lk" onClick={(e) => {
                  navigate(e.currentTarget, false);
                  preview(project.id, null);
                  goTo(project.id, 'board', { cards: row.board!.cards });
                }}>Open Board</button> : row.review?.data.status === 'looking' ? <button type="button" className="lk"
                  onClick={() => void op('agent_stop', { threadId: row.thread.id }, workspace.id).catch(failed)}>Stop looking</button> : undefined} />
              </li>;
            })}
          </ol>
        </div>
      </div>
    </>
  );
}
