// The backlog as a table: every idea and piece, to sort, narrow, open and move along from where it is.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL, RECORD_LABEL } from '@studio/shared/labels';
import { Decide } from '../idea/Decide.tsx';
import { op } from '../lib/api.ts';
import { useTask } from '../lib/ask.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { RecordForm } from '../records/Records.tsx';
import { SetTime } from '../schedule/SetTime.tsx';
import { findTime } from '../schedule/tasks.ts';
import { dateIn, timeIn, weekdayIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { finalWs } from '../studio/Final.tsx';
import { goTo } from '../studio/piece.ts';
import { holdFocus } from '../ui/focus.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { Menu, type Item } from '../ui/Menu.tsx';
import { isAway, kindOf, rowsOf, sorted, STANDS, type Row, type Sort, type Stand } from './rows.ts';

type View = { stand: Stand | ''; query: string; format: string; platform: string; sort: Sort };
const FRESH: View = { stand: '', query: '', format: '', platform: '', sort: { by: 'updated', down: true } };
/** How each workspace's table was left, so going into a piece and back doesn't undo it. */
const left = new Map<string, View>();

const NONE: Record<Stand, string> = {
  decide: 'Nothing is waiting for your decision.',
  making: 'Nothing is being made. Keep an idea to start on it.',
  approved: 'Nothing is approved and waiting for a time.',
  scheduled: 'Nothing is scheduled.',
  posted: 'Nothing has been marked posted yet.',
  turned: 'Nothing has been turned down.',
  archived: 'Nothing is archived.',
};

const COLUMNS: Array<[Sort['by'], string, string]> = [['title', 'Idea', 'c-idea'], ['format', 'Format', 'c-fmt'], ['stage', 'Stage', 'c-stage'], ['when', 'Goes out', 'c-when'], ['updated', 'Updated', 'c-up']];
/** Names run A to Z first; dates start with the newest, or the next to go out. */
const first = (by: Sort['by']): boolean => by === 'updated';
const SORTS: Array<[string, Sort]> = [
  ['Latest change', { by: 'updated', down: true }], ['Name', { by: 'title', down: false }], ['Stage', { by: 'stage', down: false }],
  ['Goes out soonest', { by: 'when', down: false }], ['Format', { by: 'format', down: false }],
];

type Panel = { id: string; kind: 'time' | 'record' | 'turn' };

export function Ideas({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const ws = workspace.id;
  const concepts = useDocs('concept', ws).filter((c) => c.workspaceId === ws);
  const projects = useDocs('project', ws).filter((p) => p.workspaceId === ws);
  const slots = useDocs('slot', ws).filter((s) => s.workspaceId === ws);
  const accounts = useDocs('account', ws).filter((a) => a.workspaceId === ws);
  const rows = rowsOf(concepts, projects, slots);
  const [view, setView] = useState<View>(() => left.get(ws) ?? FRESH);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [doomed, setDoomed] = useState<string>('');
  const zone = zoneOf(workspace);
  const change = (to: Partial<View>) => setView((v) => ({ ...v, ...to }));
  useEffect(() => { left.set(ws, view); }, [ws, view]);

  const plain = (words: string) => words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const terms = plain(view.query).split(/\s+/).filter(Boolean);
  const narrowed = rows.filter((r) => {
    if (view.format && r.format !== view.format) return false;
    if (view.platform && r.platform !== view.platform) return false;
    if (!terms.length) return true;
    const about = plain([r.title, kindOf(r), r.label, r.concept?.data.hook, r.concept?.data.angle, r.concept?.data.topic, r.concept?.data.rejectReason, accounts.find((a) => a.id === r.accountId)?.data.name].join(' \n '));
    return terms.every((t) => about.includes(t));
  });
  const here = (r: Row, stand: Stand | '') => (stand ? r.stand === stand : !isAway(r.stand));
  const shown = sorted(narrowed.filter((r) => here(r, view.stand)), view.sort);
  const filtering = Boolean(view.query || view.format || view.platform);

  // Arriving on one line from elsewhere shows it, whatever the table was narrowed to.
  useEffect(() => {
    const asked = rows.find((r) => r.id === selected);
    if (asked && !shown.some((r) => r.id === selected)) change({ stand: isAway(asked.stand) ? asked.stand : '', query: '', format: '', platform: '' });
  }, [selected]);

  const formats = [...new Set(rows.map((r) => r.format))].sort((a, b) => FORMAT_LABEL[a].localeCompare(FORMAT_LABEL[b]));
  const platforms = [...new Set(rows.map((r) => r.platform))].sort();
  const gone = rows.find((r) => r.id === doomed);
  const mixed = new Set(rows.map((r) => r.accountId)).size > 1;
  const order = (by: Sort['by']) => change({ sort: view.sort.by === by ? { by, down: !view.sort.down } : { by, down: first(by) } });
  const select = (r: Row) => (r.concept ? go('backlog', r.id === selected ? '' : r.id) : go('project', r.project!.id));

  return (
    <section className="bt-wrap" aria-label="Ideas">
      <div className="kn-find">
        <label className="kn-q"><Icon svg={IC.research} /><input value={view.query} onChange={(e) => change({ query: e.target.value })} placeholder="Search ideas" aria-label="Search ideas" />{view.query && <button type="button" onClick={() => change({ query: '' })} aria-label="Clear search"><Icon svg={IC.x} /></button>}</label>
        {(formats.length > 1 || view.format) && <select className="nin" value={view.format} onChange={(e) => change({ format: e.target.value })} aria-label="Format"><option value="">All formats</option>{formats.map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}</select>}
        {(platforms.length > 1 || view.platform) && <select className="nin" value={view.platform} onChange={(e) => change({ platform: e.target.value })} aria-label="Platform"><option value="">All platforms</option>{platforms.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>}
        <select className="nin bt-sort" value={`${view.sort.by}:${view.sort.down}`} onChange={(e) => change({ sort: SORTS.find(([, s]) => `${s.by}:${s.down}` === e.target.value)?.[1] ?? view.sort })} aria-label="Sort by">
          {!SORTS.some(([, s]) => s.by === view.sort.by && s.down === view.sort.down) && <option value={`${view.sort.by}:${view.sort.down}`}>Sorted</option>}
          {SORTS.map(([name, s]) => <option key={name} value={`${s.by}:${s.down}`}>{name}</option>)}
        </select>
      </div>
      <div className="kn-tabs">
        {STANDS.map(([stand, name]) => {
          const count = narrowed.filter((r) => here(r, stand)).length;
          if ((stand === 'turned' || stand === 'archived') && view.stand !== stand && !rows.some((r) => r.stand === stand)) return null;
          return <button type="button" key={name} aria-pressed={view.stand === stand} onClick={() => change({ stand })}>{name}{count > 0 && <em>{count}</em>}</button>;
        })}
      </div>
      {shown.length ? (
        <table className="bt">
          <thead>
            <tr>
              {COLUMNS.map(([by, name, cls]) => (
                <th key={by} className={cls} aria-sort={view.sort.by === by ? (view.sort.down ? 'descending' : 'ascending') : undefined}>
                  <button type="button" onClick={() => order(by)}>{name}<span aria-hidden="true">{view.sort.by === by ? (view.sort.down ? '↓' : '↑') : ''}</span></button>
                </th>
              ))}
              <th className="c-do"><span className="sr">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <Fragment key={r.id}>
                <Line row={r} zone={zone} account={mixed ? accounts.find((a) => a.id === r.accountId)?.data.name : undefined}
                  on={selected === r.id} open={panel?.id === r.id} onSelect={() => select(r)} onPanel={(kind) => setPanel(kind ? { id: r.id, kind } : null)} onDelete={() => setDoomed(r.id)} panel={panel?.id === r.id ? panel.kind : null} />
                {panel?.id === r.id && (
                  <tr className="bt-p">
                    <td colSpan={COLUMNS.length + 1}>
                      {panel.kind === 'time' && r.project && <Time project={r.project} zone={zone} place={r.concept ? `backlog:${r.id}` : `project:${r.project.id}`} onAsk={() => { if (r.concept && selected !== r.id) go('backlog', r.id); }} onDone={() => setPanel(null)} />}
                      {panel.kind === 'record' && r.project && <RecordForm target={{ kind: 'project', id: r.project.id, workspaceId: ws }} current={r.project.data.record} onDone={() => setPanel(null)} />}
                      {panel.kind === 'turn' && r.concept && <Decide idea={r.concept} asking={() => setPanel(null)} />}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      ) : filtering || !view.stand ? (
        <div className="kn-none"><h3>{filtering ? 'No ideas match' : 'Nothing here for now'}</h3>{filtering && <button type="button" className="btn sm" onClick={() => change({ query: '', format: '', platform: '' })}>Clear filters</button>}</div>
      ) : (
        <div className="kn-none"><p>{NONE[view.stand]}</p><button type="button" className="btn sm" onClick={() => change({ stand: '' })}>Show all</button></div>
      )}
      {gone?.concept && <Delete idea={gone.concept} onClose={(deleted) => { setDoomed(''); if (deleted && selected === gone.id) go('backlog'); }} />}
    </section>
  );
}

function Line({ row: r, zone, account, on, open, panel, onSelect, onPanel, onDelete }: {
  row: Row; zone: string; account: string | undefined; on: boolean; open: boolean; panel: Panel['kind'] | null;
  onSelect: () => void; onPanel: (kind: Panel['kind'] | null) => void; onDelete: () => void;
}) {
  const [sending, setSending] = useState(false);
  const { concept, project, slot, stand } = r;
  const ws = (project ?? concept)!.workspaceId!;
  const run = (name: string, input: Record<string, unknown>, done?: string) => {
    setSending(true);
    op(name, input, ws).then(() => { if (done) toast(done); }).catch(failed).finally(() => setSending(false));
  };
  const studio = () => go('project', project!.id);
  const final = () => { goTo(project!.id, finalWs('')); studio(); };
  const posted = () => run('slot_posted', { id: slot?.id ?? project!.id }, 'Marked posted. Add the link on the schedule.');
  const schedule = () => go('schedule', slot?.id ?? '');
  const passed = stand === 'scheduled' && slot!.data.status === 'scheduled' && Date.parse(slot!.data.at) < Date.now();
  const record = project && !['not_sent', 'posted', 'archived'].includes(project.data.record) ? RECORD_LABEL[project.data.record] : '';
  const finishing = stand === 'making' && project?.data.stage === 'media';

  // The one thing that moves this line along.
  const next: { label: string; pri?: boolean; run: () => void; expanded?: boolean } | null =
    stand === 'decide' ? { label: 'Review', pri: true, run: () => go('deck', r.id) }
    : stand === 'making' ? (finishing ? { label: 'Finalize', pri: true, run: final } : project ? { label: 'Open', run: studio } : null)
    : stand === 'approved' ? { label: 'Schedule', pri: true, expanded: panel === 'time', run: () => onPanel(panel === 'time' ? null : 'time') }
    : stand === 'scheduled' ? (slot!.data.status === 'proposed' ? { label: 'Review time', pri: true, run: schedule } : { label: 'Mark posted', pri: passed, run: posted })
    : stand === 'posted' ? (slot ? { label: 'Results', run: schedule } : project ? { label: 'Open', run: studio } : null)
    : stand === 'turned' ? { label: 'Bring back', run: () => run('concept_decide', { id: concept!.id, decision: 'reopen' }) }
    : { label: 'Restore', run: () => run('record_set', { targetKind: 'project', targetId: project!.id, status: slot?.data.status === 'posted' ? 'posted' : 'not_sent' }, 'Back in the backlog') };

  const items: Item[] = [
    ...(project && !(next?.label === 'Open') ? [{ label: 'Open in the studio', icon: IC.pencil, run: studio }] : []),
    ...(stand === 'making' && !finishing && project && (project.data.stage === 'draft') ? [{ label: 'Go to the final step', icon: IC.okb, run: final }] : []),
    ...(['approved', 'scheduled', 'posted'].includes(stand) && project?.data.finalVersionId ? [{ label: 'See the final', icon: IC.okb, run: final }] : []),
    ...(stand === 'approved' ? [{ label: 'Mark as posted', icon: IC.send, run: posted }] : []),
    ...(stand === 'scheduled' ? [{ label: 'See it on the schedule', icon: IC.sch, run: schedule }] : []),
    ...(project && !isAway(stand) && stand !== 'decide' ? [
      { label: 'Record client status…', icon: IC.people, run: () => onPanel('record') },
      { label: 'Archive', icon: IC.lib, run: () => run('record_set', { targetKind: 'project', targetId: project.id, status: 'archived' }, 'Archived') },
    ] : []),
    // An idea with work under way is archived instead: turning it down is for what hasn't been started.
    ...(concept && (stand === 'decide' || (stand === 'making' && (!project || project.data.stage === 'todo'))) ? [{ label: 'Turn down…', icon: IC.x, run: () => onPanel('turn') }] : []),
    ...(concept && !project ? [{ label: 'Delete idea…', icon: IC.trash, run: onDelete, apart: true }] : []),
  ];

  let when: ReactNode = null;
  if (r.when) when = <><span>{weekdayIn(r.when, zone)}, {dateIn(r.when, zone)}</span><small>{timeIn(r.when, zone)}</small></>;

  return (
    <tr className={`bt-r${on ? ' sel' : ''}${open ? ' open' : ''}${isAway(stand) ? ' away' : ''}`} data-id={r.id}
      onClick={(e) => { if (!(e.target as Element).closest('button, a, .kmenu')) onSelect(); }}
      onDoubleClick={(e) => { if (project && !(e.target as Element).closest('button, a, .kmenu')) studio(); }}>
      <td className="c-idea">
        <div className="bt-t">
          <span className="fi"><Icon svg={formatIcon(r.format)} /></span>
          <div>
            <button type="button" onClick={onSelect} aria-current={on || undefined}>{r.title}</button>
            <small className="bt-kind">{kindOf(r)}</small>
            {stand === 'turned' && concept?.data.rejectReason ? <small>{concept.data.rejectReason}</small> : account ? <small>{account}</small> : null}
          </div>
        </div>
      </td>
      <td className="c-fmt"><span>{FORMAT_LABEL[r.format]}</span><small>{PLATFORM_LABEL[r.platform]}</small></td>
      <td className="c-stage">
        <i className={`tag${stand === 'decide' || passed || r.label === 'Needs your yes' ? ' f' : ''}`}>{passed ? 'Did it go out?' : r.label}</i>
        {record && <small>Client: {record.toLowerCase()}</small>}
      </td>
      <td className="c-when">{when}</td>
      <td className="c-up">{ago(r.updated)}</td>
      <td className="c-do">
        <div className="bt-a">
          {items.length > 0 && <Menu about={r.title} items={items} />}
          {next && <button type="button" className={`btn sm${next.pri ? ' pri' : ''}`} disabled={sending} aria-expanded={next.expanded} onClick={next.run}>{next.label}</button>}
        </div>
      </td>
    </tr>
  );
}

/** Giving an approved piece its time without leaving the table. */
function Time({ project, zone, place, onAsk, onDone }: { project: Doc<'project'>; zone: string; place: string; onAsk: () => void; onDone: () => void }) {
  const task = useTask(project.workspaceId!, place);
  const [setting, setSetting] = useState(false);
  const ask = findTime(project);
  if (setting) {
    return <SetTime zone={zone} label="Schedule" onCancel={() => setSetting(false)} onSave={(at) => op('slot_save', { projectId: project.id, at }, project.workspaceId).then(() => { toast('Scheduled'); onDone(); }).catch(failed)} />;
  }
  return (
    <div className="bt-time">
      <span>{task.ready ? 'When should it go out?' : 'Set a time, or connect an agent to find one.'}</span>
      <button type="button" className="lk" onClick={onDone}>Cancel</button>
      <button type="button" className="btn sm" onClick={() => setSetting(true)}>Set it myself</button>
      <button type="button" className="btn sm pri" disabled={!task.ready || task.busy} onClick={() => { onAsk(); void task.run(ask.label, ask.text); }}>{task.doing(ask.label) ? 'Finding a time' : 'Find a time'}</button>
    </div>
  );
}

function Delete({ idea, onClose }: { idea: Doc<'concept'>; onClose: (deleted: boolean) => void }) {
  const [sending, setSending] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), onClose(false));
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [onClose]);
  const remove = () => {
    setSending(true);
    op('concept_remove', { id: idea.id }, idea.workspaceId).then(() => { toast('Idea deleted'); onClose(true); }).catch((error) => { setSending(false); failed(error); });
  };
  return createPortal(
    <div className="modal" onPointerDown={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="modal-c kdel" role="alertdialog" aria-modal="true" aria-labelledby="idel-t" onKeyDown={holdFocus}>
        <h2 id="idel-t">Delete this idea?</h2>
        <p><b>{idea.data.title}</b></p>
        <p>Agents forget it was ever pitched, so it may come back. Turning it down keeps your reason.</p>
        <div className="kf-a">
          <button type="button" className="btn sm" ref={cancel} onClick={() => onClose(false)}>Cancel</button>
          <button type="button" className="btn sm pri" disabled={sending} onClick={remove}>Delete idea</button>
        </div>
      </div>
    </div>,
    document.querySelector('.app') ?? document.body,
  );
}
