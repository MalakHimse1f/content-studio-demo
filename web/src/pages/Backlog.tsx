// Home. Research and the ideas waiting at the top, then every idea in a table.
import type { Doc } from '@studio/shared/domain';
import { draftStrategy } from '@studio/shared/strategy';
import { Ideas } from '../backlog/Ideas.tsx';
import { CampaignList } from '../campaign/CampaignList.tsx';
import { openGenerate } from '../backlog/Generate.tsx';
import { ResearchCard } from '../backlog/ResearchCard.tsx';
import { Records } from './Records.tsx';
import { FirstAskInChat } from '../idea/FirstAsk.tsx';
import { useResearch } from '../lib/research.ts';
import { useTask } from '../lib/ask.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { readSite } from '../lib/tasks.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { Menu } from '../ui/Menu.tsx';
import { HeadNext } from '../ui/NextStep.tsx';

export function Backlog({ workspace, selected, onLearning }: { workspace: Doc<'workspace'>; selected: string; onLearning: () => void }) {
  const name = workspace.data.name;
  const ready = useStudio((s) => s.providers.some((p) => p.state === 'ready'));
  const notes = useDocs('note', workspace.id).filter((n) => n.data.active);
  // A campaign's undecided pieces wait on the campaign, not here.
  const concepts = useDocs('concept', workspace.id).filter((c) => !(c.data.campaignId && c.data.status === 'new'));
  const projects = useDocs('project', workspace.id);
  const task = useTask(workspace.id, 'backlog');
  const researching = Boolean(useResearch(workspace.id).running);
  const unlocked = draftStrategy(useDocs('strategy', workspace.id).filter((s) => s.workspaceId === workspace.id));

  const site = readSite(workspace);
  const empty = concepts.length === 0;
  const records = selected === 'records';
  const recorded = projects.filter((p) => p.workspaceId === workspace.id && (p.data.record !== 'not_sent' || p.data.stage === 'done')).length;

  const known = [workspace.data.about, ...notes.slice(-3).reverse().map((n) => n.data.text)].filter(Boolean);

  return (
    <div className="doc-in bl">
      <FirstAskInChat workspace={workspace} open={researching} />
      <div className="pg-h">
        <div><h1>Backlog</h1><p className="doc-l">Ideas for {name}, from first spark to posted, and Records: what happened to each piece after it was made.</p></div>
        {/* The way on from the Backlog is new ideas, at the right of the top bar like every next step. */}
        <HeadNext label="Generate ideas" mark="generate" working={researching ? 'Generating ideas' : undefined}
          onClick={() => openGenerate(workspace.id, document.querySelector<HTMLElement>('[data-mark="generate"]'))}
          also={<Menu about="More ways to start" trigger={{ className: 'btn sm', icon: IC.chev, label: 'More ways to start' }} items={[{ label: 'New campaign', icon: formatIcon('campaign'), run: () => go('campaign') }]} />} />
      </div>
      <div className="seg bl-tabs" role="tablist" aria-label="Backlog">
        <button type="button" role="tab" aria-selected={!records} className={records ? '' : 'on'} onClick={() => go('backlog')}>Ideas and pieces</button>
        <button type="button" role="tab" aria-selected={records} className={records ? 'on' : ''} onClick={() => go('backlog', 'records')}>Records{recorded > 0 && <em>{recorded}</em>}</button>
      </div>
      {records ? <Records key={workspace.id} only={workspace.id} /> : <>
      {unlocked && (
        <div className="bl-note">
          <span className="bl-mark"><Icon svg={IC.lock} /></span>
          <span><b>Your strategy is drafted.</b> Lock it and every idea is pitched inside it.</span>
          <button type="button" className="btn sm" onClick={() => go('brand', 'strategy')}>Read the strategy</button>
        </div>
      )}
      <ResearchCard workspace={workspace} ideas={concepts} connected={ready} />
      <CampaignList workspace={workspace} />
      {(!empty || projects.length > 0) && <Ideas key={workspace.id} workspace={workspace} selected={selected} />}
      {empty && (known.length > 0 || site) && (
        <section className="sec">
          <h2>Read before every idea</h2>
          {known.length > 0 && <ul className="known">{known.map((k, i) => <li key={i}>{k}</li>)}</ul>}
          <div className="form-f">
            {site && <button className="btn sm" disabled={!task.ready || task.busy} onClick={() => task.run(site)}>{site.label}</button>}
            <button className="lk" onClick={onLearning}>{notes.length > 3 ? `All ${notes.length} notes` : 'All notes'}</button>
          </div>
        </section>
      )}
      </>}
    </div>
  );
}
