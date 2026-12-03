// The research library: paste a link and it is read all the way through, in front of you.
import { useRef, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';
import { useTask } from '../lib/ask.ts';
import { op, upload } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { findSources } from '../lib/tasks.ts';
import { count } from '../research/format.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { useTools } from '../research/useTools.ts';
import { failed } from '../shell/Toasts.tsx';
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

export function Research({ workspace }: { workspace: Doc<'workspace'> }) {
  const sources = useDocs('capture', workspace.id).slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const [url, setUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [adding, setAdding] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const task = useTask(workspace.id, 'research');
  const find = findSources(workspace);

  const read = (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    op('capture_url', { url: url.trim() }, workspace.id).then(() => setUrl('')).catch(failed).finally(() => setSending(false));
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
        <button className="btn pri" disabled={sending || url.trim().length < 4}>{sending ? 'Starting' : 'Read it'}</button>
        <button type="button" className="lk" disabled={adding} onClick={() => picker.current?.click()}>{adding ? 'Adding' : 'Add a video or screenshot'}</button>
        <input ref={picker} type="file" hidden accept="video/*,image/*,audio/*,.pdf" onChange={(e) => { const file = e.target.files?.[0]; if (file) add(file); e.target.value = ''; }} />
      </form>
      <Setup />
      {sources.length ? (
        <div className="sgrid">{sources.map((s, i) => <Card key={s.id} source={s} index={Math.min(i, 12)} />)}</div>
      ) : (
        <div className="nextup">
          <div><b>Nothing read yet</b><span>Paste a link above, or have an agent go looking.</span></div>
          <button type="button" className="btn pri" disabled={!task.ready || task.busy} onClick={() => task.run(find.label, find.text)}>{find.label}</button>
        </div>
      )}
    </div>
  );
}
