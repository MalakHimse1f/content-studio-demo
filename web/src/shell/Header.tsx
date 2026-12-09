import type { Doc } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { lockedStrategy } from '@studio/shared/strategy';
import { workflowsFor } from '@studio/shared/workflows';
import { go, type Route } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { today } from '../lib/format.ts';
import { StudioHead } from '../studio/StudioHead.tsx';
import { useFormats } from '../formats/use.ts';
import { useCreateName } from '../modes/naming.ts';
import { deepStatus, deepWords } from '../workflows/live.ts';

const PAGES: Record<string, string> = { campaign: 'New campaign', backlog: 'Backlog', deck: 'Ideas to decide', research: 'Brand', library: 'Brand', brand: 'Brand', agents: 'Settings', settings: 'Settings', schedule: 'Schedule', records: 'Backlog', knowledge: 'Brand', how: 'Workflows', backup: 'Settings', workflows: 'Workflows', setup: 'Setup' };

export function Header({ workspace, route }: { workspace: Doc<'workspace'>; route: Route }) {
  const thing = useStudio((s) => s.docs.get(route.id));
  const books = useDocs('playbook', workspace.id);
  const strategy = lockedStrategy(useDocs('strategy', workspace.id));
  const book = route.page === 'playbook' ? playbooksFor(books, workspace.id).find((b) => b.key === route.id) : undefined;
  const flows = useDocs('workflow', workspace.id);
  const skill = useDocs('skill', workspace.id).find((d) => route.page === 'skill' && d.data.key === route.id);
  const flow = route.page === 'workflow' ? workflowsFor(flows, workspace.id).find((w) => w.key === route.id) : undefined;
  const format = useFormats(workspace.id).find(route.page === 'format' ? route.id : null);
  const creating = useCreateName();
  const inside = route.page === 'skill' ? (skill?.data.title ?? 'Skill') : route.page === 'format' ? (format?.name ?? 'Format') : flow ? flow.title : thing?.kind === 'breakdown' ? ((thing as Doc<'breakdown'>).data.title || `${(thing as Doc<'breakdown'>).data.modeTitle} breakdown`) : route.page === 'workflow' ? (flows.find((d) => d.data.key === route.id && d.data.draft)?.data.title ?? 'Workflow') : route.page === 'workflows' && route.id === 'new' ? creating : route.page === 'campaign' ? (thing?.kind === 'campaign' ? (thing as Doc<'campaign'>).data.name : 'New campaign') : ['knowledge', 'how', 'brand', 'settings', 'records', 'agents', 'backup'].includes(route.page) || (route.page === 'backlog' && route.id === 'records') ? null : route.page === 'deck' ? PAGES.deck! : book ? book.title : thing?.kind === 'recipe' || thing?.kind === 'libraryItem' ? (thing as Doc<'recipe'>).data.name : thing && 'title' in thing.data ? (thing.data.title as string) || 'Source' : null;
  const parent = route.page === 'deck' || route.page === 'campaign' ? 'backlog' : route.page === 'playbook' || route.page === 'skill' || route.page === 'workflow' || route.page === 'format' || route.page === 'breakdown' ? 'workflows' : route.page === 'library' || route.page === 'research' ? 'brand' : route.page;
  const parentAt = (route.page === 'workflow' && (!flow || flow.shelf === 'modes')) || route.page === 'breakdown' ? 'new' : route.page === 'library' ? 'assets' : route.page === 'research' ? 'sources' : route.page === 'playbook' ? 'playbooks' : route.page === 'skill' ? 'skills' : route.page === 'format' ? 'making' : flow ? flow.shelf : '';
  const note = route.page === 'brand' ? (strategy ? `strategy v${strategy.data.version}, locked` : workspace.data.name) : route.page === 'settings' ? 'agents, default models, backup' : route.page === 'backlog' || route.page === 'schedule' ? today() : route.page === 'setup' && route.id === 'new' ? 'a new brand or client' : '';
  if (route.page === 'project') return <header className="chead"><StudioHead key={route.id} workspace={workspace} projectId={route.id} /></header>;
  if (route.page === 'run') return <header className="chead"><RunCrumb run={thing?.kind === 'workflowRun' ? thing as Doc<'workflowRun'> : undefined} /><div id="head-steps" /><div id="head-slot" /><div id="head-next" /></header>;
  return (
    <header className="chead">
      <div className="crumb2">
        {inside && <><button onClick={() => go(parent, parentAt)}>{PAGES[parent]}</button><i /></>}
        <b>{inside ?? PAGES[route.page] ?? 'Backlog'}</b>
        {!inside && note && <span className="tag">{note}</span>}
      </div>
      <div id="head-steps" />
      <div id="head-slot" />
      <div id="head-next" />
    </header>
  );
}

/** A run's crumb: back to the piece it makes, or to Research, then the run and how it stands. */
function RunCrumb({ run }: { run: Doc<'workflowRun'> | undefined }) {
  const project = useStudio((s) => (run?.data.target.projectId ? s.docs.get(run.data.target.projectId) as Doc<'project'> | undefined : undefined));
  const parent = useStudio((s) => (run?.data.parent ? s.docs.get(run.data.parent.runId) as Doc<'workflowRun'> | undefined : undefined));
  const docs = useStudio((s) => s.docs);
  const status = run ? deepStatus(run, (id) => docs.get(id)) : null;
  const live = status === 'running' || status === 'waiting';
  return (
    <div className="crumb2">
      {parent ? <button onClick={() => go('run', parent.id)}>{parent.data.title}</button>
        : project ? <button onClick={() => go('project', project.id)}>{project.data.title}</button> : <button onClick={() => go('workflows', 'research')}>Workflows</button>}<i />
      <b>{run ? (parent && project ? `${run.data.title}: ${project.data.title}` : run.data.title) : 'Run'}</b>
      {run && <span className={`tag run-tag s-${status}${live ? ' f' : ''}`}>{deepWords(run, (id) => docs.get(id))}</span>}
    </div>
  );
}
