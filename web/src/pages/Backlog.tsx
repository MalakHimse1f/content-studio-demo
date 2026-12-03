// Home. Research and the ideas waiting at the top, then what was kept and what was turned down.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL, RECORD_LABEL, STAGE_LABEL } from '@studio/shared/labels';
import { draftStrategy } from '@studio/shared/strategy';
import { ResearchCard } from '../backlog/ResearchCard.tsx';
import { FirstAsk } from '../idea/FirstAsk.tsx';
import { useTask } from '../lib/ask.ts';
import { useResearch } from '../lib/research.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { readSite } from '../lib/tasks.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';

const made = (c: Doc<'concept'>) => `${PLATFORM_LABEL[c.data.platform]} · ${FORMAT_LABEL[c.data.format]}`;
const open = (id: string, selected: string) => go('backlog', id === selected ? '' : id);

export function Backlog({ workspace, selected, onLearning }: { workspace: Doc<'workspace'>; selected: string; onLearning: () => void }) {
  const name = workspace.data.name;
  const ready = useStudio((s) => s.providers.some((p) => p.state === 'ready'));
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active);
  const concepts = useDocs('concept', workspace.id);
  const projects = useDocs('project', workspace.id);
  const task = useTask(workspace.id, 'backlog');
  const [turned, setTurned] = useState(false);
  const unlocked = draftStrategy(useDocs('strategy', workspace.id).filter((s) => s.workspaceId === workspace.id));

  const research = useResearch(workspace.id);
  const site = readSite(workspace);
  const newest = (a: Doc<'concept'>, b: Doc<'concept'>) => b.createdAt.localeCompare(a.createdAt);
  const kept = concepts.filter((c) => c.data.status === 'accepted').sort(newest);
  const refused = concepts.filter((c) => c.data.status === 'rejected').sort(newest);
  const empty = concepts.length === 0;

  // With a website and nothing written yet, reading it is worth offering beside the questions.
  const readFirst = site && !workspace.data.about && notes.length === 0 ? site : null;
  const briefed = notes.some((n) => n.data.topic === 'facts') || Boolean(workspace.data.about);
  const known = [workspace.data.about, ...notes.slice(-3).reverse().map((n) => n.data.text)].filter(Boolean);
  const find = () => void research.start('', 'setup');
  // Before the first research there are two things to settle: an agent, and what only the person knows.
  const beginning = empty && research.runs.length === 0 && (!ready || !briefed);

  return (
    <div className="doc-in bl">
      <div className="pg-h">
        <div><h1>Backlog</h1><p className="doc-l">Ideas for {name}, from first spark to posted.</p></div>
      </div>
      {unlocked && (
        <div className="nextup">
          <div><b>Your strategy is drafted</b><span>Read it and lock it, and ideas are pitched inside it.</span></div>
          <button type="button" className="btn pri" onClick={() => go('brand', 'strategy')}>Read the strategy</button>
        </div>
      )}
      {empty && !ready && (
        <div className="nextup lead">
          <div><b>Connect an agent</b><span>Claude, ChatGPT or Gemini, on your own subscription. It does the research and the writing.</span></div>
          <button type="button" className="btn pri" onClick={() => go('agents')}>Connect</button>
        </div>
      )}
      {beginning && ready && !task.busy && (
        <FirstAsk workspace={workspace} ready={research.ready} find={find} read={readFirst ? { label: readFirst.label, run: () => void task.run(readFirst.label, readFirst.text) } : null} />
      )}
      {!beginning && <ResearchCard workspace={workspace} ideas={concepts} />}
      {kept.length > 0 && (
        <section className="bl-g">
          <h2 className="bl-gh"><b>Kept</b>{kept.length}</h2>
          {kept.map((c) => {
            const piece = projects.find((p) => p.data.conceptId === c.id);
            return (
              <div className="irow-w" key={c.id}>
                <button type="button" className={`irow${selected === c.id ? ' sel' : ''}`} onClick={() => open(c.id, selected)} onDoubleClick={() => piece && go('project', piece.id)}>
                  <span className="fi"><Icon svg={formatIcon(c.data.format)} /></span>
                  <span><b>{c.data.title}</b><small>{made(c)}</small></span>
                  {piece && piece.data.record !== 'not_sent' && <i className="tag f">{RECORD_LABEL[piece.data.record]}</i>}
                  <i className="tag">{piece ? STAGE_LABEL[piece.data.stage] : 'Kept'}</i>
                </button>
                {piece && <button type="button" className="btn sm" onClick={() => go('project', piece.id)} aria-label={`Open ${c.data.title} in the studio`}>Open</button>}
              </div>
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
