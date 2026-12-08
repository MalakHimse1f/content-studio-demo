// A piece of knowledge a step calls, as a chip. A solid chip is a kind of brand knowledge, a dashed one is a
// playbook. Clicking one shows the knowledge itself, where it came from, how the step reads it, and the way to it.
import { useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';

import type { Doc } from '@studio/shared/domain';
import { knowledge, originOf, originWords, SECTION_NAME, WORKSPACE_FIELDS } from '@studio/shared/knowledge';
import { playbooksFor, type Playbook, ALWAYS_BOOKS } from '@studio/shared/playbooks';
import { History } from '../brand/History.tsx';
import { useReads } from '../brand/reads.ts';
import { go } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { Icon, W } from '../ui/icons.tsx';
import { Pop } from '../ui/Pop.tsx';

/** What a run kept about one kind of knowledge it read: each record and the version it was at. */
export type ReadAt = { key: string; ids: Array<{ id: string; rev: number }> };

export const bookVersion = (book: Playbook | undefined) => (!book ? '' : book.doc ? `Yours v${book.doc.rev}` : 'Default');

/** How many records of a kind have changed, been added or gone since a run read them. */
export function changedSince(now: Array<{ id: string; rev: number }>, then: ReadAt | undefined): number {
  if (!then) return 0;
  const was = new Map(then.ids.map((i) => [i.id, i.rev]));
  const moved = now.filter((i) => was.get(i.id) !== i.rev).length;
  const gone = then.ids.filter((i) => !now.some((n) => n.id === i.id)).length;
  return moved + gone;
}

export function Chip({ icon, name, count, dashed, changed, on, onClick, onRemove, title }: {
  icon: string; name: string; count?: number | string; dashed?: boolean; changed?: boolean; on?: boolean; onClick?: (el: HTMLElement) => void; onRemove?: () => void; title?: string;
}) {
  const look = `w-kc${dashed ? ' g' : ''}${changed ? ' chg' : ''}${on ? ' on' : ''}`;
  const press = {
    onPointerDown: (e: PointerEvent) => e.stopPropagation(),
    onClick: (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); onClick?.(e.currentTarget); },
  };
  const inside = <><Icon svg={icon} />{name}{count !== undefined && count !== '' && <em>{count}</em>}</>;
  if (!onRemove) return <button type="button" className={look} title={title} {...press}>{inside}</button>;
  // A chip that can be taken off is one pill holding two buttons: the chip itself, and an x on its right.
  const remove = (e: MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    // The x leaves with its chip, so the focus moves to the one beside it and the keyboard keeps its place.
    const chip = e.currentTarget.parentElement!;
    const near = (chip.nextElementSibling ?? chip.previousElementSibling) as HTMLElement | null;
    (near?.querySelector<HTMLElement>('.w-kc-x') ?? near)?.focus();
    onRemove();
  };
  return (
    <span className={`${look} rm`}>
      <button type="button" className="w-kc-b" title={title} {...press}>{inside}</button>
      <button type="button" className="w-kc-x" aria-label={`Remove ${name}`} onPointerDown={press.onPointerDown} onClick={remove}><Icon svg={W.x} /></button>
    </span>
  );
}

/** One kind of brand knowledge, opened from a chip. */
function KnowPop({ anchor, workspace, k, readAt, onClose }: { anchor: HTMLElement; workspace: Doc<'workspace'>; k: string; readAt?: ReadAt; onClose: () => void }) {
  const reads = useReads();
  const docs = useStudio((s) => s.docs);
  const [history, setHistory] = useState(false);
  const kind = knowledge(k);
  if (!kind) return null;
  const read = kind.read(reads, workspace.id);
  const first = read.items[0] ? docs.get(read.items[0].id) : undefined;
  // One record holds the whole of it: the strategy, or a part of the brand's own record.
  const single = read.items.length === 1 && (first?.kind === 'strategy' || first?.kind === 'workspace') ? first : null;
  const sources = [...new Set(read.items.slice(0, 40).flatMap((i) => { const d = docs.get(i.id); return d ? [originWords(originOf(d)).line] : []; }))].slice(0, 3);
  const changed = changedSince(read.items, readAt);
  const open = () => { onClose(); go('brand', kind.section); };
  return (
    <Pop anchor={anchor} title={kind.name} sub={`Brand, ${SECTION_NAME[kind.section]} · ${read.items.length > 1 ? `${read.items.length} items` : read.summary}`} onClose={onClose} width={360} align="start">
      <div className="bw kpop">
        <div className="pop-b">
          {read.items.length === 0 ? <p>Nothing here yet. The step is still told to look, and finds it empty.</p>
            : read.items.length === 1 ? <p className="pre">{read.items[0]!.text || read.items[0]!.title}</p>
            : <ul>{read.items.slice(0, 8).map((i) => <li key={i.id}><b>{i.title}</b>{i.text && i.text !== i.title ? <span>{i.text.slice(0, 90)}</span> : null}</li>)}
              {read.items.length > 8 && <li><span>and {read.items.length - 8} more in Brand</span></li>}</ul>}
        </div>
        {readAt && (changed > 0
          ? <p className="warnl">Changed since this step ran: {changed} {changed === 1 ? 'item is' : 'items are'} different now. The step read the earlier version.</p>
          : <p className="pop-w">The same now as when this step read it.</p>)}
        <dl className="pop-s">
          <dt>Came from</dt><dd>{sources.length ? sources.join(' · ') : 'Nothing added yet'}</dd>
          <dt>How it is read</dt><dd>The agent is told to read {kind.call}. {read.items.length > 1 ? `All ${read.items.length} items in force when the step runs.` : 'The version in force when the step runs.'}</dd>
        </dl>
        {history && (single
          ? <History doc={single} fields={single.kind === 'workspace' ? WORKSPACE_FIELDS[k] : undefined} />
          : <p className="pop-w">Each item keeps its own history. Open it in Brand to see every version and restore one.</p>)}
        <div className="w-pop-f">
          <button type="button" className="btn sm" data-first onClick={open}><Icon svg={W.brand} />Open in Brand</button>
          <button type="button" className="lk" onClick={() => setHistory(!history)}>{history ? 'Hide history' : 'History'}</button>
        </div>
      </div>
    </Pop>
  );
}

