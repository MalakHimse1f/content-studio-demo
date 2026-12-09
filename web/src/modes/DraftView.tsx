// A draft of a new workflow: what the agent took from what was shown, and its steps against the workflow it
// started from. Nothing is in force until the person saves it.
import { RolesEditor } from '../workflows/Roles.tsx';
import { useState } from 'react';

import type { Doc, Step } from '@studio/shared/domain';
import { readsOf } from '@studio/shared/knowledge';
import type { WorkflowInForce } from '@studio/shared/workflows';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { KindMark } from '../workflows/Flow.tsx';
import { Chips } from '../workflows/Know.tsx';
import { KINDS } from '../workflows/layout.ts';
import { changedFields, joined, proposalView } from '../workflows/proposal.ts';
import { SHELF_NAME } from '../workflows/shelf.ts';

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const MARK: Record<string, string> = { added: 'New', changed: 'Changed', moved: 'Moved' };

export function DraftView({ workspace, draft, all, others, onShow }: { workspace: Doc<'workspace'>; draft: Doc<'workflow'>; all: WorkflowInForce[]; others: Doc<'workflow'>[]; onShow: (key: string) => void }) {
  const source = draft.data.from ? all.find((w) => w.key === draft.data.from!.key) : undefined;
  const marked = (source ? proposalView(source.steps, draft.data.steps) : draft.data.steps.map((step: Step) => ({ step, mark: 'added' as const, was: undefined as Step | undefined }))).filter((m) => m.mark !== 'removed');
  const removed = source ? source.steps.filter((s) => !draft.data.steps.some((d) => d.id === s.id)) : [];
  const [keep, setKeep] = useState(draft.data.learned.length > 0);
  // A way of making a whole piece is a format: the draft carries its other half, what makes it work.
  const session = useDocs('breakdown', workspace.id).find((b) => b.data.draftKey === draft.data.key && !b.data.outcome);
  const half = draft.data.shelf === 'making' && !draft.data.inputs.some((i) => i.required) ? session?.data.format ?? null : null;
  const isFormat = draft.data.shelf === 'making' && !draft.data.inputs.some((i) => i.required);
  const study = useDocs('formatStudy', workspace.id).find((s) => s.id === session?.data.studyId);
  const waiting = useDocs('concept', workspace.id).filter((c) => study && c.data.studyId === study.id && c.data.status !== 'rejected');
  const [busy, setBusy] = useState(false);
  const [dropping, setDropping] = useState(false);
  const count = (mark: string) => marked.filter((m) => m.mark === mark).length;
  const summary = source
    ? [count('changed') && `${counted(count('changed'), 'step')} changed`, count('added') && `${count('added')} new`, removed.length && `${removed.length} taken out`].filter(Boolean).join(', ') || 'The same steps'
    : counted(marked.length, 'step');
  const save = () => {
    setBusy(true);
    op<{ rev: number }>('workflow_save', { workspaceId: workspace.id, key: draft.data.key, rev: draft.rev, changeNote: 'Made from a prompt' }, workspace.id)
      .then(async (saved) => {
        if (keep) await op('note_save', { workspaceId: workspace.id, topic: 'process', title: `Learned for “${draft.data.title}”`.slice(0, 80), text: draft.data.learned.join(' ').slice(0, 1500) }, workspace.id).catch(failed);
        toast(isFormat ? `Saved the format, both halves, for ${workspace.data.name} only.${waiting.length ? ` ${waiting.length === 1 ? 'The idea' : `${waiting.length} ideas`} waiting on it ${waiting.length === 1 ? 'is' : 'are'} ready now.` : ''}` : `Saved as yours, v${saved.rev}, for ${workspace.data.name} only. It shows in ${SHELF_NAME[draft.data.shelf]}.`);
        // A study started from an idea lands back on that idea.
        if (isFormat && study?.data.fromConceptId) go('deck', study.data.fromConceptId);
        else go(isFormat ? 'format' : 'workflow', draft.data.key);
      })
      .catch((error) => { setBusy(false); failed(error); });
  };
  const drop = () => {
    setBusy(true);
    op('workflow_remove', { workspaceId: workspace.id, key: draft.data.key }, workspace.id).then(() => { toast('Draft thrown away.'); onShow(''); }).catch(failed).finally(() => setBusy(false));
  };
  return (
    <>
      <div className="under">
        <div className="under-t"><span className="tag">Draft, not saved</span><span className="mono">{SHELF_NAME[draft.data.shelf]} · drafted {ago(draft.updatedAt)} by {draft.updatedBy}</span></div>
        <h3>{draft.data.title}</h3>
        <p className="under-p">{draft.data.purpose}{source ? ` Started from “${source.title}”.` : ''}</p>
        {isFormat && (
          <div className="draft-half">
            <h4>What makes it work<span className="mono">{half?.kind ? ` ${half.kind.replace(/_/g, ' ')}` : ''}</span></h4>
            {half?.works ? <p className="under-p">{half.works}</p> : <p className="under-p">The agent did not say. You can add it on the format’s page after saving.</p>}
            {half?.why && <><h4>{session?.data.sources.length ? 'Why we think it performed' : 'Why this usually works'}</h4><p className="under-p">{half.why}</p></>}
            {half && half.shape.length > 0 && <ol className="skeleton">{half.shape.map((s, i) => <li key={i}><small>{s.when || i + 1}</small><p>{s.what}</p></li>)}</ol>}
            {waiting.length > 0 && <p className="under-p"><b>{waiting.length === 1 ? '1 idea is' : `${waiting.length} ideas are`} waiting on this format.</b> Saving makes {waiting.length === 1 ? 'it' : 'them'} ready, and the kept ones become pieces.</p>}
          </div>
        )}
        {(draft.data.roles ?? []).length > 0 && <RolesEditor roles={draft.data.roles} editable={false} />}
        <h4>What the agent took from what you showed</h4>
        {draft.data.learned.length ? <ul>{draft.data.learned.map((l) => <li key={l}>{l}</li>)}</ul> : <p className="under-p">It did not say.</p>}
        {draft.data.learned.length > 0 && <label><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Also save what it learned to Brand, General notes</label>}
        <div className="w-acts">
          <button type="button" className="btn sm pri" disabled={busy} onClick={save}>{isFormat ? 'Save format' : 'Save workflow'}</button>
          <button type="button" className="btn sm" disabled={busy} onClick={() => go('workflow', draft.data.key)}>Edit steps first</button>
          {dropping ? <><button type="button" className="lk" disabled={busy} onClick={drop}>Yes, throw it away</button><button type="button" className="lk" onClick={() => setDropping(false)}>Keep it</button></>
            : <button type="button" className="lk" onClick={() => setDropping(true)}>Throw away</button>}
          <span className="grow" /><span className="mono">{summary}</span>
        </div>
        {others.length > 0 && <p className="under-o">Other drafts: {others.map((d) => <button type="button" key={d.id} className="lk" onClick={() => onShow(d.data.key)}>{d.data.title}</button>)}</p>}
      </div>
      <div className="mini">
        {marked.map((m, i) => {
          const fields = m.mark === 'changed' && m.was ? changedFields(m.was, m.step) : [];
          const says = m.mark === 'same' && source ? `Same as ${source.title}.` : m.step.says;
          return (
            <div className="mini-i" key={m.step.id}>
              {i > 0 && <span className="mini-a" aria-hidden="true" />}
              <article className={`w-bcard${m.mark === 'same' ? '' : ' fresh'}`} data-drafted={m.step.id}>
                <div className="w-bk"><KindMark kind={m.step.kind} />{KINDS[m.step.kind].name}<span className="grow" />{MARK[m.mark] && <span className={`tag${m.mark === 'added' ? ' ink' : ''}`}>{source ? MARK[m.mark] : `Step ${i + 1}`}</span>}</div>
                <div className="w-bb">
                  <h3>{m.step.title}</h3>
                  <p>{says}</p>
                  {fields.length > 0 && <p className="mono">Changed: {joined(fields)}</p>}
                  {m.mark !== 'same' && m.step.instructions && <details><summary>Instructions</summary><p className="instr">{m.step.instructions}</p></details>}
                  {readsOf(m.step).length > 0 && <div className="rd"><span>Reads</span><Chips workspace={workspace} brand={readsOf(m.step)} max={4} /></div>}
                </div>
              </article>
            </div>
          );
        })}
        {removed.length > 0 && <p className="mono mini-gone">Taken out: {joined(removed.map((s) => s.title))}</p>}
      </div>
    </>
  );
}
