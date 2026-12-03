// Everything agents reuse: the sheets that keep things the same, and the playbooks for making them.
import { useState, type DragEvent, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { playbooksFor } from '@studio/shared/playbooks';
import { missingViews, pictureFor, SHEETS, sheetOf } from '@studio/shared/sheets';
import { op, upload } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';

type Group = (typeof SHEETS)[number];

function Card({ item }: { item: Doc<'libraryItem'> }) {
  const { views } = sheetOf(item.data.kind);
  const cover = (views[0] ? pictureFor(item.data, views[0]) : null) ?? item.data.media[0]?.media;
  const missing = missingViews(item.data);
  const rest = views.length ? views.slice(1) : [];
  return (
    <button type="button" className="sheet-card" onClick={() => go('library', item.id)}>
      <span className={`cover${cover ? '' : ' miss'}`}>{cover ? <img src={`/media/${cover}`} alt="" loading="lazy" /> : <small>No pictures yet</small>}</span>
      {rest.length > 0 && (
        <span className="views" style={{ gridTemplateColumns: `repeat(${Math.max(rest.length, 3)},1fr)` }}>
          {rest.map((v) => {
            const picture = pictureFor(item.data, v);
            return <i key={v} className={picture ? '' : 'miss'} title={picture ? v : `${v}: not yet`}>{picture && <img src={`/media/${picture}`} alt="" loading="lazy" />}</i>;
          })}
        </span>
      )}
      <b>{item.data.name}</b>
      <small>
        {views.length ? (missing.length ? `${views.length - missing.length} of ${views.length} views` : 'All views') : `${item.data.media.length} ${item.data.media.length === 1 ? 'picture' : 'pictures'}`}
        {item.data.isAi && ' · AI person'}
        {item.data.check ? <em>Check details</em> : item.data.approved && ' · Approved'}
      </small>
    </button>
  );
}

/** Adds a sheet by name, or straight from dropped photos. */
function Add({ workspace, group }: { workspace: Doc<'workspace'>; group: Group }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const make = async (called: string, files: File[] = []) => {
    setBusy(true);
    try {
      const made = await op<{ id: string }>('library_save', { workspaceId: workspace.id, item: { kind: group.kind, name: called } }, workspace.id);
      for (const file of files) await op('library_picture', { id: made.id, media: (await upload(file)).id }, workspace.id);
      go('library', made.id);
    } catch (error) {
      failed(error as Error);
    } finally {
      setBusy(false);
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    const files = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (!files.length && e.dataTransfer.files.length) toast('Sheets hold pictures. Take a still from a video first.');
    if (files.length) void make(name.trim() || files[0]!.name.replace(/\.[^.]+$/, '').slice(0, 80) || `New ${group.one}`, files);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) void make(name.trim());
  };
  return (
    <div
      className={`sheet-add${over ? ' over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      {busy ? <i className="bar-load" role="status" aria-label="Adding" /> : open ? (
        <form onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
          <input className="nin" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Name it" aria-label={`Name of the ${group.one}`} maxLength={160} />
          <div><button type="button" className="lk" onClick={() => setOpen(false)}>Cancel</button><button className="btn sm pri" disabled={!name.trim()}>Add</button></div>
        </form>
      ) : (
        <button type="button" onClick={() => setOpen(true)}>
          <Icon svg={IC.plus} />
          <b>Add a {group.one}</b>
          <span>{group.hint}. Or drop photos here.</span>
        </button>
      )}
    </div>
  );
}

export function Library({ workspace }: { workspace: Doc<'workspace'> }) {
  const items = useDocs('libraryItem', workspace.id).filter((i) => i.workspaceId === workspace.id);
  const docs = useDocs('playbook', workspace.id);
  const books = playbooksFor(docs, workspace.id);
  // Playbooks of their own that were deleted: nothing lies underneath, so this is the way back.
  const gone = docs.filter((d) => d.data.off && (d.data.scope === 'everyone' || d.workspaceId === workspace.id) && !books.some((b) => b.key === d.data.key));
  const bring = (d: Doc<'playbook'>) => op('playbook_save', { key: d.data.key, workspaceId: workspace.id, scope: d.data.scope, title: d.data.title, purpose: d.data.purpose, body: d.data.body, changeNote: 'Brought back' }, workspace.id).catch(failed);
  return (
    <div className="doc-in library">
      <div className="pg-h">
        <div><h1>Library</h1><p className="doc-l">What keeps faces, products and places the same, and how things get made.</p></div>
        <button type="button" className="btn sm" onClick={() => document.getElementById('how-made')?.scrollIntoView({ behavior: 'smooth' })}>How things get made</button>
      </div>
      {SHEETS.map((group) => (
        <section className="sec" key={group.kind}>
          <h2>{group.many}</h2>
          <div className="sheets">
            {items.filter((i) => sheetOf(i.data.kind).kind === group.kind).map((i) => <Card key={i.id} item={i} />)}
            <Add workspace={workspace} group={group} />
          </div>
        </section>
      ))}
      <section className="sec" id="how-made">
        <h2>How things get made</h2>
        <p>Every agent reads these before making anything. To change one, open it and say what you want.</p>
        <div className="books">
          {books.map((b) => (
            <button type="button" key={b.key} className="irow" onClick={() => go('library', `how-${b.key}`)}>
              <span className="fi"><Icon svg={IC.learn} /></span>
              <span><b>{b.title}</b><small>{b.purpose}</small></span>
              {b.doc && <i className="tag">Changed {ago(b.doc.updatedAt)}</i>}
            </button>
          ))}
          {gone.map((d) => (
            <div key={d.id} className="irow">
              <span className="fi"><Icon svg={IC.learn} /></span>
              <span><b>{d.data.title}</b><small>Deleted {ago(d.updatedAt)}</small></span>
              <button type="button" className="lk" onClick={() => void bring(d)}>Bring back</button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
