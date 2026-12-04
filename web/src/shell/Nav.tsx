import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { STAGE_LABEL } from '@studio/shared/labels';
import { go, goToPlace, type Route } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { chooseWorkspace, useWorkspace } from '../lib/workspace.ts';
import { useTick } from '../lib/now.ts';
import { useWaiting } from '../lib/waiting.ts';
import { useBusyPlaces } from '../lib/ask.ts';
import { initials } from '../lib/format.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { NewWorkspace } from '../pages/NewWorkspace.tsx';
import { needsOf } from '../schedule/needs.ts';

/** Where its name goes when it is only an icon. */
const place = (el: HTMLElement) => { const box = el.getBoundingClientRect(); el.style.setProperty('--ty', `${box.top + box.height / 2}px`); };

function Item({ icon, label, on, count, quiet, busy, folded, onClick }: { icon: string; label: string; on?: boolean; count?: number; quiet?: boolean; busy?: boolean; folded: boolean; onClick: () => void }) {
  return (
    <button
      className={`nav-i${on ? ' on' : ''}${busy ? ' busy' : ''}`}
      onClick={onClick}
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

export function Nav({ workspace, route, folded, onFold }: { workspace: Doc<'workspace'>; route: Route; folded: boolean; onFold: () => void }) {
  const projects = useDocs('project', workspace.id);
  const concepts = useDocs('concept', workspace.id);
  const captures = useDocs('capture', workspace.id);
  const notes = useDocs('note', workspace.id);
  const slots = useDocs('slot', workspace.id);
  const checkins = useDocs('checkin', workspace.id);
  const providers = useStudio((s) => s.providers);
  const busy = useBusyPlaces(workspace.id);
  const waiting = useWaiting();
  useTick();
  const inStudio = projects.filter((p) => ['board', 'draft', 'media'].includes(p.data.stage)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  const undecided = concepts.filter((c) => c.data.status === 'new').length;
  // The same list the schedule leads with, so the count and the page agree.
  const asking = needsOf(projects.filter((p) => p.workspaceId === workspace.id), slots.filter((s) => s.workspaceId === workspace.id), checkins.filter((c) => c.workspaceId === workspace.id)).length;
  const reading = captures.some((c) => c.data.status === 'reading');
  const working = (page: string) => [...busy].some((place) => place === page || place.startsWith(`${page}:`));
  const trouble = providers.length > 0 && !providers.some((p) => p.state === 'ready' || p.state === 'checking');
  return (
    <nav className="nav" aria-label="Navigation">
      <Switcher workspace={workspace} />
      <div className="nav-b">
        <Item folded={folded} icon={IC.bl} label="Backlog" on={route.page === 'backlog' || route.page === 'deck'} count={undecided} busy={working('backlog')} onClick={() => go('backlog')} />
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
        {waiting.length > 0 && <Item folded={folded} icon={IC.wait} label="Waiting for you" count={waiting.length} onClick={() => { const w = waiting[0]!; if (w.workspaceId) chooseWorkspace(w.workspaceId); goToPlace(w.place); }} />}
        <Item folded={folded} icon={IC.paste} label="Records" on={route.page === 'records'} busy={working('records')} onClick={() => go('records')} />
        <Item folded={folded} icon={IC.learn} label="What agents know" on={route.page === 'knowledge'} count={notes.filter((n) => n.data.proposed).length} quiet onClick={() => go('knowledge')} />
        <Item folded={folded} icon={IC.backup} label="Backup" on={route.page === 'backup'} onClick={() => go('backup')} />
        <Item folded={folded} icon={IC.agents} label="Agents" on={route.page === 'agents'} count={trouble ? 1 : 0} onClick={() => go('agents')} />
        <Item folded={folded} icon={IC.side} label={folded ? 'Open sidebar' : 'Close sidebar'} onClick={onFold} />
      </div>
    </nav>
  );
}
