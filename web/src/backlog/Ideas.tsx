// The backlog as a table: every idea and piece, to sort, narrow, open and move along from where it is.
// What waits on the person comes first, and each line carries the one or two buttons that move it on.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL, RECORD_LABEL } from '@studio/shared/labels';
import { decideIdea } from '../idea/Decide.tsx';
import { Reason } from '../idea/Reason.tsx';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useTick } from '../lib/now.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { RecordForm } from '../records/Records.tsx';
import { TimePop } from '../schedule/TimePop.tsx';
import { dateIn, timeIn, weekdayIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { finalWs } from '../studio/Final.tsx';
import { goTo } from '../studio/piece.ts';
import { Combobox } from '../ui/Combobox.tsx';
import { holdFocus, useKeptPlace } from '../ui/focus.ts';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { Menu, type Item } from '../ui/Menu.tsx';
import { Pop } from '../ui/Pop.tsx';
import { isAway, kindOf, rowsOf, sorted, STANDS, type Row, type Sort, type Stand } from './rows.ts';
import { NeedsYou, needsYou } from '../ui/NeedsYou.tsx';
import { answerWords } from '../idea/Questions.tsx';

type View = { stand: Stand | ''; query: string; format: string; platform: string; sort: Sort };
const FRESH: View = { stand: '', query: '', format: '', platform: '', sort: { by: 'next', down: false } };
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

const COLUMNS: Array<[Sort['by'], string, string]> = [['title', 'Idea', 'c-idea'], ['stage', 'Stage', 'c-stage'], ['when', 'Goes out', 'c-when'], ['updated', 'Updated', 'c-up']];
/** Names run A to Z first; dates start with the newest, or the next to go out. */
const first = (by: Sort['by']): boolean => by === 'updated';
const SORTS: Array<[string, Sort]> = [
  ['Needs you first', { by: 'next', down: false }], ['Latest change', { by: 'updated', down: true }], ['Name', { by: 'title', down: false }],
  ['Format', { by: 'format', down: false }], ['Stage', { by: 'stage', down: false }], ['Goes out soonest', { by: 'when', down: false }],
];

type PopKind = 'time' | 'record' | 'turn';
type Open = { id: string; kind: PopKind; anchor: HTMLElement };

export function Ideas({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const ws = workspace.id;
  // Until it is kept, a campaign's piece is decided on its campaign.
  const concepts = useDocs('concept', ws).filter((c) => c.workspaceId === ws && !(c.data.campaignId && c.data.status === 'new'));
  const campaigns = useDocs('campaign', ws);
  const projects = useDocs('project', ws).filter((p) => p.workspaceId === ws);
  const slots = useDocs('slot', ws).filter((s) => s.workspaceId === ws);
  const checkins = useDocs('checkin', ws).filter((c) => c.workspaceId === ws);
  const accounts = useDocs('account', ws).filter((a) => a.workspaceId === ws);
  const rows = rowsOf(concepts, projects, slots, checkins);
  const place = useKeptPlace<HTMLElement>('tr.bt-r');
  useTick();
  const [view, setView] = useState<View>(() => left.get(ws) ?? FRESH);
  const [open, setOpen] = useState<Open | null>(null);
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
  // An idea opens on its card in the deck, decided or not; a campaign's undecided piece is decided on its campaign.
  const select = (r: Row) => (!r.concept ? go('project', r.project!.id) : r.concept.data.campaignId && r.concept.data.status === 'new' ? go('backlog', r.id === selected ? '' : r.id) : go('deck', r.id));
  const opened = open ? rows.find((r) => r.id === open.id) : undefined;
  const close = () => setOpen(null);
  // Sorted by what needs doing, the table says where waiting on you ends.
  const grouped = view.sort.by === 'next' && !view.stand && shown.some((r) => r.needs) && shown.some((r) => !r.needs);
  // How many ideas can be made now, and how many wait on a format being studied.
  const unmade = rows.filter((r) => r.concept && !r.project && !isAway(r.stand));
  const readyNow = unmade.filter((r) => !r.waits).length;
  const onStudy = unmade.filter((r) => r.waits === 'study');
  const studiesWaiting = new Set(onStudy.map((r) => r.concept!.data.studyId)).size;
  const unsettled = unmade.filter((r) => r.waits === 'format').length;

  return (
    <section className="bt-wrap" aria-label="Ideas" tabIndex={-1} {...place}>
      <div className="bt-bar">
        <label className="kn-q"><Icon svg={IC.research} /><input value={view.query} onChange={(e) => change({ query: e.target.value })} placeholder="Search ideas" aria-label="Search ideas" />{view.query && <button type="button" onClick={() => change({ query: '' })} aria-label="Clear search"><Icon svg={IC.x} /></button>}</label>
        <div className="bt-sel">
          {(formats.length > 1 || view.format) && <Combobox label="Format" value={view.format} onChange={(format) => change({ format })} choices={[{ value: '', label: 'All formats' }, ...formats.map((f) => ({ value: f, label: FORMAT_LABEL[f] }))]} />}
          {(platforms.length > 1 || view.platform) && <Combobox label="Platform" value={view.platform} onChange={(platform) => change({ platform })} choices={[{ value: '', label: 'All platforms' }, ...platforms.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))]} />}
          <Combobox label="Sort by" value={`${view.sort.by}:${view.sort.down}`} onChange={(v) => change({ sort: SORTS.find(([, s]) => `${s.by}:${s.down}` === v)?.[1] ?? view.sort })}
            choices={[
              ...(!SORTS.some(([, s]) => s.by === view.sort.by && s.down === view.sort.down) ? [{ value: `${view.sort.by}:${view.sort.down}`, label: 'Sorted by column' }] : []),
              ...SORTS.map(([name, s]) => ({ value: `${s.by}:${s.down}`, label: name })),
            ]} />
        </div>
      </div>
      <div className="bt-tabs" role="group" aria-label="Show">
        {STANDS.map(([stand, name]) => {
          const count = narrowed.filter((r) => here(r, stand)).length;
          if ((stand === 'turned' || stand === 'archived') && view.stand !== stand && !rows.some((r) => r.stand === stand)) return null;
          const waiting = stand && narrowed.some((r) => r.stand === stand && r.needs);
          return <button type="button" key={name} className={isAway(stand as Stand) ? 'away' : ''} aria-pressed={view.stand === stand} onClick={() => change({ stand })}>{name}{count > 0 && <em className={waiting ? 'you' : ''}>{count}</em>}</button>;
        })}
      </div>
      {(onStudy.length > 0 || unsettled > 0) && (
        <p className="bt-count">
          <b>{readyNow} ready to make.</b>
          {onStudy.length > 0 && <> {onStudy.length} {onStudy.length === 1 ? 'needs' : 'need'} {studiesWaiting} {studiesWaiting === 1 ? 'format' : 'formats'} studied. <button type="button" className="lk" onClick={() => go('workflows', 'making')}>See the formats to study</button></>}
          {unsettled > 0 && <> {unsettled} {unsettled === 1 ? 'has' : 'have'} no format yet: open {unsettled === 1 ? 'it' : 'one'} to find it.</>}
        </p>
      )}
      {shown.length ? (
        <table className="bt" role="table">
          <thead role="rowgroup">
            <tr role="row">
              {COLUMNS.map(([by, name, cls]) => (
                <th key={by} role="columnheader" className={cls} aria-sort={view.sort.by === by ? (view.sort.down ? 'descending' : 'ascending') : undefined}>
                  <button type="button" onClick={() => order(by)}>{name}<span aria-hidden="true">{view.sort.by === by ? (view.sort.down ? '↓' : '↑') : ''}</span></button>
                </th>
              ))}
              <th role="columnheader" className="c-do"><span className="sr">Actions</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {shown.map((r, i) => (
              <Fragment key={r.id}>
                {grouped && (i === 0 ? r.needs : shown[i - 1]!.needs && !r.needs) && <tr className="bt-grp" role="row"><th role="rowheader" colSpan={COLUMNS.length + 1} scope="rowgroup">{r.needs ? 'Waiting on you' : 'Everything else'}</th></tr>}
                <Line row={r} zone={zone} account={mixed ? accounts.find((a) => a.id === r.accountId)?.data.name : undefined} campaign={campaigns.find((c) => c.id === (r.concept?.data.campaignId ?? r.project?.data.campaignId))}
                  on={selected === r.id} popped={open?.id === r.id ? open.kind : null} onSelect={() => select(r)}
                  onPop={(kind, anchor) => setOpen(open?.id === r.id && open.kind === kind ? null : { id: r.id, kind, anchor })} onDelete={() => setDoomed(r.id)} />
              </Fragment>
            ))}
          </tbody>
        </table>
      ) : filtering || !view.stand ? (
        <div className="kn-none"><h3>{filtering ? 'No ideas match' : 'Nothing here for now'}</h3>{filtering && <button type="button" className="btn sm" onClick={() => change({ query: '', format: '', platform: '' })}>Clear filters</button>}</div>
      ) : (
        <div className="kn-none"><p>{NONE[view.stand]}</p><button type="button" className="btn sm" onClick={() => change({ stand: '' })}>Show all</button></div>
      )}
      {open && opened && open.kind === 'time' && opened.project && (
        <TimePop anchor={open.anchor} title="When should it go out?" sub={opened.title} zone={zone} saveLabel="Schedule" onClose={close}
          onSave={(at) => op('slot_save', { projectId: opened.project!.id, at }, ws).then(() => toast('Scheduled'))}
          agent={{ project: opened.project, place: opened.concept ? `backlog:${opened.id}` : `project:${opened.project.id}`, onAsk: () => { if (opened.concept && selected !== opened.id) go('backlog', opened.id); } }} />
      )}
      {open && opened && open.kind === 'record' && opened.project && (
        <Pop anchor={open.anchor} title="Client record" sub={opened.title} onClose={close} width={420}>
          <RecordForm target={{ kind: 'project', id: opened.project.id, workspaceId: ws }} current={opened.project.data.record} onDone={close} />
        </Pop>
      )}
      {open && opened && open.kind === 'turn' && opened.concept && (
        <Pop anchor={open.anchor} title="Why not this one?" sub={opened.title} onClose={close} width={400}>
          <Reason onCancel={close} onSave={(why) => { close(); decideIdea(opened.concept!, 'reject', why).catch(failed); }} />
        </Pop>
      )}
      {gone?.concept && <Delete idea={gone.concept} onClose={(deleted) => { setDoomed(''); if (deleted && selected === gone.id) go('backlog'); }} />}
    </section>
  );
}

