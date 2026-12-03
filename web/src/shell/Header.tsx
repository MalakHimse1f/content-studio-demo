import type { Doc } from '@studio/shared/domain';
import { go, type Route } from '../lib/route.ts';
import { useDoc } from '../lib/store.ts';
import { today } from '../lib/format.ts';

export function Header({ workspace, route }: { workspace: Doc<'workspace'>; route: Route }) {
  const project = useDoc('project', route.page === 'project' ? route.id : null);
  const title = route.page === 'brand' ? ['Brand', workspace.data.name] : route.page === 'agents' ? ['Agents', 'who does the work'] : project ? [project.data.title, ''] : ['Backlog', today()];
  return (
    <header className="chead">
      <div className="crumb2">
        {project && <><button onClick={() => go('backlog')}>Backlog</button><i /></>}
        <b>{title[0]}</b>
        {title[1] && <span className="tag">{title[1]}</span>}
      </div>
    </header>
  );
}
