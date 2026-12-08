// One sheet: its views side by side, the gaps plain to see, and the words every prompt repeats.
import { useRef, useState, type DragEvent, type FormEvent } from 'react';

import type { Data, Doc } from '@studio/shared/domain';
import { pictureFor, sheetOf } from '@studio/shared/sheets';
import { op, upload } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';

type Put = (files: File[], view: string) => Promise<void>;

/** A place for a picture: filled, being added, or waiting for one to be dropped in. */
function Slot({ label, media, put, off }: { label: string; media: string | null; put: Put; off?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const add = (list: FileList | null) => {
    const files = [...(list ?? [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      if (list?.length) toast('Sheets hold pictures. Take a still from a video first.');
      return;
    }
    setBusy(true);
    put(files, label).finally(() => setBusy(false));
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    add(e.dataTransfer.files);
  };
  return (
    <figure
      className={`vslot${over ? ' over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      {busy ? <span className="thumb loading" role="status" aria-label="Adding" />
        : media ? <a href={`/media/${media}`} target="_blank" rel="noreferrer" className="thumb"><img src={`/media/${media}`} alt={label || 'Reference'} /></a>
        : <button type="button" className="thumb miss" aria-label={label ? `Add the ${label} view` : 'Add more pictures'} onClick={() => input.current!.click()}><Icon svg={IC.plus} /><span>{label ? 'Drop or choose' : 'More pictures'}</span></button>}
      <figcaption>
        <span>{label || (media ? 'Reference' : '')}</span>
        {media && label && <button type="button" className="lk" onClick={() => input.current!.click()}>Replace</button>}
        {media && off && <button type="button" className="lk" onClick={off}>Take off</button>}
      </figcaption>
      <input ref={input} type="file" accept="image/*" multiple={!label} hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
    </figure>
  );
}

export function Sheet({ workspace, item }: { workspace: Doc<'workspace'>; item: Doc<'libraryItem'> }) {
  const data = item.data;
  const group = sheetOf(data.kind);
  const [edits, setEdits] = useState<Partial<Data<'libraryItem'>>>({});
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const byAgent = item.rev > 1 && item.updatedBy !== 'you';
  const now = { ...data, ...edits };
  const dirty = Object.entries(edits).some(([k, v]) => JSON.stringify(v) !== JSON.stringify(data[k as keyof typeof data]));
  const edit = (patch: Partial<Data<'libraryItem'>>) => setEdits((e) => ({ ...e, ...patch }));
  const run = (name: string, input: object) => op(name, input, workspace.id).catch(failed);
  const approve = (approved: boolean) => void run('library_approve', { id: item.id, rev: item.rev, approved });

  const put: Put = async (files, view) => {
    try {
      for (const file of view ? files.slice(0, 1) : files) await op('library_picture', { id: item.id, media: (await upload(file)).id, view }, workspace.id);
    } catch (error) {
      failed(error as Error);
    }
  };
  const off = (id: string) => () => void run('library_picture', { id: item.id, media: id, remove: true });
  const extras = data.media.filter((m) => !group.views.some((v) => v.toLowerCase() === m.view.toLowerCase()));
  const open = group.views.filter((v) => !pictureFor(data, v));

  const save = (e?: FormEvent) => {
    e?.preventDefault();
    if (!now.name.trim() || !dirty) return;
    setSaving(true);
    const patch = { ...edits, ...(edits.specs ? { specs: edits.specs.filter((s) => s.name.trim() || s.value.trim()) } : {}) };
    op('library_save', { id: item.id, item: patch }, workspace.id)
      .then(() => { setEdits({}); toast('Saved'); })
      .catch(failed)
      .finally(() => setSaving(false));
  };
  const spec = (i: number, patch: Partial<{ name: string; value: string }>) => edit({ specs: now.specs.map((s, n) => (n === i ? { ...s, ...patch } : s)) });

  return (
    <div className="doc-in sheet-page">
      <div className="pg-h"><div><h1>{data.name}</h1><p className="doc-l">{group.kind === 'reference' ? 'Pictures to work from.' : `Made once, then used in every picture and video that shows ${group.kind === 'brand_kit' ? 'the brand' : 'it'}.`}</p></div></div>
      {byAgent && (
        <p className="approval"><span>Changed by {item.updatedBy} · {ago(item.updatedAt)}</span><button type="button" className="lk" onClick={() => void run('restore', { id: item.id, rev: item.rev - 1 })}>Undo that</button></p>
      )}
      {data.check ? (
        <div className="limit warn checkit">
          <span>Filled in after reading the web. Look over the pictures and details before anything is made from them.</span>
          <button type="button" className="btn sm pri" onClick={() => approve(true)}>Looks right, approve</button>
        </div>
      ) : data.approved ? (
        <p className="approval"><i className="tag">Approved</i><button type="button" className="lk" onClick={() => approve(false)}>Take back</button></p>
      ) : data.media.length > 0 && (
        <p className="approval"><button type="button" className="btn sm pri" disabled={dirty} onClick={() => approve(true)}>Approve for use</button><span>Agents treat it as a draft until you do.</span></p>
      )}
      <section className="sec">
        <div className="view-grid">
          {group.views.map((view) => {
            const id = pictureFor(data, view);
            return <Slot key={view} label={view} media={id} put={put} off={id ? off(id) : undefined} />;
          })}
          {extras.map((m) => (
            <div key={m.media} className="extra">
              <Slot label={m.view} media={m.media} put={put} off={off(m.media)} />
              {open.length > 0 && (
                <select className="nin" value="" aria-label="Use this picture as a view" onChange={(e) => e.target.value && void run('library_picture', { id: item.id, media: m.media, view: e.target.value })}>
                  <option value="">Use as…</option>
                  {open.map((v) => <option key={v} value={v}>Use as {v.toLowerCase()}</option>)}
                </select>
              )}
            </div>
          ))}
          <Slot label="" media={null} put={put} />
        </div>
      </section>
      <form className="sec" onSubmit={save}>
        <h2>Details</h2>
        <label className="field"><span>Name</span><input className="nin" value={now.name} onChange={(e) => edit({ name: e.target.value })} maxLength={160} required /></label>
        <label className="field"><span>In every prompt <em>the same words each time, so it comes out the same</em></span><textarea className="nin area" rows={4} value={now.promptText} onChange={(e) => edit({ promptText: e.target.value })} maxLength={1500} placeholder={group.kind === 'character' ? 'Woman in her 30s, short dark curls, faded olive apron over a grey tee' : group.kind === 'product' ? 'Squat kraft paper bag, 12 oz, black label with a white fern' : 'What is always visible, in plain words'} /></label>
        {data.kind === 'product' && <label className="field"><span>Label text, exactly as printed</span><textarea className="nin area" rows={3} value={now.labelText} onChange={(e) => edit({ labelText: e.target.value })} maxLength={1000} /></label>}
        {data.kind === 'character' && <label className="tick"><input type="checkbox" checked={now.isAi} onChange={(e) => edit({ isAi: e.target.checked })} /><span>This person is made with AI<small>Anything that presents them as a real customer or creator gets labelled.</small></span></label>}
        <div className="specs">
          {now.specs.map((s, i) => (
            <div key={i}>
              <input className="nin" value={s.name} onChange={(e) => spec(i, { name: e.target.value })} placeholder="Height" aria-label="Detail" maxLength={80} />
              <input className="nin" value={s.value} onChange={(e) => spec(i, { value: e.target.value })} placeholder="23 cm" aria-label="Value" maxLength={600} />
              <button type="button" className="lk" onClick={() => edit({ specs: now.specs.filter((_, n) => n !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" className="btn sm" onClick={() => edit({ specs: [...now.specs, { name: '', value: '' }] })}>Add a detail</button>
        </div>
        <label className="field"><span>Notes <em>optional</em></span><textarea className="nin area" rows={3} value={now.description} onChange={(e) => edit({ description: e.target.value })} maxLength={4000} /></label>
        <button hidden />
      </form>
      <div className="form-f">
        {removing ? (
          <><button type="button" className="lk" onClick={() => setRemoving(false)}>Keep it</button><button type="button" className="btn sm pri" onClick={() => op('library_remove', { id: item.id }, workspace.id).then(() => go('brand', 'assets')).catch(failed)}>Remove this sheet</button></>
        ) : <button type="button" className="lk" onClick={() => setRemoving(true)}>Remove</button>}
      </div>
      <div className={`savebar${dirty ? ' on' : ''}`} inert={!dirty}>
        <span>Unsaved changes</span>
        <button type="button" className="btn sm" onClick={() => setEdits({})}>Discard</button>
        <button type="button" className="btn sm pri" disabled={saving || !now.name.trim()} title={now.name.trim() ? undefined : 'Give it a name first'} onClick={() => save()}>Save</button>
      </div>
    </div>
  );
}
