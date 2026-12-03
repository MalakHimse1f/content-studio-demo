// What goes out and when, across the accounts of one workspace: check-ins that are due, finished pieces
// still without a time, the days ahead, and how often each account means to post.
import { useState } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { initials } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { SetTime } from '../schedule/SetTime.tsx';
import { findTime } from '../schedule/tasks.ts';
import { addDays, dateIn, dayIn, fullIn, myZone, timeIn, weekdayIn, weekOf, zoneOf } from '../schedule/when.ts';
import { failed } from '../shell/Toasts.tsx';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';

type Slot = Doc<'slot'>;
type Account = Doc<'account'>;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const clockWords = (time: string) => {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
};

export function slotState(slot: Slot, checkins: Doc<'checkin'>[]): { label: string; tone: '' | 'f' | 'd' } {
  const mine = checkins.filter((c) => c.data.slotId === slot.id);
  if (mine.some((c) => c.data.status === 'review')) return { label: 'Numbers to check', tone: 'f' };
  if (mine.some((c) => c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= Date.now())) return { label: 'Check-in due', tone: 'f' };
  if (slot.data.status === 'posted') return { label: 'Posted', tone: '' };
  if (slot.data.status === 'proposed') return { label: 'Needs your yes', tone: 'f' };
  if (Date.parse(slot.data.at) < Date.now()) return { label: 'Did it go out?', tone: 'f' };
  return { label: 'Scheduled', tone: '' };
}

