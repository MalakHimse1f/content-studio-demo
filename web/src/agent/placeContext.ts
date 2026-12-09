// What the studio knows about the thing on screen: what it is (for the Details pane) and what an agent could be asked
// to do about it (for the Agent popover). Worked out once here so the pane and the popover never disagree.
import { useMemo } from 'react';

import type { Doc } from '@studio/shared/domain';
import { piecesOf } from '@studio/shared/campaign';
import { playbooksFor } from '@studio/shared/playbooks';
import { draftStrategy, lockedStrategy, openProposal } from '@studio/shared/strategy';
import { formatGap } from '@studio/shared/research';
import { editedDraft, useHead } from '../studio/edit.ts';
import { useView } from '../studio/piece.ts';
import { useChoice } from '../lib/ask.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { contextFor } from './context.ts';

export function usePlaceContext(workspace: Doc<'workspace'>, place: string) {
  const threads = useDocs('thread', workspace.id);
  const captures = useDocs('capture', workspace.id);
  const playbooks = useDocs('playbook', workspace.id);
  const strategies = useDocs('strategy', workspace.id);
  const proposals = useDocs('proposal', workspace.id);
  const concepts = useDocs('concept', workspace.id);
  const busy = useStudio((s) => threads.some((t) => t.data.place === place && s.activity.has(t.id)));
  const thing = useStudio((s) => s.docs.get(place.split(':')[1] ?? '') ?? null);
  const providers = useStudio((s) => s.providers);
  const [choice] = useChoice(workspace.id, place);
  const gap = thing?.kind === 'recipe' ? formatGap((thing as Doc<'recipe'>).data, (id) => captures.find((c) => c.id === id)?.data) : '';
  const book = place.startsWith('style:') ? playbooksFor(playbooks, workspace.id).find((b) => b.key === place.slice('style:'.length)) : undefined;
  const canDraw = Boolean(providers.find((p) => p.id === choice.provider)?.abilities.includes('Makes images'));
  const strategy = { locked: lockedStrategy(strategies), draft: draftStrategy(strategies), proposal: openProposal(proposals) };
  const view = useView(place.split(':')[1] ?? '');
  const allDrafts = useDocs('draft', workspace.id);
  const project = thing?.kind === 'project' ? thing as Doc<'project'> : undefined;
  const edited = project ? editedDraft(view.ws, allDrafts.filter((d) => d.data.projectId === project.id)) : undefined;
  const editingVersionId = edited ? view.goal?.versionId ?? edited.data.showing : null;
  const cutting = useStudio((s) => (editingVersionId ? (s.docs.get(editingVersionId) as Doc<'version'> | undefined)?.data.label : undefined));
  const pickedShot = useHead(editingVersionId ?? '', (h) => h.shot);
  const editingShot = (edited?.data.video?.shots.findIndex((s) => s.id === pickedShot) ?? -1) + 1;
  const allProjects = useDocs('project', workspace.id);
  const allSlots = useDocs('slot', workspace.id);
  // The piece the schedule is about: the open slot's, or the first one still without a time.
  const slotPiece = thing?.kind === 'slot' ? allProjects.find((p) => p.id === (thing as Doc<'slot'>).data.projectId)
    : place === 'schedule' ? allProjects.find((p) => p.workspaceId === workspace.id && p.data.stage === 'done' && !allSlots.some((s) => s.data.projectId === p.id)) : undefined;
  const allCheckins = useDocs('checkin', workspace.id);
  const pieces = useMemo(() => (thing?.kind === 'campaign' ? piecesOf(thing as Doc<'campaign'>, { concepts, projects: allProjects, slots: allSlots, checkins: allCheckins }) : []), [thing, concepts, allProjects, allSlots, allCheckins]);
  const context = contextFor(place, workspace, thing, { slotPiece, gap, canDraw, book, strategy, editing: cutting, editingShot, pieces, busy });
  return { context, thing, project, busy, choice };
}
