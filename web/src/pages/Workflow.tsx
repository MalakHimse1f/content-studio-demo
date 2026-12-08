// A workflow: its steps on the canvas, and beside it the step that is open, or the workflow as a whole. The studio's
// own are read here and copied to change; a person's own change here and are saved whole. An agent's proposed
// change shows on the canvas until the person accepts or turns it down.
import { useEffect, useRef, useState } from 'react';

import type { Doc, Step } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { workflowProblems, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { arrived, useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Flow, KindMark } from '../workflows/Flow.tsx';
import { KINDS } from '../workflows/layout.ts';
import { proposalView, type Marked } from '../workflows/proposal.ts';
import { cardOf, inserted, moved, newStep, without } from '../workflows/shelf.ts';
import { StartRun } from '../workflows/StartRun.tsx';
import { StepForm, StepView } from '../workflows/StepPanel.tsx';

type Draft = { title: string; purpose: string; steps: Step[] };

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Make a version of a workflow, and open it once it is here. */
export function cloneWorkflow(workspace: Doc<'workspace'>, key: string) {
  return op<{ id: string; key: string }>('workflow_clone', { workspaceId: workspace.id, key }, workspace.id)
    .then((made) => arrived(made.id).then(() => { go('workflow', made.key); toast('Made your version. Change it here.'); }))
    .catch(failed);
}

export function Workflow({ workspace, workflowKey }: { workspace: Doc<'workspace'>; workflowKey: string }) {
  const docs = useDocs('workflow', workspace.id);
  const all = workflowsFor(docs, workspace.id);
  const workflow = all.find((w) => w.key === workflowKey);
  if (!workflow) {
    return (
      <div className="doc-in"><div className="kn-none"><h3>This workflow is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows')}>Back to Workflows</button></div></div>
    );
  }
  return <Open key={workflow.key} workspace={workspace} workflow={workflow} all={all} />;
}

function Open({ workspace, workflow, all }: { workspace: Doc<'workspace'>; workflow: WorkflowInForce; all: WorkflowInForce[] }) {
  const books = playbooksFor(useDocs('playbook', workspace.id), workspace.id).map((b) => ({ key: b.key, title: b.title }));
  const others = all.filter((w) => w.key !== workflow.key).map((w) => ({ key: w.key, title: w.title }));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const heading = useRef<HTMLDivElement>(null);
  const own = !workflow.shipped;
  const proposal = workflow.proposal;
  const editable = own && !proposal;
  const steps = draft?.steps ?? workflow.steps;
  const card = cardOf(workflow, all);
  const dirty = draft !== null && (draft.title !== workflow.title || draft.purpose !== workflow.purpose || JSON.stringify(draft.steps) !== JSON.stringify(workflow.steps));
  const problems = editable ? workflowProblems(steps, { workflows: all.map((w) => w.key), playbooks: books.map((b) => b.key), self: workflow.key }) : [];
  if (editable && draft && draft.title.trim().length < 2) problems.unshift('The workflow needs a title.');

  // What the canvas shows: the proposal marked against what is there now, or their unsaved changes marked the same way.
  const items: Marked[] = proposal ? proposalView(workflow.steps, proposal.steps)
    : draft ? proposalView(workflow.steps, draft.steps).filter((m) => m.mark !== 'removed')
    : workflow.steps.map((step) => ({ step, mark: 'same' }));
  const open = items.find((m) => m.step.id === selected);
  useEffect(() => { if (selected && !open) setSelected(''); }, [selected, open]);
  useEffect(() => { heading.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }); }, [selected]);

  const change = (next: Partial<Draft>) => setDraft({ title: workflow.title, purpose: workflow.purpose, steps: workflow.steps, ...draft, ...next });
  const setStep = (next: Step) => change({ steps: steps.map((s) => (s.id === selected ? next : s)) });
  const add = () => {
    const step = newStep(steps);
    change({ steps: inserted(steps, step, selected || undefined) });
    setSelected(step.id);
  };
  const save = () => {
    if (!draft || busy) return;
    setBusy(true);
    op('workflow_save', { workspaceId: workspace.id, key: workflow.key, title: draft.title.trim(), purpose: draft.purpose.trim(), steps: draft.steps, rev: workflow.doc!.rev, changeNote: 'Changed by hand' }, workspace.id)
      .then(() => { setDraft(null); toast('Saved. Runs from now on follow these steps.'); })
      .catch(failed)
      .finally(() => setBusy(false));
  };
  const decide = (accept: boolean) => {
    setBusy(true);
    op('workflow_decide', { workspaceId: workspace.id, key: workflow.key, accept }, workspace.id)
      .then(() => toast(accept ? 'Accepted. The workflow has the new steps.' : 'Turned down. The workflow stays as it was.'))
      .catch(failed)
      .finally(() => setBusy(false));
  };
  const remove = () => {
    setBusy(true);
    op('workflow_remove', { workspaceId: workspace.id, key: workflow.key }, workspace.id)
      .then(() => { toast('Workflow removed'); go('workflows'); })
      .catch((error) => { setBusy(false); setRemoving(false); failed(error); });
  };
  const clone = () => { setBusy(true); void cloneWorkflow(workspace, workflow.key).finally(() => setBusy(false)); };

  const diff = proposal ? { added: items.filter((m) => m.mark === 'added').length, changed: items.filter((m) => m.mark === 'changed').length, removed: items.filter((m) => m.mark === 'removed').length, moved: items.filter((m) => m.mark === 'moved').length } : null;
  const shelf = workflow.shelf === 'research' ? 'Research' : 'Making';
  const at = open ? items.indexOf(open) + 1 : 0;

  return (
    <div className="wf-page">
      <div className="wf-stage">
        <Flow id={workflow.key} items={items} selected={selected} editable={editable} onSelect={setSelected} onAdd={add}
          titleOf={(key) => all.find((w) => w.key === key)?.title ?? null}
          banner={proposal ? <><Icon svg={IC.ai} /><span>A proposed change is shown on the canvas. Nothing changes until you accept it.</span></> : undefined} />
      </div>
      <aside className="wf-side" aria-label={open ? 'Step' : 'Workflow'} ref={heading}>
        <div className="kr-h">
          <span>{open ? `Step ${at} of ${items.length} · ${KINDS[open.step.kind].name}` : `${shelf} · ${card.builtIn ? 'Built in' : 'Yours'}`}</span>
          {open && <button type="button" className="icon-btn" onClick={() => setSelected('')} aria-label="Back to the workflow"><Icon svg={IC.x} /></button>}
        </div>
        <div className="kr-b" key={open ? `step:${open.step.id}` : 'whole'}>
          {open ? (editable && open.mark !== 'removed'
            ? <>
              <h2 tabIndex={-1} className="wf-h2">{open.step.title || 'Untitled step'}</h2>
              <StepForm step={open.step} steps={steps} books={books} workflows={others} onChange={setStep}
                onMove={(by) => change({ steps: moved(steps, open.step.id, by) })}
                onRemove={() => { change({ steps: without(steps, open.step.id) }); setSelected(''); }} />
            </>
            : <StepView marked={open} steps={items.map((m) => m.step)} books={books} workflows={others} />
          ) : (
            <>
              {editable ? (
                <div className="kform wf-form">
                  <label><span>Title</span><input className="nin wf-title" value={draft?.title ?? workflow.title} maxLength={160} onChange={(e) => change({ title: e.target.value })} /></label>
                  <label><span>What it is for</span><textarea className="nin" rows={2} value={draft?.purpose ?? workflow.purpose} maxLength={400} onChange={(e) => change({ purpose: e.target.value })} /></label>
                </div>
              ) : (
                <><h2 tabIndex={-1} className="wf-h2">{workflow.title}</h2><p className="kr-t">{workflow.purpose}</p></>
              )}
              <p className="kr-say">{counted(steps.length, 'step')}{card.from ? ` · from “${card.from.title}”` : ''}{workflow.doc ? ` · changed ${ago(workflow.doc.updatedAt)}` : ''}</p>
              {card.builtIn && <p className="wf-note">The studio ships this one, so it stays as it is. Make a version to change it for {workspace.data.name}.</p>}
              {card.updatesAvailable && card.from && (
                <p className="wf-note"><b>Updates available</b> “{card.from.title}” has changed since this version was made. <button type="button" className="lk" onClick={() => go('workflow', card.from!.key)}>See it</button></p>
              )}
              {proposal && diff && (
                <section className="wf-prop" aria-label="Proposed change">
                  <h5>Proposed change{proposal.by ? ` from ${proposal.by}` : ''} · {ago(proposal.at)}</h5>
                  <p className="kr-t">{proposal.reason}</p>
                  <p className="kr-say">{[diff.added && `adds ${counted(diff.added, 'step')}`, diff.changed && `changes ${counted(diff.changed, 'step')}`, diff.moved && `moves ${counted(diff.moved, 'step')}`, diff.removed && `takes out ${counted(diff.removed, 'step')}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase())}.</p>
                  <p className="kr-say">It is shown on the canvas, each step marked. Open a marked step to see what would change. Nothing changes until you accept it.</p>
                </section>
              )}
              {problems.length > 0 && dirty && (
                <section className="wf-problems" aria-label="Before it can be saved">
                  <h5>Before it can be saved</h5>
                  {problems.slice(0, 6).map((p) => <p key={p}>{p}</p>)}
                </section>
              )}
              {workflow.shelf === 'research' && !dirty && !proposal && <><h5>Run it</h5><StartRun workspace={workspace} workflow={workflow} /></>}
              <h5>The kinds of step</h5>
              <ul className="wf-legend">
                {(Object.keys(KINDS) as Array<keyof typeof KINDS>).map((k) => <li key={k}><KindMark kind={k} /><b>{KINDS[k].name}</b><span>{KINDS[k].means}</span></li>)}
              </ul>
              {editable && <p className="kr-say">Open a step to change it. Add a step from the bar under the canvas.</p>}
            </>
          )}
          {open && problems.length > 0 && dirty && <p className="wf-note">{problems[0]}</p>}
        </div>
        <div className="kr-f">
          {card.builtIn ? (
            <button type="button" className="btn sm pri" disabled={busy} onClick={clone}><Icon svg={IC.copy} />Make a version</button>
          ) : proposal ? (
            <>
              <button type="button" className="btn sm pri" disabled={busy} onClick={() => decide(true)}>Accept</button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => decide(false)}>Turn down</button>
            </>
          ) : removing ? (
            <>
              <button type="button" className="btn sm" disabled={busy} onClick={remove}>Yes, remove it</button>
              <button type="button" className="lk" onClick={() => setRemoving(false)}>Keep it</button>
            </>
          ) : (
            <>
              <button type="button" className="btn sm pri" disabled={!dirty || busy || problems.length > 0} onClick={save}>Save</button>
              {dirty ? <button type="button" className="lk" onClick={() => { setDraft(null); setSelected(''); }}>Put it back</button>
                : <button type="button" className="lk" onClick={() => setRemoving(true)}>Remove this workflow</button>}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
