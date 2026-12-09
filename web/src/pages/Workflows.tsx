// Workflows: how the studio works, step by step, on five shelves. The Making shelf holds the formats: each is a pair,
// what makes it work and the workflow that makes it.
// Workflows: how the studio works, step by step, on five shelves. Setup, Making, Research and Upkeep hold
// workflows; Playbooks holds the shared how-to that many steps read. Every card says whether it is the studio's
// default or this brand's own version, and which brand knowledge it reads.
import type { Doc } from '@studio/shared/domain';
import { knowledge, usedBy } from '@studio/shared/knowledge';
import { ALWAYS_BOOKS, type Playbook } from '@studio/shared/playbooks';
import { onShelves, playbooksOf, workflowReads, workflowsFor, type WorkflowInForce } from '@studio/shared/workflows';
import { HeadNext } from '../ui/NextStep.tsx';
import { createName, openCreate, type CreateShelf } from '../modes/naming.ts';
import { ChangesInChat, changesWord, WaitsInChat } from '../brand/Waits.tsx';
import { op } from '../lib/api.ts';
import { useBooks } from '../lib/books.ts';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { Icon, W } from '../ui/icons.tsx';
import { SHELF_NAME, SHELF_SAYS, SHELF_TABS, type ShelfTab } from '../workflows/shelf.ts';
import { FormatsShelf } from './Formats.tsx';
import { Runs, Starter } from './Research.tsx';
import { SkillsShelf } from './Skill.tsx';

const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where a workflow's version came from, in the words under its card. */
export function versionWords(w: WorkflowInForce, all: WorkflowInForce[]): string {
  if (w.builtIn) return w.yours ? `Yours v${w.doc!.rev}, from the default` : 'As shipped';
  const source = w.from ? all.find((s) => s.key === w.from!.key) : undefined;
  return `Yours v${w.doc!.rev}${w.learned.length ? ', made from a prompt' : source ? `, made from “${source.title}”` : ', made here'}`;
}

function WorkflowCard({ flow, all }: { flow: WorkflowInForce; all: WorkflowInForce[] }) {
  const reads = workflowReads(flow).flatMap((k) => knowledge(k)?.name ?? []);
  const open = () => go('workflow', flow.key);
  return (
    <article className="w-ncard" data-workflow={flow.key} onClick={open}>
      <div className="w-ncard-t">
        {flow.yours ? <span className="tag ink">Yours</span> : <span className="tag">Default</span>}
        {flow.defaultUpdated && <span className="tag warn">Default updated</span>}
        {flow.proposal && <span className="tag warn"><Icon svg={W.spark} />A change is proposed</span>}
        <span className="grow" /><span className="mono">{counted(flow.steps.length, 'step')}</span>
      </div>
      <h3><button type="button" onClick={(e) => { e.stopPropagation(); open(); }}>{flow.title}</button></h3>
      <p>{flow.purpose}</p>
      {reads.length ? <div className="reads">{reads.slice(0, 4).map((r) => <span key={r}>{r}</span>)}{reads.length > 4 && <span>+{reads.length - 4}</span>}</div> : <span className="grow" />}
      <div className="w-ncard-f">{versionWords(flow, all)}<b>Open</b></div>
    </article>
  );
}

function BookCard({ book, steps }: { book: Playbook; steps: number }) {
  const open = () => go('playbook', book.key);
  const always = (ALWAYS_BOOKS as readonly string[]).includes(book.key);
  return (
    <article className="w-ncard" data-playbook={book.key} onClick={open}>
      <div className="w-ncard-t">
        {book.locked ? <span className="tag"><Icon svg={W.lock} />Locked</span> : book.doc ? <span className="tag ink">Yours</span> : <span className="tag">Default</span>}
        <span className="grow" /><span className="mono">{always ? 'every agent step' : steps ? `read by ${counted(steps, 'step')}` : 'read when it fits'}</span>
      </div>
      <h3><button type="button" onClick={(e) => { e.stopPropagation(); open(); }}>{book.title}</button></h3>
      <p>{book.purpose}</p>
      <span className="grow" />
      <div className="w-ncard-f">{book.locked ? 'The same for every brand' : book.doc ? `Yours v${book.doc.rev}${book.shipped ? ', from the default' : book.brandOnly ? ', made here' : ', for every brand'}` : 'As shipped'}<b>{book.locked ? 'Read' : 'Open'}</b></div>
    </article>
  );
}

