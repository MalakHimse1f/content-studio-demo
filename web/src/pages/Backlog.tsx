// Home. It shows the one next thing to do, then every idea: to decide, kept, and turned down.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL, STAGE_LABEL } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';
import { draftStrategy } from '@studio/shared/strategy';
import { Decide } from '../idea/Decide.tsx';
import { FirstAsk } from '../idea/FirstAsk.tsx';
import { Strip } from '../idea/Sketch.tsx';
import { STRENGTH } from '../idea/strength.ts';
import { useTask } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { findIdeas, readSite } from '../lib/tasks.ts';
import { Thumb } from '../research/Thumb.tsx';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';

const made = (c: Doc<'concept'>) => `${PLATFORM_LABEL[c.data.platform]} · ${FORMAT_LABEL[c.data.format]}`;
const open = (id: string, selected: string) => go('backlog', id === selected ? '' : id);

function Card({ idea, selected, index }: { idea: Doc<'concept'>; selected: string; index: number }) {
  const docs = useStudio((s) => s.docs);
  const sources = idea.data.inspiredBy.map((i) => docs.get(i.captureId)).filter((d): d is Doc<'capture'> => d?.kind === 'capture');
  const best = Math.max(0, ...sources.map((s) => timesUsual(s.data) ?? 0));
  const learned = sources.length ? `Learned from ${sources.length} ${sources.length === 1 ? 'source' : 'sources'}${best >= 1.5 ? ` · ${best}× usual` : ''}` : 'No source yet';
  return (
    <article className={`icard${selected === idea.id ? ' sel' : ''}`} style={{ ['--d' as string]: index }} onClick={() => open(idea.id, selected)}>
      <header>
        <span className="fi"><Icon svg={formatIcon(idea.data.format)} /></span>
        <span>{made(idea)}</span>
        <i className={`tag${idea.data.strength === 'thin' ? ' d' : ''}`}>{STRENGTH[idea.data.strength]}</i>
      </header>
      <button type="button" className="icard-t" aria-pressed={selected === idea.id}><h3>{idea.data.title}</h3></button>
      <p className="hookline">{idea.data.hook}</p>
      <Strip sketch={idea.data.sketch} />
      <footer onClick={(e) => e.stopPropagation()}>
        <span className="from">
          {sources.slice(0, 3).map((s) => <button type="button" key={s.id} onClick={() => go('research', s.id)} title={s.data.title || s.data.url}><Thumb source={s} /></button>)}
          <small>{learned}</small>
        </span>
        <Decide idea={idea} />
      </footer>
    </article>
  );
}

