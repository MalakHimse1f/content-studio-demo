// The piece's header: where it is in the making, which part of the canvas, and the next thing to do.
import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { hasLegacyArticleFrames } from '@studio/shared/article';
import { placesOf } from '@studio/shared/media';
import { missingRecordings } from '@studio/shared/production';
import { op } from '../lib/api.ts';
import { useChoice, useTask } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { arrived, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { finalOf, finalWs, isFinalStep, useFinalVersion } from './Final.tsx';
import { editedDraft, editOf, hasEdit } from './edit.ts';
import { goTo, usePiece, useView, wanted } from './piece.ts';
import { makeDrafts, sendBoard } from './send.ts';
import { ProductionEntry } from './Production.tsx';
import { useStep } from './RunStrip.tsx';
import { makeMedia, makingWords, useDrawing, useVersions } from './versions.ts';

/** The way on from where the person is. */
function Next({ to, onClick, why }: { to: string; onClick: () => void; why?: string }) {
  return <button type="button" className="btn sm pri next" onClick={onClick} title={why}><span>Next: {to}</span><Icon svg={IC.ar} /></button>;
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
  const drawing = useDrawing(workspace.id);
  const provider = useStudio((s) => s.providers.find((p) => p.id === choice.provider));
  const files = useStudio((s) => s.media);
  const [instruction, setInstruction] = useState('');
  const [startingArticle, setStartingArticle] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setMenu('');
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [menu]);
  const { project, drafts, board, unsent } = piece;
  const { final } = useFinalVersion(project, versions);
  // The buttons that ask an agent run a step of the piece's workflow, and say so.
  const draftsStep = useStep(workspace, project, 'drafts');
  const mediaStep = [useStep(workspace, project, 'stills'), useStep(workspace, project, 'pictures'), useStep(workspace, project, 'motion')].find(Boolean) ?? null;
  if (!project) return <div className="crumb2"><button onClick={() => go('backlog')}>Backlog</button></div>;

  const article = project.data.format === 'blog_post';
  const stage = final ? 3 : versions.length ? 2 : drafts.length ? 1 : 0;
  const here = view.ws || drafts[0]?.id || 'board';
  const finishing = isFinalStep(here);
  const edited = editedDraft(here, drafts);
  const spot = finishing ? finalOf(here, project, drafts, versions, final?.id ?? null).draft : edited ?? drafts.find((d) => d.id === here);
  const jump = (ws: string) => { setMenu(''); goTo(projectId, ws); };
  const viewing = finishing ? 3 : edited ? 2 : here === 'board' ? 0 : 1;
  const step = (i: number) => `${(i === 3 ? Boolean(final) : stage > i) ? 'done' : ''}${viewing === i ? ' on' : ''}`.trim();
  // A video made of shots has its edit between the drafts and the final.
  const cuts = drafts.some(hasEdit);
  const ready = Boolean(choice.provider) && !busy;
  // The next step is about the draft being looked at, or the first one.
  const target = spot ?? drafts[0];
  const shown = versions.find((v) => v.id === target?.data.showing);
  const recordingsLeft = target && hasEdit(target) ? missingRecordings(target.data, shown?.data).length : 0;
  const sourcesLeft = target && hasEdit(target) ? target.data.video!.shots.filter((shot) => shot.excerpt && !shown?.data.edit.excerpts[shot.id]).length : 0;
  const recordingNext = viewing === 1 && !final && (recordingsLeft > 0 || sourcesLeft > 0);
  const pictured = target ? article ? hasLegacyArticleFrames(target.data) : placesOf(target.data).length > 0 : false;
  const moving = Boolean(target?.data.video);
  const underway = versions.some((v) => v.data.draftId === target?.id && (v.data.making || drawing.has(v.id)));
  const makeLabel = underway ? 'Being made' : shown ? (edited ? 'New version' : 'Make again') : moving ? 'Make the video' : 'Make pictures';
  const archive = article ? versions.findLast((v) => v.data.article) : undefined;
  const finish = () => jump(finalWs(final?.id ?? (article ? target?.id ?? archive!.id : shown?.id ?? target!.id)));
  const finishable = Boolean(final || shown || (target && (article || !pictured)) || archive);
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
  const editable = drafts.filter((d) => hasEdit(d) && versions.some((v) => v.id === d.data.showing));
  const cutting = editable.find((d) => d.id === target?.id) ?? editable[0];
  const another = () => { setMenu(''); wanted.add(projectId); void makeDrafts(workspace.id, projectId, choice, 1, instruction.trim()); setInstruction(''); };
  const writeArticle = async () => {
    setMenu('');
    setStartingArticle(true);
    try {
      const draft = await op<{ id: string }>('draft_save', { projectId, draft: { article: { headline: project.data.title.slice(0, 300) } } }, workspace.id);
      await arrived(draft.id);
      jump(draft.id);
    } catch (error) {
      failed(error);
    } finally {
      setStartingArticle(false);
    }
  };
  return (
    <div className="studio-head" ref={root}>
      <div className="crumb2"><button onClick={() => go('backlog')}>Backlog</button><i /><b title={project.data.title}>{project.data.title}</b></div>
      <div className="hmid">
        <div className="stg" aria-label="Stage">
          <button type="button" className={step(0)} aria-current={viewing === 0 ? 'step' : undefined} onClick={() => jump('board')}><span className="n">{stage > 0 ? <Icon svg={IC.ok} /> : 1}</span><span className="t">Board</span></button>
          <button type="button" className={step(1)} aria-current={viewing === 1 ? 'step' : undefined} disabled={!drafts.length} onClick={() => jump(target!.id)}><span className="n">{stage > 1 ? <Icon svg={IC.ok} /> : 2}</span><span className="t">Drafts</span></button>
          {cuts && <button type="button" className={step(2)} aria-current={viewing === 2 ? 'step' : undefined} disabled={!cutting} title={cutting ? 'Shots, time line and sound' : 'Make the video from a draft first'} onClick={() => jump(editOf(cutting!.id))}><span className="n">{stage > 2 ? <Icon svg={IC.ok} /> : 3}</span><span className="t">Edit</span></button>}
          <button type="button" className={step(3)} aria-current={viewing === 3 ? 'step' : undefined} disabled={!finishable} title={finishable ? 'See it as a post and approve it' : 'Make it from a draft first'} onClick={finish}><span className="n">{final ? <Icon svg={IC.ok} /> : cuts ? 4 : 3}</span><span className="t">Final</span></button>
        </div>
        {drafts.length > 0 && (
          <div className="wsw">
            <button type="button" className="btn sm" onClick={() => setMenu(menu === 'where' ? '' : 'where')} aria-expanded={menu === 'where'}><span>{finishing ? 'Final' : edited ? `Edit ${edited.data.label}` : spot ? `Draft ${spot.data.label}` : 'Board'}</span><Icon svg={IC.chev} /></button>
            <div className={`wsm${menu === 'where' ? ' on' : ''}`}>
              <button type="button" className={here === 'board' ? 'on' : ''} onClick={() => jump('board')}><i /><span>Board</span><small>ideas and inputs</small></button>
              {drafts.map((d) => <button type="button" key={d.id} className={here === d.id ? 'on' : ''} onClick={() => jump(d.id)}><i /><span>Draft {d.data.label}</span><small>{d.data.note.slice(0, 30)}</small></button>)}
              {editable.map((d) => <button type="button" key={`e${d.id}`} className={edited?.id === d.id ? 'on' : ''} onClick={() => jump(editOf(d.id))}><i /><span>Edit {d.data.label}</span><small>shots, time line, sound</small></button>)}
              <button type="button" className={`narrow-only${finishing ? ' on' : ''}`} disabled={!finishable} onClick={finish}><i /><span>Final</span><small>see it as a post</small></button>
              <button type="button" className="narrow-only" disabled={article ? startingArticle : !ready} onClick={article ? () => void writeArticle() : another}><i /><span>New draft</span><small>another take</small></button>
            </div>
          </div>
        )}
      </div>
      <div className="hact">
        {!finishing && (
          <button type="button" className="btn sm tosend" disabled={!unsent || !choice.provider} onClick={() => void sendBoard(workspace.id, projectId, choice)} title="Send your changes on the board to the agent (Ctrl+S)">
            <Icon svg={IC.send} /><span className="t">Send to agent</span><i className="cn">{unsent || ''}</i>
          </button>
        )}
        {!finishing && here !== 'board' && !final && target && hasEdit(target)
          && <ProductionEntry key={target.id} draft={target} version={shown} editing={Boolean(edited)} missing={recordingsLeft} next={recordingNext} sourcesLeft={sourcesLeft} />}
        {drafts.length === 0
          ? <>
            {article && <button type="button" className="btn sm" disabled={startingArticle} onClick={() => void writeArticle()}><Icon svg={IC.pencil} /><span>Write article</span></button>}
            <button type="button" className="btn sm pri" disabled={!ready || board.length === 0} title={draftsStep?.says} onClick={() => void makeDrafts(workspace.id, projectId, choice, project.data.format === 'text_post' ? 3 : 2)}><Icon svg={IC.spark} /><span>{draftsStep?.running ? 'Running' : busy && board.length > 0 ? 'Working' : 'Make drafts'}</span></button>
          </>
          : !finishing && (<>
            <div className="wsw end newd">
              <button type="button" className="btn sm" disabled={!ready && !article} onClick={() => setMenu(menu === 'new' ? '' : 'new')} aria-expanded={menu === 'new'} title={draftsStep ? `New draft. ${draftsStep.says}` : 'New draft'}><Icon svg={IC.plus} /><span className="t">New draft</span></button>
              <div className={`wsm wide${menu === 'new' ? ' on' : ''}`}>
                {article && <button type="button" className="btn sm" disabled={startingArticle} onClick={() => void writeArticle()}>Write it myself</button>}
                <form onSubmit={(e) => { e.preventDefault(); if (ready) another(); }}>
                  <input className="nin" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={400} placeholder="What should it try? (optional)" aria-label="What the new draft should try" />
                  <button className="btn sm pri" disabled={!ready}>{article ? 'Ask agent' : 'Write it'}</button>
                </form>
              </div>
            </div>
            {here !== 'board' && !final && target && pictured && (
              <div className="wsw end">
                <button type="button" className={`btn sm${shown || recordingNext ? '' : ' pri'}`} disabled={!choice.provider || underway} onClick={() => setMenu(menu === 'make' ? '' : 'make')} aria-expanded={menu === 'make'} aria-label={makeLabel} title={mediaStep ? `${makeLabel}. ${mediaStep.says}` : makeLabel}>
                  <Icon svg={IC.spark} /><span className="t">{mediaStep?.running && !underway ? 'Running' : makeLabel}</span>
                </button>
                <div className={`wsm wide make${menu === 'make' ? ' on' : ''}`}>
                  <p><b>{will || `Draft ${target.data.label}`}</b> {makingWords(provider, target.data.video?.style === 'motion')}</p>
                  <form onSubmit={(e) => { e.preventDefault(); make(); }}>
                    <input className="nin" value={wanting} onChange={(e) => setWanting(e.target.value)} maxLength={600} placeholder={shown ? 'What should change? (optional)' : 'Anything to aim for? (optional)'} aria-label="What the pictures should do" />
                    <button className="btn sm pri">Make</button>
                  </form>
                </div>
              </div>
            )}
            {here === 'board' ? <Next to="Drafts" onClick={() => jump(target!.id)} />
              : final ? <Next to="Final" onClick={finish} />
              : edited ? shown && <Next to="Final" onClick={finish} />
              : article || !pictured ? <Next to="Final" onClick={finish} />
              : shown && !recordingNext && (hasEdit(target) ? <Next to="Edit" onClick={() => jump(editOf(target!.id))} why="Shots, time line and sound" /> : <Next to="Final" onClick={finish} />)}
          </>)}
      </div>
    </div>
  );
}
