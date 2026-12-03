// Every run of making is a version; they stand in a row under the canvas, newest first.
import { useEffect, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { editOf, hasEdit } from './edit.ts';
import { goTo, useView } from './piece.ts';
import { Arriving } from './Place.tsx';
import { preview, shownFiles, showVersion, stateOf, stateWords, useDrawing, useWaiting } from './versions.ts';

type Props = { project: Doc<'project'>; drafts: Doc<'draft'>[]; versions: Doc<'version'>[] };

function Card({ project, draft, version }: { project: Doc<'project'>; draft: Doc<'draft'> | undefined; version: Doc<'version'> }) {
  const waiting = useWaiting(project.workspaceId!);
  const drawing = useDrawing(project.workspaceId!);
  const state = stateOf(version, draft, project, waiting.has(version.id), drawing.has(version.id));
  const files = draft ? shownFiles(version, draft) : [];
  const [at, setAt] = useState(0);
  const [over, setOver] = useState(false);
  const editing = useView(project.id).ws.startsWith('edit:');
  // Resting on a version leafs through it.
  useEffect(() => {
    if (!over || files.length < 2) return setAt(0);
    const turn = setInterval(() => setAt((i) => (i + 1) % files.length), 750);
    return () => clearInterval(turn);
  }, [over, files.length]);
  const media = files[Math.min(at, files.length - 1)];
  return (
    <button type="button" className={`vcard${state === 'final' ? ' fin' : ''}${draft?.data.showing === version.id ? ' on' : ''}`}
      onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}
      // In the edit a version opens in the edit; anywhere else it opens as the post it would be.
      onClick={() => {
        if (draft) { void showVersion(version); goTo(project.id, editing && hasEdit(draft) ? editOf(draft.id) : draft.id); }
        if (!editing || !hasEdit(draft)) preview(project.id, version.id);
      }}>
      {media ? <Arriving key={media} media={media} /> : <div className={`med${state === 'making' ? '' : ' ready'}`} />}
      <span className="vr"><b>{version.data.label}</b>{state === 'final' && <span className="vtag">Final</span>}</span>
      <small>{stateWords(state, version, draft)}</small>
    </button>
  );
}

export function Dock({ project, drafts, versions }: Props) {
  const final = versions.find((v) => v.id === project.data.finalVersionId);
  return (
    <div className="dock" aria-label="Versions">
      <div className="dock-h"><b>Versions · {versions.length}</b><small>{final ? `${final.data.label} is final` : 'Open one to see it as a post'}</small></div>
      <div className="dock-s">
        {[...versions].reverse().map((v) => <Card key={v.id} project={project} draft={drafts.find((d) => d.id === v.data.draftId)} version={v} />)}
      </div>
    </div>
  );
}
