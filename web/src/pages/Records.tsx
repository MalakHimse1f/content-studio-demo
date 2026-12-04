// Every brand and client at once: where each piece stands, and the history behind it.
import { useState } from 'react';

import { RECORD_STATUSES, type Data, type Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL, RECORD_LABEL, STAGE_LABEL } from '@studio/shared/labels';
import { initials } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { chooseWorkspace, useWorkspace } from '../lib/workspace.ts';
import { RecordForm, RecordLine, recordsOf, useDay } from '../records/Records.tsx';
import { formatIcon, Icon } from '../ui/icons.tsx';

type Status = Data<'record'>['status'];

export function Records() {
  const { all } = useWorkspace();
  const day = useDay();
  const projects = useDocs('project');
  const campaigns = useDocs('campaign');
  const records = useDocs('record');
  const [client, setClient] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const [marking, setMarking] = useState('');
  const name = (id: string | null) => all.find((w) => w.id === id)?.data.name ?? 'A removed client';
  const inClient = (ws: string | null) => !client || ws === client;
  const tracked = projects.filter((p) => inClient(p.workspaceId) && (p.data.record !== 'not_sent' || p.data.stage === 'done')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const pieces = tracked.filter((p) => !status || p.data.record === status);
  const history = records.filter((r) => inClient(r.workspaceId) && (!status || r.data.status === status)).sort((a, b) => b.data.at.localeCompare(a.data.at));
  const clients = all.filter((w) => inClient(w.id) && (w.data.status === 'active' || recordsOf(records, w.id).length > 0));
  const open = (p: Doc<'project'>) => { chooseWorkspace(p.workspaceId!); go('project', p.id); };
  const what = (r: Doc<'record'>) => (r.data.targetKind === 'workspace' ? name(r.data.targetId)
    : r.data.targetKind === 'campaign' ? campaigns.find((c) => c.id === r.data.targetId)?.data.name ?? 'A removed campaign'
    : projects.find((p) => p.id === r.data.targetId)?.data.title ?? 'A removed piece');

  return (
    <div className="doc-in recs">
      <div className="pg-h">
        <div><h1>Records</h1><p className="doc-l">For you: what has been sent, approved, turned down and posted, for every brand and client.</p></div>
      </div>
      {all.length > 1 && (
        <div className="chips" role="group" aria-label="Show one client">
          <button type="button" className={`chip${client ? '' : ' on'}`} onClick={() => setClient('')} aria-pressed={!client}>Everyone</button>
          {all.map((w) => <button type="button" key={w.id} className={`chip${client === w.id ? ' on' : ''}`} onClick={() => setClient(client === w.id ? '' : w.id)} aria-pressed={client === w.id}>{w.data.name}</button>)}
        </div>
      )}
      <section className="bl-g">
        <h2 className="bl-gh"><b>Brands and clients</b>{clients.length}</h2>
        {clients.map((w) => {
          const latest = recordsOf(records, w.id)[0];
          return (
            <div className="unplaced" key={w.id}>
              <div className="irow-w">
                <button type="button" className="irow" onClick={() => { chooseWorkspace(w.id); go('backlog'); }}>
                  <i className={`av${w.data.kind === 'brand' ? ' f' : ''}`}>{initials(w.data.name)}</i>
                  <span><b>{w.data.name}</b><small>{latest ? `${RECORD_LABEL[latest.data.status]} · ${day(latest.data.at, w.id)}${latest.data.note ? ` · ${latest.data.note}` : ''}` : `${w.data.kind === 'client' ? 'Client' : 'Brand'} · nothing recorded`}</small></span>
                </button>
                <button type="button" className="btn sm" onClick={() => setMarking(marking === w.id ? '' : w.id)} aria-expanded={marking === w.id}>Mark</button>
              </div>
              {marking === w.id && <RecordForm target={{ kind: 'workspace', id: w.id, workspaceId: w.id }} current={latest?.data.status ?? 'not_sent'} onDone={() => setMarking('')} />}
            </div>
          );
        })}
      </section>
      <div className="chips" role="group" aria-label="Show one standing">
        <button type="button" className={`chip${status ? '' : ' on'}`} onClick={() => setStatus('')} aria-pressed={!status}>Any standing</button>
        {RECORD_STATUSES.filter((s) => status === s || tracked.some((p) => p.data.record === s) || records.some((r) => r.data.status === s)).map((s) => (
          <button type="button" key={s} className={`chip${status === s ? ' on' : ''}`} onClick={() => setStatus(status === s ? '' : s)} aria-pressed={status === s}>{RECORD_LABEL[s]}<em>{tracked.filter((p) => p.data.record === s).length}</em></button>
        ))}
      </div>
      <section className="bl-g">
        <h2 className="bl-gh"><b>Pieces</b>{pieces.length}</h2>
        {pieces.map((p) => {
          const latest = recordsOf(records, p.id)[0];
          return (
            <div className="unplaced" key={p.id}>
              <div className="irow-w">
                <button type="button" className="irow" onClick={() => open(p)}>
                  <span className="fi"><Icon svg={formatIcon(p.data.format)} /></span>
                  <span><b>{p.data.title}</b><small>{name(p.workspaceId)} · {PLATFORM_LABEL[p.data.platform]} {FORMAT_LABEL[p.data.format].toLowerCase()} · {p.data.stage === 'done' ? 'final' : STAGE_LABEL[p.data.stage].toLowerCase()}{latest?.data.recipient ? ` · ${latest.data.recipient}` : ''}</small></span>
                  <i className="tag">{RECORD_LABEL[p.data.record]}</i>
                </button>
                <button type="button" className="btn sm" onClick={() => setMarking(marking === p.id ? '' : p.id)} aria-expanded={marking === p.id}>Mark</button>
              </div>
              {marking === p.id && <RecordForm target={{ kind: 'project', id: p.id, workspaceId: p.workspaceId! }} current={p.data.record} onDone={() => setMarking('')} />}
            </div>
          );
        })}
        {pieces.length === 0 && <p className="nav-e">{status ? `Nothing is ${RECORD_LABEL[status].toLowerCase()}.` : 'Finished pieces show here, and anything you mark.'}</p>}
      </section>
      {history.length > 0 && (
        <section className="bl-g">
          <h2 className="bl-gh"><b>History</b>{history.length}</h2>
          <ul className="rec-l">{history.slice(0, 80).map((r) => <li key={r.id}><RecordLine record={r} what={`${what(r)}${r.data.targetKind === 'workspace' ? '' : ` · ${name(r.workspaceId)}`}`} /></li>)}</ul>
        </section>
      )}
    </div>
  );
}
