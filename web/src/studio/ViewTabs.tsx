// The four views of a piece, along the top of the studio. Each tab carries the workflow steps that fill it as
// numbered dots: done, your turn, working, not yet. A tab's name shows the view; a dot also opens that step in the
// right pane. A view with nothing on it yet says what will land there. These tabs are the Studio's step header: a view
// that waits on the person (assets to pick on the Board, a step that is their turn) carries the needs-you mark.
import { useEffect } from 'react';

import type { Doc } from '@studio/shared/domain';
import { castOf, openRoles } from '@studio/shared/roles';
import { IC, Icon } from '../ui/icons.tsx';
import { NeedsYou } from '../ui/NeedsYou.tsx';
import { emptyView, counted, LOOK_WORD, setSide, useMaking, useSide, VIEW_NAME, type Making, type View } from './steps.ts';

export function ViewTabs({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const making = useMaking(workspace, projectId);
  const side = useSide(projectId);
  const { groups, viewing, here, openView, filled } = making;
  // A view opened empty shows what lands on it as soon as something does.
  const empty = emptyView(here);
  const landed = Boolean(empty && filled(empty));
  useEffect(() => { if (empty && landed) openView(empty); }, [empty, landed]);
  if (!making.project) return null;
  const toPick = openRoles(making.workflow?.roles ?? [], castOf(making.project.data)).length;
  const youOn = (view: View, mine: Making['dots']) => (view === 'board' && toPick ? `${toPick === 1 ? 'An asset' : `${toPick} assets`} to pick` : mine.some((d) => d.look === 'wait' && d.step.kind === 'you') ? 'Your turn' : '');
  return (
    <div className="bw vt-bar">
      <div className="vtabs" role="navigation" aria-label="The views of this piece" style={{ gridTemplateColumns: `repeat(${groups.length},minmax(0,1fr))` }}>
        {groups.map((g) => (
          <div key={g.view} className={`vt${g.view === viewing ? ' on' : ''}`}>
            <button type="button" className="vt-l" aria-current={g.view === viewing ? 'page' : undefined} onClick={() => openView(g.view)}>
              <b>{g.name}</b>
              {g.comments > 0 && <em title={`${counted(g.comments, 'comment')} waiting`}><Icon svg={IC.chat} />{g.comments}</em>}
              <small>{g.word}</small>
              {youOn(g.view, g.dots) && <NeedsYou compact title={youOn(g.view, g.dots)}>{youOn(g.view, g.dots)}</NeedsYou>}
            </button>
            <div className="vt-s">
              {g.dots.map((d, i) => (
                <span key={d.step.id} className="vt-d">
                  {i > 0 && <hr />}
                  <button type="button" className={`w-st ${d.look}${side.tab === 'step' && side.stepId === d.step.id ? ' sel' : ''}`}
                    title={`Step ${d.n}: ${d.step.title}. ${d.status === 'failed' ? 'Failed' : LOOK_WORD[d.look]}`} aria-label={`Step ${d.n}, ${d.step.title}: ${d.status === 'failed' ? 'Failed' : LOOK_WORD[d.look]}`}
                    onClick={() => { if (g.view !== viewing) openView(g.view); setSide(projectId, { tab: 'step', stepId: d.step.id }); }}>
                    <i>{d.look === 'done' ? <Icon svg={IC.ok} /> : d.n}</i>
                  </button>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const LANDS: Record<View, string> = {
  board: 'The brief, the format and what the piece is made from are laid out here.',
  drafts: 'The drafts land here, side by side, for you to read and pick from.',
  edit: 'The pictures, the clips and the cut land here, shot by shot.',
  final: 'The finished piece shows here as a post, for you to approve.',
};

/** A view opened before its steps have run: what will land on it, and which steps fill it. */
export function ViewEmpty({ making, view }: { making: Making; view: View }) {
  const mine = making.dots.filter((d) => d.view === view);
  return (
    <div className="bw view-empty" role="status">
      <div className="w-bi ghost">
        <b>{VIEW_NAME[view].toUpperCase()}{mine.length ? ` · ${mine.length === 1 ? `STEP ${mine[0]!.n}` : `STEPS ${mine[0]!.n} TO ${mine[mine.length - 1]!.n}`}` : ''}</b>
        <p>Nothing here yet. {LANDS[view]}</p>
        {mine.length > 0 && (
          <ol>
            {mine.map((d) => <li key={d.step.id}><button type="button" className="lk" onClick={() => setSide(making.project!.id, { tab: 'step', stepId: d.step.id })}>{d.n}. {d.step.title}</button><span>{d.status === 'failed' ? 'Failed' : LOOK_WORD[d.look]}</span></li>)}
          </ol>
        )}
      </div>
    </div>
  );
}
