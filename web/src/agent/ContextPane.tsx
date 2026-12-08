// The right pane: the thing on screen, what it is and what can be done about it. Talking to the agent is in the chat.
import { useEffect, useMemo } from 'react';

import type { Doc } from '@studio/shared/domain';
import { piecesOf } from '@studio/shared/campaign';
import { playbooksFor } from '@studio/shared/playbooks';
import { draftStrategy, lockedStrategy, openProposal } from '@studio/shared/strategy';
import { formatGap } from '@studio/shared/research';
import { monthCommitted } from '@studio/shared/spending';
import { IdeaDetail } from '../idea/IdeaDetail.tsx';
import { SlotDetail } from '../schedule/SlotDetail.tsx';
import { editedDraft, useHead } from '../studio/edit.ts';
import { useView } from '../studio/piece.ts';
import { PieceDetail } from '../studio/PieceDetail.tsx';
import { SideBody, SideTabs } from '../studio/Side.tsx';
import { useSide } from '../studio/steps.ts';
import { send, useChoice } from '../lib/ask.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { contextFor, type Action } from './context.ts';
import { openGenerate } from '../backlog/Generate.tsx';
import { Estimate } from './Parts.tsx';

type Props = { workspace: Doc<'workspace'>; place: string; onLearning: () => void; onAsk: (placeholder: string) => void };

export function ContextPane({ workspace, place, onLearning, onAsk }: Props) {
  const threads = useDocs('thread', workspace.id);
  const captures = useDocs('capture', workspace.id);
  const playbooks = useDocs('playbook', workspace.id);
  const strategies = useDocs('strategy', workspace.id);
  const proposals = useDocs('proposal', workspace.id);
  const concepts = useDocs('concept', workspace.id);
  const estimates = useDocs('estimate', workspace.id);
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
  // The piece the pane is about, on the schedule: the open slot's, or the first one still without a time.
  const slotPiece = thing?.kind === 'slot' ? allProjects.find((p) => p.id === (thing as Doc<'slot'>).data.projectId)
    : place === 'schedule' ? allProjects.find((p) => p.workspaceId === workspace.id && p.data.stage === 'done' && !allSlots.some((s) => s.data.projectId === p.id)) : undefined;
  const allCheckins = useDocs('checkin', workspace.id);
  const pieces = useMemo(() => (thing?.kind === 'campaign' ? piecesOf(thing as Doc<'campaign'>, { concepts, projects: allProjects, slots: allSlots, checkins: allCheckins }) : []), [thing, concepts, allProjects, allSlots, allCheckins]);
  const context = contextFor(place, workspace, thing, { slotPiece, gap, canDraw, book, strategy, editing: cutting, editingShot, pieces, busy });
  useEffect(() => onAsk(context.placeholder), [context.placeholder]);
  // A spend an outside agent asked for, with no request of its own here.
  const outside = place === 'backlog' ? estimates.filter((e) => !e.data.threadId && e.data.status === 'waiting' && e.workspaceId === workspace.id) : [];

  const act = (a: Action) => {
    if (a.kind === 'learning') return onLearning();
    if (a.kind === 'research') return void openGenerate(workspace.id, document.activeElement instanceof HTMLElement ? document.activeElement : null);
    send(workspace.id, place, choice, { label: a.label, text: a.text, workflow: a.workflow }).catch(failed);
  };

  const side = useSide(project?.id ?? '');
  const { budget } = workspace.data;
  const spent = budget.monthlyLimit > 0 ? monthCommitted(estimates, workspace.id, budget.unit) : 0;

  // A piece's pane is its feedback and its steps; what the piece is sits on a third tab.
  if (project && side.tab !== 'piece') {
    return (
      <div className="ctx">
        <SideTabs workspace={workspace} projectId={project.id} />
        <div className="ctx-b"><SideBody workspace={workspace} projectId={project.id} /></div>
      </div>
    );
  }
  return (
    <div className="ctx">
      {project && <SideTabs workspace={workspace} projectId={project.id} />}
      <header className="in-sec ctx-h">
        <div className="in-k"><span>{context.eyebrow}</span></div>
        <h3>{context.title}</h3>
        <p>{context.blurb}</p>
        {context.actions.length > 0 && (
          <div className="tries">
            {context.actions.map((a) => <button key={a.label} className="try" disabled={a.kind === 'run' && (!choice.provider || busy)} onClick={() => act(a)}>{a.label}</button>)}
          </div>
        )}
        {budget.monthlyLimit > 0 && (
          <div className="ctx-spend">
            <span>Set aside this month</span><em>{spent.toLocaleString()} of {budget.monthlyLimit.toLocaleString()} {budget.unit}</em>
            <div className="meter"><i style={{ transform: `scaleX(${Math.min(spent / budget.monthlyLimit, 1)})` }} /></div>
          </div>
        )}
      </header>
      <div className="ctx-b">
        {outside.map((e) => <section className="rq" key={e.id}><div className="rq-q"><small>{e.createdBy} asks</small></div><Estimate id={e.id} /></section>)}
        {project && <PieceDetail project={project} />}
        {thing?.kind === 'concept' && <IdeaDetail idea={thing as Doc<'concept'>} />}
        {thing?.kind === 'slot' && <SlotDetail key={thing.id} slot={thing as Doc<'slot'>} />}
      </div>
    </div>
  );
}

