// The piece's header: where it is in the making, which part of the canvas, and the next thing to do.
import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { placesOf } from '@studio/shared/media';
import { useChoice, useTask } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { useChecks } from './Checks.tsx';
import { editedDraft, editOf, hasEdit } from './edit.ts';
import { goTo, usePiece, useView, wanted } from './piece.ts';
import { useFinal } from '../schedule/tasks.ts';
import { makeDrafts, sendBoard } from './send.ts';
import { makeMedia, makingWords, preview, useDrawing, useVersions } from './versions.ts';

/** Finishes a piece that is words only; anything still flagged asks for a second press. */
function MarkFinal({ project, draft, onPick }: { project: Doc<'project'>; draft: Doc<'draft'>; onPick: () => void }) {
  const { open } = useChecks(project, draft, null);
  const [anyway, setAnyway] = useState(false);
  return (
    <button type="button" className="btn sm pri" onClick={() => (open && !anyway ? (setAnyway(true), toast(`${open === 1 ? 'Something is' : `${open} things are`} flagged beside the piece. Press again to finish anyway.`)) : onPick())} title="Finishes the piece with these words">
      <span>{open && anyway ? 'Mark final anyway' : `Mark draft ${draft.data.label} final`}</span>
    </button>
  );
}

export function StudioHead({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const piece = usePiece(workspace.id, projectId);
  const place = `project:${projectId}`;
  const [choice] = useChoice(workspace.id, place);
  const busy = useTask(workspace.id, place).busy;
  const view = useView(projectId);
  const [menu, setMenu] = useState<'' | 'where' | 'new' | 'make'>('');
  const [wanting, setWanting] = useState('');
  const versions = useVersions(workspace.id, projectId);
  const pickFinal = useFinal(workspace.id, projectId);
  const drawing = useDrawing(workspace.id);
  const provider = useStudio((s) => s.providers.find((p) => p.id === choice.provider));
  const files = useStudio((s) => s.media);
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

  const final = versions.find((v) => v.id === project.data.finalVersionId);
  const stage = final ? 3 : versions.length ? 2 : drafts.length ? 1 : 0;
  const here = view.ws || drafts[0]?.id || 'board';
  const edited = editedDraft(here, drafts);
  const spot = edited ?? drafts.find((d) => d.id === here);
  const jump = (ws: string) => { setMenu(''); goTo(projectId, ws); };
  const ready = Boolean(choice.provider) && !busy;
  // The next step is about the draft being looked at, or the first one.
  const target = spot ?? drafts[0];
  const shown = versions.find((v) => v.id === target?.data.showing);
  const pictured = target ? placesOf(target.data).length > 0 : false;
  const moving = Boolean(target?.data.video);
  const underway = versions.some((v) => v.data.draftId === target?.id && (v.data.making || drawing.has(v.id)));
  // What pressing Make will do, said before it is pressed.
  const nextLabel = target ? `${target.data.label}${Math.max(0, ...versions.filter((v) => v.data.draftId === target.id).map((v) => Number(v.data.label.slice(target.data.label.length)) || 0)) + 1}` : '';
  const all = target?.data.video ? 'the video' : target && target.data.frames.length > 1 ? `all ${target.data.frames.length} slides` : 'the picture';
  // Made again with nothing said, clips that were paid for are made again too.
  const clips = !shown || !target?.data.video ? 0 : shown.data.items.filter((i) => !i.own && i.media && target.data.video!.shots.some((s) => s.id === i.frameId) && files.get(i.media)?.mime.startsWith('video/')).length;
  const costly = wanting.trim() || !clips ? '' : ` ${clips === 1 ? '1 moving clip is' : `${clips} moving clips are`} made again too; to fix part of one, use Edit.`;
  const will = !shown ? '' : `${wanting.trim() ? `Makes ${nextLabel} with your change` : `Makes ${all} again as ${nextLabel}`}. ${shown.data.label} stays, and so do your own files.${costly}`;
  const make = () => {
    if (!target) return;
    setMenu('');
    // A video made of shots opens in its edit, where they land.
    void makeMedia(target, choice, { instruction: wanting.trim(), ...(shown ? { from: shown.id } : {}) }).then((made) => made && hasEdit(target) && goTo(projectId, editOf(target.id)));
    setWanting('');
  };
  const seeMedia = () => { const draft = drafts.find((d) => d.data.showing === (final?.id ?? versions.at(-1)?.id)) ?? target; if (draft) jump(draft.id); };
  const editable = drafts.filter((d) => hasEdit(d) && versions.some((v) => v.id === d.data.showing));
  const cutting = editable.find((d) => d.id === target?.id) ?? editable[0];
  const another = () => { setMenu(''); wanted.add(projectId); void makeDrafts(workspace.id, projectId, choice, 1, instruction.trim()); setInstruction(''); };
  return (
    <div className="studio-head" ref={root}>
      <div className="crumb2"><button onClick={() => go('backlog')}>Backlog</button><i /><b title={project.data.title}>{project.data.title}</b></div>
      <div className="hmid">
        <div className="stg" aria-label="Stage">
          <button type="button" className={stage > 0 ? 'done' : 'on'} onClick={() => jump('board')}><span className="n">{stage > 0 ? <Icon svg={IC.ok} /> : 1}</span><span className="t">Board</span></button>
          <button type="button" className={stage > 1 ? 'done' : stage === 1 ? 'on' : ''} disabled={!drafts.length} onClick={() => jump(drafts[0]!.id)}><span className="n">{stage > 1 ? <Icon svg={IC.ok} /> : 2}</span><span className="t">Drafts</span></button>
          <button type="button" className={stage > 2 ? 'done' : stage === 2 ? 'on' : ''} disabled={!versions.length} title={cutting ? 'Shots, time line and sound' : versions.length ? 'The versions made so far' : 'Make pictures from a draft first'} onClick={cutting ? () => jump(editOf(cutting.id)) : seeMedia}><span className="n">{stage > 2 ? <Icon svg={IC.ok} /> : 3}</span><span className="t">{drafts.some(hasEdit) ? 'Edit' : 'Media'}</span></button>
        </div>
        {drafts.length > 0 && (
          <div className="wsw">
            <button type="button" className="btn sm" onClick={() => setMenu(menu === 'where' ? '' : 'where')} aria-expanded={menu === 'where'}><span>{edited ? `Edit ${edited.data.label}` : spot ? `Draft ${spot.data.label}` : 'Board'}</span><Icon svg={IC.chev} /></button>
            <div className={`wsm${menu === 'where' ? ' on' : ''}`}>
              <button type="button" className={here === 'board' ? 'on' : ''} onClick={() => jump('board')}><i /><span>Board</span><small>ideas and inputs</small></button>
              {drafts.map((d) => <button type="button" key={d.id} className={here === d.id ? 'on' : ''} onClick={() => jump(d.id)}><i /><span>Draft {d.data.label}</span><small>{d.data.note.slice(0, 30)}</small></button>)}
              {editable.map((d) => <button type="button" key={`e${d.id}`} className={edited?.id === d.id ? 'on' : ''} onClick={() => jump(editOf(d.id))}><i /><span>Edit {d.data.label}</span><small>shots, time line, sound</small></button>)}
              <button type="button" className="narrow-only" disabled={!ready} onClick={another}><i /><span>New draft</span><small>another take</small></button>
            </div>
          </div>
        )}
      </div>
      <div className="hact">
        <button type="button" className="btn sm tosend" disabled={!unsent || !choice.provider} onClick={() => void sendBoard(workspace.id, projectId, choice)} title="Send your changes on the board to the agent (Ctrl+S)">
          <Icon svg={IC.send} /><span className="t">Send to agent</span><i className="cn">{unsent || ''}</i>
        </button>
        {drafts.length === 0
          ? <button type="button" className="btn sm pri" disabled={!ready || board.length === 0} onClick={() => void makeDrafts(workspace.id, projectId, choice, 2)}><Icon svg={IC.spark} /><span>{busy && board.length > 0 ? 'Working' : 'Make drafts'}</span></button>
          : (<>
            <div className="wsw end newd">
              <button type="button" className="btn sm" disabled={!ready} onClick={() => setMenu(menu === 'new' ? '' : 'new')} aria-expanded={menu === 'new'}><Icon svg={IC.plus} /><span className="t">New draft</span></button>
              <div className={`wsm wide${menu === 'new' ? ' on' : ''}`}>
                <form onSubmit={(e) => { e.preventDefault(); another(); }}>
                  <input className="nin" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={400} placeholder="What should it try? (optional)" aria-label="What the new draft should try" />
                  <button className="btn sm pri">Write it</button>
                </form>
              </div>
            </div>
            {final ? <button type="button" className="btn sm pri" onClick={() => preview(projectId, final.id)}><Icon svg={IC.okb} /><span>See the final</span></button>
              : target && !pictured ? <MarkFinal key={target.id} project={project} draft={target} onPick={() => void pickFinal({ draftId: target.id })} />
              : target && (<>
                <div className="wsw end">
                  <button type="button" className={`btn sm${shown ? '' : ' pri'}`} disabled={!choice.provider || underway} onClick={() => setMenu(menu === 'make' ? '' : 'make')} aria-expanded={menu === 'make'}>
                    <Icon svg={IC.spark} /><span>{underway ? 'Being made' : shown ? (edited ? 'New version' : 'Make again') : moving ? 'Make the video' : 'Make pictures'}</span>
                  </button>
                  <div className={`wsm wide make${menu === 'make' ? ' on' : ''}`}>
                    <p><b>{will || `Draft ${target.data.label}`}</b> {makingWords(provider, target.data.video?.style === 'motion')}</p>
                    <form onSubmit={(e) => { e.preventDefault(); make(); }}>
                      <input className="nin" value={wanting} onChange={(e) => setWanting(e.target.value)} maxLength={600} placeholder={shown ? 'What should change? (optional)' : 'Anything to aim for? (optional)'} aria-label="What the pictures should do" />
                      <button className="btn sm pri">Make</button>
                    </form>
                  </div>
                </div>
                {shown && <button type="button" className="btn sm pri" onClick={() => preview(projectId, shown.id)}><span>Preview {shown.data.label}</span></button>}
              </>)}
          </>)}
      </div>
    </div>
  );
}
