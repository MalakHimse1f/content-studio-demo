// A receipt for something an agent made somewhere else in the studio, with the way to it.
import type { Doc } from '@studio/shared/domain';
import { go } from '../lib/route.ts';

export function Made({ doc, since }: { doc: Doc<'concept'> | Doc<'recipe'>; since: string }) {
  const idea = doc.kind === 'concept';
  const title = idea ? (doc as Doc<'concept'>).data.title : (doc as Doc<'recipe'>).data.name;
  const fresh = doc.createdAt >= since;
  return (
    <button type="button" className="made" onClick={() => go(idea ? 'backlog' : 'research', doc.id)}>
      <span><small>{idea ? (fresh ? 'Idea on the backlog' : 'Idea revised') : fresh ? 'Format learned' : 'Format revised'}</small><b>{title}</b></span>
      <em>Open</em>
    </button>
  );
}
