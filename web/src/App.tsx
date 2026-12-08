import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { Chat } from './agent/Chat.tsx';
import { ContextPane } from './agent/ContextPane.tsx';
import { useStudio, useDocs } from './lib/store.ts';
import { go, placeOf, swap, useRoute } from './lib/route.ts';
import { useWorkspace } from './lib/workspace.ts';
import type { Waiting } from './lib/waiting.ts';
import { Elsewhere } from './shell/Elsewhere.tsx';
import { Agents } from './pages/Agents.tsx';
import { Backlog } from './pages/Backlog.tsx';
import { Backup } from './pages/Backup.tsx';
import { Brand } from './pages/Brand.tsx';
import { Campaign } from './campaign/Campaign.tsx';
import { NewCampaign } from './campaign/NewCampaign.tsx';
import { Deck } from './pages/Deck.tsx';
import { Format } from './pages/Format.tsx';
import { Knowledge } from './pages/Knowledge.tsx';
import { Reader } from './knowledge/Reader.tsx';
import { Library } from './pages/Library.tsx';
import { Playbook } from './pages/Playbook.tsx';
import { HowMade, StyleReader } from './pages/HowMade.tsx';
import { Records } from './pages/Records.tsx';
import { Schedule } from './pages/Schedule.tsx';
import { Sheet } from './pages/Sheet.tsx';
import { Research } from './pages/Research.tsx';
import { Source } from './pages/Source.tsx';
import { Studio } from './studio/Studio.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { Watch } from './research/Watch.tsx';
import { RunPage } from './pages/Run.tsx';
import { Workflow } from './pages/Workflow.tsx';
import { Workflows } from './pages/Workflows.tsx';
import { GenerateHost } from './backlog/Generate.tsx';
import { Header } from './shell/Header.tsx';
import { Nav } from './shell/Nav.tsx';
import { useSidebar } from './shell/sidebar.ts';
import { Toasts, useOutsideChanges } from './shell/Toasts.tsx';
import { IC, Icon } from './ui/icons.tsx';
import { holdFocus } from './ui/focus.ts';

const PANE_SHEET = '(max-width: 760px)';

