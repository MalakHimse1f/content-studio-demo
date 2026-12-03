// The pane beside a piece: what it is, its parts, the comments still open and what it learned from.
import type { Doc } from '@studio/shared/domain';
import { compact } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { figures } from '../idea/figures.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { goTo, usePiece } from './piece.ts';

export function PieceDetail({ project }: { project: Doc<'project'> }) {
  const piece = usePiece(project.workspaceId!, project.id);
  const docs = useStudio((s) => s.docs);
  const { idea, drafts, comments } = piece;
  const open = comments.filter((c) => !c.data.resolved);
  const where = (target: string) => drafts.find((d) => d.id === target || d.data.frames.some((f) => f.id === target) || d.data.video?.shots.some((s) => s.id === target));
  return (
    <div className="idea-d">
      {idea && (
        <section className="in-sec">
          <h4>Opens with</h4>
          <p className="hookline">{idea.data.hook}</p>
          <p>{idea.data.angle}</p>
        </section>
      )}
      {drafts.length > 0 && (
        <section className="in-sec">
          <h4>Drafts<span>text only</span></h4>
          <ul className="parts">
            {drafts.map((d) => <li key={d.id}><button type="button" onClick={() => goTo(project.id, d.id)}><b>Draft {d.data.label}</b><small>{d.data.note || d.data.frames[0]?.headline || d.data.video?.shots[0]?.sees}</small></button></li>)}
          </ul>
        </section>
      )}
      {open.length > 0 && (
        <section className="in-sec">
          <h4>Open comments<span>{open.length}</span></h4>
          <ul className="parts">
            {open.map((c) => {
              const draft = where(c.data.anchor.targetId);
              return <li key={c.id}><button type="button" onClick={() => goTo(project.id, draft?.id ?? 'board')}><b>{draft ? `Draft ${draft.data.label}` : 'Board'}</b><small>{c.data.messages.at(-1)?.text}</small></button></li>;
            })}
          </ul>
        </section>
      )}
      {idea && idea.data.inspiredBy.length > 0 && (
        <section className="in-sec">
          <h4>Learned from</h4>
          <ul className="borrowed">
            {idea.data.inspiredBy.map((used) => {
              const source = docs.get(used.captureId) as Doc<'capture'> | undefined;
              if (!source) return null;
              return (
                <li key={used.captureId}>
                  <button type="button" onClick={() => go('research', source.id)}>
                    <Thumb source={source} />
                    <span><b>{nameOf(source)}</b>{figures(source.data, compact).map((line) => <small key={line}>{line}</small>)}<em>{used.borrow}</em></span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
