// The right pane: the thing on screen, what can be done about it, and the work under way on it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { piecesOf } from '@studio/shared/campaign';
import { playbooksFor } from '@studio/shared/playbooks';
import { draftStrategy, lockedStrategy, openProposal } from '@studio/shared/strategy';
import { formatGap } from '@studio/shared/research';
import { monthCommitted } from '@studio/shared/spending';
import { IdeaDetail } from '../idea/IdeaDetail.tsx';
import { SlotDetail } from '../schedule/SlotDetail.tsx';
import { editedDraft, headOf, useHead } from '../studio/edit.ts';
import { isFinalStep } from '../studio/Final.tsx';
import { PieceDetail } from '../studio/PieceDetail.tsx';
import { useView } from '../studio/piece.ts';
import { send, useChoice, useThread } from '../lib/ask.ts';
import { useResearch } from '../lib/research.ts';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { AskBox } from './AskBox.tsx';
import { contextFor, type Action } from './context.ts';
import { Estimate } from './Parts.tsx';
import { RequestView } from './RequestView.tsx';
import { outcome, requests, words, type Request } from './requests.ts';

type Props = { workspace: Doc<'workspace'>; place: string; onLearning: () => void };

export function ContextPane({ workspace, place, onLearning }: Props) {
  const thread = useThread(workspace.id, place);
  const allMessages = useDocs('message', workspace.id);
  const notes = useDocs('note', workspace.id);
  const concepts = useDocs('concept', workspace.id);
  const recipes = useDocs('recipe', workspace.id);
  const suggestions = useDocs('suggestion', workspace.id);
  const captures = useDocs('capture', workspace.id);
  const sheets = useDocs('libraryItem', workspace.id);
  const playbooks = useDocs('playbook', workspace.id);
  const strategies = useDocs('strategy', workspace.id);
  const proposals = useDocs('proposal', workspace.id);
  const peers = useDocs('peer', workspace.id);
  const estimates = useDocs('estimate', workspace.id);
  const activity = useStudio((s) => (thread ? s.activity.get(thread.id) : undefined));
  const thing = useStudio((s) => s.docs.get(place.split(':')[1] ?? '') ?? null);
  const providers = useStudio((s) => s.providers);
  const [choice, setChoice] = useChoice(workspace.id, place);
  const [dropped, setDropped] = useState<File[] | null>(null);
  const [over, setOver] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const gap = thing?.kind === 'recipe' ? formatGap((thing as Doc<'recipe'>).data, (id) => captures.find((c) => c.id === id)?.data) : '';
  const book = place.startsWith('library:how-') ? playbooksFor(playbooks, workspace.id).find((b) => b.key === place.slice('library:how-'.length)) : undefined;
  const canDraw = Boolean(providers.find((p) => p.id === choice.provider)?.abilities.includes('Makes images'));
  const strategy = { locked: lockedStrategy(strategies), draft: draftStrategy(strategies), proposal: openProposal(proposals) };
  const view = useView(place.split(':')[1] ?? '');
  const allDrafts = useDocs('draft', workspace.id);
  const edited = thing?.kind === 'project' ? editedDraft(view.ws, allDrafts.filter((d) => d.data.projectId === thing.id)) : undefined;
  const cutting = useStudio((s) => (edited?.data.showing ? (s.docs.get(edited.data.showing) as Doc<'version'> | undefined)?.data.label : undefined));
  const pickedShot = useHead(edited?.data.showing ?? '', (h) => h.shot);
  const editingShot = (edited?.data.video?.shots.findIndex((s) => s.id === pickedShot) ?? -1) + 1;
  const allProjects = useDocs('project', workspace.id);
  const allSlots = useDocs('slot', workspace.id);
  // The piece the pane is about, on the schedule: the open slot's, or the first one still without a time.
  const slotPiece = thing?.kind === 'slot' ? allProjects.find((p) => p.id === (thing as Doc<'slot'>).data.projectId)
    : place === 'schedule' ? allProjects.find((p) => p.workspaceId === workspace.id && p.data.stage === 'done' && !allSlots.some((s) => s.data.projectId === p.id)) : undefined;
  const allCheckins = useDocs('checkin', workspace.id);
  const pieces = useMemo(() => (thing?.kind === 'campaign' ? piecesOf(thing as Doc<'campaign'>, { concepts, projects: allProjects, slots: allSlots, checkins: allCheckins }) : []), [thing, concepts, allProjects, allSlots, allCheckins]);
  const context = contextFor(place, workspace, thing, { slotPiece, gap, canDraw, book, strategy, editing: cutting, editingShot, pieces, busy: Boolean(activity) });

  const all = useMemo(() => {
    if (!thread) return [];
    // No receipt for the very thing on screen: the page shows it.
    const here = (d: { id: string; data: { threadId: string | null } }) => d.data.threadId === thread.id && d.id !== thing?.id && d.id !== book?.doc?.id;
    return requests(allMessages.filter((m) => m.data.threadId === thread.id), [
      // On the Brand page what waits for an OK is at the top of the page, so the pane doesn't repeat it.
      ...notes.filter((n) => here(n) && (n.data.active || (n.data.proposed && !place.startsWith('brand')))),
      // A campaign's pieces are on the page beside it.
      ...concepts.filter((c) => here(c) && !(thing?.kind === 'campaign' && c.data.campaignId === thing.id)), ...recipes.filter(here),
      ...suggestions.filter((s) => here(s) && !(place.startsWith('brand') && s.data.status === 'open')), ...sheets.filter(here), ...playbooks.filter(here),
      // On the Brand page these are right there on the page.
      ...(place.startsWith('brand') ? [] : [...strategies.filter(here), ...proposals.filter(here), ...peers.filter(here)]),
    ]);
  }, [allMessages, notes, concepts, recipes, suggestions, sheets, playbooks, strategies, proposals, peers, place, thread?.id, thing?.id, book?.doc?.id]);

  // What is shown open: work under way or not yet seen, anything still waiting on the person, and what is next in line.
  const read = all.filter((r) => !r.queued);
  const latest = read.at(-1);
  const unanswered = (r: Request) => r.results.some((m) => (m.kind === 'note' && (m as Doc<'note'>).data.proposed)
    || (m.kind === 'suggestion' && (m as Doc<'suggestion'>).data.status === 'open')
    || (m.kind === 'message' && (m as Doc<'message'>).data.parts.some((p) => p.type === 'estimate' && estimates.some((e) => e.id === p.estimateId && e.data.status === 'waiting'))));
  const current = latest && (activity || unanswered(latest) || latest.latest > (thread?.data.clearedAt ?? '')) ? latest : undefined;
  const held = read.filter((r) => r !== current && unanswered(r));
  const earlier = read.filter((r) => r !== current && !unanswered(r));
  const queued = all.filter((r) => r.queued);
  const outside = place === 'backlog' ? estimates.filter((e) => !e.data.threadId && e.data.status === 'waiting' && e.workspaceId === workspace.id) : [];
  const agent = providers.find((p) => p.id === thread?.data.provider)?.label ?? 'The agent';
  const busy = Boolean(activity);
  // Beside an edit, what is picked there comes first. Work asked for since it was opened, and anything waiting on them, stays above it.
  const finishing = thing?.kind === 'project' && isFinalStep(view.ws) && allSlots.some((s) => s.data.projectId === thing.id);
  const opened = useMemo(() => new Date().toISOString(), [edited?.id, finishing]);
  const lead = (Boolean(edited && cutting) || finishing) && !activity && !held.length && !(current && (unanswered(current) || current.at > opened));

  useEffect(() => {
    following.current = true;
    scroller.current?.scrollTo({ top: 0 });
  }, [current?.id]);
  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box || !activity || !following.current || !end.current) return;
    const hidden = end.current.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom;
    if (hidden > 0) box.scrollTop += hidden;
  });

  const research = useResearch(workspace.id);
  const act = (a: Action) => {
    if (a.kind === 'learning') return onLearning();
    following.current = true;
    if (a.kind === 'research') return void research.start();
    send(workspace.id, place, choice, { label: a.label, text: a.text }).catch(failed);
  };
  // Research is retried as research, so what it finds is counted with the run.
  const asRun = research.runs.find((r) => r.data.messageId === current?.asked?.id);
  const retry = current?.asked
    ? asRun ? () => void research.start(asRun.data.prompt, asRun.data.trigger === 'agent' ? 'button' : asRun.data.trigger) : () => void send(workspace.id, place, choice, { text: current.asked!.data.prompt || words(current.asked), label: current.asked!.data.prompt ? words(current.asked) : undefined }).catch(failed)
    : undefined;
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) setDropped([...e.dataTransfer.files]);
  };

  const { budget } = workspace.data;
  const spent = budget.monthlyLimit > 0 ? monthCommitted(estimates, workspace.id, budget.unit) : 0;

  return (
    <div
      className={`ctx${over ? ' over' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setOver(false)}
      onDrop={drop}
    >
      <header className="in-sec ctx-h">
        <div className="in-k"><span>{context.eyebrow}</span></div>
        <h3>{context.title}</h3>
        <p>{context.blurb}</p>
        {context.actions.length > 0 && (
          <div className="tries">
            {context.actions.map((a) => <button key={a.label} className="try" disabled={a.kind === 'run' ? !choice.provider || busy : a.kind === 'research' && (!research.ready || research.busy)} onClick={() => act(a)}>{a.label}</button>)}
          </div>
        )}
        {budget.monthlyLimit > 0 && (
          <div className="ctx-spend">
            <span>Set aside this month</span><em>{spent.toLocaleString()} of {budget.monthlyLimit.toLocaleString()} {budget.unit}</em>
            <div className="meter"><i style={{ transform: `scaleX(${Math.min(spent / budget.monthlyLimit, 1)})` }} /></div>
          </div>
        )}
      </header>
      <div className="ctx-b" ref={scroller} onWheel={(e) => { if (e.deltaY < 0) following.current = false; }}>
        {lead && thing?.kind === 'project' && <PieceDetail project={thing as Doc<'project'>} />}
        {outside.map((e) => <section className="rq" key={e.id}><div className="rq-q"><small>{e.createdBy} asks</small></div><Estimate id={e.id} /></section>)}
        {held.map((r) => <RequestView key={r.id} request={r} workspace={workspace} agent={agent} />)}
        {current && (
          <>
            <RequestView key={current.id} request={current} workspace={workspace} activity={activity} agent={agent} retry={retry} />
            {!activity && !unanswered(current) && thread && (
              <button className="btn sm seen-b" onClick={() => op('agent_clear', { threadId: thread.id }).catch(failed)}>Done</button>
            )}
          </>
        )}
        <div ref={end} />
        {queued.map((r) => <RequestView key={r.id} request={r} workspace={workspace} agent={agent} />)}
        {thing?.kind === 'concept' && <IdeaDetail idea={thing as Doc<'concept'>} />}
        {thing?.kind === 'slot' && <SlotDetail key={thing.id} slot={thing as Doc<'slot'>} />}
        {!lead && thing?.kind === 'project' && <PieceDetail project={thing as Doc<'project'>} />}
        {earlier.length > 0 && <Earlier key={place} list={earlier} workspace={workspace} agent={agent} />}
      </div>
      <AskBox
        draftKey={`${workspace.id}/${place}`}
        placeholder={context.placeholder}
        choice={choice}
        onChoice={setChoice}
        working={busy}
        threadId={thread?.id ?? null}
        files={dropped}
        onFiles={() => setDropped(null)}
        onSend={async (text, attachments) => {
          following.current = true;
          const on = edited && cutting ? edited.data.showing! : '';
          await send(workspace.id, place, choice, { text, attachments, looking: on ? { versionId: on, shotId: headOf(on).shot, t: Math.round(headOf(on).t * 10) / 10 } : undefined });
        }}
      />
    </div>
  );
}

/** What was done here before, told apart by what came of it. */
function Earlier({ list, workspace, agent }: { list: Request[]; workspace: Doc<'workspace'>; agent: string }) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState('');
  return (
    <div className="earlier">
      <button className="lk" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide' : `Done here · ${list.length}`}</button>
      {open && [...list].reverse().map((r) => (
        <div key={r.id} className="earlier-i">
          <button onClick={() => setShown(shown === r.id ? '' : r.id)} aria-expanded={shown === r.id}>
            <span>{outcome(r)}</span><small>{ago(r.at)}</small>
          </button>
          {shown === r.id && <RequestView request={r} workspace={workspace} agent={agent} />}
        </div>
      ))}
    </div>
  );
}
