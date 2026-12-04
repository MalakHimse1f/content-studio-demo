// Picking a time from a button: a date and time in the workspace's zone, or handing the choice to an agent.
import { useState, type FormEvent, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { useTask } from '../lib/ask.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';
import { findTime } from './tasks.ts';
import { fromWall, myZone, wallIn } from './when.ts';

type Props = {
  anchor: HTMLElement; title: string; sub: string; zone: string; at?: string; saveLabel: string;
  onSave: (iso: string) => Promise<unknown>; onClose: () => void;
  /** Offered when a new time is wanted: the agent asked here, and what to do once it is asked. */
  agent?: { project: Doc<'project'>; place: string; onAsk?: () => void };
};

export function TimePop(props: Props) {
  return props.agent ? <WithAgent {...props} agent={props.agent} /> : <Body {...props} />;
}

function WithAgent(props: Props & { agent: NonNullable<Props['agent']> }) {
  const { project, place, onAsk } = props.agent;
  const task = useTask(project.workspaceId!, place);
  const ask = findTime(project);
  const pick = () => { onAsk?.(); void task.run(ask.label, ask.text); toast('An agent is finding a time.'); props.onClose(); };
  return (
    <Body {...props} extra={
      <button type="button" className="btn sm" disabled={!task.ready || task.busy} title={task.ready ? undefined : 'Connect an agent to have one pick'} onClick={pick}>
        <Icon svg={IC.spark} />{task.doing(ask.label) ? 'Finding a time' : 'Let an agent pick'}
      </button>
    } />
  );
}

function Body({ anchor, title, sub, zone, at, saveLabel, onSave, onClose, extra }: Props & { extra?: ReactNode }) {
  const [wall, setWall] = useState(() => wallIn(at ?? new Date(Date.now() + 86_400_000).setMinutes(0, 0, 0), zone));
  const [busy, setBusy] = useState(false);
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!wall) return;
    setBusy(true);
    onSave(fromWall(wall, zone)).then(onClose).catch(failed).finally(() => setBusy(false));
  };
  return (
    <Pop anchor={anchor} title={title} sub={sub} onClose={onClose}>
      <form className="fly-f" onSubmit={save}>
        <input className="nin" type="datetime-local" value={wall} onChange={(e) => setWall(e.target.value)} aria-label="Date and time" required data-first />
        <p className="fly-n">{zone === myZone() ? 'You post it yourself. The studio keeps the time, the files and what to do after.' : `Time in ${zone}. You post it yourself.`}</p>
        <div className="fly-a">
          {extra}
          <button className="btn sm pri" disabled={busy || !wall}>{saveLabel}</button>
        </div>
      </form>
    </Pop>
  );
}
