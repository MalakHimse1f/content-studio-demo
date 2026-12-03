// A receipt for something an agent made somewhere else in the studio, with the way to it.
import type { Doc } from '@studio/shared/domain';
import { go } from '../lib/route.ts';

export type Made_ = Doc<'concept'> | Doc<'recipe'> | Doc<'libraryItem'> | Doc<'playbook'>;

function receipt(doc: Made_, fresh: boolean): { what: string; title: string; page: string; id: string } {
  switch (doc.kind) {
    case 'concept': return { what: fresh ? 'Idea on the backlog' : 'Idea revised', title: (doc as Doc<'concept'>).data.title, page: 'backlog', id: doc.id };
    case 'recipe': return { what: fresh ? 'Format learned' : 'Format revised', title: (doc as Doc<'recipe'>).data.name, page: 'research', id: doc.id };
    case 'libraryItem': return { what: fresh ? 'Sheet added to the Library' : 'Sheet changed', title: (doc as Doc<'libraryItem'>).data.name, page: 'library', id: doc.id };
    default: {
      const book = (doc as Doc<'playbook'>).data;
      return { what: 'Playbook changed', title: book.title, page: 'library', id: `how-${book.key}` };
    }
  }
}

export function Made({ doc, since }: { doc: Made_; since: string }) {
  const r = receipt(doc, doc.createdAt >= since);
  const note = doc.kind === 'playbook' ? (doc as Doc<'playbook'>).data.changeNote : '';
  return (
    <button type="button" className="made" onClick={() => go(r.page, r.id)}>
      <span><small>{r.what}</small><b>{r.title}</b>{note && <i>{note}</i>}</span>
      <em>Open</em>
    </button>
  );
}
