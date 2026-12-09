// A piece in the studio. The first time it opens, the agent puts its board together; from there the
// person and the agent work on the same canvas.
import { useEffect, useLayoutEffect, useRef } from 'react';

import type { Doc } from '@studio/shared/domain';
import { LiveStatus } from '../agent/Activity.tsx';
import { useChoice, useThread } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { ArticleDraft, ArticleFinal } from './Article.tsx';
import { Canvas } from './Canvas.tsx';
import { CommentPop } from './CommentPop.tsx';
import { editedDraft } from './edit.ts';
import { EditView } from './EditView.tsx';
import { feedbackAnchor } from './feedbackAnchor.ts';
import { FinalStep, finalWs, isFinalStep, useFinalVersion } from './Final.tsx';
import { arrived, closeComment, goTo, usePiece, useView } from './piece.ts';
import { emptyView, useMaking, useStep } from './steps.ts';
import { ViewEmpty, ViewTabs } from './ViewTabs.tsx';
import { buildBoard } from './send.ts';
import { Writing } from './TextPost.tsx';
import { WritingComments } from './WritingComments.tsx';
import { useVersions } from './versions.ts';
import { ReplaceInChat } from './replace.tsx';
import { AgainInChat } from './Side.tsx';

/** Pieces already being asked for, so opening one twice doesn't ask twice. */
const asked = new Set<string>();

