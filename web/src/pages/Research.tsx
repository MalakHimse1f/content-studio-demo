// What is left of the Research page: the source card, the tools reading needs, the list of research runs and the
// way to start one. Sources read now live in Brand; the runs and the starter live on the Workflows page.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { count } from '../research/format.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { useTools } from '../research/useTools.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { workflowsFor } from '@studio/shared/workflows';
import { useStudio } from '../lib/store.ts';
import { Combobox } from '../ui/Combobox.tsx';
import { deepStatus, deepWords, progressOf } from '../workflows/live.ts';
import { startsElsewhere, StartRun } from '../workflows/StartRun.tsx';
import { Command } from './AgentCards.tsx';

export const where = (source: Doc<'capture'>) => (source.data.platform === 'web' ? 'Web' : PLATFORM_LABEL[source.data.platform]);

function Card({ source, index }: { source: Doc<'capture'>; index: number }) {
  const c = source.data;
  const times = timesUsual(c);
  const state = c.status === 'reading' ? c.step || 'Reading' : c.status === 'blocked' ? 'Couldn’t read it' : c.status === 'partial' ? 'Partly read' : c.analysis ? 'Broken down' : '';
  return (
    <button type="button" className={`scard ${c.status}`} style={{ ['--d' as string]: index }} onClick={() => go('research', source.id)}>
      <Thumb source={source} />
      {times !== null && times >= 1.5 && <i className="times">{times}× usual</i>}
      <b>{nameOf(source)}</b>
      <small>{[c.account, where(source), c.stats.views !== null ? `${count(c.stats.views)} views` : ''].filter(Boolean).join(' · ')}</small>
      {state && <em role={c.status === 'reading' ? 'status' : undefined}>{state}</em>}
    </button>
  );
}

export function Setup() {
  const { tools, check, install, installing } = useTools();
  if (!tools) return null;
  return (
    <>
      {tools.fix.length > 0 && (
        <div className="agbox">
          <b>Reading needs {tools.fix.map((f) => f.what).join(' and ')}</b>
          <span>Free programs. Run this in a terminal, then check again.</span>
          {tools.fix.map((f) => <Command key={f.what} text={f.command} />)}
          <div className="r2"><button type="button" className="btn sm" onClick={check}>Check again</button></div>
        </div>
      )}
      {(tools.transcription === 'missing' || installing) && (
        <div className="hint" role={installing ? 'status' : undefined}>
          <span>{installing ? 'Setting up speech-to-text. A few minutes.' : 'Videos without captions come without a transcript until speech-to-text is set up. About 300 MB, on this computer.'}</span>
          {installing ? <i className="bar-load" /> : <button type="button" className="btn sm" onClick={install}>Set up speech-to-text</button>}
        </div>
      )}
    </>
  );
}

/** The research runs here, newest first: each with how it stands, opening its run. */
export function Runs({ workspace }: { workspace: Doc<'workspace'> }) {
  const runs = useDocs('workflowRun', workspace.id).filter((r) => r.workspaceId === workspace.id && !r.data.target.projectId && !r.data.parent)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [all, setAll] = useState(false);
  const docs = useStudio((s) => s.docs);
  const find = (id: string) => docs.get(id);
  if (!runs.length) return null;
  const shown = all ? runs : runs.slice(0, 5);
  return (
    <section className="bl-g run-list">
      <h2 className="bl-gh"><b>Research runs</b>{runs.length}{runs.length > 5 && <button type="button" onClick={() => setAll(!all)} aria-expanded={all}>{all ? 'Fewer' : 'Show all'}</button>}</h2>
      {shown.map((r) => {
        const { over, all: count } = progressOf(r.data);
        // A run it started that waits on the person makes this one wait on them too.
        const status = deepStatus(r, find);
        const live = status === 'running' || status === 'waiting';
        return (
          <button type="button" key={r.id} className={`irow run-row s-${status}`} onClick={() => go('run', r.id)}>
            <span className={`fi${status === 'running' ? ' working' : ''}`}><Icon svg={IC.flow} /></span>
            <span><b>{r.data.title}</b><small>{deepWords(r, find)} · {over} of {count} steps · {ago(r.createdAt)}</small></span>
            <i className={`tag${live ? ' f' : ''}${status === 'failed' ? ' run-failed' : ''}`}>{status === 'waiting' ? 'Waiting for you' : status === 'running' ? 'Running' : status === 'done' ? 'Done' : status === 'failed' ? 'Failed' : 'Stopped'}</i>
          </button>
        );
      })}
    </section>
  );
}

/** Starts any research workflow from here: Idea to post first, then the rest, and the brand's own. */
export function Starter({ workspace }: { workspace: Doc<'workspace'> }) {
  const docs = useDocs('workflow', workspace.id);
  const research = workflowsFor(docs, workspace.id).filter((w) => w.shelf === 'research' && !startsElsewhere(w.key))
    .sort((a, b) => Number(b.key === 'idea-to-post') - Number(a.key === 'idea-to-post'));
  const [key, setKey] = useState('idea-to-post');
  const workflow = research.find((w) => w.key === key) ?? research[0];
  if (!workflow) return null;
  return (
    <section className="run-starter" aria-label="Start research">
      <div className="run-starter-h">
        <b>Start research</b>
        <Combobox label="Which workflow" value={workflow.key} onChange={(v) => v && setKey(v)} choices={research.map((w) => ({ value: w.key, label: w.title }))} />
        <button type="button" className="lk" onClick={() => go('workflow', workflow.key)}>See its steps</button>
        <span className="kr-say">{workflow.purpose}</span>
      </div>
      <StartRun key={workflow.key} workspace={workspace} workflow={workflow} />
    </section>
  );
}
