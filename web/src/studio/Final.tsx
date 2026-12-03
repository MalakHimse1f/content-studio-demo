// The last step of a piece: see it as the post it will be, and approve it. Once approved, what is left
// is to give it a time, post it and say so.
import { useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { useFinal } from '../schedule/tasks.ts';
import { fullIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { useChecks } from './Checks.tsx';
import { Open } from './Lightbox.tsx';
import { goTo, useView } from './piece.ts';

type Project = Doc<'project'>;
type Draft = Doc<'draft'>;
type Version = Doc<'version'>;

export const isFinalStep = (ws: string) => ws === 'final' || ws.startsWith('final:');
/** The Final step, looking at one version, or at a draft that is words only. */
export const finalWs = (id: string) => `final:${id}`;

export function finalOf(ws: string, project: Project, drafts: Draft[], versions: Version[]) {
  const asked = ws.slice('final:'.length);
  const draftAsked = drafts.find((d) => d.id === asked);
  const version = versions.find((v) => v.id === asked)
    ?? (draftAsked ? versions.find((v) => v.id === draftAsked.data.showing) : undefined)
    ?? (draftAsked ? undefined : versions.find((v) => v.id === project.data.finalVersionId) ?? versions.at(-1));
  return { version, draft: drafts.find((d) => d.id === version?.data.draftId) ?? draftAsked ?? drafts[0] };
}

/** What an approved piece still waits for. */
export function Approved({ project, workspace }: { project: Project; workspace: Doc<'workspace'> }) {
  const slot = useDocs('slot', workspace.id).find((s) => s.data.projectId === project.id && s.data.status !== 'skipped');
  const posted = slot?.data.status === 'posted';
  const [sending, setSending] = useState(false);
  const zone = zoneOf(workspace);
  const mark = () => {
    setSending(true);
    op('slot_posted', { id: slot?.id ?? project.id }, workspace.id).then(() => toast('Marked posted. Add the link on the schedule.')).catch(failed).finally(() => setSending(false));
  };
  return (
    <div className="approved">
      <div className="fin"><Icon svg={IC.okb} /><span><b>{posted ? 'Posted.' : 'Approved.'}</b> {posted ? `It went out ${fullIn(slot!.data.postedAt ?? slot!.data.at, zone)}.` : slot ? `${slot.data.status === 'proposed' ? 'A time is waiting for your yes:' : 'Goes out'} ${fullIn(slot.data.at, zone)}.` : 'Ready to schedule and post.'}</span></div>
      <div className="tries">
        {!posted && <button type="button" className="btn sm" disabled={sending} onClick={mark}>Mark as posted</button>}
        <button type="button" className="btn sm pri" onClick={() => go('schedule', slot?.id ?? '')}>{posted ? 'See how it did' : slot ? 'See it on the schedule' : 'Schedule it'}</button>
      </div>
    </div>
  );
}

/** A piece that is only words has no version until it is approved. */
function Words({ workspace, project, draft }: { workspace: Doc<'workspace'>; project: Project; draft: Draft }) {
  const approve = useFinal(workspace.id, project.id);
  const { open } = useChecks(project, draft, null);
  const [anyway, setAnyway] = useState(false);
  const written = draft.data.body.trim();
  return (
    <div className="final-words">
      <div className="fw-post">{written || 'Nothing is written yet.'}</div>
      <div className="fw-act">
        <p role={anyway ? 'alert' : undefined}>{anyway ? `${open === 1 ? 'Something is' : `${open} things are`} flagged beside the piece. Press again to approve it anyway.` : 'Approving it finishes the piece, ready to schedule.'}</p>
        <div className="tries">
          <button type="button" className="btn sm" onClick={() => goTo(project.id, draft.id)}>Edit on canvas</button>
          <button type="button" className="btn sm pri" disabled={!written} onClick={() => (open && !anyway ? setAnyway(true) : void approve({ draftId: draft.id }))}><Icon svg={IC.ok} />{anyway && open ? 'Approve anyway' : `Approve draft ${draft.data.label} as final`}</button>
        </div>
      </div>
    </div>
  );
}

export function FinalStep({ workspace, project, drafts, versions }: { workspace: Doc<'workspace'>; project: Project; drafts: Draft[]; versions: Version[] }) {
  const { version, draft } = finalOf(useView(project.id).ws, project, drafts, versions);
  if (!draft) return null;
  if (!version) return <Words key={draft.id} workspace={workspace} project={project} draft={draft} />;
  return <Open workspace={workspace} project={project} drafts={drafts} versions={versions} version={version} draft={draft} inline={{ pick: (id) => goTo(project.id, finalWs(id)) }} />;
}
