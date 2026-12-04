// The person's own record of where a thing stands: sent, approved, rejected and the rest, with who and how.
import { useState, type FormEvent } from 'react';

import { RECORD_STATUSES, type Data, type Doc } from '@studio/shared/domain';
import { RECORD_LABEL } from '@studio/shared/labels';
import { op } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { dateIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';

type Status = Data<'record'>['status'];
type Target = { kind: 'project' | 'workspace' | 'campaign'; id: string; workspaceId: string };

/** The date a thing happened, in the time zone of the client it concerns. */
export const useDay = () => {
  const docs = useStudio((s) => s.docs);
  return (iso: string, workspaceId: string | null) => dateIn(iso, zoneOf(workspaceId ? (docs.get(workspaceId) as Doc<'workspace'> | undefined) : undefined));
};

export function RecordForm({ target, current, onDone }: { target: Target; current: Status; onDone: () => void }) {
  const [status, setStatus] = useState<Status>(current === 'not_sent' ? 'sent' : current);
  const [recipient, setRecipient] = useState('');
  const [channel, setChannel] = useState('');
  const [note, setNote] = useState('');
  const save = (e: FormEvent) => {
    e.preventDefault();
    void op('record_set', { targetKind: target.kind, targetId: target.id, status, recipient: recipient.trim(), channel: channel.trim(), note: note.trim() }, target.workspaceId)
      .then(() => { toast(`Recorded: ${RECORD_LABEL[status].toLowerCase()}`); onDone(); }).catch(failed);
  };
  return (
    <form className="rec-f" onSubmit={save}>
      <div className="chips" role="radiogroup" aria-label="Where it stands">
        {RECORD_STATUSES.map((s) => <button type="button" key={s} className={`chip${status === s ? ' on' : ''}`} role="radio" aria-checked={status === s} onClick={() => setStatus(s)}>{RECORD_LABEL[s]}</button>)}
      </div>
      <div className="rec-r">
        <input className="nin" value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="Who (optional)" aria-label="Who it went to or came from" maxLength={200} />
        <input className="nin" value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="How: email, Slack…" aria-label="How" maxLength={120} />
      </div>
      <textarea className="nin" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was said (optional)" aria-label="Note" maxLength={1500} />
      <div className="tries"><button type="button" className="btn sm" onClick={onDone}>Cancel</button><button className="btn sm pri">Record it</button></div>
    </form>
  );
}

export function RecordLine({ record, what }: { record: Doc<'record'>; what?: string }) {
  const r = record.data;
  const day = useDay();
  const how = [r.recipient, r.channel].filter(Boolean).join(' · ');
  return (
    <>
      <b>{what ?? RECORD_LABEL[r.status]}</b>
      <small>{what ? `${RECORD_LABEL[r.status]} · ` : ''}{day(r.at, record.workspaceId)}{how ? ` · ${how}` : ''}{r.by === 'agent' ? ' · noted by an agent' : ''}</small>
      {r.note && <small className="rec-n">{r.note}</small>}
    </>
  );
}

export const recordsOf = (records: Doc<'record'>[], id: string) => records.filter((r) => r.data.targetId === id).sort((a, b) => b.data.at.localeCompare(a.data.at) || b.createdAt.localeCompare(a.createdAt));

/** Beside a piece, and under a campaign. */
export function RecordSection({ project, campaign }: { project?: Doc<'project'>; campaign?: Doc<'campaign'> }) {
  const of = (project ?? campaign)!;
  const records = recordsOf(useDocs('record', of.workspaceId!), of.id);
  const [open, setOpen] = useState(false);
  const status = of.data.record ?? 'not_sent';
  return (
    <section className="in-sec">
      <h4>Your record<span>{RECORD_LABEL[status]}</span></h4>
      {records.length > 0 && <ul className="rec-l">{records.slice(0, 6).map((r) => <li key={r.id}><RecordLine record={r} /></li>)}</ul>}
      {open
        ? <RecordForm target={{ kind: project ? 'project' : 'campaign', id: of.id, workspaceId: of.workspaceId! }} current={status} onDone={() => setOpen(false)} />
        : <button type="button" className="lk" onClick={() => setOpen(true)}>{records.length ? 'Record what happened next' : 'Mark it sent, approved or rejected'}</button>}
    </section>
  );
}
