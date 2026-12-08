// Starting a research workflow by hand: from the Research page, or from the workflow's own page. It asks for what the
// workflow needs (a peer, an account, a source, a few words), and who does it. Generate ideas and Idea to post open
// the Generate ideas popover instead, where the kinds of posts and the steering are chosen.
import { useState, type FormEvent } from 'react';

import type { Doc, Input } from '@studio/shared/domain';
import type { WorkflowInForce } from '@studio/shared/workflows';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { openGenerate } from '../backlog/Generate.tsx';
import { useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';

/** Research workflows that start from the thing they work on, with words only that place has. */
const ELSEWHERE: Record<string, string> = {
  'try-playbook': 'a style, on How things get made', 'recheck-ideas': 'the strategy, once a change is applied', 'style-from-example': 'How things get made, with the example',
};
/** The workflows that start with Generate ideas, chosen in its popover. */
const IDEAS = new Set(['generate-ideas', 'idea-to-post']);
const ASKED: ReadonlySet<Input['type']> = new Set(['text', 'count', 'peer', 'account', 'source']);

/** Whether a research workflow can be started here, and where it starts otherwise. */
export const startsElsewhere = (key: string) => ELSEWHERE[key] ?? null;

export function StartRun({ workspace, workflow, place = 'research' }: { workspace: Doc<'workspace'>; workflow: WorkflowInForce; place?: string }) {
  const [choice, setChoice] = useChoice(workspace.id, place);
  const peers = useDocs('peer', workspace.id).filter((p) => p.workspaceId === workspace.id);
  const accounts = useDocs('account', workspace.id).filter((a) => a.workspaceId === workspace.id);
  const sources = useDocs('capture', workspace.id).filter((c) => c.workspaceId === workspace.id && c.data.status !== 'blocked');
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const elsewhere = startsElsewhere(workflow.key);
  if (workflow.shelf !== 'research') return null;
  if (elsewhere) return <p className="kr-say">Start it from {elsewhere}.</p>;

  if (IDEAS.has(workflow.key)) {
    return (
      <div className="run-start">
        <button type="button" className="btn sm pri" onClick={(e) => openGenerate(workspace.id, e.currentTarget, undefined, { chain: workflow.key === 'idea-to-post' })}>
          {workflow.key === 'idea-to-post' ? 'Generate ideas, then make them' : 'Generate ideas'}
        </button>
        <span className="kr-say">You choose the kinds of posts and anything to steer by.</span>
      </div>
    );
  }

  const asked = workflow.inputs.filter((i) => ASKED.has(i.type));
  const missing = asked.filter((i) => i.required && !values[i.key]?.trim());
  const set = (key: string, value: string) => setValues({ ...values, [key]: value });
  const inputs = () => {
    const out: Record<string, unknown> = {};
    for (const i of asked) {
      const value = values[i.key]?.trim();
      if (!value) continue;
      if (i.type === 'peer') {
        const peer = peers.find((p) => p.id === value);
        Object.assign(out, { peer: peer?.data.name ?? '', peerId: value });
      } else if (i.type === 'account') {
        const account = accounts.find((a) => a.id === value);
        Object.assign(out, { account: account?.data.name ?? '', accountId: value, person: account?.data.type === 'person' });
      } else if (i.type === 'source') Object.assign(out, { source: value, sourceId: value });
      else out[i.key] = i.type === 'count' ? Number(value) : value;
    }
    return { brand: workspace.data.name, site: workspace.data.website.trim(), ...out };
  };
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (busy || missing.length || !choice.provider) return;
    setBusy(true);
    op<{ id: string }>('run_start', {
      workspaceId: workspace.id, key: workflow.key, inputs: inputs(), place, label: workflow.title,
      provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined,
    }, workspace.id)
      .then((run) => { setValues({}); toast(`Started “${workflow.title}”.`); go('run', run.id); })
      .catch(failed)
      .finally(() => setBusy(false));
  };
  const pick = (i: Input, list: Array<{ value: string; label: string }>, none: string) => (
    <label key={i.key}><span>{i.label}</span>
      {list.length ? <Combobox label={i.label} value={values[i.key] ?? ''} onChange={(v) => set(i.key, v)} choices={[{ value: '', label: `Pick one${i.required ? '' : ' (optional)'}` }, ...list]} />
        : <small className="kr-say">{none}</small>}
    </label>
  );
  return (
    <form className="kform run-start" onSubmit={start}>
      {asked.map((i) => {
        if (i.type === 'peer') return pick(i, peers.map((p) => ({ value: p.id, label: p.data.name })), 'No competitors or creators saved yet.');
        if (i.type === 'account') return pick(i, accounts.map((a) => ({ value: a.id, label: a.data.name })), 'No accounts saved yet.');
        if (i.type === 'source') return pick(i, sources.map((c) => ({ value: c.id, label: c.data.title || c.data.url })), 'Nothing read yet.');
        return (
          <label key={i.key}><span>{i.label}{i.required ? '' : ', optional'}</span>
            {i.type === 'count'
              ? <input className="nin" type="number" min={1} max={20} value={values[i.key] ?? ''} onChange={(e) => set(i.key, e.target.value)} />
              : <textarea className="nin" rows={2} maxLength={600} value={values[i.key] ?? ''} onChange={(e) => set(i.key, e.target.value)} />}
          </label>
        );
      })}
      <div className="run-start-go">
        <AgentPicker choice={choice} onChange={setChoice} />
        <button className="btn sm pri" disabled={busy || missing.length > 0 || !choice.provider}>{busy ? 'Starting' : 'Start'}</button>
      </div>
    </form>
  );
}
