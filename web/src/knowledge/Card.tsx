// One thing agents have been told, as a card.
import { noteRev, type Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { cardWords, provenance, titleOf, topicName, useScope, useTitleAgent, type Note } from './about.ts';
import { useDecision } from './decide.ts';
import { Menu, type Item } from '../ui/Menu.tsx';

export function Title({ note }: { note: Note }) {
  if (note.data.title) return <>{note.data.title}</>;
  // Until an agent titles it, the note's own words stand in, and the wait is shown beside them.
  return (
    <>
      {cardWords(note).title}
      {note.data.titling === 'writing' && <span className="ncard-none" aria-label="Writing a title"> <span className="dots" aria-hidden="true"><i /><i /><i /></span></span>}
    </>
  );
}

export function Card({ note, workspace, on, onOpen, onEdit, onDelete }: {
  note: Note; workspace: Doc<'workspace'>; on: boolean;
  onOpen: () => void; onEdit: (scope?: 'everyone' | 'workspace') => void; onDelete: () => void;
}) {
  const scope = useScope()(note);
  const agent = useTitleAgent();
  const from = provenance(note);
  const { stale, changed, sending, decide, keepWords } = useDecision(note, workspace.id);
  const everyone = note.data.scope === 'everyone';
  // What would replace something, or doesn't fit on the card, is read in full before it is kept.
  const review = Boolean(note.data.replaces) || note.data.text.length > 160 || changed;
  const name = titleOf(note);
  const words = cardWords(note);
  const items: Item[] = [
    { label: 'Edit note', icon: IC.pencil, run: () => onEdit() },
    ...(note.data.accountId ? [] : [{ label: everyone ? `Only ${workspace.data.name}` : 'Apply to all', icon: IC.people, run: () => onEdit(everyone ? 'workspace' : 'everyone') }]),
    ...(!note.data.title && agent && (note.data.titling === '' || note.data.titling === 'failed') ? [{ label: 'Write title', icon: IC.spark, run: () => void op('notes_title_start', { ids: [note.id] }, workspace.id).catch(failed) }] : []),
    { label: 'Delete note…', icon: IC.trash, run: onDelete, apart: true },
  ];
  return (
    <article className={`ncard${on ? ' on' : ''}${note.data.proposed ? ' offered' : ''}`} data-note={note.id} data-rev={noteRev(note)} aria-label={name}>
      <div className="ncard-h">
        <span className="ncard-t">{topicName(note.data.topic)}</span>
        <span className="ncard-s"><Icon svg={everyone ? IC.people : IC.brand} />{scope}</span>
        {!note.data.proposed && <Menu about={name} items={items} />}
      </div>
      <h3 className={words.whole ? 'whole' : undefined}><button type="button" onClick={onOpen}><Title note={note} /></button></h3>
      {words.body && <p>{words.body}</p>}
      <div className={`ncard-f${note.data.proposed ? ' two' : ''}`}>
        <small>{note.data.proposed && changed ? <span>Changed just now. Read it again.</span> : from && <><Icon svg={from.icon === 'link' ? IC.link : IC.person} /><span>{from.words}</span></>}</small>
        {note.data.proposed ? (
          <span className="ncard-a">
            {!review && <button type="button" className="btn sm" onClick={onOpen}>Open</button>}
            <button type="button" className="btn sm" disabled={sending} onClick={() => void decide(false)}>Discard</button>
            {review
              ? <button type="button" className="btn sm pri" onClick={onOpen}>Review</button>
              : <button type="button" className="btn sm pri" disabled={sending || stale} onClick={() => void decide(true)}>{keepWords}</button>}
          </span>
        ) : <button type="button" className="ncard-open" onClick={onOpen}>Open<Icon svg={IC.chev} /></button>}
      </div>
    </article>
  );
}