export function App() {
  const ready = useStudio((s) => s.ready);
  const problem = useStudio((s) => s.problem);
  const connected = useStudio((s) => s.connected);
  const asked = useRoute();
  const { current } = useWorkspace();
  const found = useStudio((s) => s.docs.get(asked.id));
  const docs = useStudio((s) => s.docs);
  // Something of another client is never shown as if it were this one's: the page says whose it is instead.
  const elsewhere = found && found.kind !== 'workspace' && found.workspaceId && current && found.workspaceId !== current.id && asked.page !== 'records'
    ? (docs.get(found.workspaceId) as Doc<'workspace'> | undefined) ?? null : null;
  const route = elsewhere ? { page: asked.page === 'project' ? 'backlog' : asked.page, id: '' } : asked;
  const thing = elsewhere ? undefined : found;
  const workspaces = useDocs('workspace');
  const playbooks = useDocs('playbook');
  const [welcomed, setWelcomed] = useState(true);
  // On a phone the pane is a sheet, opened when it is wanted and closed again on the next screen.
  const [paneAt, setPaneAt] = useState('');
  const [decision, setDecision] = useState<Waiting | null>(null);
  const [ask, setAsk] = useState({ place: '', placeholder: '' });
  const [sheet, setSheet] = useState(() => matchMedia(PANE_SHEET).matches);
  const articleReturn = useRef<HTMLButtonElement>(null);
  const paneClose = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const query = matchMedia(PANE_SHEET);
    const changed = () => setSheet(query.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);
  const sidebar = useSidebar(route);
  useOutsideChanges();

  const scheduled = route.page === 'schedule' && thing?.kind === 'slot' ? thing as Doc<'slot'> : undefined;
  const parent = scheduled && docs.get(scheduled.data.projectId);
  const scheduledProject = parent?.kind === 'project' ? parent as Doc<'project'> : undefined;
  const articleDetails = current && scheduledProject?.data.format === 'blog_post' ? current.id + '/' + placeOf(route) : '';

  const articleModal = Boolean(sheet && articleDetails && paneAt === articleDetails);
  useEffect(() => {
    if (sheet && articleDetails) setPaneAt(articleDetails);
  }, [sheet, articleDetails]);
  useLayoutEffect(() => {
    if (articleModal) paneClose.current?.focus({ preventScroll: true });
  }, [articleModal]);

  useEffect(() => {
    if (ready && workspaces.length === 0) setWelcomed(false);
  }, [ready, workspaces.length]);

  // An idea still to be decided is looked at in the deck, wherever the link to it was.
  // A piece of a campaign is decided on the campaign.
  const undecided = route.page === 'backlog' && thing?.kind === 'concept' && thing.workspaceId === current?.id && (thing as Doc<'concept'>).data.status === 'new';
  const ofCampaign = undecided ? (thing as Doc<'concept'>).data.campaignId : null;
  useEffect(() => {
    if (ofCampaign) swap('campaign', ofCampaign);
    else if (undecided) swap('deck', route.id);
    // Styles used to be read inside the Library.
    else if (route.page === 'library' && route.id.startsWith('how-')) swap('style', route.id.slice(4));
  }, [undecided, ofCampaign, route.id]);

  if (!ready) return <div className="app boot">{problem ? <p>{problem}</p> : <i className="bar-load" role="status" aria-label="Opening the studio" />}</div>;
  if (!current || !welcomed) return <Welcome onDone={() => setWelcomed(true)} />;

  const closePane = () => {
    setPaneAt('');
    if (!articleModal) return;
    const opener = articleReturn.current;
    requestAnimationFrame(() => {
      const target = opener?.isConnected && opener.getAttribute('aria-current') === 'true'
        ? opener : document.querySelector<HTMLButtonElement>('.ag-r[aria-current="true"]') ?? document.querySelector<HTMLButtonElement>('.pane-tab');
      target?.focus({ preventScroll: true });
    });
  };
  const openArticle = (slotId: string, source: HTMLButtonElement) => {
    articleReturn.current = source;
    setPaneAt(current.id + '/schedule:' + slotId);
  };

  const books = playbooksFor(playbooks, current.id);
  const book = route.page === 'style' || route.page === 'how' ? books.find((b) => b.key === route.id) : undefined;
  const page =
    elsewhere && found ? <Elsewhere thing={found} owner={elsewhere} back={route.page} />
    : route.page === 'agents' ? <Agents />
    : route.page === 'backup' ? <Backup />
    : route.page === 'style' ? (book ? <Playbook key={book.key} workspace={current} book={book} /> : <HowMade workspace={current} selected="" />)
    : route.page === 'how' ? <HowMade workspace={current} selected={book?.key ?? ''} />
    : route.page === 'workflows' ? <Workflows workspace={current} />
    : route.page === 'workflow' ? <Workflow workspace={current} workflowKey={route.id} />
    : route.page === 'run' ? <RunPage workspace={current} runId={route.id} />
    : route.page === 'library' ? (
      thing?.kind === 'libraryItem' && thing.workspaceId === current.id ? <Sheet key={thing.id} workspace={current} item={thing as Doc<'libraryItem'>} />
      : <Library workspace={current} />
    )
    : route.page === 'brand' ? <Brand workspace={current} selected={route.id} />
    : route.page === 'schedule' ? <Schedule workspace={current} selected={route.id} onArticleSelect={sheet ? openArticle : undefined} />
    : route.page === 'records' ? <Records />
    : route.page === 'knowledge' ? <Knowledge workspace={current} selected={route.id} />
    : route.page === 'deck' ? <Deck workspace={current} selected={route.id} />
    : route.page === 'project' ? <Studio workspace={current} projectId={route.id} />
    : route.page === 'campaign' ? (
      thing?.kind === 'campaign' ? <Campaign key={thing.id} workspace={current} campaign={thing as Doc<'campaign'>} />
      : route.id ? <div className="doc-in"><div className="kn-none"><h3>This campaign is gone</h3><button type="button" className="btn sm" onClick={() => go('backlog')}>Back to the backlog</button></div></div>
      : <NewCampaign workspace={current} />
    )
    : route.page === 'research' ? (
      thing?.kind === 'recipe' && thing.workspaceId === current.id ? <Format workspace={current} format={thing as Doc<'recipe'>} />
      : route.id ? <Source workspace={current} id={route.id} /> : <Research workspace={current} />
    )
    : <Backlog workspace={current} selected={route.id} onLearning={() => go('knowledge')} />;
  const place = placeOf(route);
  const paneKey = `${current.id}/${place}`;
  const paneOpen = paneAt === paneKey;
  const paneName = articleModal ? 'Scheduled article' : 'About this';
  const action = decision?.place === place && (!decision.workspaceId || decision.workspaceId === current.id) ? decision : null;
  const openWaiting = (waiting: Waiting) => {
    if (!waiting.place.startsWith('project:')) return;
    setDecision({ ...waiting });
  };
  // Opening an idea selects it on the backlog, so the list stays where it was. The schedule does the same.
  const screen = ['backlog', 'brand', 'deck', 'knowledge', 'how', 'schedule'].includes(route.page) ? route.page : `${route.page}/${route.id}`;
  // Knowledge and How things get made have no pane to ask from: the right side is what is being read, or nothing.
  const note = route.page === 'knowledge' && thing?.kind === 'note' ? thing as Doc<'note'> : null;
  const reading = route.page === 'how' && book ? book : null;
  const alone = route.page === 'agents' || route.page === 'backup' || route.page === 'workflows' || route.page === 'workflow' || route.page === 'run' || (route.page === 'knowledge' && !note) || (route.page === 'how' && !reading);
  const paneless = ['agents', 'backup', 'knowledge', 'how', 'workflows', 'workflow', 'run'].includes(route.page);
  return (
    <div className="app">
      <div className={`shell live${alone ? ' solo' : ''}${note || reading ? ' reading' : ''}${route.page === 'deck' ? ' deciding' : ''}${route.page === 'project' ? ' making' : ''}${sidebar.folded ? ' navc' : ''}${sidebar.over ? ' navo' : ''}${paneOpen ? ' paneo' : ''}`}>
        <Nav workspace={current} route={route} folded={sidebar.folded} onFold={sidebar.toggle} onWaiting={openWaiting} />
        {sidebar.over && <div className="nav-veil" aria-hidden="true" />}
        <main className="mainc">
          <Header workspace={current} route={route} />
          <div className="center">
            <div className="doc on" key={`${current.id}/${screen}`}>{page}</div>
            <Toasts />
          </div>
        </main>
        {note && <Reader note={note} workspace={current} />}
        {reading && <StyleReader book={reading} workspace={current} />}
        {!paneless && (
          <aside className="right ctxpane" aria-label={paneName}
            role={articleModal ? 'dialog' : undefined} aria-modal={articleModal || undefined}
            onKeyDown={articleModal ? (e) => {
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePane(); }
              else holdFocus(e);
            } : undefined}>
            <button ref={paneClose} type="button" className="pane-x" onClick={closePane}><span>{paneName}</span><span className="lk">Close</span></button>
            <ContextPane key={`${current.id}/${place}`} workspace={current} place={place} onLearning={() => go('knowledge', 'add-taste')} onAsk={(placeholder) => setAsk({ place: paneKey, placeholder })} />
          </aside>
        )}
        {!paneless && !paneOpen && (
          <button type="button" className="pane-tab" onClick={() => setPaneAt(paneKey)}><Icon svg={IC.spark} /><span>{paneName}</span></button>
        )}
        {paneOpen && <div className="pane-veil" aria-hidden="true" onClick={closePane} />}
      </div>
      <Chat workspace={current} route={route} place={place} placeholder={(ask.place === paneKey && ask.placeholder) || 'Ask about what’s on screen'}
        decision={action} onDecision={() => setDecision(null)} />
      <Watch />
      <GenerateHost workspace={current} />
      {!connected && <div className="offline" role="status">Reconnecting to the studio…</div>}
    </div>
  );
}