type Act = { label: string; pri?: boolean; run: (anchor: HTMLElement) => void; pop?: PopKind };

function Line({ row: r, zone, account, campaign, on, popped, onSelect, onPop, onDelete }: {
  row: Row; zone: string; account: string | undefined; campaign?: Doc<'campaign'>; on: boolean; popped: PopKind | null;
  onSelect: () => void; onPop: (kind: PopKind, anchor: HTMLElement) => void; onDelete: () => void;
}) {
  const [sending, setSending] = useState(false);
  const { concept, project, slot, stand } = r;
  const ws = (project ?? concept)!.workspaceId!;
  const asked = stand === 'decide' ? concept?.data.questions.length ?? 0 : 0;
  const run = (name: string, input: Record<string, unknown>, done?: string) => {
    setSending(true);
    op(name, input, ws).then(() => { if (done) toast(done); }).catch(failed).finally(() => setSending(false));
  };
  const decide = (decision: 'keep' | 'reopen') => { setSending(true); decideIdea(concept!, decision).catch(failed).finally(() => setSending(false)); };
  const studio = () => go('project', project!.id);
  const final = () => { goTo(project!.id, finalWs('')); studio(); };
  const posted = () => {
    const id = slot?.id ?? project!.id;
    setSending(true);
    op('slot_posted', { id }, ws)
      .then(() => toast('Marked posted. Add the link on the schedule.', { label: 'Undo', run: () => void op('slot_posted', { id, undo: true }, ws).catch(failed) }))
      .catch(failed).finally(() => setSending(false));
  };
  const schedule = () => go('schedule', slot?.id ?? '');
  const record = project && !['not_sent', 'posted', 'archived'].includes(project.data.record) ? RECORD_LABEL[project.data.record] : '';
  const finishing = stand === 'making' && project?.data.stage === 'media';
  const pop = (kind: PopKind) => (anchor: HTMLElement) => onPop(kind, anchor);

  // What moves this line along, affirmative last. Only what waits on the person is filled in.
  const acts: Act[] =
    stand === 'decide' ? [{ label: 'Not for us', run: pop('turn'), pop: 'turn' }, { label: 'Keep', pri: true, run: () => decide('keep') }]
    : stand === 'making' ? (finishing ? [{ label: 'Pick the final', run: final }] : project ? [{ label: 'Open', run: studio }] : [{ label: r.waits === 'study' ? 'See what it waits on' : 'Settle its format', pri: true, run: () => go('deck', r.id) }])
    : stand === 'approved' ? [{ label: 'Mark posted', run: posted }, { label: 'Schedule', pri: true, run: pop('time'), pop: 'time' }]
    : stand === 'scheduled' ? (slot!.data.status === 'proposed' ? [{ label: 'Review the time', pri: true, run: schedule }] : [{ label: 'Mark posted', pri: r.late, run: posted }])
    : stand === 'posted' ? (r.needs ? [{ label: r.label === 'Numbers to check' ? 'Check the numbers' : 'Add a screenshot', pri: true, run: schedule }] : slot ? [{ label: 'Results', run: schedule }] : project ? [{ label: 'Open', run: studio }] : [])
    : stand === 'turned' ? [{ label: 'Bring back', run: () => decide('reopen') }]
    : [{ label: 'Restore', run: () => run('record_set', { targetKind: 'project', targetId: project!.id, status: slot?.data.status === 'posted' ? 'posted' : 'not_sent' }, 'Back in the backlog') }];

  const anchorOf = useRef<HTMLDivElement>(null);
  const viaMenu = (kind: PopKind) => () => { const b = anchorOf.current?.querySelector<HTMLElement>('.kmenu-b'); if (b) onPop(kind, b); };
  const items: Item[] = [
    ...(stand === 'decide' ? [{ label: 'Review with its sources', icon: IC.play, run: () => go('deck', r.id) }] : []),
    ...(project && !acts.some((a) => a.label === 'Open') ? [{ label: 'Open in the studio', icon: IC.pencil, run: studio }] : []),
    ...(stand === 'making' && !finishing && project?.data.stage === 'draft' ? [{ label: 'Go to the final step', icon: IC.okb, run: final }] : []),
    ...(['approved', 'scheduled', 'posted'].includes(stand) && project?.data.finalVersionId ? [{ label: 'See the final', icon: IC.okb, run: final }] : []),
    ...(stand === 'scheduled' ? [{ label: 'See it on the schedule', icon: IC.sch, run: schedule }] : []),
    ...(campaign ? [{ label: 'Open its campaign', icon: formatIcon('campaign'), run: () => go('campaign', campaign.id) }] : []),
    ...(project && !isAway(stand) && stand !== 'decide' ? [
      { label: 'Client record…', icon: IC.people, run: viaMenu('record') },
      { label: 'Archive', icon: IC.lib, run: () => run('record_set', { targetKind: 'project', targetId: project.id, status: 'archived' }, 'Archived') },
    ] : []),
    // An idea with work under way is archived instead: turning it down is for what hasn't been started.
    ...(concept && stand === 'making' && (!project || project.data.stage === 'todo') ? [{ label: 'Turn down…', icon: IC.x, run: viaMenu('turn') }] : []),
    ...(concept && !project ? [{ label: 'Delete idea…', icon: IC.trash, run: onDelete, apart: true }] : []),
  ];

  let when: ReactNode = <span className="bt-none">{stand === 'approved' ? 'No time yet' : ''}</span>;
  if (r.when) when = <><span>{weekdayIn(r.when, zone)}, {dateIn(r.when, zone)}</span><small>{timeIn(r.when, zone)}</small></>;
  const sub = [kindOf(r), account, campaign?.data.name].filter(Boolean).join(' · ');

  return (
    <tr role="row" className={`bt-r${on ? ' sel' : ''}${popped ? ' open' : ''}${isAway(stand) ? ' away' : ''}`} data-id={r.id} {...needsYou(r.needs, r.label)}
      onClick={(e) => { if (!(e.target as Element).closest('button, a, .kmenu')) onSelect(); }}
      onDoubleClick={(e) => { if (project && !(e.target as Element).closest('button, a, .kmenu')) studio(); }}>
      <td role="cell" className="c-idea">
        <div className="bt-t">
          <span className="fi"><Icon svg={formatIcon(r.format)} /></span>
          <div>
            <button type="button" onClick={onSelect} aria-current={on || undefined}>{r.title}</button>
            <small>{stand === 'turned' && concept?.data.rejectReason ? `“${concept.data.rejectReason}”` : sub}</small>
          </div>
        </div>
      </td>
      <td role="cell" className="c-stage">
        {r.needs ? <NeedsYou>{asked ? answerWords(asked) : r.label}</NeedsYou> : <span className={`mk ${r.tone}`}><i aria-hidden="true" />{r.label}</span>}
        {record && <small>Client: {record.toLowerCase()}</small>}
      </td>
      <td role="cell" className="c-when">{when}</td>
      <td role="cell" className="c-up">{ago(r.updated)}</td>
      <td role="cell" className="c-do">
        <div className="bt-a" ref={anchorOf}>
          {items.length > 0 && <Menu about={r.title} items={items} />}
          {acts.map((a) => (
            <button type="button" key={a.label} className={`btn sm${a.pri ? ' pri' : ''}`} disabled={sending} aria-haspopup={a.pop ? 'dialog' : undefined} aria-expanded={a.pop ? popped === a.pop : undefined}
              onClick={(e) => a.run(e.currentTarget)}>{a.label}</button>
          ))}
        </div>
      </td>
    </tr>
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
