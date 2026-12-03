// Competitors and creators, shown from the posts that were actually read.
import { useState, type FormEvent } from 'react';

import { PLATFORMS, type Doc } from '@studio/shared/domain';
import { PLATFORM_LABEL, PLATFORM_UNIT } from '@studio/shared/labels';
import { send, useBusyPlaces, useChoice, useTask } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { compact } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { findCompetitors, findCreators, readPeer } from '../lib/tasks.ts';
import { nameOf, Thumb } from '../research/Thumb.tsx';
import { failed } from '../shell/Toasts.tsx';

function Card({ peer, selected, captures, workspace }: { peer: Doc<'peer'>; selected: boolean; captures: Doc<'capture'>[]; workspace: Doc<'workspace'> }) {
  const { data } = peer;
  const place = `brand:${peer.id}`;
  const reading = useBusyPlaces(workspace.id).has(place);
  const [choice] = useChoice(workspace.id, place);
  const [removing, setRemoving] = useState(false);
  const read = captures.filter((c) => data.captureIds.includes(c.id));
  const best = [...read].sort((a, b) => (b.data.stats.views ?? -1) - (a.data.stats.views ?? -1))[0];
  const posted = best?.data.postedAt ? new Date(best.data.postedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  const seen = best ? [best.data.stats.views !== null ? `${compact(best.data.stats.views)} views` : '', posted].filter(Boolean).join(' · ') : '';
  const who = [data.platform ? PLATFORM_LABEL[data.platform] : '', data.handle !== data.name ? data.handle : '', data.audience !== null ? `${compact(data.audience)} ${data.platform ? PLATFORM_UNIT[data.platform] : 'followers'}` : ''].filter(Boolean).join(' · ');
  const study = () => {
    const task = readPeer(peer);
    go('brand', peer.id);
    send(workspace.id, place, choice, task).catch(failed);
  };
  return (
    <article id={`b-${peer.id}`} className={`ccd${selected ? ' sel' : ''}`}>
      <button type="button" className="ccd-h" aria-pressed={selected} onClick={() => go('brand', selected ? '' : peer.id)}>
        <b>{data.name}</b>
        {data.perWeek !== null && <span title={`Counted from ${data.basis}`}>{data.perWeek}× a week</span>}
      </button>
      {who && <small className="cwho" title={data.audienceFrom ? `Count from ${data.audienceFrom}` : undefined}>{who}</small>}
      {best ? (
        <button type="button" className="seen" onClick={() => go('research', best.id)}>
          <Thumb source={best} />
          <span><b>{nameOf(best)}</b><em>{seen || 'Read'}{read.length > 1 ? ` · best of ${read.length} read` : ''}</em></span>
        </button>
      ) : <p className="top">{reading ? 'Reading their posts…' : data.worksForThem.length ? 'No post of theirs read in full yet' : 'None of their posts read yet'}</p>}
      {data.worksForThem.length > 0 && <div className="works"><b>Works</b><ul>{data.worksForThem.map((w) => <li key={w}>{w}</li>)}</ul></div>}
      {data.summary && <p>{data.summary}</p>}
      {data.style && <p><b>Style:</b> {data.style}</p>}
      {data.fit && <p><b>Why them:</b> {data.fit}</p>}
      {reading && <i className="bar-load" role="status" aria-label={`Reading ${data.name}`} />}
      <footer>
        {data.kind === 'creator' && (
          <button type="button" className={`btn sm${data.inUse ? '' : ' pri'}`} aria-pressed={data.inUse} onClick={() => op('peer_save', { id: peer.id, peer: { inUse: !data.inUse } }, workspace.id).catch(failed)}>{data.inUse ? 'Stop borrowing' : 'Use as inspiration'}</button>
        )}
        {data.inUse && <i className="tag f">In use</i>}
        <button type="button" className="lk" disabled={!choice.provider || reading} onClick={study}>Read their posts</button>
        {removing
          ? <><button type="button" className="lk" onClick={() => op('peer_remove', { id: peer.id }, workspace.id).then(() => selected && go('brand')).catch(failed)}>Yes, remove</button><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep</button></>
          : <button type="button" className="lk" onClick={() => setRemoving(true)}>Remove</button>}
      </footer>
    </article>
  );
}

export function Peers({ workspace, kind, selected }: { workspace: Doc<'workspace'>; kind: 'competitor' | 'creator'; selected: string }) {
  const peers = useDocs('peer', workspace.id).filter((p) => p.workspaceId === workspace.id && p.data.kind === kind);
  const captures = useDocs('capture', workspace.id);
  const task = useTask(workspace.id, 'brand');
  const find = (kind === 'creator' ? findCreators : findCompetitors)(workspace);
  const finding = task.doing(find.label);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState('instagram');
  const look = () => {
    go('brand');
    void task.run(find.label, find.text);
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const given = name.trim();
    op<{ id: string }>('peer_save', { workspaceId: workspace.id, peer: { kind, name: given, platform, ...(given.startsWith('@') ? { handle: given } : {}) } }, workspace.id)
      .then((made) => { setName(''); setAdding(false); go('brand', made.id); })
      .catch(failed);
  };
  const one = kind === 'creator' ? 'creator' : 'competitor';
  return (
    <>
      {(peers.length > 0 || finding) && (
        <div className="cgr">
          {peers.map((p) => <Card key={p.id} peer={p} selected={p.id === selected} captures={captures} workspace={workspace} />)}
          {finding && <div className="ccd ghost" role="status" aria-label={`Looking for ${one}s`}><i className="bar-load" /><i className="bar-load" /><i className="bar-load" /></div>}
        </div>
      )}
      {adding ? (
        <form className="reqline" onSubmit={add} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)}>
          <input className="nin" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name or @handle" aria-label="Name or handle" maxLength={120} autoFocus />
          <select className="nin" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Platform">{PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABEL[p]}</option>)}</select>
          <button className="btn sm pri" disabled={!name.trim()}>Add</button>
          <button type="button" className="lk" onClick={() => setAdding(false)}>Cancel</button>
        </form>
      ) : peers.length === 0 && !finding ? (
        <div className="nextup">
          <div><b>{kind === 'creator' ? 'No creators yet' : 'No competitors yet'}</b><span>{kind === 'creator' ? 'People with your audience whose structure is worth borrowing.' : 'An agent reads what they post and what lands for them.'}</span></div>
          <div className="nextup-a">
            <button type="button" className="btn pri" disabled={!task.ready || task.busy} onClick={look}>{find.label}</button>
            <button type="button" className="btn" onClick={() => setAdding(true)}>Add one yourself</button>
          </div>
        </div>
      ) : (
        <div className="nextup-a">
          <button type="button" className="btn sm" disabled={!task.ready || task.busy} onClick={look}>Find more</button>
          <button type="button" className="lk" onClick={() => setAdding(true)}>Add one yourself</button>
        </div>
      )}
    </>
  );
}
