// The piece's header: what it is, the workflow it follows, and the one place work starts. The action slot at the right
// holds "Act on N comments" while comments wait, and the step that comes next.
import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { missingRecordings } from '@studio/shared/production';
import { op } from '../lib/api.ts';
import { useChoice, useTask } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { arrived } from '../lib/store.ts';
import { openRun } from '../pages/Run.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { useCheckGate } from '../workflows/CheckChoice.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { editOf, hasEdit } from './edit.ts';
import { goTo } from './piece.ts';
import { ProductionEntry } from './Production.tsx';
import { buildBoard, makeDrafts, settled } from './send.ts';
import { counted, setSide, useMaking, type Dot } from './steps.ts';
import { makeMedia } from './versions.ts';

const LIVE = new Set(['running', 'waiting']);
/** The steps that make a draft's pictures or video: they run for the draft on screen. */
const MEDIA = new Set(['stills', 'pictures', 'motion']);

export function StudioHead({ workspace, projectId }: { workspace: Doc<'workspace'>; projectId: string }) {
  const making = useMaking(workspace, projectId);
  const place = `project:${projectId}`;
  const [choice] = useChoice(workspace.id, place);
  const busy = useTask(workspace.id, place).busy;
  const { gate, pop: whoChecks } = useCheckGate(workspace);
  const [menu, setMenu] = useState<'' | 'where' | 'flow'>('');
  const [working, setWorking] = useState(false);
  const [startingArticle, setStartingArticle] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setMenu('');
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [menu]);
  const { project, piece, final, here, viewing, article, finishing, edited, spot, target, shown, editable, finishable, run, workflow, key, fits, format, current, round, waiting, acting, openView } = making;
  if (!project) return <div className="crumb2"><button onClick={() => go('backlog')}>Backlog</button></div>;

  const { drafts, unsent } = piece;
  const using = { provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined };
  const jump = (ws: string) => { setMenu(''); goTo(projectId, ws); };
  const recordingsLeft = target && hasEdit(target) ? missingRecordings(target.data, shown?.data).length : 0;
  const sourcesLeft = target && hasEdit(target) ? target.data.video!.shots.filter((shot) => shot.excerpt && !shown?.data.edit.excerpts[shot.id]).length : 0;
  const recordingNext = viewing === 'drafts' && !final && (recordingsLeft > 0 || sourcesLeft > 0);
  const live = Boolean(run && LIVE.has(run.data.status));
  const doing = <T,>(work: Promise<T>) => { setWorking(true); return work.finally(() => setWorking(false)); };

  const follow = (next: string) => {
    setMenu('');
    if (next === key) return;
    void doing(op<{ title: string }>('piece_format', { projectId, key: next }, workspace.id).then((r) => toast(`Now made as “${r.title}”. Its workflow changed with it.`)).catch(failed));
  };
  // A run follows its steps as they were when it started. When the workflow has changed since and the run has
  // stopped, the piece can follow it as it is now: the next step starts a new run, and the old one is kept.
  const behind = Boolean(run && !live && workflow && JSON.stringify(run.data.steps) !== JSON.stringify(workflow.steps));
  const refresh = () => {
    setMenu('');
    void doing(op('piece_restart', { projectId }, workspace.id).then(() => toast(`Now follows “${workflow?.title ?? 'the workflow'}” as it is now. The earlier run is kept.`)).catch(failed));
  };
  const writeArticle = async () => {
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

  // ---- Comments: they wait until this is pressed.
  const act = () => void doing(settled().then(() => op('feedback_act', { projectId, ...using }, workspace.id))
    .then(() => { setSide(projectId, { tab: 'feedback' }); }).catch(failed));
  const stop = () => void doing(op('feedback_stop', { projectId }, workspace.id).then(() => toast('Stopped. Your comments are still saved.')).catch(failed));
  const asks = waiting.length + unsent;
  const actWords = waiting.length ? `Act on ${counted(waiting.length, 'comment')}` : `Act on ${counted(unsent, 'board change')}`;
  const actWhy = [waiting.length ? `${counted(waiting.length, 'comment')} saved` : '', unsent ? `${counted(unsent, 'change')} on the board not handed over yet` : ''].filter(Boolean).join(' and ');

  // ---- The step that comes next.
  const open = (dot: Dot) => { if (dot.view !== viewing) openView(dot.view); setSide(projectId, { tab: 'step', stepId: dot.step.id }); };
  const runStep = (dot: Dot) => {
    const { step } = dot;
    setSide(projectId, { tab: 'step', stepId: step.id });
    if (step.id === 'board') return void doing(buildBoard(workspace.id, projectId, choice));
    if (step.id === 'drafts') return void doing(makeDrafts(workspace.id, projectId, choice, project.data.format === 'text_post' ? 3 : 2));
    if (MEDIA.has(step.id)) {
      if (!target) return toast('Write the drafts first.');
      // A video made of shots opens in its edit, where they land.
      return void doing(makeMedia(target, choice, shown ? { from: shown.id } : {}).then((made) => made && hasEdit(target) && goTo(projectId, editOf(target.id))));
    }
    if (step.id === 'fresh-eyes' && target) {
      openView('final');
      return void doing(op('review_start', { draftId: target.id, versionId: shown?.id ?? null, ...using }, workspace.id).catch(failed));
    }
    void doing((run ? op('step_run', { runId: run.id, stepId: step.id }, workspace.id) : op('piece_step', { projectId, stepId: step.id, ...using }, workspace.id)).catch(failed));
  };
  const ready = Boolean(choice.provider) && !busy && !working && !round;
  // A check set to the person's choice asks for that choice the first time, when there is more than one agent.
  const checked = (anchor: HTMLElement, then: () => void) => (making.steps.some((s) => s.model === 'other-agent') ? gate(anchor, then) : then());
  const main = asks > 0 || round ? '' : ' pri';
  const stepButton = () => {
    if (!current) return null;
    const { step, n } = current;
    const says = `Step ${n} of ${making.steps.length} of ${run?.data.title ?? workflow?.title ?? 'the workflow'}. ${step.says}`;
    if (current.look === 'run') return <button type="button" className="btn sm act-step" onClick={() => open(current)} title={says}><i className="dotp" /><span className="t">Running: {step.title}</span></button>;
    if (step.kind === 'you') {
      // A step the draft on screen answers is answered here: picking it, or going on from it.
      const by = step.ask?.answeredBy ?? [];
      const onDraft = Boolean(target) && (viewing === 'drafts' || viewing === 'edit') && here !== 'board' && !here.startsWith('view:');
      const then = making.dots.slice(n).find((d) => d.step.kind !== 'you');
      // A draft that asks for recordings takes those first: Production is the one action until they are in.
      if (onDraft && by.includes('media_make') && recordingNext) return null;
      if (onDraft && by.includes('media_make')) {
        return (
          <button type="button" className={`btn sm act-step${main}`} disabled={!ready} title={`${says} Answers this step${then ? `, and “${then.step.title}” starts` : ''}.`}
            onClick={() => void doing(makeMedia(target!, choice, shown ? { from: shown.id } : {}).then((made) => made && hasEdit(target) && goTo(projectId, editOf(target!.id))))}>
            <Icon svg={IC.person} /><span className="t">{step.id === 'pick' ? `Pick draft ${target!.data.label}` : `Go on${then ? `: ${then.step.title}` : ''}`}</span>
          </button>
        );
      }
      if (onDraft && viewing === 'drafts' && by.includes('review_start')) {
        return (
          <button type="button" className={`btn sm act-step${main}`} disabled={!ready} title={`${says} Answers this step${then ? `, and “${then.step.title}” starts` : ''}.`}
            onClick={(e) => checked(e.currentTarget, () => { openView('final'); void doing(op('review_start', { draftId: target!.id, versionId: shown?.id ?? null, ...using }, workspace.id).catch(failed)); })}>
            <Icon svg={IC.person} /><span className="t">Pick draft {target!.data.label}</span>
          </button>
        );
      }
      return <button type="button" className={`btn sm act-step${main}`} onClick={() => open(current)} title={says}><Icon svg={IC.person} /><span className="t">Your turn: {step.title}</span></button>;
    }
    return (
      <button type="button" className={`btn sm act-step${main}`} disabled={!ready} onClick={(e) => (current.step.model === 'other-agent' ? checked(e.currentTarget, () => runStep(current)) : runStep(current))} title={choice.provider ? says : 'Connect an agent first'}>
        <Icon svg={IC.spark} /><span className="t">{current.status === 'failed' ? 'Try again' : 'Next'}: {step.title}</span>
      </button>
    );
  };

  return (
    <div className="studio-head" ref={root}>
      <div className="crumb2"><button onClick={() => go('backlog')}>Backlog</button><i /><b title={project.data.title}>{project.data.title}</b></div>
      <div className="hmid">
        <div className="wsw flow-pick">
          <button type="button" className={`btn sm${format ? '' : ' warn'}`} onClick={() => setMenu(menu === 'flow' ? '' : 'flow')} aria-expanded={menu === 'flow'} title={format ? `Made as “${format.name}”. ${project.data.formatWhy || ''}` : 'This piece has no format yet, so it has no steps. Pick one.'}>
            <Icon svg={IC.flow} /><span className="t">{format?.name ?? run?.data.title ?? 'Pick its format'}</span><Icon svg={IC.chev} />
          </button>
          <div className={`wsm fmt-menu${menu === 'flow' ? ' on' : ''}`}>
            <p className="rs-note fmt-why"><b>{format ? `Made as “${format.name}”` : 'No format yet'}</b>{format ? (project.data.formatWhy ? ` ${project.data.formatWhy}` : '') : ' Nothing is made without one. Pick the format this piece is made in.'}</p>
            <p className="rs-note fmt-h">{format ? 'Change format' : 'Formats that make this'}</p>
            {fits.map((w) => (
              <button type="button" key={w.key} className={w.key === key ? 'on' : ''} disabled={(live && w.key !== key) || working} onClick={() => follow(w.key)}>
                <i /><span>{w.name}</span><small>{w.shipped ? 'shipped' : 'yours'} · {w.workflow.steps.length} steps</small>
              </button>
            ))}
            <hr />
            {behind && <button type="button" disabled={working} onClick={refresh} title="This run follows the steps as they were when it started. The workflow has changed since."><span /><span>Follow it as it is now</span><small>changed since</small></button>}
            {run && <button type="button" onClick={() => { setMenu(''); openRun(run.id); }}><span /><span>Open the run</span><small /></button>}
            {format && <button type="button" onClick={() => { setMenu(''); go('format', key); }}><span /><span>See the format</span><small>both halves</small></button>}
            {live && <p className="rs-note">Stop the run to change the format.</p>}
          </div>
        </div>
        {drafts.length > 0 && (
          <div className="wsw">
            <button type="button" className="btn sm" onClick={() => setMenu(menu === 'where' ? '' : 'where')} aria-expanded={menu === 'where'}><span>{finishing ? 'Final' : edited ? `Edit ${edited.data.label}` : spot ? `Draft ${spot.data.label}` : 'Board'}</span><Icon svg={IC.chev} /></button>
            <div className={`wsm${menu === 'where' ? ' on' : ''}`}>
              <button type="button" className={here === 'board' ? 'on' : ''} onClick={() => jump('board')}><i /><span>Board</span><small>ideas and inputs</small></button>
              {drafts.map((d) => <button type="button" key={d.id} className={here === d.id ? 'on' : ''} onClick={() => jump(d.id)}><i /><span>Draft {d.data.label}</span><small>{d.data.note.slice(0, 30)}</small></button>)}
              {editable.map((d) => <button type="button" key={`e${d.id}`} className={edited?.id === d.id ? 'on' : ''} onClick={() => jump(editOf(d.id))}><i /><span>Edit {d.data.label}</span><small>shots, time line, sound</small></button>)}
              <button type="button" className={finishing ? 'on' : ''} disabled={!finishable} onClick={() => { setMenu(''); openView('final'); }}><i /><span>Final</span><small>see it as a post</small></button>
            </div>
          </div>
        )}
      </div>
      <div className="hact">
        {!finishing && here !== 'board' && !final && target && hasEdit(target)
          && <ProductionEntry key={target.id} draft={target} version={shown} editing={Boolean(edited)} missing={recordingsLeft} next={recordingNext} sourcesLeft={sourcesLeft} />}
        {article && !finishing && <button type="button" className="btn sm" disabled={startingArticle} onClick={() => void writeArticle()} title="Start an article of your own. No agent runs."><Icon svg={IC.pencil} /><span className="t">Write it myself</span></button>}
        {round
          ? <>
            <button type="button" className="lk act-stop" disabled={working} onClick={stop}>Stop</button>
            <button type="button" className="btn sm act-on" disabled title="The agent is acting on your comments. A comment saved now waits for the next round."><i className="dotp" /><span>Acting on {acting.length ? counted(acting.length, 'comment') : 'the board changes'}</span></button>
          </>
          : asks > 0 && (
            <button type="button" className="btn sm pri act-on" disabled={!choice.provider || working || busy} onClick={act} title={choice.provider ? `${actWhy}. Nothing has started. This hands all of it to the agent in one go.` : 'Connect an agent first'}>
              <Icon svg={IC.chat} /><span>{actWords}</span>{waiting.length > 0 && unsent > 0 && <i className="cn" title={`and ${counted(unsent, 'change')} on the board`}>+{unsent}</i>}
            </button>
          )}
        {stepButton()}
      </div>
      {whoChecks}
    </div>
  );
}
