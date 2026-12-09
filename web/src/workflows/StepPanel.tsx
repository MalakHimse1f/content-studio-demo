// One step, beside the canvas. Every step reads the same way, top to bottom: what it reads from Brand, the playbooks
// it follows, its instructions, who runs it, and what it adds to. Where the workflow can be changed, each part is
// changed in place. Nothing is kept until the person saves the workflow.
import { useRef, useState, type ReactNode } from 'react';

import { ALWAYS_BOOKS } from '@studio/shared/playbooks';
import type { Doc, Step, StepKind } from '@studio/shared/domain';
import { STAGES } from '@studio/shared/domain';
import { placeholdersIn } from '@studio/shared/fill';
import { KNOWLEDGE, knowledge, readsOf } from '@studio/shared/knowledge';
import { STAGE_LABEL } from '@studio/shared/labels';
import { placeName, playbooksOf, stepMessage } from '@studio/shared/workflows';
import { choiceFor, effortName, modelName } from '../lib/agents.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { StepSkills } from './SkillChips.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { KindMark } from './Flow.tsx';
import { CheckChoice, checkWords, useCheckers } from './CheckChoice.tsx';
import { Chips, Told } from './Know.tsx';
import { KINDS, triesLabel } from './layout.ts';
import { changedFields, joined, type Marked } from './proposal.ts';
import { withKind } from './shelf.ts';

export type Named = { key: string; title: string };

const KIND_CHOICES = (Object.keys(KINDS) as StepKind[]).map((k) => ({ value: k, label: KINDS[k].name }));
const STAGE_CHOICES = [{ value: '', label: 'Leave it where it is' }, ...STAGES.map((s) => ({ value: s, label: STAGE_LABEL[s] }))];
const VIEW_CHOICES = [{ value: '', label: 'Where the making has got to' }, { value: 'board', label: 'Board' }, { value: 'drafts', label: 'Drafts' }, { value: 'edit', label: 'Edit' }, { value: 'final', label: 'Final' }];
const TRIES = Array.from({ length: 9 }, (_, i) => ({ value: String(i + 1), label: triesLabel(i + 1) }));
const PLACES = [...KNOWLEDGE.map((k) => ({ value: `brand:${k.key}`, label: `Brand, ${k.name}` })), { value: 'backlog', label: 'Backlog' }, { value: 'studio', label: 'Studio' }, { value: 'schedule', label: 'Schedule' }, { value: 'workflows', label: 'Workflows' }];

const nameOf = (list: Named[], key: string) => list.find((n) => n.key === key)?.title ?? key;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** What the agent gets for this step, with each call to brand knowledge marked. Words in braces are filled when it runs. */
function Sent({ title, steps, step }: { title: string; steps: Step[]; step: Step }) {
  const skillsOff = useDocs('skill', null).filter((d) => d.data.state !== 'added').map((d) => d.data.key);
  const names = placeholdersIn(step.instructions ?? '').filter((n) => !n.startsWith('brand.') && n !== 'results');
  const context = Object.fromEntries(names.map((n) => [n, `{${n}}`]));
  const at = steps.findIndex((s) => s.id === step.id);
  const text = stepMessage(title, steps, step, context, { skillsOff, results: at > 0 ? 'What the steps before this one did:\n- (each earlier step, and what it made, as the run has them)' : '' });
  const calls = readsOf(step).map((k) => knowledge(k)!.call).sort((a, b) => b.length - a.length);
  const parts: ReactNode[] = calls.length ? text.split(new RegExp(`(${calls.map(escape).join('|')})`)).map((p, i) => (calls.includes(p) ? <mark key={i}>{p}</mark> : p)) : [text];
  return (
    <div className="sent">
      {parts}
      {'\n\n'}Also sent with every message: what every agent is told, and where you are in the app. Words in {'{braces}'} are filled in when it runs, and a clause that does not apply is left out.
    </div>
  );
}