export function Studio({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const piece = usePiece(workspace.id, projectId);
  const place = `project:${projectId}`;
  const [choice] = useChoice(workspace.id, place);
  const thread = useThread(workspace.id, place);
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const agent = useStudio((s) => s.providers.find((p) => p.id === (thread?.data.provider ?? choice.provider))?.label ?? 'The agent');
  const { project, idea, board, drafts } = piece;
  const versions = useVersions(workspace.id, projectId);
  const { ws: at, goal } = useView(projectId);
  const media = useStudio((s) => s.media);
  const boardStep = useStep(workspace, project, 'board');
  const making = useMaking(workspace, projectId);
  const empty = emptyView(at);
  const comment = goal?.comment && piece.comments.find((c) => c.id === goal.comment?.id);
  const saved = goal?.comment?.stage === 'saved' ? comment : undefined;
  useLayoutEffect(() => {
    const target = goal?.comment;
    if (!comment || !target || target.stage === 'saved') return;
    if (target.revision && versions.some((v) => goal.ws === finalWs(v.id))) return;
    // The cut or card can change while its feedback row is open.
    const next = feedbackAnchor(piece, comment, versions, media, target.about);
    if (next.ws === goal.ws && next.place.stage === target.stage && next.place.bid === target.bid && next.place.earlierFilm === target.earlierFilm) return;
    goTo(projectId, next.ws, { versionId: next.versionId, comment: { ...next.place, id: target.id, restore: target.restore } });
  }, [goal?.n, comment, piece, versions, media, projectId]);
  const chosen = goal?.ws === at ? versions.find((v) => v.id === goal.versionId) : undefined;
  const edited = editedDraft(at, drafts);
  const version = chosen?.data.draftId === edited?.id && chosen ? chosen : versions.find((v) => v.id === edited?.data.showing);
  const canvasDrafts = chosen ? drafts.map((d) => d.id === chosen.data.draftId ? { ...d, data: { ...d.data, showing: chosen.id } } : d) : drafts;
  const nothing = board.length === 0 && drafts.length === 0;
  // A post that is only words is written on a page made for words, not on the canvas.
  const written = project?.data.format === 'text_post' || project?.data.format === 'blog_post';
  const writing = written && at !== 'board' && !isFinalStep(at) ? drafts.find((d) => d.id === at) ?? drafts[0] : undefined;
  const starting = useRef(false);
  // A finished piece opens where it stands: approved, or posted.
  const { final, posted } = useFinalVersion(project, versions);
  const articleFinal = project?.data.format === 'blog_post' && isFinalStep(at);
  const requested = articleFinal ? at.slice('final:'.length) : '';
  const snapshot = articleFinal ? versions.find((v) => v.id === requested && v.data.article) ?? final : undefined;
  const articleFinalDraft = articleFinal
    ? drafts.find((d) => d.id === (snapshot?.data.draftId ?? requested)) ?? (snapshot ? undefined : drafts[0])
    : undefined;
  const showArticleFinal = articleFinal && (snapshot || articleFinalDraft);
  useEffect(() => {
    if (!at && final) arrived(projectId, finalWs(final.id));
  }, [projectId, final?.id]);

  // The first time a kept idea is opened, its board is put together without being asked for, when its format has a
  // step that does that. A format without one (a hands-only video planned straight into shots, say) starts at its own
  // first step, from the top right: asking for a board there was refused by the studio.
  const first = Boolean(project && boardStep && nothing && !showArticleFinal && !project.data.boardBuilt && project.data.conceptId);
  useEffect(() => {
    if (!first || !choice.provider || starting.current || asked.has(projectId)) return;
    starting.current = true;
    asked.add(projectId);
    void buildBoard(workspace.id, projectId, choice).finally(() => asked.delete(projectId));
  }, [first, choice.provider]);

  if (!project) {
    return (
      <div className="doc-in">
        <div className="empty"><h2>That piece isn’t here</h2><p>It may have been removed.</p><button type="button" className="btn" onClick={() => go('backlog')}>Back to the backlog</button></div>
      </div>
    );
  }
  return (
    <div className="studio-page has-tabs">
      <ViewTabs workspace={workspace} projectId={projectId} />
      <div className="studio-body">
      {empty && !making.filled(empty)
        ? <ViewEmpty making={making} view={empty} />
        : showArticleFinal
        ? <ArticleFinal key={snapshot?.id ?? articleFinalDraft!.id + ':' + articleFinalDraft!.rev} workspace={workspace} project={project} draft={articleFinalDraft} snapshot={snapshot} active={Boolean(final && snapshot?.id === final.id)} posted={posted} />
        : isFinalStep(at) && drafts.length > 0
        ? <FinalStep workspace={workspace} project={project} drafts={drafts} versions={versions} />
        : writing
        ? <WritingComments key={writing.id} workspace={workspace} project={project} piece={piece} draft={writing}>
          {(mode) => project.data.format === 'blog_post'
            ? <ArticleDraft project={project} piece={piece} draft={writing} mode={mode} />
            : <Writing project={project} piece={piece} draft={writing} mode={mode} />}
        </WritingComments>
        : edited && version
        ? <EditView key={version.id} workspace={workspace} project={project} drafts={drafts} versions={versions} draft={edited} version={version} />
        : <Canvas key={project.id} workspace={workspace} piece={{ ...piece, project, drafts: canvasDrafts }} />}
      {saved && goal?.comment && <CommentPop key={goal.n} workspace={workspace} project={project} thread={saved} saved at={() => null}
        target={{ commentId: saved.id, anchor: saved.data.anchor, bid: '', about: goal.comment.about }}
        onMade={() => {}} onClose={() => closeComment(project.id, goal.n)}
        onReview={saved.data.anchor.review ? (revision) => goTo(project.id, finalWs(revision.versionId),
          { comment: { ...goal.comment!, stage: 'final', revision: true } }) : undefined} />}
      <ReplaceInChat workspace={workspace} project={project} drafts={drafts} />
      <AgainInChat workspace={workspace} projectId={project.id} />
      {nothing && !showArticleFinal && !empty && (
        <div className="studio-empty" role="status">
          <h2>{activity ? 'Putting the board together' : project.data.title}</h2>
          {activity ? (
            <>
              <p>Reading the sources, then laying out the brief, the format and what it should be made from. Text only.</p>
              <LiveStatus activity={activity} agent={agent} />
            </>
          ) : (
            <>
              <p>{idea?.data.hook ?? 'Nothing is on the board yet.'}</p>
              <p className="said">{!choice.provider ? 'Connect an agent first: nothing is made without one.'
                : boardStep ? `${project.data.boardBuilt ? 'To try again' : 'To start'}, press the next step at the top right: it puts the board together.`
                : 'This format has no board step. Its first step is at the top right.'}</p>
              {!choice.provider && <div className="form-f"><button type="button" className="btn" onClick={() => go('settings', 'agents')}>Connect an agent</button></div>}
              <small>Or press S and start with your own sticky.</small>
            </>
          )}
        </div>
      )}
      </div>
    </div>
  );
}
