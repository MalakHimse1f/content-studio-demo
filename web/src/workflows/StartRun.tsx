// Starting a workflow by hand: from the Research shelf, or from the workflow's own page. It asks for what the
// workflow needs (a peer, an account, a source, a few words), and who does it. Generate ideas and Idea to post open
// the Generate ideas popover instead, where the kinds of posts and the steering are chosen.
import { useState, type FormEvent } from 'react';

import type { Doc, Input } from '@studio/shared/domain';
import { missingViews, sheetOf } from '@studio/shared/sheets';
import { asksWhoChecks, type WorkflowInForce } from '@studio/shared/workflows';
import { AgentPicker } from '../agent/AgentPicker.tsx';
import { openGenerate } from '../backlog/Generate.tsx';
import { useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Combobox } from '../ui/Combobox.tsx';
import { CheckChoice, useCheckers } from './CheckChoice.tsx';

/** Research workflows that start from the thing they work on, with words only that place has. */
const ELSEWHERE: Record<string, string> = {
  'try-playbook': 'It starts from a playbook: open one on the Playbooks shelf.', 'recheck-ideas': 'It starts from the strategy, once a change is applied.',
  'style-from-example': 'It starts from Study a format, with the example.', 'name-notes': 'It runs by itself whenever a note is saved without a title.',
  'draft-workflow': 'It starts from Study a format or New workflow, on the Workflows page.',
  'set-up-brand': 'It starts when a brand is added, and shows on the setup screen.',
};
/** The workflows that start with Generate ideas, chosen in its popover. */
const IDEAS = new Set(['generate-ideas', 'idea-to-post']);
const ASKED: ReadonlySet<Input['type']> = new Set(['text', 'count', 'peer', 'account', 'source', 'sheet', 'piece']);

/** Whether a research workflow can be started here, and where it starts otherwise. */
export const startsElsewhere = (key: string) => ELSEWHERE[key] ?? null;

export function StartRun({ workspace, workflow, place = 'research' }: { workspace: Doc<'workspace'>; workflow: WorkflowInForce; place?: string }) {
  const [choice, setChoice] = useChoice(workspace.id, place);
  const peers = useDocs('peer', workspace.id).filter((p) => p.workspaceId === workspace.id);
  const accounts = useDocs('account', workspace.id).filter((a) => a.workspaceId === workspace.id);
  const sheets = useDocs('libraryItem', workspace.id).filter((l) => l.workspaceId === workspace.id);
  const pieces = useDocs('project', workspace.id).filter((p) => p.workspaceId === workspace.id);
  const sources = useDocs('capture', workspace.id).filter((c) => c.workspaceId === workspace.id && c.data.status !== 'blocked');
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const checkers = useCheckers();
  const elsewhere = startsElsewhere(workflow.key);
  if (workflow.shelf === 'making') return null;
  if (elsewhere) return <p className="kr-say">{elsewhere}</p>;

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
      else if (i.type === 'sheet') {
        const sheet = sheets.find((l) => l.id === value);
        Object.assign(out, { sheet: sheet?.data.name ?? '', sheetId: value, one: sheet ? sheetOf(sheet.data.kind).one : 'thing', missing: sheet ? missingViews(sheet.data).join(', ') : '', canDraw: false });
      } else if (i.type === 'piece') {
        const piece = pieces.find((p) => p.id === value);
        Object.assign(out, { piece: `the piece “${piece?.data.title ?? ''}” (project ${value})`, pieceId: value });
      }
      else out[i.key] = i.type === 'count' ? Number(value) : value;
    }
    return { brand: workspace.data.name, site: workspace.data.website.trim(), ...out };
  };
  const start = (e: FormEvent) => {
    e.preventDefault();
    if (busy || missing.length || !choice.provider) return;
    setBusy(true);
    // Setup runs on its own page, where what you know can be added while it runs.
    if (workflow.key === 'set-up-brand' || workflow.key === 'fill-missing') {
      const site = String(inputs().site ?? '').trim();
      op('setup_start', { workspaceId: workspace.id, key: workflow.key, ...(site ? { website: site } : {}), provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, workspace.id)
        .then(() => { setValues({}); toast(`Started “${workflow.title}”.`); go('setup'); })
        .catch(failed)
        .finally(() => setBusy(false));
      return;
    }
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
        if (i.type === 'sheet') return pick(i, sheets.map((l) => ({ value: l.id, label: l.data.name })), 'No sheets yet. Add one under Brand, Assets.');
        if (i.type === 'piece') return pick(i, pieces.map((p) => ({ value: p.id, label: p.data.title })), 'No pieces yet.');
        if (i.type === 'source') return pick(i, sources.map((c) => ({ value: c.id, label: c.data.title || c.data.url })), 'Nothing read yet.');
        return (
          <label key={i.key}><span>{i.label}{i.required ? '' : ', optional'}</span>
            {i.type === 'count'
              ? <input className="nin" type="number" min={1} max={20} value={values[i.key] ?? ''} onChange={(e) => set(i.key, e.target.value)} />
              : <textarea className="nin" rows={2} maxLength={600} value={values[i.key] ?? ''} onChange={(e) => set(i.key, e.target.value)} />}
          </label>
        );
      })}
      {asksWhoChecks(workflow.steps) && checkers.length > 1 && (
        <label><span>Who checks the work in this run{workspace.data.checkBy ? '' : '. Until you choose, the agent that made it does'}</span>
          <CheckChoice workspace={workspace} />
        </label>
      )}
      <div className="run-start-go">
        <AgentPicker choice={choice} onChange={setChoice} />
        <button className="btn sm pri" disabled={busy || missing.length > 0 || !choice.provider}>{busy ? 'Starting' : 'Start'}</button>
      </div>
    </form>
  );
}
