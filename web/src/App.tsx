import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { Chat } from './agent/Chat.tsx';
import { ContextPane } from './agent/ContextPane.tsx';
import { useStudio, useDocs } from './lib/store.ts';
import { go, placeOf, swap, useRoute } from './lib/route.ts';
import { goTo } from './studio/piece.ts';
import { useWorkspace } from './lib/workspace.ts';
import type { Waiting } from './lib/waiting.ts';
import { Elsewhere } from './shell/Elsewhere.tsx';
import { Backlog } from './pages/Backlog.tsx';
import { Settings } from './pages/Settings.tsx';
import { Brand } from './pages/Brand.tsx';
import { Campaign } from './campaign/Campaign.tsx';
import { NewCampaign } from './campaign/NewCampaign.tsx';
import { Deck } from './pages/Deck.tsx';
import { Format } from './pages/Format.tsx';
import { FormatPage } from './pages/FormatPage.tsx';
import { Playbook } from './pages/Playbook.tsx';
import { Skill } from './pages/Skill.tsx';
import { Schedule } from './pages/Schedule.tsx';
import { Sheet } from './pages/Sheet.tsx';
import { Source } from './pages/Source.tsx';
import { Studio } from './studio/Studio.tsx';
import { SetupPage } from './pages/Setup.tsx';
import { Welcome } from './pages/Welcome.tsx';
import { Watch } from './research/Watch.tsx';
import { RunPage } from './pages/Run.tsx';
import { Breakdown } from './pages/Breakdown.tsx';
import { NewWorkflow } from './pages/NewWorkflow.tsx';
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
    else if (route.page === 'library' && route.id.startsWith('how-')) swap('playbook', route.id.slice(4));
    // How things get made is the Playbooks shelf of Workflows now.
    else if (route.page === 'how' || route.page === 'style' || (route.page === 'playbook' && !route.id)) route.id ? swap('playbook', route.id) : swap('workflows', 'playbooks');
    // Pages that moved. Old links and bookmarks land where the thing lives now.
    else if (route.page === 'library' && !route.id) swap('brand', 'assets');
    else if (route.page === 'research' && !route.id) swap('brand', 'sources');
    else if (route.page === 'knowledge') swap('brand', thing?.kind === 'note' ? route.id : route.id === 'voice' ? 'voice' : 'notes');
    else if (route.page === 'records') swap('backlog', 'records');
    else if (route.page === 'agents' || route.page === 'backup') swap('settings', route.page);
  }, [undecided, ofCampaign, route.page, route.id, thing?.kind]);

  if (!ready) return <div className="app boot">{problem ? <p>{problem}</p> : <i className="bar-load" role="status" aria-label="Opening the studio" />}</div>;
  if (!current || !welcomed) return <Welcome onDone={(started) => { setWelcomed(true); if (started) go('setup'); }} />;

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
  const book = route.page === 'playbook' ? books.find((b) => b.key === route.id) : undefined;
  const page =
    elsewhere && found ? <Elsewhere thing={found} owner={elsewhere} back={route.page} />
    : route.page === 'settings' || route.page === 'agents' || route.page === 'backup' ? <Settings tab={route.page === 'settings' ? route.id : route.page} />
    : route.page === 'how' || route.page === 'style' ? null
    : route.page === 'playbook' ? (book ? <Playbook key={book.key} workspace={current} book={book} />
      : <div className="doc-in"><div className="kn-none"><h3>This playbook is gone</h3><button type="button" className="btn sm" onClick={() => go('workflows', 'playbooks')}>Back to Playbooks</button></div></div>)
    : route.page === 'skill' ? <Skill workspace={current} skillKey={route.id} />
    : route.page === 'workflows' && route.id === 'new' ? <NewWorkflow workspace={current} />
    : route.page === 'workflows' ? <Workflows workspace={current} tab={route.id} />
    : route.page === 'workflow' ? <Workflow workspace={current} workflowKey={route.id} />
    : route.page === 'format' ? <FormatPage key={route.id} workspace={current} formatKey={route.id} />
    : route.page === 'breakdown' ? <Breakdown workspace={current} breakdownId={route.id} />
    : route.page === 'run' ? <RunPage workspace={current} runId={route.id} />
    : route.page === 'setup' ? <SetupPage key={`${current.id}/${route.id}`} workspace={current} sub={route.id} />
    : route.page === 'library' ? (
      thing?.kind === 'libraryItem' && thing.workspaceId === current.id ? <Sheet key={thing.id} workspace={current} item={thing as Doc<'libraryItem'>} />
      : null
    )
    : route.page === 'brand' ? <Brand workspace={current} selected={route.id} />
    : route.page === 'schedule' ? <Schedule workspace={current} selected={route.id} onArticleSelect={sheet ? openArticle : undefined} />
    : route.page === 'deck' ? <Deck workspace={current} selected={route.id} />
    : route.page === 'project' ? <Studio workspace={current} projectId={route.id} />
    : route.page === 'campaign' ? (
      thing?.kind === 'campaign' ? <Campaign key={thing.id} workspace={current} campaign={thing as Doc<'campaign'>} />
      : route.id ? <div className="doc-in"><div className="kn-none"><h3>This campaign is gone</h3><button type="button" className="btn sm" onClick={() => go('backlog')}>Back to the backlog</button></div></div>
      : <NewCampaign workspace={current} />
    )
    : route.page === 'research' ? (
      thing?.kind === 'recipe' && thing.workspaceId === current.id ? <Format workspace={current} format={thing as Doc<'recipe'>} />
      : route.id ? <Source workspace={current} id={route.id} /> : null
    )
    : route.page === 'knowledge' || route.page === 'records' ? null
    : <Backlog workspace={current} selected={route.id} onLearning={() => go('brand', 'notes')} />;
  const place = placeOf(route);
  const paneKey = `${current.id}/${place}`;
  const paneOpen = paneAt === paneKey;
  const paneName = articleModal ? 'Scheduled article' : 'Details';
  const action = decision?.place === place && (!decision.workspaceId || decision.workspaceId === current.id) ? decision : null;
  const openWaiting = (waiting: Waiting) => {
    if (!waiting.place.startsWith('project:')) return;
    // Assets to pick are picked on the piece's Board, not in the popover.
    if (waiting.key.endsWith(':cast')) return goTo(waiting.place.slice('project:'.length), 'board');
    setDecision({ ...waiting });
  };
  // Opening an idea selects it on the backlog, so the list stays where it was. The schedule does the same.
  const screen = ['backlog', 'brand', 'deck', 'schedule', 'settings'].includes(route.page) || (route.page === 'workflows' && route.id !== 'new') ? route.page : `${route.page}/${route.id}`;
  // Brand, Workflows and Settings have no pane to ask from: the right side is what is being read, or nothing.
  const alone = ['settings', 'agents', 'backup', 'brand', 'workflows', 'workflow', 'skill', 'format', 'breakdown', 'run', 'how', 'style', 'setup'].includes(route.page);
  const paneless = ['settings', 'agents', 'backup', 'brand', 'how', 'style', 'workflows', 'workflow', 'skill', 'format', 'breakdown', 'run', 'setup'].includes(route.page);
  return (
    <div className="app">
      <div className={`shell live${alone ? ' solo' : ''}${route.page === 'deck' ? ' deciding' : ''}${route.page === 'project' ? ' making' : ''}${sidebar.folded ? ' navc' : ''}${sidebar.over ? ' navo' : ''}${paneOpen ? ' paneo' : ''}`}>
        <Nav workspace={current} route={route} folded={sidebar.folded} onFold={sidebar.toggle} onWaiting={openWaiting} />
        {sidebar.over && <div className="nav-veil" aria-hidden="true" />}
        <main className="mainc">
          <Header workspace={current} route={route} />
          <div className="center">
            <div className="doc on" key={`${current.id}/${screen}`}>{page}</div>
            <Toasts />
          </div>
        </main>
        {!paneless && (
          <aside className="right ctxpane" aria-label={paneName}
            role={articleModal ? 'dialog' : undefined} aria-modal={articleModal || undefined}
            onKeyDown={articleModal ? (e) => {
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePane(); }
              else holdFocus(e);
            } : undefined}>
            <button ref={paneClose} type="button" className="pane-x" onClick={closePane}><span>{paneName}</span><span className="lk">Close</span></button>
            <ContextPane key={`${current.id}/${place}`} workspace={current} place={place} />
          </aside>
        )}
        {!paneless && !paneOpen && (
          <button type="button" className="pane-tab" onClick={() => setPaneAt(paneKey)}><Icon svg={IC.side} /><span>{paneName}</span></button>
        )}
        {paneOpen && <div className="pane-veil" aria-hidden="true" onClick={closePane} />}
      </div>
      <Chat workspace={current} route={route} place={place} decision={action} onDecision={() => setDecision(null)} />
      <Watch />
      <GenerateHost workspace={current} />
      {!connected && <div className="offline" role="status">Reconnecting to the studio…</div>}
    </div>
  );
}
