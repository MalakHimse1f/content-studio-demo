// The research library: paste a link and it is read all the way through, in front of you.
import { useRef, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';
import { useTask } from '../lib/ask.ts';
import { op, upload } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { findSources } from '../lib/tasks.ts';
import { count } from '../research/format.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { useTools } from '../research/useTools.ts';
import { failed, toast } from '../shell/Toasts.tsx';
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

function Setup() {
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
function Runs({ workspace }: { workspace: Doc<'workspace'> }) {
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
function Starter({ workspace }: { workspace: Doc<'workspace'> }) {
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

export function Research({ workspace }: { workspace: Doc<'workspace'> }) {
  const all = useDocs('capture', workspace.id).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sources = all.filter((s) => s.data.status !== 'blocked');
  const unread = all.filter((s) => s.data.status === 'blocked');
  const formats = useDocs('recipe', workspace.id).slice().reverse();
  const [showUnread, setShowUnread] = useState(false);
  const [url, setUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const task = useTask(workspace.id, 'research');
  const find = findSources(workspace);

  const read = (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    op<{ id: string; existing?: boolean }>('capture_url', { url: url.trim() }, workspace.id)
      .then((found) => {
        setUrl('');
        if (found.existing) {
          toast('Already read. Here it is.');
          go('research', found.id);
        }
      })
      .catch(failed).finally(() => setSending(false));
  };
  const add = (file: File) => {
    setAdding(true);
    upload(file).then((m) => op('capture_import', { media: m.id, title: file.name }, workspace.id)).catch(failed).finally(() => setAdding(false));
  };

  return (
    <div className="doc-in">
      <div className="pg-h"><div><h1>Research</h1><p className="doc-l">Posts, videos and pages worth learning from.</p></div></div>
      <form className="readbox" onSubmit={read}>
        <input className="nin" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a link to a post, video or page" aria-label="Link to read" inputMode="url" />
        <button type="button" className="lk" disabled={adding} onClick={() => picker.current?.click()}>{adding ? 'Adding' : 'Add a video or screenshot'}</button>
        <button className="btn pri" disabled={sending || url.trim().length < 4}>{sending ? 'Starting' : 'Read it'}</button>
        <input ref={picker} type="file" hidden accept="video/*,image/*,audio/*,.pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) add(file); e.target.value = ''; }} />
      </form>
      <Setup />
      <Starter workspace={workspace} />
      <Runs workspace={workspace} />
      {formats.length > 0 && (
        <section className="bl-g">
          <h2 className="bl-gh"><b>Formats</b>{formats.length}</h2>
          {formats.map((f) => (
            <button type="button" key={f.id} className="irow" onClick={() => go('research', f.id)}>
              <span className="fi"><Icon svg={formatIcon(f.data.format)} /></span>
              <span><b>{f.data.name}</b><small>{f.data.summary}</small></span>
              <i className="tag">{f.data.captureIds.length} examples</i>
            </button>
          ))}
        </section>
      )}
      {all.length === 0 && (
        <div className="nextup">
          <div><b>Nothing read yet</b><span>Paste a link above, or have an agent go looking.</span></div>
          <button type="button" className="btn pri" disabled={!task.ready || task.busy} onClick={() => task.run(find)}>{find.label}</button>
        </div>
      )}
      {sources.length > 0 && <div className="sgrid">{sources.map((s, i) => <Card key={s.id} source={s} index={Math.min(i, 12)} />)}</div>}
      {unread.length > 0 && (
        <section className="bl-g">
          <h2 className="bl-gh"><b>Couldn’t read</b>{unread.length}<button type="button" onClick={() => setShowUnread(!showUnread)} aria-expanded={showUnread}>{showUnread ? 'Hide' : 'Show'}</button></h2>
          {showUnread && <div className="sgrid">{unread.map((s) => <Card key={s.id} source={s} index={0} />)}</div>}
        </section>
      )}
    </div>
  );
}
