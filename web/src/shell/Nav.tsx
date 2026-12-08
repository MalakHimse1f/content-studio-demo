import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { STAGE_LABEL } from '@studio/shared/labels';
import { go, goToPlace, type Route } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { chooseWorkspace, useWorkspace } from '../lib/workspace.ts';
import { Appearance } from './Appearance.tsx';
import { useTick } from '../lib/now.ts';
import { byClient, useWaiting, type Waiting } from '../lib/waiting.ts';
import { Pop } from '../ui/Pop.tsx';
import { useBusyPlaces } from '../lib/ask.ts';
import { initials } from '../lib/format.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { NewWorkspace } from '../pages/NewWorkspace.tsx';
import { needsOf } from '../schedule/needs.ts';

/** Where its name goes when it is only an icon. */
const place = (el: HTMLElement) => { const box = el.getBoundingClientRect(); el.style.setProperty('--ty', `${box.top + box.height / 2}px`); };

function Item({ icon, label, on, count, quiet, busy, folded, onClick, expanded }: { icon: string; label: string; on?: boolean; count?: number; quiet?: boolean; busy?: boolean; folded: boolean; onClick: (el: HTMLButtonElement) => void; expanded?: boolean }) {
  return (
    <button
      className={`nav-i${on ? ' on' : ''}${busy ? ' busy' : ''}`}
      onClick={(e) => onClick(e.currentTarget)}
      aria-expanded={expanded}
      data-tip={folded ? label : undefined}
      onPointerEnter={(e) => place(e.currentTarget)}
      onFocus={(e) => place(e.currentTarget)}
      aria-label={busy ? `${label}, an agent is working here` : label}
    >
      <Icon svg={icon} />
      <span className="lb2">{label}</span>
      {busy && <i className="dot" aria-hidden="true" />}
      <em className={`cnt${quiet ? ' q' : ''}`}>{count || ''}</em>
    </button>
  );
}

function Switcher({ workspace }: { workspace: Doc<'workspace'> }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const { all } = useWorkspace();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <div className="nav-wsw" ref={ref}>
      <button className="nav-ws" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title="Switch brand or client">
        <span className="mk">{initials(workspace.data.name).slice(0, 1)}</span>
        <span className="nm"><b>{workspace.data.name}</b><small>{workspace.data.kind === 'client' ? 'client' : 'brand'}</small></span>
        <Icon svg={IC.chev} />
      </button>
      <div className={`wsm${open ? ' on' : ''}`} role="menu">
        {all.filter((w) => w.data.status === 'active' || w.id === workspace.id).map((w) => (
          <button key={w.id} className={w.id === workspace.id ? 'on' : ''} onClick={() => { chooseWorkspace(w.id); setOpen(false); go('backlog'); }}>
            <i /><span>{w.data.name}</span><small>{w.data.kind}</small>
          </button>
        ))}
        <hr />
        <button onClick={() => { setOpen(false); setAdding(true); }}><Icon svg={IC.plus} /><span>New brand or client</span></button>
      </div>
      {adding && <NewWorkspace onClose={() => setAdding(false)} />}
    </div>
  );
}

/** Everything waiting on the person, by client, each one a way to where it is answered. */
function WaitingList({ waiting, current, anchor, onClose, onOpen }: { waiting: Waiting[]; current: Doc<'workspace'>; anchor: HTMLElement; onClose: () => void; onOpen: (waiting: Waiting) => void }) {
  const { all } = useWorkspace();
  const groups = byClient(waiting, all, current.id);
  const open = (w: Waiting) => {
    onClose();
    if (w.workspaceId && w.workspaceId !== current.id) chooseWorkspace(w.workspaceId);
    onOpen(w);
    goToPlace(w.place);
  };
  const here = groups.find((g) => g.id === current.id)?.items.length ?? 0;
  return (
    <Pop anchor={anchor} title="Waiting for you" sub={here ? undefined : `Nothing for ${current.data.name}.`} onClose={onClose} width={400}>
      <div className="waitl">
        {groups.map((g) => (
          <section key={g.id || 'all'}>
            <h4><span>{g.name}</span><em>{g.items.length}</em></h4>
            {g.items.map((w, i) => (
              <button type="button" key={w.key} className="waitl-r" onClick={() => open(w)} {...(i === 0 && g === groups[0] ? { 'data-first': true } : {})}>
                <b>{w.what}</b><small>{w.about}</small>
              </button>
            ))}
          </section>
        ))}
      </div>
    </Pop>
  );
}