export function Schedule({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  const ws = workspace.id;
  const slots = useDocs('slot', ws).filter((s) => s.workspaceId === ws && s.data.status !== 'skipped');
  const projects = useDocs('project', ws).filter((p) => p.workspaceId === ws);
  const accounts = useDocs('account', ws).filter((a) => a.workspaceId === ws);
  const checkins = useDocs('checkin', ws).filter((c) => c.workspaceId === ws);
  const plans = useDocs('plan', ws).filter((p) => p.workspaceId === ws);
  const [only, setOnly] = useState('');
  const zone = zoneOf(workspace);
  const today = dayIn(Date.now(), zone);
  const week = weekOf(today);

  const project = (id: string) => projects.find((p) => p.id === id);
  const shown = slots.filter((s) => !only || s.data.accountId === only).sort((a, b) => a.data.at.localeCompare(b.data.at));
  const passed = shown.filter((s) => s.data.status !== 'posted' && dayIn(s.data.at, zone) < today);
  const ahead = shown.filter((s) => !passed.includes(s) && dayIn(s.data.at, zone) >= today);
  const earlier = shown.filter((s) => s.data.status === 'posted' && dayIn(s.data.at, zone) < today).reverse();
  const sections: Array<[string, string, Slot[]]> = [
    ['Still to mark', 'their day has passed', passed],
    ['This week', `through ${dateIn(`${addDays(week, 6)}T12:00:00Z`, 'UTC')}`, ahead.filter((s) => weekOf(dayIn(s.data.at, zone)) === week)],
    ['Next week', `from ${dateIn(`${addDays(week, 7)}T12:00:00Z`, 'UTC')}`, ahead.filter((s) => weekOf(dayIn(s.data.at, zone)) === addDays(week, 7))],
    ['Later', '', ahead.filter((s) => weekOf(dayIn(s.data.at, zone)) > addDays(week, 7))],
    ['Earlier', 'posted, newest first', earlier],
  ];
  const waiting = projects.filter((p) => p.data.stage === 'done' && (!only || p.data.accountId === only) && !slots.some((s) => s.data.projectId === p.id));
  const due = checkins.filter((c) => (c.data.status === 'review' || (c.data.status === 'waiting' && Date.parse(c.data.dueAt) <= Date.now())) && shown.some((s) => s.id === c.data.slotId));
  const used = accounts.filter((a) => slots.some((s) => s.data.accountId === a.id) || projects.some((p) => p.data.stage === 'done' && p.data.accountId === a.id));
  const first = due[0];
  const firstSlot = first && slots.find((s) => s.id === first.data.slotId);

  return (
    <div className="doc-in sched">
      <div className="pg-h">
        <div><h1>Schedule</h1><p className="doc-l">You post. The studio keeps the times, the files and what to do after.{zone !== myZone() ? ` Times are in ${zone}.` : ''}</p></div>
      </div>
      {used.length > 1 && (
        <div className="chips" role="group" aria-label="Show one account">
          <button type="button" className={`chip${only ? '' : ' on'}`} onClick={() => setOnly('')} aria-pressed={!only}>Every account</button>
          {used.map((a) => <button type="button" key={a.id} className={`chip${only === a.id ? ' on' : ''}`} onClick={() => setOnly(only === a.id ? '' : a.id)} aria-pressed={only === a.id}>{a.data.name}</button>)}
        </div>
      )}
      {first && firstSlot && (
        <div className="nextup lead">
          <div>
            <b>{first.data.status === 'review' ? (first.data.metrics.length ? 'Numbers to check' : 'A check-in needs another screenshot') : due.length > 1 ? `${due.length} check-ins are due` : 'A check-in is due'}</b>
            <span>{project(firstSlot.data.projectId)?.data.title}, posted {fullIn(firstSlot.data.postedAt ?? firstSlot.data.at, zone)}. {first.data.status !== 'review' ? 'Paste a screenshot of how it did.' : first.data.metrics.length ? 'Confirm what was read.' : 'Nothing could be read from the screenshot.'}</span>
          </div>
          <button type="button" className="btn pri" onClick={() => go('schedule', firstSlot.id)}>Open it</button>
        </div>
      )}
      {waiting.length > 0 && (
        <section className="sch-sec">
          <h2>Finished, no time yet <span>{waiting.length}</span></h2>
          {waiting.map((p) => <Unplaced key={p.id} project={p} account={accounts.find((a) => a.id === p.data.accountId)} zone={zone} />)}
        </section>
      )}
      {sections.filter(([, , list]) => list.length > 0).map(([title, sub, list]) => {
        const days = [...new Set(list.map((s) => dayIn(s.data.at, zone)))];
        return (
          <section className="sch-sec" key={title}>
            <h2>{title} <span>{sub}</span></h2>
            <div className="week">
              {days.map((day) => (
                <div className="day" key={day}>
                  <h3>{day === today ? 'Today' : weekdayIn(`${day}T12:00:00Z`, 'UTC')}<small>{dateIn(`${day}T12:00:00Z`, 'UTC')}</small></h3>
                  <div className="slots">
                    {list.filter((s) => dayIn(s.data.at, zone) === day).map((s) => <Row key={s.id} slot={s} project={project(s.data.projectId)} account={accounts.find((a) => a.id === s.data.accountId)} state={slotState(s, checkins)} zone={zone} selected={selected === s.id} />)}
                  </div>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {slots.length === 0 && waiting.length === 0 && (
        <div className="nextup">
          <div><b>Nothing to schedule yet</b><span>A piece lands here once you pick its final.</span></div>
          <button type="button" className="btn" onClick={() => go('backlog')}>Go to the backlog</button>
        </div>
      )}
      <Plan workspace={workspace} accounts={accounts.filter((a) => !only || a.id === only)} plans={plans} />
    </div>
  );
}

function Meta({ project, account, platform }: { project: Doc<'project'> | undefined; account: Account | undefined; platform: Data<'slot'>['platform'] }) {
  return (
    <div className="meta">
      <span>{PLATFORM_LABEL[platform]}</span>
      {account && <span className="acct"><i className={`av s${account.data.type === 'brand' ? ' f' : ''}`}>{initials(account.data.name)}</i><b>{account.data.name}</b></span>}
      {project && <span>{FORMAT_LABEL[project.data.format]}</span>}
    </div>
  );
}

function Row({ slot, project, account, state, zone, selected }: { slot: Slot; project: Doc<'project'> | undefined; account: Account | undefined; state: ReturnType<typeof slotState>; zone: string; selected: boolean }) {
  return (
    <div className={`slot${slot.data.status === 'proposed' ? ' open' : ''}${selected ? ' sel' : ''}`}>
      <button type="button" className="sl-h" aria-current={selected} onClick={() => go('schedule', selected ? '' : slot.id)}>
        <span className="sl-time">{timeIn(slot.data.at, zone)}</span>
        <span className="sl-t"><strong>{project?.data.title ?? 'A removed piece'}</strong><Meta project={project} account={account} platform={slot.data.platform} /></span>
        <span className="sl-s">
          {slot.data.by === 'agent' && slot.data.status !== 'posted' && <span className="agtag"><Icon svg={IC.spark} />by the agent</span>}
          <i className={`tag${state.tone ? ` ${state.tone}` : ''}`}>{state.label}</i>
        </span>
      </button>
    </div>
  );
}

function Unplaced({ project, account, zone }: { project: Doc<'project'>; account: Account | undefined; zone: string }) {
  const task = useTask(project.workspaceId!, 'schedule');
  const [setting, setSetting] = useState(false);
  const ask = findTime(project);
  return (
    <div className="unplaced">
      <div className="irow-w">
        <button type="button" className="irow" onClick={() => go('project', project.id)}>
          <span className="fi"><Icon svg={formatIcon(project.data.format)} /></span>
          <span><b>{project.data.title}</b><small>{PLATFORM_LABEL[project.data.platform]}{account ? ` · ${account.data.name}` : ''} · {FORMAT_LABEL[project.data.format]}</small></span>
        </button>
        <button type="button" className="btn sm pri" disabled={!task.ready || task.busy} onClick={() => void task.run(ask.label, ask.text)}>{task.doing(ask.label) ? 'Finding one' : 'Find a time'}</button>
        <button type="button" className="btn sm" onClick={() => setSetting(!setting)} aria-expanded={setting}>Set it myself</button>
      </div>
      {setting && <SetTime zone={zone} label="Schedule" onCancel={() => setSetting(false)} onSave={(at) => op<{ id: string }>('slot_save', { projectId: project.id, at }, project.workspaceId).then((s) => go('schedule', s.id)).catch(failed)} />}
    </div>
  );
}

function Plan({ workspace, accounts, plans }: { workspace: Doc<'workspace'>; accounts: Account[]; plans: Doc<'plan'>[] }) {
  const task = useTask(workspace.id, 'schedule');
  const label = 'Plan how often each account posts';
  const lines = accounts.flatMap((a) => a.data.platforms.map((p) => ({ account: a, platform: p.platform, plan: plans.find((x) => x.data.accountId === a.id && x.data.platform === p.platform) })));
  if (!lines.length) return null;
  const set = (line: (typeof lines)[number], perWeek: number) => void op('plan_save', { accountId: line.account.id, platform: line.platform, perWeek, times: line.plan?.data.times ?? [], reason: 'Set by you.' }, workspace.id).catch(failed);
  return (
    <section className="sch-sec plan">
      <h2>How often <span>posts a week, per account</span></h2>
      <ul>
        {lines.map((line) => {
          const n = line.plan?.data.perWeek;
          return (
            <li key={`${line.account.id}-${line.platform}`}>
              <div>
                <b>{line.account.data.name}<em>{PLATFORM_LABEL[line.platform]}</em></b>
                {line.plan?.data.times.length ? <small className="m">{line.plan.data.times.map((t) => `${WEEKDAYS[t.day]} ${clockWords(t.time)}`).join(' · ')}</small> : null}
                <small>{line.plan?.data.reason || 'Not planned yet.'}</small>
              </div>
              <span className="stp">
                <button type="button" onClick={() => set(line, Math.max(0, (n ?? 1) - 1))} disabled={n === 0} aria-label={`Fewer posts for ${line.account.data.name} on ${PLATFORM_LABEL[line.platform]}`}>−</button>
                <b>{n ?? '–'}</b>
                <button type="button" onClick={() => set(line, Math.min(70, (n ?? 0) + 1))} aria-label={`More posts for ${line.account.data.name} on ${PLATFORM_LABEL[line.platform]}`}>+</button>
              </span>
            </li>
          );
        })}
      </ul>
      <button type="button" className="btn sm" disabled={!task.ready || task.busy} onClick={() => void task.run(label, `${label} for ${workspace.data.name}. Read schedule_get, strategy_get, the accounts and any confirmed check-ins. For each account and platform, save with plan_save how many posts a week it can keep up and which days and times, with a reason that says what it rests on: something you read, our own numbers, or a rule of thumb. Then say in two sentences what you are least sure of.`)}>{task.doing(label) ? 'Planning' : 'Have the agent plan it'}</button>
    </section>
  );
}
