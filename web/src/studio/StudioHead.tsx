// The piece's header: where it is in the making, which part of the canvas, and the next thing to do.
import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { useChoice, useTask } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { goTo, usePiece, useView, wanted } from './piece.ts';
import { makeDrafts, sendBoard } from './send.ts';

export function StudioHead({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const piece = usePiece(workspace.id, projectId);
  const place = `project:${projectId}`;
  const [choice] = useChoice(workspace.id, place);
  const busy = useTask(workspace.id, place).busy;
  const view = useView(projectId);
  const [menu, setMenu] = useState<'' | 'where' | 'new'>('');
  const [instruction, setInstruction] = useState('');
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setMenu('');
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [menu]);
  const { project, drafts, board, unsent } = piece;
  if (!project) return <div className="crumb2"><button onClick={() => go('backlog')}>Backlog</button></div>;

  const stage = drafts.length ? 1 : 0;
  const here = view.ws || drafts[0]?.id || 'board';
  const spot = drafts.find((d) => d.id === here);
  const jump = (ws: string) => { setMenu(''); goTo(projectId, ws); };
  const ready = Boolean(choice.provider) && !busy;
  const another = () => { setMenu(''); wanted.add(projectId); void makeDrafts(workspace.id, projectId, choice, 1, instruction.trim()); setInstruction(''); };
  return (
    <div className="studio-head" ref={root}>
      <div className="crumb2"><button onClick={() => go('backlog')}>Backlog</button><i /><b title={project.data.title}>{project.data.title}</b></div>
      <div className="hmid">
        <div className="stg" aria-label="Stage">
          <button type="button" className={stage > 0 ? 'done' : 'on'} onClick={() => jump('board')}><span className="n">{stage > 0 ? <Icon svg={IC.ok} /> : 1}</span><span className="t">Board</span></button>
          <button type="button" className={stage === 1 ? 'on' : ''} disabled={!drafts.length} onClick={() => jump(drafts[0]!.id)}><span className="n">2</span><span className="t">Drafts</span></button>
          <button type="button" disabled title="Making pictures and video isn’t in the studio yet"><span className="n">3</span><span className="t">Media</span></button>
        </div>
        {drafts.length > 0 && (
          <div className="wsw">
            <button type="button" className="btn sm" onClick={() => setMenu(menu === 'where' ? '' : 'where')} aria-expanded={menu === 'where'}><span>{spot ? `Draft ${spot.data.label}` : 'Board'}</span><Icon svg={IC.chev} /></button>
            <div className={`wsm${menu === 'where' ? ' on' : ''}`}>
              <button type="button" className={here === 'board' ? 'on' : ''} onClick={() => jump('board')}><i /><span>Board</span><small>ideas and inputs</small></button>
              {drafts.map((d) => <button type="button" key={d.id} className={here === d.id ? 'on' : ''} onClick={() => jump(d.id)}><i /><span>Draft {d.data.label}</span><small>{d.data.note.slice(0, 30)}</small></button>)}
            </div>
          </div>
        )}
      </div>
      <div className="hact">
        <button type="button" className="btn sm" disabled={!unsent || !choice.provider} onClick={() => void sendBoard(workspace.id, projectId, choice)} title="Send your changes on the board to the agent (Ctrl+S)">
          <Icon svg={IC.send} /><span className="t">Send to agent</span><i className="cn">{unsent || ''}</i>
        </button>
        {drafts.length === 0
          ? <button type="button" className="btn sm pri" disabled={!ready || board.length === 0} onClick={() => void makeDrafts(workspace.id, projectId, choice, 2)}><Icon svg={IC.spark} /><span>{busy && board.length > 0 ? 'Working' : 'Make drafts'}</span></button>
          : (
            <div className="wsw end">
              <button type="button" className="btn sm" disabled={!ready} onClick={() => setMenu(menu === 'new' ? '' : 'new')} aria-expanded={menu === 'new'}><Icon svg={IC.plus} /><span className="t">New draft</span></button>
              <div className={`wsm wide${menu === 'new' ? ' on' : ''}`}>
                <form onSubmit={(e) => { e.preventDefault(); another(); }}>
                  <input className="nin" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={400} placeholder="What should it try? (optional)" aria-label="What the new draft should try" />
                  <button className="btn sm pri">Write it</button>
                </form>
              </div>
            </div>
          )}
      </div>
    </div>
  );
}