/** Who runs the step: the person's default, the agent they chose for this brand's checks, or a model set here. */
function ModelPick({ workspace, step, editable, onChange }: { workspace: Doc<'workspace'>; step: Step; editable: boolean; onChange: (model: Step['model']) => void }) {
  const checkers = useCheckers();
  const providers = useStudio((s) => s.providers);
  const prefs = useStudio((s) => s.prefs);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const words = (c: { provider: string; model: string; effort: string }) => {
    const p = providers.find((x) => x.id === c.provider);
    return [p?.label ?? c.provider, c.model && modelName(p, c.model), c.effort && effortName(c.effort)].filter(Boolean).join(' · ');
  };
  const mine = choiceFor(providers.find((p) => p.id === prefs.provider) ?? providers.find((p) => p.state === 'ready'), prefs.provider ? prefs.choice[prefs.provider] : undefined);
  const set = step.model && step.model !== 'other-agent' ? step.model : null;
  const current = set ? providers.find((p) => p.id === set.provider) : undefined;
  const pick = (model: Step['model']) => onChange(model);
  return (
    <>
      <button type="button" className="pickb" disabled={!editable && !(step.model === 'other-agent' && checkers.length > 1)} onClick={(e) => setAnchor(e.currentTarget)}>
        {set ? words(set) : step.model === 'other-agent' ? 'Your choice for checks' : 'Your default'}
        <span>{set ? 'set for this step' : step.model === 'other-agent' ? checkWords(workspace, checkers) : mine.provider ? words(mine) : 'no agent connected'}</span>
        {(editable || (step.model === 'other-agent' && checkers.length > 1)) && <Icon svg={W.chev} />}
      </button>
      {anchor && (
        <Pop anchor={anchor} title="Model and effort" sub="For this step only. Your default stays as it is." onClose={() => setAnchor(null)} width={360}>
          <div className="bw kpop">
            <ul className="pick">
              <li className={!step.model ? 'on' : ''}><button type="button" data-first disabled={!editable} onClick={() => { pick(null); setAnchor(null); }}>Your default<small>{mine.provider ? words(mine) : 'none yet'}</small></button></li>
              <li className={step.model === 'other-agent' ? 'on' : ''}><button type="button" disabled={!editable} onClick={() => { pick('other-agent'); setAnchor(null); }}>Your choice for checks<small>{checkWords(workspace, checkers)}</small></button></li>
            </ul>
            {step.model === 'other-agent' && checkers.length > 1 && (
              <>
                <h5>Who checks for {workspace.data.name}</h5>
                <CheckChoice workspace={workspace} />
                <p className="pop-w">One choice for the brand. Every step set to your choice for checks follows it.</p>
              </>
            )}
            <h5>Or set one</h5>
            <div className="kcs">
              {providers.map((p) => (
                <button type="button" key={p.id} className={`w-kc${set?.provider === p.id ? ' on' : ''}`} disabled={p.state !== 'ready' || !editable}
                  onClick={() => { const c = choiceFor(p, prefs.choice[p.id]); if (c.provider) pick({ provider: c.provider, model: c.model, effort: c.effort }); }}>{p.label}</button>
              ))}
            </div>
            {set && current && (
              <>
                <h5>Model</h5>
                <div className="kcs">{current.models.slice(0, 8).map((m) => (
                  <button type="button" key={m.id} className={`w-kc${set.model === m.id ? ' on' : ''}`}
                    onClick={() => pick({ ...set, model: m.id, effort: m.efforts.includes(set.effort) ? set.effort : m.defaultEffort ?? m.efforts[0] ?? '' })}>{m.label}</button>
                ))}</div>
                <h5>Effort</h5>
                <div className="kcs">{(current.models.find((m) => m.id === set.model)?.efforts ?? []).map((e) => (
                  <button type="button" key={e} className={`w-kc${set.effort === e ? ' on' : ''}`} onClick={() => pick({ ...set, effort: e })}>{effortName(e)}</button>
                ))}</div>
              </>
            )}
          </div>
        </Pop>
      )}
    </>
  );
}

/** A list to add from: the kinds of brand knowledge, or the playbooks, the step does not have yet. */
function AddFrom({ anchor, title, sub, choices, onPick, onClose }: { anchor: HTMLElement; title: string; sub: string; choices: Array<{ key: string; name: string; says: string }>; onPick: (key: string) => void; onClose: () => void }) {
  return (
    <Pop anchor={anchor} title={title} sub={sub} onClose={onClose} width={340}>
      <div className="bw kpop">
        {choices.length === 0 ? <p className="pop-w">The step has all of them.</p> : (
          <ul className="pick tall">{choices.map((c, i) => (
            <li key={c.key}><button type="button" data-first={i === 0 || undefined} onClick={() => { onPick(c.key); onClose(); }}>{c.name}<small>{c.says}</small></button></li>
          ))}</ul>
        )}
      </div>
    </Pop>
  );
}