export function Workflows({ workspace, tab }: { workspace: Doc<'workspace'>; tab: string }) {
  const all = workflowsFor(useDocs('workflow', workspace.id), workspace.id);
  const books = useBooks(workspace.id);
  const docs = useDocs('playbook', workspace.id);
  const asked = useDocs('suggestion', workspace.id).filter((s) => s.data.status === 'open' && /^(playbook|workflow)_/.test(s.data.op));
  const at: ShelfTab = (SHELF_TABS as readonly string[]).includes(tab) ? tab as ShelfTab : 'making';
  const onShelf = (shelf: ShelfTab) => all.filter((w) => w.shelf === shelf && onShelves(w)).sort((a, b) => Number(b.builtIn) - Number(a.builtIn));
  const skills = useDocs('skill', workspace.id);
  const count = (shelf: ShelfTab) => (shelf === 'playbooks' ? books.length : shelf === 'skills' ? skills.length : onShelf(shelf).length);
  const readBy = (key: string) => all.reduce((n, w) => n + w.steps.filter((s) => playbooksOf(s).includes(key)).length, 0);
  // Crafted playbooks that were removed keep their versions, and can come back.
  const gone = docs.filter((d) => d.data.off && (d.data.scope === 'everyone' || d.workspaceId === workspace.id) && !books.some((b) => b.key === d.data.key))
    .filter((d, i, list) => list.findIndex((x) => x.data.key === d.data.key) === i);
  const bring = (d: Doc<'playbook'>) => op('playbook_save', { key: d.data.key, workspaceId: workspace.id, scope: d.data.scope, type: d.data.type || undefined, title: d.data.title, purpose: d.data.purpose, body: d.data.before || d.data.body, changeNote: 'Brought back' }, workspace.id)
    .then(() => toast('Playbook brought back')).catch(failed);
  const flows = at === 'playbooks' || at === 'skills' ? [] : onShelf(at);
  const makes: CreateShelf = at === 'research' || at === 'upkeep' ? at : 'making';
  return (
    <div className="bw fill wfs">
      <div className="lpage">
        <div className="pg-h">
          <div><h1>Workflows</h1><p className="w-sub">How the studio works, step by step. Every step shows what it reads from Brand, its instructions, its playbooks and its model. Change anything: the shipped default is always kept.</p></div>
        </div>
        {/* The one way on from here, at the right end of the top bar. A format is saved by a study, so on the Making
            shelf it says Study a format; on Research and Upkeep no format is made, so it says New workflow. */}
        <HeadNext label={createName(makes === 'making')} onClick={() => openCreate(workspace.id, makes)} />
        <div className="w-bar">
          <div className="seg" role="tablist" aria-label="Shelves">
            {SHELF_TABS.map((k) => <button type="button" key={k} role="tab" aria-selected={at === k} className={at === k ? 'on' : ''} onClick={() => go('workflows', k)}>{SHELF_NAME[k]}<em>{count(k)}</em></button>)}
          </div>
          <span className="grow" /><span className="mono">Yours: for {workspace.data.name} only.</span>
        </div>
        {asked.length > 0 && <WaitsInChat><b>{changesWord(asked.length)} to how things are made</b> wait for your OK</WaitsInChat>}
        <ChangesInChat id={`workflow-changes:${workspace.id}`} workspaceId={workspace.id} asked={asked} about="Changes an agent asks to make to a workflow or a playbook. Say yes or no to each." />
        <div className="shelf-h"><h2>{SHELF_NAME[at]}</h2><span>{SHELF_SAYS[at]}</span></div>
        {at === 'playbooks' ? (
          <>
            <div className="cards">{books.map((b) => <BookCard key={b.key} book={b} steps={readBy(b.key)} />)}</div>
            {gone.length > 0 && (
              <>
                <div className="shelf-h"><h2>Removed</h2><span>Playbooks made here and taken away. Their versions are kept.</span></div>
                <div className="krows">{gone.map((d) => (
                  <div className="krow" key={d.id}><div><b>{d.data.title}</b><small>{d.data.purpose}</small></div><button type="button" className="btn sm" onClick={() => void bring(d)}>Bring back</button></div>
                ))}</div>
              </>
            )}
          </>
        ) : at === 'skills' ? <SkillsShelf workspace={workspace} />
          : at === 'making' ? <FormatsShelf workspace={workspace} flows={all} />
          : flows.length ? <div className="cards">{flows.map((w) => <WorkflowCard key={w.key} flow={w} all={all} />)}</div>
          : <p className="mono">Nothing on this shelf yet. Press {createName(makes === 'making')} at the top right to make one.</p>}
        {at === 'research' && <div className="wfs-runs"><Starter workspace={workspace} /><Runs workspace={workspace} /></div>}
      </div>
    </div>
  );
}

/** The steps that read a kind of brand knowledge, for links from Brand. */
export const stepsReading = (key: string, all: WorkflowInForce[]) => usedBy(key, all);