export function Nav({ workspace, route, folded, onFold, onWaiting }: { workspace: Doc<'workspace'>; route: Route; folded: boolean; onFold: () => void; onWaiting: (waiting: Waiting) => void }) {
  const projects = useDocs('project', workspace.id);
  const concepts = useDocs('concept', workspace.id);
  const captures = useDocs('capture', workspace.id);
  const notes = useDocs('note', workspace.id);
  const slots = useDocs('slot', workspace.id);
  const checkins = useDocs('checkin', workspace.id);
  const workflows = useDocs('workflow', workspace.id);
  const providers = useStudio((s) => s.providers);
  const busy = useBusyPlaces(workspace.id);
  const waiting = useWaiting();
  // The count is this client's own; the list shows every client's.
  const mine = waiting.filter((w) => !w.workspaceId || w.workspaceId === workspace.id).length;
  const [list, setList] = useState<HTMLElement | null>(null);
  useTick();
  // A piece that went out is finished, even one reopened afterwards.
  const wentOut = new Set(slots.filter((s) => s.data.status === 'posted').map((s) => s.data.projectId));
  const inStudio = projects.filter((p) => ['board', 'draft', 'media'].includes(p.data.stage) && p.data.record !== 'posted' && !wentOut.has(p.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  // A campaign's pieces are decided on the campaign, and counted there.
  const undecided = concepts.filter((c) => c.data.status === 'new' && !c.data.campaignId).length;
  // The same list the schedule leads with, so the count and the page agree.
  const asking = needsOf(projects.filter((p) => p.workspaceId === workspace.id), slots.filter((s) => s.workspaceId === workspace.id), checkins.filter((c) => c.workspaceId === workspace.id)).length;
  const reading = captures.some((c) => c.data.status === 'reading');
  const working = (page: string) => [...busy].some((place) => place === page || place.startsWith(`${page}:`));
  const trouble = providers.length > 0 && !providers.some((p) => p.state === 'ready' || p.state === 'checking');
  return (
    <nav className="nav" aria-label="Navigation">
      <Switcher workspace={workspace} />
      <div className="nav-b">
        <Item folded={folded} icon={IC.bl} label="Backlog" on={route.page === 'backlog' || route.page === 'deck' || route.page === 'campaign'} count={undecided} busy={working('backlog') || working('campaign')} onClick={() => go('backlog')} />
        <Item folded={folded} icon={IC.sch} label="Schedule" on={route.page === 'schedule'} count={asking} busy={working('schedule')} onClick={() => go('schedule')} />
        <Item folded={folded} icon={IC.research} label="Research" on={route.page === 'research'} count={captures.length} quiet busy={reading || working('research')} onClick={() => go('research')} />
        <Item folded={folded} icon={IC.lib} label="Library" on={route.page === 'library'} busy={working('library')} onClick={() => go('library')} />
        <Item folded={folded} icon={IC.brand} label="Brand" on={route.page === 'brand'} busy={working('brand')} onClick={() => go('brand')} />
        <div className="nav-sep" />
        <div className="nav-g"><span>In studio</span><span>{inStudio.length || ''}</span></div>
        {inStudio.length ? inStudio.map((p) => (
          <button key={p.id} className={`nav-p${route.page === 'project' && route.id === p.id ? ' on' : ''}`} onClick={() => go('project', p.id)} title={p.data.title}>
            <span className={`fi${busy.has(`project:${p.id}`) ? ' working' : ''}`}><Icon svg={formatIcon(p.data.format)} /></span><b>{p.data.title}</b><small>{STAGE_LABEL[p.data.stage]}</small>
          </button>
        )) : <p className="nav-e">Pieces you are building show here.</p>}
      </div>
      <div className="nav-f">
        {waiting.length > 0 && <Item folded={folded} icon={IC.wait} label="Waiting for you" count={mine} expanded={Boolean(list)} onClick={(el) => setList(list ? null : el)} />}
        {list && <WaitingList waiting={waiting} current={workspace} anchor={list} onClose={() => setList(null)} onOpen={onWaiting} />}
        <Item folded={folded} icon={IC.paste} label="Records" on={route.page === 'records'} busy={working('records')} onClick={() => go('records')} />
        <Item folded={folded} icon={IC.learn} label="Knowledge" on={route.page === 'knowledge'} count={notes.filter((n) => n.data.proposed && n.workspaceId === workspace.id).length} quiet onClick={() => go('knowledge')} />
        <Item folded={folded} icon={IC.flow} label="Workflows" on={route.page === 'workflows' || route.page === 'workflow'} count={workflows.filter((w) => w.workspaceId === workspace.id && w.data.proposal).length} busy={working('workflows') || working('workflow')} onClick={() => go('workflows')} />
        <Item folded={folded} icon={IC.how} label="How things get made" on={route.page === 'how' || route.page === 'style'} busy={working('how') || working('style')} onClick={() => go('how')} />
        <Item folded={folded} icon={IC.backup} label="Backup" on={route.page === 'backup'} onClick={() => go('backup')} />
        <Item folded={folded} icon={IC.agents} label="Agents" on={route.page === 'agents'} count={trouble ? 1 : 0} onClick={() => go('agents')} />
        <Appearance folded={folded} place={place} />
        <Item folded={folded} icon={IC.side} label={folded ? 'Open sidebar' : 'Close sidebar'} onClick={onFold} />
      </div>
    </nav>
  );
}
