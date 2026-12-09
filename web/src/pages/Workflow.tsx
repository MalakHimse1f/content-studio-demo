// A workflow: its steps on the canvas, and beside it the step that is open, or the workflow as a whole. Anything
// can be changed in place. Changing one of the studio's defaults makes this brand's own version: the default is
// kept, every save is a version, and Reset to default or History brings any of them back. An agent's proposed
// change shows on the canvas until the person accepts or turns it down.
import { RolesEditor } from '../workflows/Roles.tsx';
import { useEffect, useRef, useState } from 'react';

import type { Doc, Step, Workflow as WorkflowData } from '@studio/shared/domain';
import { GENERAL_WORKFLOWS, isShippedFormat, makesWholePiece } from '@studio/shared/formats';
import { GIVES, isShippedMode, type ModeInput } from '@studio/shared/modes';
import { wordsOf, type Version } from '@studio/shared/knowledge';
import { builtinWorkflow, changedSteps, isBuiltinWorkflow, workflowProblems, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
import { dayOf, History, whoSaved } from '../brand/History.tsx';
import { op } from '../lib/api.ts';
import { useBooks } from '../lib/books.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { HeadSlot } from '../shell/HeadSlot.tsx';
import { InChat } from '../agent/InChat.tsx';
import { WaitsInChat } from '../brand/Waits.tsx';
import { HeadNext } from '../ui/NextStep.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { Changes } from '../ui/Changes.tsx';
import { IC, Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { Flow, KindMark } from '../workflows/Flow.tsx';
import { KINDS } from '../workflows/layout.ts';
import { proposalView, type Marked } from '../workflows/proposal.ts';
import { inserted, moved, newStep, SHELF_NAME, without } from '../workflows/shelf.ts';
import { StartRun } from '../workflows/StartRun.tsx';
import { StepPanel } from '../workflows/StepPanel.tsx';
import { SkillsLine } from '../workflows/SkillChips.tsx';
import { openChat } from '../agent/Chat.tsx';
import { fillAsk } from '../agent/AskBox.tsx';
import { pickMode } from './NewWorkflow.tsx';
import { versionWords } from './Workflows.tsx';

type Draft = { title: string; purpose: string; steps: Step[]; inputs: WorkflowData['inputs']; roles: WorkflowData['roles'] };

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const stepWords = (step: Step | undefined) => (step ? wordsOf('workflow', { title: '', purpose: '', steps: [step] }).replace(/^1\. /, '') : '');

type Diff = { added: number; changed: number; removed: number; moved: number };
const diffWords = (diff: Diff) => [diff.added && `adds ${counted(diff.added, 'step')}`, diff.changed && `changes ${counted(diff.changed, 'step')}`, diff.moved && `moves ${counted(diff.moved, 'step')}`, diff.removed && `takes out ${counted(diff.removed, 'step')}`].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());

export function Workflow({ workspace, workflowKey }: { workspace: Doc<'workspace'>; workflowKey: string }) {
  const docs = useDocs('workflow', workspace.id);
  const all = workflowsFor(docs, workspace.id);
  // A draft made from a prompt is not in force, but it opens here to be changed before it is saved.
  const drafted = docs.find((d) => d.workspaceId === workspace.id && d.data.draft && d.data.key === workflowKey);
  const workflow: WorkflowInForce | undefined = all.find((w) => w.key === workflowKey) ?? (drafted ? { ...drafted.data, doc: drafted, rev: drafted.rev, builtIn: false, yours: true, defaultRev: 0, defaultUpdated: false } : undefined);
  if (!workflow) {
    return (
      <div className="doc-in"><div className="kn-none"><h3>This workflow is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows')}>Back to Workflows</button></div></div>
    );
  }
  return <Open key={workflow.key} workspace={workspace} workflow={workflow} all={all} />;
}

/** The versions of one step: each save of the workflow that changed it, newest first, and the default it started from. */
function StepHistory({ anchor, doc, stepId, shipped, onUse, onClose }: { anchor: HTMLElement; doc: Doc<'workflow'> | null; stepId: string; shipped: Step | undefined; onUse: (step: Step, from: string) => void; onClose: () => void }) {
  const [versions, setVersions] = useState<Version[] | null>(doc ? null : []);
  useEffect(() => {
    if (!doc) return;
    let live = true;
    op<{ versions: Version[] }>('doc_history', { id: doc.id }, doc.workspaceId ?? undefined).then((r) => live && setVersions(r.versions)).catch(() => live && setVersions([]));
    return () => { live = false; };
  }, [doc?.id, doc?.rev]);
  const rows: Array<{ rev: number; at: string; by: string; step: Step; before: string; words: string }> = [];
  let last = stepWords(shipped);
  for (const v of [...(versions ?? [])].sort((a, b) => a.rev - b.rev)) {
    const step = (v.data as Doc<'workflow'>['data']).steps.find((s) => s.id === stepId);
    const words = stepWords(step);
    if (!step || words === last) continue;
    rows.push({ rev: v.rev, at: v.at, by: v.by, step, before: last, words });
    last = words;
  }
  rows.reverse();
  return (
    <Pop anchor={anchor} title="Step history" sub="Every change to this step is kept." onClose={onClose} width={380}>
      <div className="bw kpop">
        {versions === null ? <p className="pop-w">Reading its history</p> : (
          <ul className="vers">
            {rows.map((r, i) => (
              <li key={r.rev}><b>v{r.rev}</b><div><Changes before={r.before} after={r.words} first={6} /><small>{whoSaved(r.by)}, {dayOf(r.at)}</small></div>
                {i === 0 ? <span className="tag">Now</span> : <button type="button" className="btn sm" onClick={() => { onUse(r.step, `v${r.rev}`); onClose(); }}>Put back</button>}</li>
            ))}
            {shipped && <li><b>Default</b><div>As shipped with the studio.<small>Always kept.</small></div>
              {rows.length === 0 ? <span className="tag">Now</span> : <button type="button" className="btn sm" onClick={() => { onUse(shipped, 'the default'); onClose(); }}>Use again</button>}</li>}
            {!shipped && rows.length === 0 && <li><b /><div><small>Nothing has changed it yet.</small></div></li>}
          </ul>
        )}
      </div>
    </Pop>
  );
}

const GIVE_NAME = (type: ModeInput['type']) => ({ text: 'Words', links: 'Links', images: 'Pictures', video: 'A video' } as Record<string, string>)[type] ?? type;

/** What a mode asks the person for before it starts. Each is handed to its steps under its key, in braces. */
function ModeInputs({ inputs, editable, onChange }: { inputs: ModeInput[]; editable: boolean; onChange: (next: ModeInput[]) => void }) {
  const set = (at: number, patch: Partial<ModeInput>) => onChange(inputs.map((x, i) => (i === at ? { ...x, ...patch } : x)));
  const add = () => {
    const type = GIVES.find((t) => t !== 'text' && !inputs.some((i) => i.type === t)) ?? 'text';
    const stem = type === 'text' ? 'note' : type === 'video' ? 'video' : type;
    let key = stem;
    for (let n = 2; inputs.some((i) => i.key === key); n++) key = `${stem}${n}`;
    onChange([...inputs, { key, label: GIVE_NAME(type), type, required: false }]);
  };
  return (
    <>
      <h5>What it asks you for{editable && inputs.length < 12 && <button type="button" className="lk" onClick={add}>Add</button>}</h5>
      {inputs.length === 0 && <p className="say">Nothing yet.</p>}
      <ul className="mode-in">
        {inputs.map((input, at) => editable ? (
          <li key={input.key} className="ed">
            <input className="nin" aria-label="What it is called" value={input.label} maxLength={120} onChange={(e) => set(at, { label: e.target.value })} />
            <select className="nin" aria-label="What kind of thing" value={input.type} onChange={(e) => set(at, { type: e.target.value as ModeInput['type'] })}>{GIVES.map((t) => <option key={t} value={t}>{GIVE_NAME(t)}</option>)}</select>
            <button type="button" className="w-x" aria-label={`Stop asking for ${input.label}`} onClick={() => onChange(inputs.filter((_, i) => i !== at))}><Icon svg={W.x} /></button>
            <input className="nin hint-in" aria-label="A hint shown under it" value={input.hint ?? ''} maxLength={240} placeholder="A hint shown under it" onChange={(e) => set(at, { hint: e.target.value || undefined })} />
            <label><input type="checkbox" checked={input.required} onChange={(e) => set(at, { required: e.target.checked })} /> Needed</label>
            {input.type === 'links' && <input className="nin hint-in" aria-label="If the link is to something made of parts, what one part is called" value={input.parts ?? ''} maxLength={40} placeholder="Made of parts? Name one, such as slide" title="When set, the agent has to say how many there are and how many it read, and you are told when some were not." onChange={(e) => set(at, { parts: e.target.value.trim() ? e.target.value : undefined })} />}
            <span className="mono">{input.type === 'text' ? `{${input.key}}` : input.type === 'links' ? '{links}' : input.type === 'video' ? '{videos} {media}' : '{images} {media}'}</span>
          </li>
        ) : (
          <li key={input.key}><b>{input.label}</b><span className="mono">{GIVE_NAME(input.type)}{input.required ? ' · needed' : ' · optional'}</span>{input.hint && <small>{input.hint}</small>}{input.parts && <small>Made of {input.parts}s: the agent has to say how many it read, and you are told when some were not.</small>}</li>
        ))}
      </ul>
      <p className="mono hint">A mode needs at least one of them given before it starts, and every one marked needed.</p>
    </>
  );
}

function Open({ workspace, workflow, all }: { workspace: Doc<'workspace'>; workflow: WorkflowInForce; all: WorkflowInForce[] }) {
  const books = useBooks(workspace.id).map((b) => ({ key: b.key, title: b.title, purpose: b.purpose }));
  const others = all.filter((w) => w.key !== workflow.key).map((w) => ({ key: w.key, title: w.title }));
  const brands = useDocs('workspace').filter((w) => w.id !== workspace.id);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [pop, setPop] = useState<{ what: 'history' | 'reset' | 'copy' | 'run' | 'step-history' | 'default'; el: HTMLElement } | null>(null);
  const heading = useRef<HTMLElement>(null);
  const mode = workflow.shelf === 'modes';
  // A mode the studio ships is read here and never changed: a copy is the person's own.
  // A format the studio ships is the same: its steps are read here, and changed in a copy that is the brand's own.
  const shippedFormat = isShippedFormat(workflow.key);
  const retired = GENERAL_WORKFLOWS.includes(workflow.key);
  const isFormat = makesWholePiece(workflow) && !workflow.draft;
  const fixed = isShippedMode(workflow.key) || shippedFormat || retired;
  const shipped = isBuiltinWorkflow(workflow.key) && !fixed ? builtinWorkflow(workflow.key) : null;
  const proposal = workflow.proposal;
  const editable = !proposal && !fixed;
  const breakdowns = useDocs('breakdown', workspace.id);
  const steps = draft?.steps ?? workflow.steps;
  const unsaved = workflow.draft;
  const dirty = draft !== null && (draft.title !== workflow.title || draft.purpose !== workflow.purpose || JSON.stringify(draft.steps) !== JSON.stringify(workflow.steps) || JSON.stringify(draft.roles) !== JSON.stringify(workflow.roles ?? []) || JSON.stringify(draft.inputs) !== JSON.stringify(workflow.inputs));
  const problems = editable ? workflowProblems(steps, { workflows: all.map((w) => w.key), playbooks: books.map((b) => b.key), self: workflow.key }) : [];
  if (editable && draft && draft.title.trim().length < 2) problems.unshift('The workflow needs a title.');
  const changed = shipped ? new Set(changedSteps({ key: workflow.key, steps })) : new Set<string>();

  // What the canvas shows: the proposal marked against what is there now, or their unsaved changes marked the same way.
  const items: Marked[] = proposal ? proposalView(workflow.steps, proposal.steps)
    : draft ? proposalView(workflow.steps, draft.steps).filter((m) => m.mark !== 'removed')
    : workflow.steps.map((step) => ({ step, mark: 'same' }));
  const open = items.find((m) => m.step.id === selected);
  useEffect(() => { if (selected && !open) setSelected(''); }, [selected, open]);
  useEffect(() => { heading.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }); }, [selected]);

  const change = (next: Partial<Draft>) => setDraft({ title: workflow.title, purpose: workflow.purpose, steps: workflow.steps, inputs: workflow.inputs, roles: workflow.roles ?? [], ...draft, ...next });
  const inputs = draft?.inputs ?? workflow.inputs;
  const copy = () => {
    setBusy(true);
    if (shippedFormat) {
      op<{ key: string }>('format_copy', { workspaceId: workspace.id, key: workflow.key }, workspace.id)
        .then((r) => { toast('Made a copy of the format. It is yours to change, and the shipped one stays as it is.'); go('format', r.key); })
        .catch(failed).finally(() => setBusy(false));
      return;
    }
    op<{ key: string; title: string }>('mode_new', { workspaceId: workspace.id, from: workflow.key }, workspace.id)
      .then((r) => { toast(`Made “${r.title}”, a copy that is yours to change.`); pickMode(workspace.id, r.key); go('workflow', r.key); })
      .catch(failed).finally(() => setBusy(false));
  };
  const setStep = (next: Step) => change({ steps: steps.map((s) => (s.id === selected ? next : s)) });
  const add = () => {
    const step = newStep(steps);
    change({ steps: inserted(steps, step, selected || undefined) });
    setSelected(step.id);
  };
  const act = (name: string, input: object, said: string, then?: () => void) => {
    setBusy(true);
    return op(name, { workspaceId: workspace.id, key: workflow.key, ...input }, workspace.id)
      .then(() => { toast(said); then?.(); })
      .catch(failed)
      .finally(() => { setBusy(false); setPop(null); });
  };
  const save = () => {
    if (busy || (!draft && !unsaved)) return;
    const now = draft ?? { title: workflow.title, purpose: workflow.purpose, steps: workflow.steps, inputs: workflow.inputs, roles: workflow.roles ?? [] };
    void act('workflow_save', { title: now.title.trim(), purpose: now.purpose.trim(), steps: now.steps, roles: now.roles, ...(mode ? { inputs: now.inputs } : {}), ...(workflow.doc ? { rev: workflow.doc.rev } : {}), changeNote: unsaved ? 'Made from a prompt' : 'Changed by hand' },
      unsaved ? `Saved for ${workspace.data.name}. It shows in ${SHELF_NAME[workflow.shelf]}.` : shipped && !workflow.doc ? `Saved as ${workspace.data.name}’s version. The default is kept.` : 'Saved as a new version. Runs from now on follow these steps.', () => setDraft(null));
  };
  const resetStep = (stepId: string) => {
    const was = shipped?.steps.find((s) => s.id === stepId);
    if (!was) return;
    // With changes not saved yet, the step goes back here and is kept with the rest when they save.
    if (dirty || !workflow.doc) return change({ steps: steps.map((s) => (s.id === stepId ? was : s)) });
    void act('workflow_reset', { stepId, rev: workflow.doc.rev }, 'Step reset to the default. Your version of it is in the history.');
  };
  const remove = () => {
    setBusy(true);
    op('workflow_remove', { workspaceId: workspace.id, key: workflow.key }, workspace.id)
      .then(() => { toast(mode ? 'Mode removed' : 'Workflow removed'); go('workflows', mode ? 'new' : workflow.shelf); })
      .catch((error) => { setBusy(false); setRemoving(false); failed(error); });
  };

  const diff = proposal ? { added: items.filter((m) => m.mark === 'added').length, changed: items.filter((m) => m.mark === 'changed').length, removed: items.filter((m) => m.mark === 'removed').length, moved: items.filter((m) => m.mark === 'moved').length } : null;
  const at = open ? items.indexOf(open) + 1 : 0;
  const version = unsaved ? 'Draft, not saved' : retired ? 'No longer used' : shippedFormat ? 'Shipped format' : fixed ? 'Shipped mode' : workflow.yours ? `Yours v${workflow.doc!.rev}` : 'Default';
  const runs = workflow.shelf !== 'making' && !mode;
  const cameFrom = unsaved ? breakdowns.find((b) => b.data.draftKey === workflow.key) : undefined;
  // The breakdown it was drafted from, kept as the record of how it was made.
  const record = workflow.doc && !unsaved ? breakdowns.filter((b) => b.data.workflowId === workflow.doc!.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] : undefined;
  const use = () => { pickMode(workspace.id, workflow.key); go('workflows', 'new'); };
  const runFrom = () => { const el = document.querySelector<HTMLElement>('#head-next .next-b'); if (el) setPop({ what: 'run', el }); };
  const saveLabel = unsaved ? 'Save workflow' : shipped && !workflow.doc ? 'Save as yours' : 'Save';
  // The one way on from here, at the right of the top bar.
  const next = dirty || unsaved ? { label: saveLabel, onClick: save, missing: problems.length ? (problems.length === 1 ? 'one fix first' : `${problems.length} fixes first`) : undefined }
    : proposal ? { label: 'Go on', onClick: () => {}, missing: 'your OK on the proposed change' }
    : shippedFormat || (isFormat && !mode) ? { label: 'Open the format', onClick: () => go('format', workflow.key) }
    : retired ? { label: 'See the formats', onClick: () => go('workflows', 'making') }
    : mode ? { label: 'Use this mode', onClick: use }
    : runs ? { label: 'Run it', onClick: runFrom }
    : null;

  return (
    <div className="wf-page">
      <HeadSlot>
        <span className={`head-tag${workflow.yours ? ' ink' : ''}`}>{version}</span>
        {workflow.yours && !unsaved && <span className="head-note">this brand only</span>}
        {workflow.defaultUpdated && <button type="button" className="head-tag warn" onClick={(e) => setPop({ what: 'default', el: e.currentTarget })}>Default updated</button>}
        {dirty || unsaved ? (
          <>
            <span className="head-note">{problems[0] ?? (unsaved ? 'Nothing is in force until you save it' : 'Changes not saved yet')}</span>
            {unsaved && <button type="button" className="btn sm" onClick={() => (cameFrom ? go('breakdown', cameFrom.id) : go('workflows', 'new'))}>Back to the draft</button>}
            {dirty && <button type="button" className="btn sm" onClick={() => { setDraft(null); setSelected(''); }}>Put it back</button>}
          </>
        ) : fixed ? (
          <>
            <span className="head-note">{retired ? 'kept for pieces already on it' : 'never changes'}</span>
            {!retired && <button type="button" className="btn sm" disabled={busy} onClick={copy}><Icon svg={IC.copy} />Make a copy to change</button>}
          </>
        ) : (
          <>
            {brands.length > 0 && !isFormat && <button type="button" className="btn sm" onClick={(e) => setPop({ what: 'copy', el: e.currentTarget })}>Copy to another brand</button>}
            <button type="button" className="btn sm" onClick={(e) => setPop({ what: 'history', el: e.currentTarget })}><Icon svg={W.hist} />History</button>
            {shipped && <button type="button" className="btn sm" disabled={!workflow.yours || busy} title={workflow.yours ? undefined : 'It is the default already'} onClick={(e) => setPop({ what: 'reset', el: e.currentTarget })}><Icon svg={W.reset} />Reset to default</button>}
          </>
        )}
      </HeadSlot>
      {next && <HeadNext label={next.label} onClick={next.onClick} missing={next.missing} working={busy ? 'Saving' : undefined} />}
      {proposal && diff && (
        <InChat id={`workflow-proposal:${workflow.key}:${proposal.at}`} waiting="A change to this workflow to OK" open title={`Proposed change${proposal.by ? ` from ${proposal.by}` : ''}`}>
          <p>{proposal.reason}</p>
          <p>{diffWords(diff)}. The marked steps on the canvas show what would change.</p>
          <div className="acts2">
            <button type="button" className="btn sm pri" disabled={busy} onClick={() => void act('workflow_decide', { accept: true }, 'Accepted. The workflow has the new steps.')}>Accept</button>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void act('workflow_decide', { accept: false }, 'Turned down. The workflow stays as it was.')}>Turn down</button>
          </div>
        </InChat>
      )}
      <div className="wf-stage">
        <Flow id={workflow.key} workspace={workspace} items={items} selected={selected} editable={editable} onSelect={setSelected} onAdd={add}
          titleOf={(key) => all.find((w) => w.key === key)?.title ?? null}
          banner={proposal ? <><Icon svg={IC.ai} /><span>A proposed change is shown on the canvas. Nothing changes until you accept it.</span></>
            : steps.some((s) => s.kind === 'agent') && !mode && !unsaved ? <SkillsLine steps={steps} onAdd={() => { openChat(); fillAsk(`Add this skill to ${workflow.title}: `); }} /> : undefined} />
      </div>
      <aside className="wf-side" aria-label="Details" ref={heading}>
        {open ? (
          <StepPanel key={open.step.id} workspace={workspace} workflowTitle={draft?.title ?? workflow.title} marked={open} steps={items.filter((m) => m.mark !== 'removed' || m === open).map((m) => m.step)} n={at}
            books={books} workflows={others} editable={editable} mode={mode} onChange={setStep} onClose={() => setSelected('')}
            onMove={(by) => change({ steps: moved(steps, open.step.id, by) })}
            onRemove={() => { change({ steps: without(steps, open.step.id) }); setSelected(''); }}
            tag={changed.has(open.step.id) ? <span className="tag">{shipped?.steps.some((s) => s.id === open.step.id) ? 'Changed from default' : 'Not in the default'}</span> : undefined}
            foot={<>
              <button type="button" className="lk" onClick={(e) => setPop({ what: 'step-history', el: e.currentTarget })}><Icon svg={W.hist} /> Step history</button>
              {editable && shipped?.steps.some((s) => s.id === open.step.id) && changed.has(open.step.id) && <button type="button" className="lk" disabled={busy} onClick={() => resetStep(open.step.id)}>Reset this step to default</button>}
            </>} />
        ) : (
          <div className="bw side-in">
            <div className="side-h">
              <div className="mono">{SHELF_NAME[workflow.shelf]} · {counted(steps.length, 'step')}<span className="grow" />{workflow.doc && <span>changed {ago(workflow.doc.updatedAt)}</span>}</div>
              {editable
                ? <><input className="h2in" aria-label="Title" value={draft?.title ?? workflow.title} maxLength={160} onChange={(e) => change({ title: e.target.value })} />
                  <textarea className="sayin" aria-label="What it is for" rows={2} value={draft?.purpose ?? workflow.purpose} maxLength={400} onChange={(e) => change({ purpose: e.target.value })} /></>
                : <><h2 tabIndex={-1}>{workflow.title}</h2><p>{workflow.purpose}</p></>}
            </div>
            <div className="side-b">
              <h5>Version</h5>
              <p className="say">{retired ? 'No piece is put on this workflow any more. Its steps live on in the formats, and it is kept so pieces already on it carry on as they were.' : shippedFormat ? 'How a shipped format is made. It is the same for every brand and is never changed, so what it does is always what you read here. To change it, make a copy of the format: the copy is yours, both halves, with its own history.' : fixed ? 'A mode the studio ships. It is the same for every brand and is never changed, so what it does is always what you read here. To change how it works, make a copy: the copy is yours, with its own history.' : mode ? `${versionWords(workflow, all)}. A mode of ${workspace.data.name}’s own. Every save is a version you can go back to.` : <>{versionWords(workflow, all)}. {shipped ? (workflow.yours ? 'The studio’s default is kept, and Reset to default puts it back.' : `Change anything here and it becomes ${workspace.data.name}’s own version. The default is always kept.`) : 'Every save is a version you can go back to.'}</>}</p>
              {record && (
                <>
                  <h5>How it was made</h5>
                  <div className="made">
                    <p className="say">Drafted {dayOf(record.createdAt)} with the mode “{record.data.modeTitle}”{record.data.mode?.version ? ` (${record.data.mode.version})` : ''}{record.data.title ? <>, from the breakdown “{record.data.title}”</> : null}. {record.data.kept?.from ? `${record.data.kept.from}. ` : ''}The canvas, your comments and answers, and what happened to each are kept with this workflow, whatever changes after.</p>
                    <button type="button" className="btn sm" onClick={() => go('breakdown', record.id)}><Icon svg={W.hist} />See the breakdown it came from</button>
                  </div>
                </>
              )}
              {mode && <ModeInputs inputs={inputs} editable={editable} onChange={(next) => change({ inputs: next })} />}
              {workflow.shelf === 'making' && <RolesEditor roles={draft?.roles ?? workflow.roles ?? []} editable={editable} onChange={(next) => change({ roles: next })} />}
              {workflow.defaultUpdated && (
                <div className="warnl">The studio’s default has changed since this version was made. <button type="button" className="lk" onClick={(e) => setPop({ what: 'default', el: e.currentTarget })}>See what changed</button></div>
              )}
              {proposal && diff && (
                <>
                  <h5>Proposed change{proposal.by ? ` from ${proposal.by}` : ''} · {ago(proposal.at)}</h5>
                  <p className="say">{proposal.reason}</p>
                  <p className="say">{diffWords(diff)}. Open a marked step to see what would change.</p>
                  <WaitsInChat><b>Accept or turn it down</b></WaitsInChat>
                </>
              )}
              {problems.length > 0 && (dirty || unsaved) && <><h5>Before it can be saved</h5>{problems.slice(0, 6).map((p) => <p className="say" key={p}>{p}</p>)}</>}
              {mode && <><h5>Use it</h5><p className="say">A mode runs from Study a format (New workflow on the Research and Upkeep shelves): pick it there, give it what it asks for, and it lays out its breakdown for you to check before it drafts.</p></>}
              {!runs && !mode && <><h5>Run it</h5><p className="say">A making workflow runs on a piece. Open the piece in Studio: its steps show on the Board, Drafts, Edit and Final tabs.</p></>}
              <h5>The kinds of step</h5>
              <ul className="wf-legend">
                {(Object.keys(KINDS) as Array<keyof typeof KINDS>).map((k) => <li key={k}><KindMark kind={k} /><b>{KINDS[k].name}</b><span>{KINDS[k].means}</span></li>)}
              </ul>
              <p className="say">Open a step to read or change it. Add a step from the bar under the canvas.</p>
            </div>
            {!shipped && !fixed && !proposal && !unsaved && (
              <div className="side-f">
                {removing
                  ? <><button type="button" className="btn sm" disabled={busy} onClick={remove}>Yes, remove it</button><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep it</button></>
                  : <button type="button" className="lk" onClick={() => setRemoving(true)}>{mode ? 'Remove this mode' : 'Remove this workflow'}</button>}
              </div>
            )}
          </div>
        )}
      </aside>

      {pop?.what === 'history' && (
        <Pop anchor={pop.el} title="History" sub="Every change is kept. Restoring makes a new version." onClose={() => setPop(null)} width={400}>
          <div className="bw kpop">
            {workflow.doc ? <History doc={workflow.doc} /> : null}
            {shipped && (
              <ul className="vers"><li><b>Default</b><div>As shipped with the studio.<small>Always kept.</small></div>
                {workflow.yours ? <button type="button" className="btn sm" disabled={busy} onClick={() => void act('workflow_reset', {}, 'The default is in force again. Your versions stay in the history.')}>Use again</button> : <span className="tag">Now</span>}</li></ul>
            )}
          </div>
        </Pop>
      )}
      {pop?.what === 'reset' && (
        <Pop anchor={pop.el} title="Reset to default" sub={`Puts the studio’s default back in force for ${workspace.data.name}.`} onClose={() => setPop(null)} width={340}>
          <div className="bw kpop">
            <p className="pop-w">It is written as a new version, so your versions stay in History and any of them can be restored.</p>
            <div className="w-pop-f"><button type="button" className="btn sm pri" data-first disabled={busy} onClick={() => void act('workflow_reset', {}, 'Reset to the default. Your versions stay in the history.', () => setSelected(''))}>Reset to default</button><button type="button" className="lk" onClick={() => setPop(null)}>Keep mine</button></div>
          </div>
        </Pop>
      )}
      {pop?.what === 'default' && shipped && (
        <Pop anchor={pop.el} title="The default has changed" sub="What the studio ships now, against your version." onClose={() => setPop(null)} width={420}>
          <div className="bw kpop">
            <div className="pop-b"><Changes before={wordsOf('workflow', workflow)} after={wordsOf('workflow', shipped)} first={14} /></div>
            <div className="w-pop-f">
              <button type="button" className="btn sm pri" data-first disabled={busy} onClick={() => void act('workflow_reset', {}, 'Took the new default. Your version stays in the history.')}>Take the new default</button>
              <button type="button" className="btn sm" disabled={busy} onClick={() => void act('workflow_keep', {}, 'Kept your version.')}>Keep mine</button>
            </div>
          </div>
        </Pop>
      )}
      {pop?.what === 'copy' && (
        <Pop anchor={pop.el} title="Copy to another brand" sub="It gets its own copy of this version. The two are changed apart from then on." onClose={() => setPop(null)} width={320}>
          <div className="bw kpop"><ul className="pick">{brands.map((b, i) => (
            <li key={b.id}><button type="button" data-first={i === 0 || undefined} disabled={busy} onClick={() => void act('workflow_copy', { toWorkspaceId: b.id }, `Copied to ${b.data.name}.`)}>{b.data.name}<small>{b.data.kind === 'client' ? 'client' : 'brand'}</small></button></li>
          ))}</ul></div>
        </Pop>
      )}
      {pop?.what === 'run' && (
        <Pop anchor={pop.el} title={`Run “${workflow.title}”`} sub="Each step shows live on its run page." onClose={() => setPop(null)} width={380}>
          <StartRun workspace={workspace} workflow={workflow} place="workflows" />
        </Pop>
      )}
      {pop?.what === 'step-history' && open && (
        <StepHistory anchor={pop.el} doc={workflow.doc} stepId={open.step.id} shipped={shipped?.steps.find((s) => s.id === open.step.id)} onClose={() => setPop(null)}
          onUse={(step, from) => { change({ steps: steps.map((s) => (s.id === step.id ? step : s)) }); toast(`Put back ${from} of this step. Save to keep it.`); }} />
      )}
    </div>
  );
}
