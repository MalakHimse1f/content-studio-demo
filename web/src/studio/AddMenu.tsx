// What can be put on a board: a picture to go by, a link, or something already in the Library.
import { useRef, useState, type FormEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { LIBRARY_LABEL } from '@studio/shared/labels';
import { op, upload } from '../lib/api.ts';
import { useDocs } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';

export async function addPictures(project: Doc<'project'>, files: File[]) {
  const pictures = files.filter((f) => f.type.startsWith('image/'));
  if (!pictures.length) return;
  const added = await Promise.all(pictures.slice(0, 8).map(upload));
  await op('board_add', { projectId: project.id, items: added.map((m) => ({ kind: 'reference', media: m.id, title: m.name.replace(/\.\w+$/, '') })) }, project.workspaceId);
}

export function AddMenu({ workspace, project, onClose }: { workspace: Doc<'workspace'>; project: Doc<'project'>; onClose: () => void }) {
  const sheets = useDocs('libraryItem', workspace.id).filter((s) => s.workspaceId === workspace.id);
  const [url, setUrl] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const add = (item: Record<string, unknown>) => op('board_add', { projectId: project.id, items: [item] }, workspace.id).then(onClose).catch(failed);
  const link = (e: FormEvent) => {
    e.preventDefault();
    const given = url.trim();
    if (given) void add({ kind: 'link', url: /^https?:\/\//i.test(given) ? given : `https://${given}`, title: '' });
  };
  return (
    <div className="addm on" onPointerDown={(e) => e.stopPropagation()} onWheel={(e) => e.stopPropagation()} role="dialog" aria-label="Add to the board">
      <button type="button" className="addm-i" onClick={() => file.current?.click()}><b>A picture to go by</b><small>or paste one anywhere on the board</small></button>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => addPictures(project, [...(e.target.files ?? [])]).then(onClose).catch(failed)} />
      <form onSubmit={link}>
        <input className="nin" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose(); }} placeholder="Paste a link" aria-label="Link" />
        <button className="btn sm" disabled={!url.trim()}>Add</button>
      </form>
      <h4>From the Library</h4>
      <div className="addm-l">
        {sheets.map((s) => {
          const guide = s.data.kind === 'guidelines' || s.data.kind === 'brand_kit';
          return (
            <button type="button" key={s.id} className="addm-i" onClick={() => void add({ kind: guide ? 'guide' : 'sheet', refId: s.id })}>
              <b>{s.data.name}</b><small>{LIBRARY_LABEL[s.data.kind]}</small>
            </button>
          );
        })}
        {sheets.length === 0 && <p>No sheets yet.</p>}
      </div>
    </div>
  );
}