type Props = {
  workspace: Doc<'workspace'>; workflowTitle: string; marked: Marked; steps: Step[]; n: number; books: Array<Named & { purpose?: string }>; workflows: Named[];
  editable: boolean; onChange: (next: Step) => void; onMove: (by: -1 | 1) => void; onRemove: () => void; onClose: () => void;
  /** Said beside the step's number, such as "Changed from default". */
  tag?: ReactNode;
  /** The step's history and its way back to the default. */
  foot?: ReactNode;
  /** A step of a mode can be set to run on the person's comments instead of in order. */
  mode?: boolean;
};

export function StepPanel({ workspace, workflowTitle, marked, steps, n, books, workflows, editable: canEdit, onChange, onMove, onRemove, onClose, tag, foot, mode }: Props) {
  const { step, mark, was } = marked;
  const editable = canEdit && mark !== 'removed';
  const [sent, setSent] = useState(false);
  const [adding, setAdding] = useState<{ what: 'brand' | 'book' | 'call'; el: HTMLElement } | null>(null);
  const [writing, setWriting] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const set = (patch: Partial<Step>) => onChange({ ...step, ...patch });
  const at = steps.findIndex((s) => s.id === step.id);
  const earlier = steps.slice(0, at);
  const back = step.backTo ? steps.find((s) => s.id === step.backTo) : undefined;
  const agent = step.kind === 'agent' || step.kind === 'check';
  const reads = readsOf(step);
  const called = new Set(reads.filter((k) => (step.instructions ?? '').includes(`{brand.${k}}`)));
  const follows = playbooksOf(step);
  const writes = step.writes ?? [];
  const insert = (key: string) => {
    const el = area.current;
    const words = step.instructions ?? '';
    const from = el ? el.selectionStart : words.length;
    const to = el ? el.selectionEnd : words.length;
    set({ instructions: `${words.slice(0, from)}{brand.${key}}${words.slice(to)}` });
  };
  const take = (kind: 'brand' | 'book', key: string) => {
    if (kind === 'book') return set({ playbooks: follows.filter((k) => k !== key), uses: undefined });
    set({ reads: (step.reads ?? []).filter((k) => k !== key), ...(called.has(key) ? { instructions: (step.instructions ?? '').split(`{brand.${key}}`).join(knowledge(key)!.name.toLowerCase()) } : {}) });
  };

  return (
    <div className="bw side-in">
      <div className="side-h">
        <div className="mono"><KindMark kind={step.kind} />Step {n} of {steps.length} · {KINDS[step.kind].name}<span className="grow" />{tag}
          <button type="button" className="w-x" onClick={onClose} aria-label="Back to the workflow"><Icon svg={W.x} /></button></div>
        {editable
          ? <><input className="h2in" aria-label="Title" value={step.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} />
            <input className="sayin" aria-label="What it does, in one line" value={step.says} maxLength={300} onChange={(e) => set({ says: e.target.value })} /></>
          : <><h2 tabIndex={-1}>{step.title}</h2><p>{step.says}</p></>}
      </div>
      <div className="side-b">
        {mark === 'added' && <p className="wf-note">The agent proposes adding this step.</p>}
        {mark === 'removed' && <p className="wf-note">The agent proposes taking this step out.</p>}
        {mark === 'moved' && <p className="wf-note">The agent proposes moving this step.</p>}
        {mark === 'changed' && was && <p className="wf-note">The agent proposes changing its {joined(changedFields(was, step))}.</p>}
        {editable && <><h5>Kind</h5><Combobox label="Kind" value={step.kind} onChange={(v) => onChange(withKind(step, v as StepKind, steps))} choices={KIND_CHOICES} /></>}

        {(agent || reads.length > 0) && (
          <>
            <h5>Reads from Brand{editable && <button type="button" className="lk" onClick={(e) => setAdding({ what: 'brand', el: e.currentTarget })}>Add</button>}</h5>
            <div className="kcs"><Chips workspace={workspace} brand={reads} onRemove={editable ? take : undefined} empty="Nothing yet." /></div>
          </>
        )}
        {(agent || follows.length > 0) && (
          <>
            <h5>Follows these playbooks{editable && <button type="button" className="lk" onClick={(e) => setAdding({ what: 'book', el: e.currentTarget })}>Add</button>}</h5>
            <div className="kcs"><Chips workspace={workspace} books={agent ? [...follows, ...ALWAYS_BOOKS.filter((k) => !follows.includes(k))] : follows} onRemove={editable ? take : undefined} empty="None." /></div>
            {agent && <p className="mono hint">The last two are sent with every agent step and cannot be taken off.</p>}
          </>
        )}
        <StepSkills step={step} editable={editable} onRemove={(key) => set({ skills: (step.skills ?? []).filter((k) => k !== key) })} />
        {agent && (
          <>
            <h5>Instructions
              {editable && <button type="button" className="lk" onClick={() => setWriting(!writing)}>{writing ? 'Done' : 'Edit'}</button>}
              <button type="button" className="lk" onClick={() => setSent(!sent)}>{sent ? 'Hide what the agent gets' : 'See exactly what the agent gets'}</button></h5>
            {editable && writing ? (
              <>
                <textarea ref={area} className="nin instr-in" rows={10} value={step.instructions ?? ''} maxLength={20000} onChange={(e) => set({ instructions: e.target.value })} />
                <p className="mono hint">A call to brand knowledge is written {'{brand.voice}'}. <button type="button" className="lk" onClick={(e) => setAdding({ what: 'call', el: e.currentTarget })}>Put one in where the cursor is</button></p>
              </>
            ) : <Told workspace={workspace} text={step.instructions ?? ''} />}
            {mark === 'changed' && was?.instructions && was.instructions !== step.instructions && <><h5>What it was told before</h5><div className="instr was">{was.instructions}</div></>}
            {sent && <Sent title={workflowTitle} steps={steps} step={step} />}
            {mode && (editable || step.on) && (
              <>
                <h5>When it runs</h5>
                {editable
                  ? <Combobox label="When it runs" value={step.on ?? ''} onChange={(v) => set({ on: v === 'comments' ? 'comments' : undefined })} choices={[{ value: '', label: 'In order, with the other steps' }, { value: 'comments', label: 'Each time you press Act on your comments' }]} />
                  : <p className="say">Each time you press Act on your comments. It is off the line: the steps before and after it do not wait for it.</p>}
                {step.on === 'comments' && <p className="mono hint">It gets {'{comments}'} and {'{answers}'}: every comment waiting, and your answers to the questions.</p>}
              </>
            )}
            <h5>Model and effort</h5>
            <ModelPick workspace={workspace} step={step} editable={editable} onChange={(model) => set({ model: model ?? undefined })} />
          </>
        )}

        {step.kind === 'you' && (
          <>
            <h5>What you are asked</h5>
            {editable
              ? <textarea className="nin instr-in" rows={3} value={step.ask?.asks ?? ''} maxLength={2000} onChange={(e) => set({ ask: { asks: e.target.value, answeredBy: step.ask?.answeredBy ?? [] } })} />
              : <div className="instr">{step.ask?.asks}</div>}
            {step.ask && step.ask.answeredBy.length > 0 && <><h5>Answered by</h5><p className="mono">{step.ask.answeredBy.join(', ')}</p></>}
          </>
        )}
        {step.kind === 'check' && (editable ? (
          <>
            <h5>Sends back to</h5>
            <Combobox label="Sends back to" value={step.backTo ?? ''} onChange={(v) => set({ backTo: v || undefined })}
              choices={earlier.length ? earlier.map((s) => ({ value: s.id, label: s.title })) : [{ value: '', label: 'No step before it' }]} />
            <h5>How often</h5>
            <Combobox label="How often" value={String(step.tries ?? 2)} onChange={(v) => set({ tries: Number(v) })} choices={TRIES} />
          </>
        ) : back && <><h5>Sends back to</h5><p className="mono">“{back.title}”, {triesLabel(step.tries ?? 1)}</p></>)}
        {step.kind === 'workflow' && (
          <>
            <h5>Runs</h5>
            {editable
              ? <Combobox label="Runs" value={step.workflow ?? ''} onChange={(v) => set({ workflow: v || undefined })}
                choices={[{ value: '', label: 'Pick a workflow' }, { value: 'by-format', label: 'The making workflow that fits each piece' }, ...workflows.map((w) => ({ value: w.key, label: w.title }))]} />
              : step.workflow === 'by-format' ? <p className="mono">The making workflow that fits each piece</p>
              : step.workflow ? <button type="button" className="pickb" onClick={() => go('workflow', step.workflow!)}>{nameOf(workflows, step.workflow)}<span>open it</span><Icon svg={W.chev} /></button> : null}
          </>
        )}
        {step.kind === 'studio' && step.action && <><h5>What the studio runs</h5><p className="mono">{step.action.op}</p></>}

        {(writes.length > 0 || editable) && (
          <>
            <h5>Adds to{editable && writes.length < 8 && <button type="button" className="lk" onClick={() => set({ writes: [...writes, { what: 'What it adds', to: 'studio' }] })}>Add</button>}</h5>
            <ul className="writes">
              {writes.map((w, i) => (editable ? (
                <li key={i} className="ed">
                  <input className="nin" aria-label="What it adds" value={w.what} maxLength={120} onChange={(e) => set({ writes: writes.map((x, j) => (j === i ? { ...x, what: e.target.value } : x)) })} />
                  <Combobox label="Where it goes" value={w.to} onChange={(v) => set({ writes: writes.map((x, j) => (j === i ? { ...x, to: v } : x)) })} choices={PLACES} />
                  <button type="button" className="w-x" aria-label="Take this off" onClick={() => set({ writes: writes.filter((_, j) => j !== i) })}><Icon svg={W.x} /></button>
                </li>
              ) : <li key={i}><Icon svg={W.out} />{w.what}<span>to {placeName(w.to)}</span></li>))}
              {!writes.length && <li><span>Nothing said yet.</span></li>}
            </ul>
          </>
        )}

        {editable ? (
          <>
            <h5>Moves the piece to</h5>
            <Combobox label="Stage" value={step.stage ?? ''} onChange={(v) => set({ stage: (v || undefined) as Step['stage'] })} choices={STAGE_CHOICES} />
            <h5>Shows in Studio under</h5>
            <Combobox label="Studio view" value={step.view ?? ''} onChange={(v) => set({ view: (v || undefined) as Step['view'] })} choices={VIEW_CHOICES} />
          </>
        ) : step.stage ? <><h5>Stage</h5><p className="mono">Moves the piece to {STAGE_LABEL[step.stage]} when it starts.</p></> : null}
      </div>
      <div className="side-f">
        {foot}
        {editable && (
          <span className="moves">
            <button type="button" className="btn sm" disabled={at <= 0} onClick={() => onMove(-1)}>Up</button>
            <button type="button" className="btn sm" disabled={at >= steps.length - 1} onClick={() => onMove(1)}>Down</button>
            <button type="button" className="lk" disabled={steps.length <= 1} onClick={onRemove}>Remove</button>
          </span>
        )}
      </div>
      {adding?.what === 'brand' && <AddFrom anchor={adding.el} title="Read from Brand" sub="The step is told to read it, and the chip opens it." onClose={() => setAdding(null)}
        choices={KNOWLEDGE.filter((k) => !reads.includes(k.key)).map((k) => ({ key: k.key, name: k.name, says: k.says }))} onPick={(key) => set({ reads: [...(step.reads ?? []), key] })} />}
      {adding?.what === 'call' && <AddFrom anchor={adding.el} title="Call brand knowledge" sub="Goes into the words where the cursor is." onClose={() => setAdding(null)}
        choices={KNOWLEDGE.map((k) => ({ key: k.key, name: k.name, says: k.says }))} onPick={insert} />}
      {adding?.what === 'book' && <AddFrom anchor={adding.el} title="Follow a playbook" sub="The agent reads the whole playbook before it starts." onClose={() => setAdding(null)}
        choices={books.filter((b) => !follows.includes(b.key)).map((b) => ({ key: b.key, name: b.title, says: b.purpose ?? '' }))} onPick={(key) => set({ playbooks: [...follows, key], uses: undefined })} />}
    </div>
  );
}