export function Backlog({ workspace, selected, onLearning }: { workspace: Doc<'workspace'>; selected: string; onLearning: () => void }) {
  const name = workspace.data.name;
  const ready = useStudio((s) => s.providers.some((p) => p.state === 'ready'));
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active);
  const concepts = useDocs('concept', workspace.id);
  const projects = useDocs('project', workspace.id);
  const reading = useDocs('capture', workspace.id).filter((c) => c.data.status === 'reading').length;
  const task = useTask(workspace.id, 'backlog');
  const [turned, setTurned] = useState(false);
  const unlocked = draftStrategy(useDocs('strategy', workspace.id).filter((s) => s.workspaceId === workspace.id));

  const idea = findIdeas(workspace);
  const site = readSite(workspace);
  const newest = (a: Doc<'concept'>, b: Doc<'concept'>) => b.createdAt.localeCompare(a.createdAt);
  const undecided = concepts.filter((c) => c.data.status === 'new').sort(newest);
  const kept = concepts.filter((c) => c.data.status === 'accepted').sort(newest);
  const refused = concepts.filter((c) => c.data.status === 'rejected').sort(newest);
  const looking = task.doing(idea.label);
  const empty = concepts.length === 0;

  // With a website and nothing written yet, reading it is worth offering beside the questions.
  const readFirst = site && !workspace.data.about && notes.length === 0 ? site : null;
  const briefed = notes.some((n) => n.data.topic === 'facts') || Boolean(workspace.data.about);
  const known = [workspace.data.about, ...notes.slice(-3).reverse().map((n) => n.data.text)].filter(Boolean);
  const find = () => void task.run(idea.label, idea.text);

  return (
    <div className="doc-in bl">
      <div className="pg-h">
        <div><h1>Backlog</h1><p className="doc-l">Ideas for {name}, from first spark to posted.</p></div>
      </div>
      {unlocked && (
        <div className="nextup">
          <div><b>Your strategy is drafted</b><span>Read it and lock it, and ideas are pitched inside it.</span></div>
          <button type="button" className="btn pri" onClick={() => go('brand')}>Read the strategy</button>
        </div>
      )}
      {empty && !ready && (
        <div className="nextup lead">
          <div><b>Connect an agent</b><span>Claude, ChatGPT or Gemini, on your own subscription. It does the research and the writing.</span></div>
          <button type="button" className="btn pri" onClick={() => go('agents')}>Connect</button>
        </div>
      )}
      {empty && ready && !looking && !briefed && (
        <FirstAsk workspace={workspace} ready={task.ready && !task.busy} find={find} read={readFirst ? { label: readFirst.label, run: () => void task.run(readFirst.label, readFirst.text) } : null} />
      )}
      {empty && ready && !looking && briefed && (
        <div className="nextup lead">
          <div><b>Find your first ideas</b><span>An agent reads what is working right now, then pitches from it.</span></div>
          <button type="button" className="btn pri" disabled={!task.ready || task.busy} onClick={find}>{idea.label}</button>
        </div>
      )}
      {looking && (
        <section className="finding" role="status">
          <header>
            <b>Looking for ideas</b>
            <button type="button" className="lk" onClick={() => go('research')}>{reading ? `Reading ${reading} ${reading === 1 ? 'source' : 'sources'}` : 'See what has been read'}</button>
          </header>
          <div className="icard ghost" aria-hidden="true"><i className="bar-load" /><i className="bar-load" /><i className="bar-load" /></div>
        </section>
      )}
      {!empty && ready && !looking && undecided.length === 0 && (
        <div className="nextup">
          <div><b>Nothing waiting on you</b><span>An agent reads what is working now, then pitches from it.</span></div>
          <button type="button" className="btn pri" disabled={!task.ready || task.busy} onClick={find}>{idea.label}</button>
        </div>
      )}
      {undecided.length > 0 && (
        <section className="bl-g">
          <h2 className="bl-gh"><b>To decide</b>{undecided.length}</h2>
          <div className="icards">{undecided.map((c, i) => <Card key={c.id} idea={c} selected={selected} index={i} />)}</div>
        </section>
      )}
      {kept.length > 0 && (
        <section className="bl-g">
          <h2 className="bl-gh"><b>Kept</b>{kept.length}</h2>
          {kept.map((c) => {
            const piece = projects.find((p) => p.data.conceptId === c.id);
            return (
              <button type="button" key={c.id} className={`irow${selected === c.id ? ' sel' : ''}`} onClick={() => open(c.id, selected)}>
                <span className="fi"><Icon svg={formatIcon(c.data.format)} /></span>
                <span><b>{c.data.title}</b><small>{made(c)}</small></span>
                <i className="tag">{piece ? STAGE_LABEL[piece.data.stage] : 'Kept'}</i>
              </button>
            );
          })}
        </section>
      )}
      {refused.length > 0 && (
        <section className="bl-g">
          <h2 className="bl-gh"><b>Turned down</b>{refused.length}<button type="button" onClick={() => setTurned(!turned)} aria-expanded={turned}>{turned ? 'Hide' : 'Show'}</button></h2>
          {turned && refused.map((c) => (
            <button type="button" key={c.id} className={`irow quiet${selected === c.id ? ' sel' : ''}`} onClick={() => open(c.id, selected)}>
              <span className="fi"><Icon svg={formatIcon(c.data.format)} /></span>
              <span><b>{c.data.title}</b><small>{c.data.rejectReason || 'No reason given'}</small></span>
            </button>
          ))}
        </section>
      )}
      {empty && known.length > 0 && (
        <section className="sec">
          <h2>Read before every idea</h2>
          <ul className="known">{known.map((k, i) => <li key={i}>{k}</li>)}</ul>
          <div className="form-f">
            {site && briefed && <button className="btn sm" disabled={!task.ready || task.busy} onClick={() => task.run(site.label, site.text)}>{site.label}</button>}
            <button className="lk" onClick={onLearning}>{notes.length > 3 ? `All ${notes.length} notes` : 'All notes'}</button>
          </div>
        </section>
      )}
    </div>
  );
}
