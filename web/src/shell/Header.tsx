import type { Doc } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { lockedStrategy } from '@studio/shared/strategy';
import { workflowsFor } from '@studio/shared/workflows';
import { go, type Route } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { today } from '../lib/format.ts';
import { StudioHead } from '../studio/StudioHead.tsx';

const PAGES: Record<string, string> = { campaign: 'New campaign', backlog: 'Backlog', deck: 'Ideas to decide', research: 'Research', library: 'Library', brand: 'Brand', agents: 'Agents', schedule: 'Schedule', records: 'Records', knowledge: 'Knowledge', how: 'How things get made', backup: 'Backup', workflows: 'Workflows' };

export function Header({ workspace, route }: { workspace: Doc<'workspace'>; route: Route }) {
  const thing = useStudio((s) => s.docs.get(route.id));
  const books = useDocs('playbook', workspace.id);
  const strategy = lockedStrategy(useDocs('strategy', workspace.id));
  const book = route.page === 'style' ? playbooksFor(books, workspace.id).find((b) => b.key === route.id) : undefined;
  const flows = useDocs('workflow', workspace.id);
  const flow = route.page === 'workflow' ? workflowsFor(flows, workspace.id).find((w) => w.key === route.id) : undefined;
  const inside = flow ? flow.title : route.page === 'workflow' ? 'Workflow' : route.page === 'campaign' ? (thing?.kind === 'campaign' ? (thing as Doc<'campaign'>).data.name : 'New campaign') : route.page === 'knowledge' || route.page === 'how' ? null : route.page === 'deck' ? PAGES.deck! : book ? book.title : thing?.kind === 'recipe' || thing?.kind === 'libraryItem' ? (thing as Doc<'recipe'>).data.name : thing && 'title' in thing.data ? (thing.data.title as string) || 'Source' : null;
  const parent = route.page === 'deck' || route.page === 'campaign' ? 'backlog' : route.page === 'style' ? 'how' : route.page === 'workflow' ? 'workflows' : route.page;
  const note = route.page === 'brand' ? (strategy ? `strategy v${strategy.data.version}, locked` : workspace.data.name) : route.page === 'agents' ? 'who does the work' : route.page === 'backlog' || route.page === 'schedule' ? today() : route.page === 'records' ? 'every brand and client' : '';
  if (route.page === 'project') return <header className="chead"><StudioHead key={route.id} workspace={workspace} projectId={route.id} /></header>;
  return (
    <header className="chead">
      <div className="crumb2">
        {inside && <><button onClick={() => go(parent)}>{PAGES[parent]}</button><i /></>}
        <b>{inside ?? PAGES[route.page] ?? 'Backlog'}</b>
        {!inside && note && <span className="tag">{note}</span>}
      </div>
    </header>
  );
}
