import { useLayoutEffect, useMemo, useRef } from 'react';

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
import { preview, useVersions } from '../studio/versions.ts';
import { feedbackRows } from './feedback.ts';
import { RequestView } from './RequestView.tsx';
import { KindMark } from '../workflows/Flow.tsx';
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
  const scroller = useRef<HTMLDivElement>(null);
  const contents = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const latest = () => {
    following.current = true;
    const box = scroller.current;
    if (box) box.scrollTop = box.scrollHeight;
  };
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
  };

  return (
    <>
      <div className="ctx-b feedback-scroll" ref={scroller} tabIndex={0} aria-label="Feedback history" onScroll={(e) => {
        const box = e.currentTarget;
        following.current = box.scrollHeight - box.scrollTop - box.clientHeight <= 28;
      }} onWheel={(e) => { if (e.deltaY < 0) following.current = false; }}>
        <div ref={contents}>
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
                  {message.by === 'user' && index === comment.data.messages.findLastIndex((m) => m.by === 'user') && <CommentOutcome comment={comment} />}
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
          <RoundNow project={project} comments={piece.comments} />
        </div>
      </div>
    </>
  );
}

const counted = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const STEP_WORD = { todo: 'Waiting its turn', running: 'Running again now', done: 'Done again', failed: 'Did not finish' } as const;

/** Where a comment stands once a round has dealt with it, with the agent's note on what it did. */
function CommentOutcome({ comment }: { comment: Doc<'comment'> }) {
  const { state, outcome, outcomeNote } = comment.data;
  if (state === 'pending') return <p className="feedback-state">Saved, waiting for Act.</p>;
  if (state === 'acting') return <p className="feedback-state">Being acted on now.</p>;
  if (state !== 'done') return null;
  return <p className="feedback-state"><b>{outcome === 'done' ? 'Done' : 'No change'}.</b>{outcomeNote ? ` ${outcomeNote}` : ''}</p>;
}

/** How the comments stand now: saved and waiting, a round being worked on and its steps, or the last round's summary. */
function RoundNow({ project, comments }: { project: Doc<'project'>; comments: Doc<'comment'>[] }) {
  const mine = comments.filter((c) => c.data.projectId === project.id);
  const waiting = mine.filter((c) => c.data.state === 'pending').length;
  const acting = mine.filter((c) => c.data.state === 'acting').length;
  const round = project.data.rounds.findLast((r) => r.status === 'acting');
  const last = project.data.rounds.findLast((r) => r.status !== 'acting');
  if (round) {
    return (
      <div className="fbsum feedback-round" role="status">
        <b>Working on {acting ? `${counted(acting, 'comment')} together` : 'your board changes'}.</b>{' '}
        {round.steps.length ? `I read them all, then chose to do ${round.steps.map((s) => s.title || s.stepId).join(' and ')} again, once each.` : 'I am reading them all first.'} A comment you save now waits for the next round.
        {round.steps.length > 0 && <ul className="made">{round.steps.map((s) => <li key={s.stepId}><KindMark kind="agent" />{s.title || s.stepId}<span className="mono">{STEP_WORD[s.status]}</span></li>)}</ul>}
      </div>
    );
  }
  if (waiting) return <div className="fbsum feedback-round"><b>{counted(waiting, 'comment')} saved.</b> Nothing has started. Add more on any view. When all your feedback is in, press <b>Act on {counted(waiting, 'comment')}</b> at the top right.</div>;
  if (last) return <div className="fbsum feedback-round"><b>{last.status === 'stopped' ? 'Stopped' : 'Round finished'}.</b> {last.summary || (last.status === 'stopped' ? 'Nothing more was changed. The comments are saved again.' : 'Each comment says what happened.')}</div>;
  return null;
}
