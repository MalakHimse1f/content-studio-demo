// How this piece gets made, along the top of the studio: the steps of its run, each with where it is, opening the run
// on a click. With no run, the steps of the workflow it follows, still to do, and Start. The workflow it follows can be
// changed here, among those that fit it.
import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { fitsPiece, makingKeyFor, workflowsFor } from '@studio/shared/workflows';
import { op } from '../lib/api.ts';
import { useChoice } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useDoc, useDocs } from '../lib/store.ts';
import { openRun } from '../pages/Run.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { STATUS_WORD, stripOf, type StepStatus } from '../workflows/live.ts';

const LIVE = new Set(['running', 'waiting']);

/** The run a piece is following now: its current run, unless it has since been told to follow another workflow. */
export function useRunOf(workspace: Doc<'workspace'>, project: Doc<'project'>) {
  const all = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const key = project.data.workflowKey ?? makingKeyFor(project.data.format);
  const workflow = all.find((w) => w.key === key);
  const current = useDoc('workflowRun', project.data.runId);
  const run = current && (current.data.workflowKey === key || LIVE.has(current.data.status)) ? current : null;
  return { all, key, workflow, run };
}

/** One step of a piece's run, as an old button asks for it: which step it is, and whether it is running. */
export function useStep(workspace: Doc<'workspace'>, project: Doc<'project'> | null | undefined, stepId: string) {
  const all = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const current = useDoc('workflowRun', project?.data.runId);
  if (!project) return null;
  const key = project.data.workflowKey ?? makingKeyFor(project.data.format);
  const run = current && (current.data.workflowKey === key || LIVE.has(current.data.status)) ? current : null;
  const steps = run?.data.steps ?? all.find((w) => w.key === key)?.steps ?? [];
  const at = steps.findIndex((s) => s.id === stepId);
  if (at < 0) return null;
  const status: StepStatus = run?.data.states[stepId]?.status ?? 'todo';
  const title = run?.data.title ?? all.find((w) => w.key === key)?.title ?? '';
  return { step: steps[at]!, status, running: status === 'running', says: `Runs step ${at + 1} of ${steps.length} of ${title}: ${steps[at]!.title}` };
}

const MARK: Partial<Record<StepStatus, string>> = { done: IC.ok, failed: IC.x };

export function RunStrip({ workspace, project }: { workspace: Doc<'workspace'>; project: Doc<'project'> }) {
  const { all, key, workflow, run } = useRunOf(workspace, project);
  const [choice] = useChoice(workspace.id, `project:${project.id}`);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setMenu(false);
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [menu]);
  const steps = run?.data.steps ?? workflow?.steps ?? [];
  if (!steps.length) return null;
  const strip = stripOf(steps, run?.data ?? null);
  const live = Boolean(run && LIVE.has(run.data.status));
  const fits = all.filter((w) => fitsPiece(w, project.data));

  const start = () => {
    setBusy(true);
    op('run_start', { workspaceId: workspace.id, key, projectId: project.id, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, workspace.id)
      .catch(failed).finally(() => setBusy(false));
  };
  const follow = (next: string) => {
    setMenu(false);
    if (next === key) return;
    setBusy(true);
    op<{ title: string }>('piece_workflow', { projectId: project.id, key: next }, workspace.id)
      .then((r) => toast(`Now made with “${r.title}”. Start it when you’re ready.`)).catch(failed).finally(() => setBusy(false));
  };

  return (
    <div className="run-strip" ref={root} role="navigation" aria-label="How this piece gets made">
      <div className="wsw rs-wf">
        <button type="button" className="tl rs-name" onClick={() => setMenu(!menu)} aria-expanded={menu} title={live ? 'How this piece gets made. Stop the run to follow another workflow.' : 'How this piece gets made'}>
          <Icon svg={IC.flow} /><span>{run?.data.title ?? workflow?.title ?? 'Workflow'}</span><Icon svg={IC.chev} />
        </button>
        <div className={`wsm${menu ? ' on' : ''}`}>
          {fits.map((w) => (
            <button type="button" key={w.key} className={w.key === key ? 'on' : ''} disabled={live && w.key !== key} onClick={() => follow(w.key)}>
              <i /><span>{w.title}</span><small>{w.steps.length} steps</small>
            </button>
          ))}
          <hr />
          {run && <button type="button" onClick={() => { setMenu(false); openRun(run.id); }}><span /><span>Open the run</span><small /></button>}
          <button type="button" onClick={() => { setMenu(false); go('workflow', key); }}><span /><span>See the workflow</span><small /></button>
          {live && <p className="rs-note">Stop the run to follow another workflow.</p>}
        </div>
      </div>
      <span className="tl-sep" />
      <ol className="rs-steps">
        {strip.items.map((item) => (
          <li key={item.id}>
            <button type="button" className={`rs-step s-${item.status}${run?.data.at === item.id ? ' at' : ''}`}
              onClick={() => (run ? openRun(run.id, item.id) : go('workflow', key))}
              title={`${item.n}. ${item.title}: ${STATUS_WORD[item.status]}`} aria-label={`Step ${item.n}, ${item.title}: ${STATUS_WORD[item.status]}`}>
              <span className="rs-dot" key={item.status}>{MARK[item.status] ? <Icon svg={MARK[item.status]!} /> : item.status === 'running' ? <i /> : item.n}</span>
              <span className="rs-t">{item.title}</span>
            </button>
          </li>
        ))}
      </ol>
      {run && <><span className="tl-sep" /><span className="rs-sum" role="status">{strip.summary}</span></>}
      {!run && <button type="button" className="btn sm pri rs-go" disabled={busy || !choice.provider} onClick={start} title={choice.provider ? undefined : 'Connect an agent first'}>Start</button>}
    </div>
  );
}
