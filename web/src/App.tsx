import { useEffect, useState } from 'react';

import { Conversation } from './conversation/Conversation.tsx';
import { useStudio, useDocs } from './lib/store.ts';
import { placeOf, useRoute } from './lib/route.ts';
import { useWorkspace } from './lib/workspace.ts';
import { Agents } from './pages/Agents.tsx';
import { Backlog } from './pages/Backlog.tsx';
import { Brand } from './pages/Brand.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { Header } from './shell/Header.tsx';
import { Learning } from './shell/Learning.tsx';
import { Nav } from './shell/Nav.tsx';
import { Toasts, useOutsideChanges } from './shell/Toasts.tsx';

export function App() {
  const ready = useStudio((s) => s.ready);
  const problem = useStudio((s) => s.problem);
  const connected = useStudio((s) => s.connected);
  const route = useRoute();
  const { current } = useWorkspace();
  const workspaces = useDocs('workspace');
  const [learning, setLearning] = useState(false);
  const [welcomed, setWelcomed] = useState(true);
  useOutsideChanges();

  useEffect(() => {
    if (ready && workspaces.length === 0) setWelcomed(false);
  }, [ready, workspaces.length]);

  if (!ready) return <div className="app boot">{problem ? <p>{problem}</p> : <span className="dots" aria-label="Opening the studio"><i /><i /><i /></span>}</div>;
  if (!current || !welcomed) return <Welcome onDone={() => setWelcomed(true)} />;

  const page = route.page === 'agents' ? <Agents /> : route.page === 'brand' ? <Brand workspace={current} /> : <Backlog workspace={current} />;
  return (
    <div className="app">
      <div className="shell live">
        <Nav workspace={current} route={route} onLearning={() => setLearning(true)} />
        <main className="mainc">
          <Header workspace={current} route={route} />
          <div className="center">
            <div className="doc on" key={`${current.id}/${route.page}/${route.id}`}>{page}</div>
            <Toasts />
          </div>
        </main>
        <aside className="right chatpane" aria-label="Agent">
          <Conversation key={`${current.id}/${placeOf(route)}`} workspace={current} place={route.page === 'agents' ? 'backlog' : placeOf(route)} />
        </aside>
      </div>
      <Learning workspace={current} open={learning} onClose={() => setLearning(false)} />
      {!connected && <div className="offline" role="status">Reconnecting to the studio…</div>}
    </div>
  );
}
