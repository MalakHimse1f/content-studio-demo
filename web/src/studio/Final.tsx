// The last step of a piece: see it as the post it will be, and approve it. Once approved, what is left
// is to give it a time, post it and say so.
import { useLayoutEffect, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { gapsIn } from '@studio/shared/media';
import { op } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { useFinal } from '../schedule/tasks.ts';
import { MovedNote, pieceSlot, useMoved } from '../schedule/moved.tsx';
import { fullIn, zoneOf } from '../schedule/when.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { HeadNext } from '../ui/NextStep.tsx';
import { useChecks } from './Checks.tsx';
import { Open } from './Lightbox.tsx';
import { arrived, goTo, useView } from './piece.ts';
import { FinalPost, postText } from './TextPost.tsx';

type Project = Doc<'project'>;
type Draft = Doc<'draft'>;
type Version = Doc<'version'>;

export const isFinalStep = (ws: string) => ws === 'final' || ws.startsWith('final:');
/** The Final step, looking at one version, or at a draft that is words only. */
export const finalWs = (id: string) => `final:${id}`;

/** The version that stands as the piece's final: the approved one, or the one that went out. */
export function useFinalVersion(project: Project | null, versions: Version[]) {
  const slot = pieceSlot(useDocs('slot', project?.workspaceId ?? undefined), project?.id ?? '');
  const id = project?.data.finalVersionId ?? (slot?.data.status === 'posted' ? slot.data.versionId : null);
  return { final: versions.find((v) => v.id === id), posted: slot?.data.status === 'posted' };
}

export function finalOf(ws: string, project: Project, drafts: Draft[], versions: Version[], finalId: string | null = project.data.finalVersionId) {
  const asked = ws.slice('final:'.length);
  const draftAsked = drafts.find((d) => d.id === asked);
  const version = versions.find((v) => v.id === asked)
    ?? (draftAsked ? versions.find((v) => v.id === draftAsked.data.showing) : undefined)
    ?? (draftAsked ? undefined : versions.find((v) => v.id === finalId) ?? versions.at(-1));
  return { version, draft: drafts.find((d) => d.id === version?.data.draftId) ?? draftAsked ?? drafts[0] };
}

/** What an approved piece still waits for. `brief` is the Final step, where the pane beside it already shows the
 * time and the way to the schedule: only what is left to do here stays. */
export function Approved({ project, workspace, brief = false, onReopen }: { project: Project; workspace: Doc<'workspace'>; brief?: boolean; onReopen?: () => void }) {
  const slot = pieceSlot(useDocs('slot', workspace.id), project.id);
  const posted = slot?.data.status === 'posted';
  const moved = useMoved(slot);
  const [sending, setSending] = useState(false);
  const zone = zoneOf(workspace);
  const mark = () => {
    setSending(true);
    op('slot_posted', { id: slot?.id ?? project.id, versionId: project.data.finalVersionId ?? undefined }, workspace.id).then(() => toast('Marked posted. Add the link on the schedule.')).catch(failed).finally(() => setSending(false));
  };
  const when = posted ? `It went out ${fullIn(slot!.data.postedAt ?? slot!.data.at, zone)}.`
    : slot ? `${slot.data.status === 'proposed' ? 'A time is waiting for your yes:' : 'Goes out'} ${fullIn(slot.data.at, zone)}.` : 'Ready to schedule and post.';
  const canMark = !posted && Boolean(slot || project.data.finalVersionId);
  return (
    <div className="approved">
      <div className="fin"><Icon svg={IC.okb} /><span><b>{posted ? 'Posted.' : 'Approved.'}</b> {brief ? '' : when}</span></div>
      {!brief && !posted && <MovedNote moved={moved} zone={zone} />}
      {brief && canMark && <HeadNext label="Mark as posted" onClick={mark} working={sending ? 'Saving' : undefined} />}
      {(!brief || onReopen || (!brief && canMark)) && (
        <div className="tries">
          {onReopen && <button type="button" className="btn sm" onClick={onReopen}>Reopen the piece</button>}
          {canMark && !brief && <button type="button" className="btn sm" disabled={sending} onClick={mark}>Mark as posted</button>}
          {!brief && <button type="button" className="btn sm pri" onClick={() => go('schedule', slot?.id ?? '')}>{posted ? 'See how it did' : slot ? 'See it on the schedule' : 'Schedule it'}</button>}
        </div>
      )}
    </div>
  );
}

/** A piece that is only words has no version until it is approved. */
function Words({ workspace, project, draft }: { workspace: Doc<'workspace'>; project: Project; draft: Draft }) {
  const approve = useFinal(workspace.id, project.id);
  const { open } = useChecks(project, draft, null);
  const [anyway, setAnyway] = useState(false);
  // A text post is its caption; a longer written piece is its body.
  const asPost = project.data.format === 'text_post';
  const written = (asPost ? postText(draft) : draft.data.body).trim();
  // A gap left for the person would go out as a bracket.
  const unfilled = gapsIn(written);
  const posted = pieceSlot(useDocs('slot', workspace.id), project.id)?.data.status === 'posted';
  const shown = asPost && written ? <FinalPost project={project} text={written} /> : <div className="fw-post">{written || 'Nothing is written yet.'}</div>;
  if (posted || project.data.finalVersionId) {
    return (
      <div className="final-words">
        {shown}
        <div className="fw-act"><Approved project={project} workspace={workspace} brief /></div>
      </div>
    );
  }
  return (
    <div className="final-words">
      {shown}
      <div className="fw-act">
        <p role={anyway || unfilled.length ? 'alert' : undefined}>{unfilled.length ? `Fill in ${unfilled.join(', ')} in the drafts first. Only you know ${unfilled.length === 1 ? 'it' : 'them'}.` : anyway ? `${open === 1 ? 'Something is' : `${open} things are`} flagged beside the piece. Press again to approve it anyway.` : 'Approving it finishes the piece, ready to schedule.'}</p>
        <HeadNext label={anyway && open ? 'Approve anyway' : `Approve draft ${draft.data.label} as final`} missing={!written ? 'words in the draft' : unfilled.length ? 'the blanks filled in' : undefined}
          onClick={() => (open && !anyway ? setAnyway(true) : void approve({ draftId: draft.id }))} />
        <div className="tries">
          <button type="button" className="btn sm" onClick={() => goTo(project.id, draft.id)}>{asPost ? 'Back to the drafts' : 'Edit on canvas'}</button>
        </div>
      </div>
    </div>
  );
}

export function FinalStep({ workspace, project, drafts, versions }: { workspace: Doc<'workspace'>; project: Project; drafts: Draft[]; versions: Version[] }) {
  const { final } = useFinalVersion(project, versions);
  const { ws } = useView(project.id);
  const { version, draft } = finalOf(ws, project, drafts, versions, final?.id ?? null);
  useLayoutEffect(() => {
    // Freeze a generic Final entry on the selected video while revisions appear in the version list.
    if (version && draft?.data.video && (ws === 'final' || ws === finalWs('') || ws === finalWs(draft.id))) {
      arrived(project.id, finalWs(version.id));
    }
  }, [ws, version?.id, draft?.id, project.id]);
  if (!draft) return null;
  if (!version || project.data.format === 'text_post') return <Words key={draft.id} workspace={workspace} project={project} draft={draft} />;
  return <Open workspace={workspace} project={project} drafts={drafts} versions={versions} version={version} draft={draft} inline={{ pick: (id) => goTo(project.id, finalWs(id)) }} />;
}
