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
import { castNext, castOf } from '@studio/shared/roles';
import { NextStep } from '../ui/NextStep.tsx';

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

  // ---- Comments: they wait until this is pressed. What the agent says back is in the Agent popover.
  const act = () => void doing(settled().then(() => op('feedback_act', { projectId, ...using }, workspace.id))
    .then(() => dispatchEvent(new Event('studio:open-chat'))).catch(failed));
  const stop = () => void doing(op('feedback_stop', { projectId }, workspace.id).then(() => toast('Stopped. Your comments are still saved.')).catch(failed));
  const asks = waiting.length + unsent;
  const actWords = waiting.length ? `Act on ${counted(waiting.length, 'comment')}` : `Act on ${counted(unsent, 'board change')}`;

  // ---- What fills the roles: picked on the Board's slots, and confirmed by the step that makes from them.
  const roles = workflow?.roles ?? [];
  const cast = castOf(project.data);
  const castSays = castNext(roles, cast);
  const held = Boolean(castSays.missing || castSays.confirm);
  /** Makes from the picks: says yes to them first when they still wait for it. */
  const withCast = (then: () => void) => {
    if (!castSays.confirm) return then();
    void doing(op('piece_cast', { projectId, picks: [], confirm: true }, workspace.id).then(then).catch(failed));
  };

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
  // A check set to the person's choice asks for that choice the first time, when there is more than one agent.
  const checked = (anchor: HTMLElement, then: () => void) => (making.steps.some((s) => s.model === 'other-agent') ? gate(anchor, then) : then());
  type Next = { label: string; onClick: (e: HTMLElement) => void; missing?: string; working?: string; title?: string };
  const noAgent = choice.provider ? undefined : 'an agent connected';
  const makes = (dot: Dot, by: string[]) => MEDIA.has(dot.step.id) || by.includes('media_make');
  /** The step that comes next, as the one control at the top right says it. */
  const stepNext = (): Next | null => {
    if (!current) return null;
    const { step, n } = current;
    const says = `Step ${n} of ${making.steps.length} of ${run?.data.title ?? workflow?.title ?? 'the workflow'}. ${step.says}`;
    if (current.look === 'run') return { label: step.title, onClick: () => open(current), working: `Running: ${step.title}`, title: says };
    const by = step.kind === 'you' ? step.ask?.answeredBy ?? [] : [];
    // Making from the roles waits until every required slot on the Board is filled, and goes with the yes to them.
    const cast = makes(current, by) && held && step.kind !== 'you' ? { missing: castSays.missing || undefined, label: 'Use these and make it' } : null;
    if (step.kind === 'you') {
      // A step the draft on screen answers is answered here: picking it, or going on from it.
      const onDraft = Boolean(target) && (viewing === 'drafts' || viewing === 'edit') && here !== 'board' && !here.startsWith('view:');
      const then = making.dots.slice(n).find((d) => d.step.kind !== 'you');
      // A draft that asks for recordings takes those first: Production is the one action until they are in.
      if (onDraft && by.includes('media_make') && recordingNext) return null;
      if ((onDraft || (held && viewing === 'board')) && target && by.includes('media_make')) {
        const go = () => withCast(() => void doing(makeMedia(target!, choice, shown ? { from: shown.id } : {}).then((made) => made && hasEdit(target) && goTo(projectId, editOf(target!.id)))));
        return { label: held ? 'Use these and make it' : step.id === 'pick' ? `Pick draft ${target!.data.label}` : `Go on${then ? `: ${then.step.title}` : ''}`, onClick: go, missing: castSays.missing || noAgent, title: `${says} Answers this step${then ? `, and “${then.step.title}” starts` : ''}.` };
      }
      if (onDraft && viewing === 'drafts' && by.includes('review_start')) {
        return { label: `Pick draft ${target!.data.label}`, missing: noAgent, title: says,
          onClick: (el) => checked(el, () => { openView('final'); void doing(op('review_start', { draftId: target!.id, versionId: shown?.id ?? null, ...using }, workspace.id).catch(failed)); }) };
      }
      return { label: `Your turn: ${step.title}`, onClick: () => open(current), title: says };
    }
    return {
      label: cast?.label ?? `${current.status === 'failed' ? 'Try again' : 'Next'}: ${step.title}`, title: choice.provider ? says : 'Connect an agent first',
      missing: cast?.missing || noAgent,
      onClick: (el) => { const go = () => (current.step.model === 'other-agent' ? checked(el, () => runStep(current)) : runStep(current)); return cast ? withCast(go) : go(); },
    };
  };
  const step = stepNext();
  const busyNow = busy || working;
  // While comments wait, Act is the way on and the step is the quieter control beside it.
  const quiet = step && !step.working && <button type="button" className="btn sm" disabled={Boolean(step.missing) || busyNow} title={step.title} onClick={(e) => step.onClick(e.currentTarget)}>{step.label}</button>;
  const toBoard = held && castSays.missing && viewing !== 'board' && <button type="button" className="btn sm" onClick={() => goTo(projectId, 'board')}>Open the Board</button>;
  // On the Final view the way on is the Final's own: approve, join, mark as posted. The view puts it here, in the same
  // place, with HeadNext. Comments still lead while they wait, and an agent step that comes next keeps its place.
  const finalOwns = viewing === 'final' && !round && asks === 0 && (!step || current?.step.kind === 'you');
  const next = finalOwns ? <div id="head-next" />
    : round
    ? <NextStep label="Act" onClick={() => {}} working={`Acting on ${acting.length ? counted(acting.length, 'comment') : 'the board changes'}`} also={<button type="button" className="lk act-stop" disabled={working} onClick={stop}>Stop</button>} />
    : asks > 0
    ? <NextStep label={actWords + (waiting.length > 0 && unsent > 0 ? ` and ${counted(unsent, 'change')}` : '')} onClick={act} missing={noAgent} working={working ? 'Handing it over' : undefined} also={quiet || undefined} />
    : step
    ? <NextStep label={step.label} onClick={() => step.onClick(document.activeElement as HTMLElement)} missing={step.missing} working={step.working ?? (busyNow ? 'Working' : undefined)} also={toBoard || undefined} />
    : null;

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
        {next}
      </div>
      {whoChecks}
    </div>
  );
}
