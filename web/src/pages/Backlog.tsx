// Home. Research and the ideas waiting at the top, then every idea in a table.
import type { Doc } from '@studio/shared/domain';
import { draftStrategy } from '@studio/shared/strategy';
import { Ideas } from '../backlog/Ideas.tsx';
import { CampaignList } from '../campaign/CampaignList.tsx';
import { ResearchCard } from '../backlog/ResearchCard.tsx';
import { FirstAsk } from '../idea/FirstAsk.tsx';
import { useTask } from '../lib/ask.ts';
import { useResearch } from '../lib/research.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { readSite } from '../lib/tasks.ts';
import { formatIcon, Icon } from '../ui/icons.tsx';

export function Backlog({ workspace, selected, onLearning }: { workspace: Doc<'workspace'>; selected: string; onLearning: () => void }) {
  const name = workspace.data.name;
  const ready = useStudio((s) => s.providers.some((p) => p.state === 'ready'));
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active);
  // A campaign's undecided pieces wait on the campaign, not here.
  const concepts = useDocs('concept', workspace.id).filter((c) => !(c.data.campaignId && c.data.status === 'new'));
  const projects = useDocs('project', workspace.id);
  const task = useTask(workspace.id, 'backlog');
  const unlocked = draftStrategy(useDocs('strategy', workspace.id).filter((s) => s.workspaceId === workspace.id));

  const research = useResearch(workspace.id);
  const site = readSite(workspace);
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
        {!beginning && <button type="button" className="btn sm" onClick={() => go('campaign')}><Icon svg={formatIcon('campaign')} />New campaign</button>}
      </div>
      {unlocked && (
        <div className="bl-note">
          <span><b>Your strategy is drafted.</b> Lock it and every idea is pitched inside it.</span>
          <button type="button" className="btn sm" onClick={() => go('brand', 'strategy')}>Read the strategy</button>
        </div>
      )}
      {empty && !ready && (
        <div className="bl-note lead">
          <span><b>Connect an agent.</b> Claude, ChatGPT or Gemini, on your own subscription. It does the research and the writing.</span>
          <button type="button" className="btn sm pri" onClick={() => go('agents')}>Connect</button>
        </div>
      )}
      {beginning && ready && !task.busy && (
        <FirstAsk workspace={workspace} ready={research.ready} find={find} read={readFirst ? { label: readFirst.label, run: () => void task.run(readFirst.label, readFirst.text) } : null} />
      )}
      {!beginning && <ResearchCard workspace={workspace} ideas={concepts} />}
      <CampaignList workspace={workspace} />
      {(!empty || projects.length > 0) && <Ideas key={workspace.id} workspace={workspace} selected={selected} />}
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
