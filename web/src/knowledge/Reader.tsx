// A note read in full beside the grid: all of its words, where it came from, and what it would change.
import { useEffect, useRef } from 'react';

import type { Doc } from '@studio/shared/domain';
import { ago } from '../lib/format.ts';
import { go, goToPlace, swap } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { copy } from '../studio/versions.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { savedBy, topicName, useScope, VOICE_NAME, webSource, type Note } from './about.ts';
import { Title } from './Card.tsx';
import { useDecision } from './decide.ts';

const NARROW = '(max-width: 1050px)';

export function Reader({ note, workspace }: { note: Note; workspace: Doc<'workspace'> }) {
  const scope = useScope()(note);
  const idea = useStudio((s) => (note.data.conceptId ? s.docs.get(note.data.conceptId) : undefined)) as Doc<'concept'> | undefined;
  const thread = useStudio((s) => (note.data.threadId ? s.docs.get(note.data.threadId) : undefined)) as Doc<'thread'> | undefined;
  const { old, stale, changed, reread, sending, decide, keepWords } = useDecision(note, workspace.id);
  const box = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = () => {
    swap('knowledge');
    // Back to the card it was opened from.
    setTimeout(() => document.querySelector<HTMLElement>(`.ncard[data-note="${note.id}"] h3 button`)?.focus({ preventScroll: true }), 30);
  };
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, [note.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('.modal')) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      // Over the page it keeps the focus; beside it, the page stays reachable.
      if (e.key !== 'Tab' || !matchMedia(NARROW).matches) return;
      const stops = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]')];
      const next = stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1);
      e.preventDefault();
      stops.at(next % stops.length)?.focus();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const url = webSource(note.data.source);
  const who = savedBy(note);
  const answered = (keep: boolean) => void decide(keep).then((done) => done && swap('knowledge'));
  return (
    <>
      <div className="kr-veil" onClick={close} />
      <aside className="right kr" aria-label="Note" ref={box}>
        <div className="kr-h">
          <span>{topicName(note.data.topic)} · {scope}</span>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close"><Icon svg={IC.x} /></button>
        </div>
        <div className="kr-b" key={note.id}>
          <h2 tabIndex={-1} ref={heading}><Title note={note} /></h2>
          {note.data.titling === 'queued' && <p className="kr-say">Title queued</p>}
          {note.data.titling === 'failed' && <p className="kr-say">Couldn’t write a title</p>}
          {note.data.proposed && old ? (
            <>
              <h5>Current note</h5><p className="kr-was">{old.data.text}</p>
              <h5>Suggested note</h5><p className="kr-t">{note.data.text}</p>
            </>
          ) : <p className="kr-t">{note.data.text}</p>}
          {note.data.proposed && <p className="kr-say">{stale ? 'The saved note changed. Discard this suggestion to continue.' : 'Suggested after reading the web, so check it.'}</p>}
          {note.data.proposed && changed && <div className="kf-moved" role="alert"><p>This suggestion changed while it was open. These are the new words.</p><div className="kf-a"><button type="button" className="btn sm" onClick={reread}>I’ve read them</button></div></div>}
          {note.data.original && note.data.original.trim() !== note.data.text.trim() && <><h5>In the original words</h5><p className="kr-was">{note.data.original}</p></>}
          {note.data.voiceKind && <><h5>Voice</h5><p>{VOICE_NAME[note.data.voiceKind]}</p></>}
          {note.data.source && <><h5>Source</h5><p>{url ? <a className="lk" href={url.href} target="_blank" rel="noopener noreferrer">{note.data.source}</a> : note.data.source}</p></>}
          {idea && <><h5>Learned from turning down</h5><p><button type="button" className="lk" onClick={() => go('backlog', idea.id)}>{idea.data.title}</button></p></>}
          <p className="kr-say">{who ? `${who} · ` : ''}{ago(note.createdAt)}</p>
        </div>
        <div className="kr-f">
          {thread && <button type="button" className="lk" onClick={() => goToPlace(thread.data.place)}>Go to where it was saved</button>}
          {note.data.proposed ? (
            <>
              <button type="button" className="btn sm" disabled={sending || changed} onClick={() => answered(false)}>Discard</button>
              <button type="button" className="btn sm pri" disabled={sending || stale || changed} onClick={() => answered(true)}>{keepWords}</button>
            </>
          ) : <button type="button" className="btn sm" onClick={() => void copy(note.data.text, 'Copied the note')}><Icon svg={IC.copy} />Copy note</button>}
        </div>
      </aside>
    </>
  );
}
