// One step, beside the canvas: read in full, or changed field by field on a workflow of the person's own.
import type { Step, StepKind } from '@studio/shared/domain';
import { STAGES } from '@studio/shared/domain';
import { STAGE_LABEL } from '@studio/shared/labels';
import { go } from '../lib/route.ts';
import { Combobox } from '../ui/Combobox.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { KindMark } from './Flow.tsx';
import { KINDS, triesLabel } from './layout.ts';
import { changedFields, joined, type Marked } from './proposal.ts';
import { withKind } from './shelf.ts';

export type Named = { key: string; title: string };

const KIND_CHOICES = (Object.keys(KINDS) as StepKind[]).map((k) => ({ value: k, label: KINDS[k].name }));
const STAGE_CHOICES = [{ value: '', label: 'Leave it where it is' }, ...STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))];
const TRIES = Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: triesLabel(i + 1) }));

const nameOf = (list: Named[], key: string) => list.find((n) => n.key === key)?.title ?? key;

/** A step read as it is: on a built-in, in a proposal, or while a proposal waits. */
export function StepView({ marked, steps, books, workflows }: { marked: Marked; steps: Step[]; books: Named[]; workflows: Named[] }) {
  const { step, mark, was } = marked;
  const back = step.backTo ? steps.find((s) => s.id === step.backTo) : undefined;
  return (
    <>
      <h2 tabIndex={-1} className="wf-h2">{step.title}</h2>
      <p className="kr-t">{step.says}</p>
      <p className="kr-say wf-means"><KindMark kind={step.kind} />{KINDS[step.kind].means}</p>
      {mark === 'added' && <p className="wf-note">The agent proposes adding this step.</p>}
      {mark === 'removed' && <p className="wf-note">The agent proposes taking this step out.</p>}
      {mark === 'moved' && <p className="wf-note">The agent proposes moving this step.</p>}
      {mark === 'changed' && was && <p className="wf-note">The agent proposes changing its {joined(changedFields(was, step))}.</p>}
      {step.ask && <><h5>You are asked</h5><p>{step.ask.asks}</p></>}
      {step.kind === 'check' && back && <><h5>Sends back to</h5><p>“{back.title}”, {triesLabel(step.tries ?? 1)}</p></>}
      {step.kind === 'workflow' && step.workflow && <><h5>Runs</h5>{step.workflow === 'by-format'
        ? <p>The making workflow that fits each piece</p>
        : <p><button type="button" className="lk" onClick={() => go('workflow', step.workflow!)}>{nameOf(workflows, step.workflow)}</button></p>}</>}
      {step.action && <><h5>What the studio runs</h5><p className="wf-mono">{step.action.op}</p></>}
      {step.stage && <><h5>Stage</h5><p>Moves the piece to {STAGE_LABEL[step.stage]} when it starts.</p></>}
      {step.uses && step.uses.length > 0 && <><h5>Styles it reads</h5><p className="wf-uses">{step.uses.map((key) => (
        <button type="button" key={key} className="chip" onClick={() => go('how', key)}>{nameOf(books, key)}</button>
      ))}</p></>}
      {step.instructions && <><h5>What the agent is told</h5><p className="wf-words">{step.instructions}</p></>}
      {mark === 'changed' && was?.instructions && was.instructions !== step.instructions && <><h5>What it was told before</h5><p className="wf-words was">{was.instructions}</p></>}
    </>
  );
}

type FormProps = {
  step: Step; steps: Step[]; books: Named[]; workflows: Named[];
  onChange: (next: Step) => void; onMove: (by: -1 | 1) => void; onRemove: () => void;
};

/** A step of the person's own workflow, changed in place. Nothing is kept until they save the workflow. */
export function StepForm({ step, steps, books, workflows, onChange, onMove, onRemove }: FormProps) {
  const at = steps.findIndex((s) => s.id === step.id);
  const set = (patch: Partial<Step>) => onChange({ ...step, ...patch });
  const earlier = steps.slice(0, at);
  const unused = books.filter((b) => !step.uses?.includes(b.key));
  return (
    <div className="kform wf-form" aria-label="Change this step">
      <label><span>Kind</span><Combobox label="Kind" value={step.kind} onChange={(v) => onChange(withKind(step, v as StepKind, steps))} choices={KIND_CHOICES} /></label>
      <label><span>Title</span><input className="nin" value={step.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} /></label>
      <label><span>What it does, in one line</span><input className="nin" value={step.says} maxLength={300} onChange={(e) => set({ says: e.target.value })} /></label>
      {(step.kind === 'agent' || step.kind === 'check') && (
        <>
          <label><span>What the agent is told</span><textarea className="nin" rows={6} value={step.instructions ?? ''} maxLength={20000} onChange={(e) => set({ instructions: e.target.value })} /></label>
          <div className="wf-field">
            <span>Styles it reads</span>
            <div className="wf-uses">
              {(step.uses ?? []).map((key) => (
                <button type="button" key={key} className="chip on" onClick={() => set({ uses: step.uses!.filter((k) => k !== key) })} aria-label={`Stop using ${nameOf(books, key)}`}>
                  {nameOf(books, key)}<Icon svg={IC.x} />
                </button>
              ))}
              {unused.length > 0 && (step.uses?.length ?? 0) < 20 && <Combobox label="Add a style" value="" onChange={(v) => v && set({ uses: [...(step.uses ?? []), v] })} choices={[{ value: '', label: 'Add a style' }, ...unused.map((b) => ({ value: b.key, label: b.title }))]} />}
            </div>
          </div>
        </>
      )}
      {step.kind === 'check' && (
        <div className="kf-2">
          <label><span>Sends back to</span><Combobox label="Sends back to" value={step.backTo ?? ''} onChange={(v) => set({ backTo: v || undefined })}
            choices={earlier.length ? earlier.map((s) => ({ value: s.id, label: s.title })) : [{ value: '', label: 'No step before it' }]} /></label>
          <label><span>How often</span><Combobox label="How often" value={String(step.tries ?? 2)} onChange={(v) => set({ tries: Number(v) })} choices={TRIES} /></label>
        </div>
      )}
      {step.kind === 'workflow' && (
        <label><span>Runs</span><Combobox label="Runs" value={step.workflow ?? ''} onChange={(v) => set({ workflow: v || undefined })}
          choices={[{ value: '', label: 'Pick a workflow' }, { value: 'by-format', label: 'The making workflow that fits each piece' }, ...workflows.map((w) => ({ value: w.key, label: w.title }))]} /></label>
      )}
      {step.kind === 'you' && (
        <label><span>What you are asked</span><textarea className="nin" rows={3} value={step.ask?.asks ?? ''} maxLength={2000} onChange={(e) => set({ ask: { asks: e.target.value, answeredBy: step.ask?.answeredBy ?? [] } })} /></label>
      )}
      {step.kind === 'studio' && step.action && <p className="kf-say">The studio runs <span className="wf-mono">{step.action.op}</span>.</p>}
      <label><span>Stage</span><Combobox label="Stage" value={step.stage ?? ''} onChange={(v) => set({ stage: (v || undefined) as Step['stage'] })} choices={STAGE_CHOICES} /></label>
      <div className="wf-step-acts">
        <button type="button" className="btn sm" disabled={at <= 0} onClick={() => onMove(-1)}>Move up</button>
        <button type="button" className="btn sm" disabled={at >= steps.length - 1} onClick={() => onMove(1)}>Move down</button>
        <button type="button" className="lk" disabled={steps.length <= 1} onClick={onRemove}>Remove this step</button>
      </div>
    </div>
  );
}