/** A playbook, opened from a chip. */
function BookPop({ anchor, workspace, bookKey, was, onClose }: { anchor: HTMLElement; workspace: Doc<'workspace'>; bookKey: string; was?: string; onClose: () => void }) {
  const books = playbooksFor(useDocs('playbook', workspace.id), workspace.id);
  const book = books.find((b) => b.key === bookKey);
  const open = () => { onClose(); go('playbook', bookKey); };
  if (!book) {
    return <Pop anchor={anchor} title={bookKey} sub="A playbook that is gone" onClose={onClose} width={340} align="start"><div className="bw kpop"><p className="pop-w">This step lists a playbook that no longer exists. Take it off the step, or make it again.</p></div></Pop>;
  }
  const now = book.doc ? `${book.doc.id}:${book.doc.rev}` : '';
  const moved = was !== undefined && was !== '' && !was.startsWith('studio:') ? was !== now : was !== undefined && was.startsWith('studio:') && Boolean(book.doc);
  return (
    <Pop anchor={anchor} title={book.title} sub={`Playbook · ${bookVersion(book)}`} onClose={onClose} width={360} align="start">
      <div className="bw kpop">
        <div className="pop-b"><p><b>{book.purpose}</b></p><p className="pre">{book.body.slice(0, 700)}{book.body.length > 700 ? '…' : ''}</p></div>
        {moved && <p className="warnl">Changed since this step ran. The step followed the earlier version.</p>}
        <dl className="pop-s">
          <dt>Came from</dt><dd>{book.doc ? 'Your version, kept for this brand. The default is kept too.' : 'Shipped with the studio.'}</dd>
          <dt>Read by</dt><dd>Every step that lists it. The agent reads the whole playbook with playbook_get before it starts.</dd>
        </dl>
        <div className="w-pop-f">
          <button type="button" className="btn sm" data-first onClick={open}><Icon svg={W.book} />Open the playbook</button>
        </div>
      </div>
    </Pop>
  );
}

type Open = { kind: 'brand' | 'book'; key: string; el: HTMLElement } | null;

/**
 * The chips of a step: what it reads from Brand, or the playbooks it follows. `read` and `followed` are what a run
 * kept, so a chip can say that something has changed since.
 */
export function Chips({ workspace, brand = [], books = [], read, followed, max, onRemove, empty }: {
  workspace: Doc<'workspace'>; brand?: string[]; books?: string[]; read?: ReadAt[]; followed?: Array<{ key: string; version: string }>;
  max?: number; onRemove?: (kind: 'brand' | 'book', key: string) => void; empty?: string;
}) {
  const reads = useReads();
  const all = playbooksFor(useDocs('playbook', workspace.id), workspace.id);
  const [open, setOpen] = useState<Open>(null);
  const known = brand.filter((k) => knowledge(k));
  const shown = max ? known.slice(0, max) : known;
  return (
    <>
      {shown.map((k) => {
        const kind = knowledge(k)!;
        const now = kind.read(reads, workspace.id);
        const then = read?.find((r) => r.key === k);
        return <Chip key={k} icon={W.brand} name={kind.name} count={now.items.length > 1 ? now.items.length : undefined} changed={changedSince(now.items, then) > 0}
          on={open?.kind === 'brand' && open.key === k} onClick={(el) => setOpen({ kind: 'brand', key: k, el })} onRemove={onRemove && (() => onRemove('brand', k))} />;
      })}
      {max !== undefined && known.length > shown.length && <span className="tag">+{known.length - shown.length}</span>}
      {books.map((key) => {
        const book = all.find((b) => b.key === key);
        return <Chip key={key} dashed icon={book?.locked ? W.lock : W.book} name={book?.title ?? key}
          on={open?.kind === 'book' && open.key === key} onClick={(el) => setOpen({ kind: 'book', key, el })}
          onRemove={onRemove && !(ALWAYS_BOOKS as readonly string[]).includes(key) ? () => onRemove('book', key) : undefined} />;
      })}
      {!shown.length && !books.length && empty && <span className="mono">{empty}</span>}
      {open?.kind === 'brand' && <KnowPop anchor={open.el} workspace={workspace} k={open.key} readAt={read?.find((r) => r.key === open.key)} onClose={() => setOpen(null)} />}
      {open?.kind === 'book' && <BookPop anchor={open.el} workspace={workspace} bookKey={open.key} was={followed?.find((f) => f.key === open.key)?.version} onClose={() => setOpen(null)} />}
    </>
  );
}

const TOKEN = /\{brand\.([a-z-]+)\}/g;

/** A step's words as written, with each call to brand knowledge shown as its chip. */
export function Told({ workspace, text }: { workspace: Doc<'workspace'>; text: string }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (!knowledge(m[1]!)) continue;
    parts.push(text.slice(at, m.index));
    parts.push(<Chips key={`${m.index}`} workspace={workspace} brand={[m[1]!]} />);
    at = m.index! + m[0].length;
  }
  parts.push(text.slice(at));
  return <div className="instr">{parts}</div>;
}
