// The right pane: details of the thing that is selected, and nothing else. Talking to the agent, its questions, prices
// to approve and what it could be asked to do are all in the Agent popover. Each area owns the details of its own
// things; this file only picks which one to show.
import type { Doc } from '@studio/shared/domain';
import { IdeaDetail } from '../idea/IdeaDetail.tsx';
import { SlotDetail } from '../schedule/SlotDetail.tsx';
import { PieceDetails } from '../studio/Side.tsx';
import { Details } from '../ui/Details.tsx';
import { usePlaceContext } from './placeContext.ts';

type Props = { workspace: Doc<'workspace'>; place: string };

export function ContextPane({ workspace, place }: Props) {
  const { context, thing, project } = usePlaceContext(workspace, place);
  if (project) return <PieceDetails workspace={workspace} project={project} kind={context.eyebrow} about={context.blurb} />;
  return (
    <Details kind={context.eyebrow} title={context.title} about={context.blurb}>
      {thing?.kind === 'concept' && <IdeaDetail idea={thing as Doc<'concept'>} />}
      {thing?.kind === 'slot' && <SlotDetail key={thing.id} slot={thing as Doc<'slot'>} />}
    </Details>
  );
}
