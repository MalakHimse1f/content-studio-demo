// A receipt for something an agent made somewhere else in the studio, with the way to it.
import type { Doc } from '@studio/shared/domain';
import { go } from '../lib/route.ts';

export type Made_ = Doc<'concept'> | Doc<'recipe'> | Doc<'libraryItem'> | Doc<'playbook'> | Doc<'strategy'> | Doc<'proposal'> | Doc<'peer'>;

function receipt(doc: Made_, fresh: boolean): { what: string; title: string; page: string; id: string } {
  switch (doc.kind) {
    case 'concept': return { what: fresh ? 'Idea on the backlog' : 'Idea revised', title: (doc as Doc<'concept'>).data.title, page: 'backlog', id: doc.id };
    case 'recipe': return { what: fresh ? 'Format learned' : 'Format revised', title: (doc as Doc<'recipe'>).data.name, page: 'research', id: doc.id };
    case 'libraryItem': return { what: fresh ? 'Sheet added to the Library' : 'Sheet changed', title: (doc as Doc<'libraryItem'>).data.name, page: 'library', id: doc.id };
    case 'strategy': return { what: 'Strategy drafted for you to lock', title: (doc as Doc<'strategy'>).data.goal, page: 'brand', id: '' };
    case 'proposal': {
      const p = (doc as Doc<'proposal'>).data;
      return { what: p.status === 'open' ? 'Strategy change for you to answer' : p.status === 'applied' ? `Applied as strategy v${p.appliedVersion}` : 'Strategy change set aside', title: p.summary, page: 'brand', id: '' };
    }
    case 'peer': {
      const p = (doc as Doc<'peer'>).data;
      return { what: `${p.kind === 'creator' ? 'Creator' : 'Competitor'} ${fresh ? 'added' : 'updated'}`, title: p.name, page: 'brand', id: doc.id };
    }
    default: {
      const book = (doc as Doc<'playbook'>).data;
      return { what: fresh ? 'Playbook written' : 'Playbook changed', title: book.title, page: 'playbook', id: book.key };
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
