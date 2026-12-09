// Ideas to decide, one at a time. Keep or turn down by button, key or swipe; a no can say why.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as Drag } from 'react';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { deckOrder, timesUsual } from '@studio/shared/research';
import { tooClose } from '@studio/shared/similar';
import { openGenerate } from '../backlog/Generate.tsx';
import { Reel } from '../idea/Reel.tsx';
import { WhyNot } from '../idea/WhyNot.tsx';
import { Strip } from '../idea/Sketch.tsx';
import { STRENGTH } from '../idea/strength.ts';
import { op } from '../lib/api.ts';
import { ago } from '../lib/format.ts';
import { deckTrend, narrowDeck, useResearch } from '../lib/research.ts';
import { go, swap } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { watching } from '../research/watching.ts';
import { failed } from '../shell/Toasts.tsx';
import { formatIcon, IC, Icon } from '../ui/icons.tsx';
import { useFormatWord } from '../formats/IdeaFormat.tsx';
import { answerWords } from '../idea/Questions.tsx';
import { NeedsYou } from '../ui/NeedsYou.tsx';
import { HeadNext } from '../ui/NextStep.tsx';

type Gone = { id: string; kept: boolean; firstIdea?: boolean };
type Idea = Doc<'concept'>;

const side = (kept: boolean, x = 0) => ({ '--x': `${x}px`, '--to': kept ? '640px' : '-640px', '--r': kept ? '8deg' : '-8deg' }) as CSSProperties;
const clamp = (v: number, most: number) => Math.max(-most, Math.min(most, v));

function Face({ idea, flags, live, onLike }: { idea: Idea; flags: string[]; live?: boolean; onLike?: (anchor: HTMLElement) => void }) {
  const c = idea.data;
  const docs = useStudio((s) => s.docs);
  const trend = c.trendId ? (docs.get(c.trendId) as Doc<'trend'> | undefined) : undefined;
  const account = c.accountId ? (docs.get(c.accountId) as Doc<'account'> | undefined) : undefined;
  // Whose post it is only needs saying when there is more than one who posts.
  const severalAccounts = useDocs('account', idea.workspaceId!).filter((a) => a.workspaceId === idea.workspaceId).length > 1;
  const sources = c.inspiredBy.flatMap((i) => {
    const source = docs.get(i.captureId);
    return source?.kind === 'capture' ? [{ source: source as Doc<'capture'>, borrow: i.borrow }] : [];
  });
  const best = Math.max(0, ...sources.map((s) => timesUsual(s.source.data) ?? 0));
  const count = c.sketch.lines.length;
  const made = useFormatWord(idea);
  const parts = c.sketch.kind === 'slides' ? `${count} ${count === 1 ? 'slide' : 'slides'}` : c.sketch.kind === 'shots' ? `${count} ${count === 1 ? 'shot' : 'shots'}` : '';
  return (
    <>
      {sources.length > 0 ? <Reel sources={sources} live={Boolean(live)} /> : (
        <div className="cm dsk">
          <Strip sketch={c.sketch} max={4} />
          <small>{c.inspiredBy.length ? 'Its example has since been removed. What it borrowed is beside the card.' : 'Nothing to watch yet: no source has been read for this one.'}</small>
        </div>
      )}
      <div className="cb">
        <div className="ck">
          <span><Icon svg={formatIcon(c.format)} />{[account && severalAccounts ? account.data.name : '', PLATFORM_LABEL[c.platform], FORMAT_LABEL[c.format], c.seenFormat, parts].filter(Boolean).join(' · ')}</span>
        </div>
        <h3 className="ct">{c.title}</h3>
        <p className="hookline">{c.hook}</p>
        <p className="ca">{c.angle}</p>
        <p className="cev"><b>{STRENGTH[c.strength]}</b>{[
          trend ? ` · ${trend.data.name}${trend.data.direction === 'steady' ? '' : `, ${trend.data.direction}`}` : '',
          sources.length ? ` · learned from ${sources.length} ${sources.length === 1 ? 'source' : 'sources'}` : c.inspiredBy.length ? '' : ' · no source yet',
          c.inspiredBy.length > sources.length ? ` · ${c.inspiredBy.length - sources.length} gone` : '',
          best >= 1.5 ? ` · best ${best}× usual` : '',
        ].join('')}</p>
        {c.questions.length > 0 && <p className="cflags"><NeedsYou>{answerWords(c.questions.length)} in the Agent chat</NeedsYou></p>}
        <div className="cflags"><span className={`tag fmt-tag${made.ready ? '' : ' warn'}`} title={made.ready ? 'The format this idea is made in' : made.waits === 'study' ? 'No format here covers its shape. It waits until this one is studied.' : 'Nobody has settled its format yet.'}>{made.word}</span>{[c.pillar, ...flags].filter(Boolean).map((f) => <span className="tag" key={f}>{f}</span>)}</div>
        {onLike && <button type="button" className="lk like" onClick={(e) => onLike(e.currentTarget)}>More like this</button>}
      </div>
    </>
  );
}

/** A decided idea opened from the table: its card, the decision, how to undo it and what comes next. */
function Settled({ idea, workspace }: { idea: Idea; workspace: Doc<'workspace'> }) {
  const project = useDocs('project', workspace.id).find((p) => p.data.conceptId === idea.id);
  const [busy, setBusy] = useState(false);
  const kept = idea.data.status === 'accepted';
  // The table's rule: a piece already being made is archived, not undone.
  const undoable = !kept || !project || project.data.stage === 'todo';
  const reopen = () => {
    setBusy(true);
    op('concept_decide', { id: idea.id, decision: 'reopen' }, workspace.id).catch(failed).finally(() => setBusy(false));
  };
  const said = kept ? (project ? `Being made as “${project.data.title}”` : idea.data.studyId ? 'Kept. It waits until its format is studied: no piece is made before that' : idea.data.formatKey ? 'Kept' : 'Kept. It has no format yet, so no piece is made until one is settled') : idea.data.rejectReason ? `Your reason: ${idea.data.rejectReason}` : 'No reason given';
  return (
    <div className="doc-in dk">
      <div className="dk-in">
        <div className="dk-h">
          <div><h2>{kept ? 'You kept this idea' : 'You turned this down'}</h2><p>{said}{idea.data.decidedAt ? ` · ${ago(idea.data.decidedAt)}` : ''}</p></div>
        </div>
        <div className="stack"><article className="ccard" data-pos="0" style={{ cursor: 'auto' }}><Face idea={idea} flags={[]} live /></article></div>
        <div className="dk-foot">
          <div className="dk-b end">
            <button type="button" className="btn" onClick={() => go('backlog')}>Back to Backlog</button>
            {undoable && <button type="button" className={`btn${kept ? '' : ' pri'}`} disabled={busy} onClick={reopen}><Icon svg={IC.undo} /> {kept ? 'Undo keep' : 'Bring back'}</button>}
            {kept && project && <HeadNext label="Open in studio" onClick={() => go('project', project.id)} />}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Deck({ workspace, selected }: { workspace: Doc<'workspace'>; selected: string }) {
  // A campaign's pieces are decided on the campaign, beside the rest of its plan.
  const concepts = useDocs('concept', workspace.id).filter((c) => c.workspaceId === workspace.id && !(c.data.campaignId && c.data.status === 'new'));
  const trends = useDocs('trend', workspace.id);
  const research = useResearch(workspace.id);
  const projects = useDocs('project', workspace.id);
  const [history, setHistory] = useState<Gone[]>([]);
  const [confirmed, setConfirmed] = useState('');
  const [undoing, setUndoing] = useState(false);
  const [leaving, setLeaving] = useState<(Gone & { idea: Idea; x: number }) | null>(null);
  const [came, setCame] = useState<Gone | null>(null);
  const [why, setWhy] = useState('');
  const [only, setOnly] = useState(deckTrend);
  // The filter is handed over on the way in and goes no further, so it can't hide ideas later.
  useEffect(() => () => narrowDeck(''), []);
  const everything = () => { narrowDeck(''); setOnly(''); };
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef({ x: 0, y: 0, at: 0, lastX: 0, lastAt: 0, speed: 0 });

  const done = new Set(history.map((h) => h.id));
  const narrowed = only ? trends.find((t) => t.id === only) : undefined;
  // Ready to make comes first: an idea that needs its format studied, or has none settled, follows.
  const ordered = deckOrder(concepts.filter((c) => c.data.status === 'new' && !done.has(c.id) && (!narrowed || c.data.trendId === narrowed.id)), research.runs);
  const open = [...ordered.filter((c) => c.data.formatKey), ...ordered.filter((c) => !c.data.formatKey)];
  const front = open.find((c) => c.id === selected) ?? open[0];
  // Opened from the table on an idea already decided: that idea, not the pile.
  const settled = selected && !done.has(selected) ? concepts.find((c) => c.id === selected && c.data.status !== 'new') : undefined;
  const stack = front ? [front, ...open.filter((c) => c.id !== front.id)].slice(0, 3) : [];
  const total = history.length + open.length;
  const refused = concepts.filter((c) => c.data.status === 'rejected');
  const asked = why ? concepts.find((c) => c.id === why) : undefined;

  const empty = !front && !research.running;
  const firstKept = history.findLast((decision) => decision.kept && decision.firstIdea)?.id;
  const firstHandoff = Boolean(firstKept && (firstKept === confirmed || (empty && !why)));
  const firstProject = firstKept ? projects.find((project) => project.data.conceptId === firstKept) : undefined;

  // The pane beside the deck follows the card in front.
  useEffect(() => {
    if (firstHandoff || settled) return;
    // A card brought back by Undo is on its way into the list; don't move off it before it lands.
    if (came?.id === selected && !open.some((c) => c.id === came.id)) return;
    if (front && front.id !== selected) swap('deck', front.id);
  }, [front?.id, selected, firstHandoff, settled?.id]);

  // After the last one, back to the backlog, once any question about it is answered.
  useEffect(() => {
    if (!empty || why || firstHandoff || settled) return;
    // Nothing to decide on arrival: swap, so Back doesn't land here again.
    const wait = setTimeout(() => (history.length ? go('backlog') : swap('backlog')), history.length ? 2200 : 0);
    return () => clearTimeout(wait);
  }, [empty, why, firstHandoff, history.length, settled?.id]);
  useEffect(() => {
    if (!firstHandoff || !firstKept || !firstProject || leaving) return;
    setConfirmed(firstKept);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('#head-next .next-b')?.focus());
  }, [firstHandoff, firstKept, firstProject?.id, leaving]);

  useEffect(() => {
    if (!leaving) return;
    const wait = setTimeout(() => setLeaving(null), 430);
    return () => clearTimeout(wait);
  }, [leaving]);

  const decide = (kept: boolean, x = 0) => {
    if (!front || firstHandoff || settled) return;
    const idea = front;
    setDrag(null);
    setCame(null);
    setLeaving({ id: idea.id, kept, idea, x });
    const firstIdea = research.runs.some((run) => run.id === idea.data.runId && run.data.firstIdea);
    const more = concepts.some((item) => item.id !== idea.id && item.data.status === 'new' && !done.has(item.id));
    if (kept && firstIdea && !more) setConfirmed(idea.id);
    setHistory((h) => [...h, { id: idea.id, kept, firstIdea }]);
    setWhy(kept ? '' : idea.id);
    op('concept_decide', { id: idea.id, decision: kept ? 'keep' : 'reject' }, workspace.id)
      .catch((error) => {
        setHistory((h) => h.filter((g) => g.id !== idea.id));
        setConfirmed((id) => id === idea.id ? '' : id);
        setWhy('');
        failed(error);
      });
  };
  const undo = () => {
    const last = firstHandoff ? history.find((entry) => entry.id === firstKept) : history.at(-1);
    if (!last || undoing || settled || (last.id === firstKept && !firstProject)) return;
    const route = location.hash;
    setUndoing(true);
    op('concept_decide', { id: last.id, decision: 'reopen' }, workspace.id)
      .then(() => {
        setHistory((h) => h.filter((g) => g.id !== last.id));
        setConfirmed((id) => id === last.id ? '' : id);
        setWhy('');
        setLeaving(null);
        setCame(last);
        if (location.hash === route) swap('deck', last.id);
      })
      .catch(failed).finally(() => setUndoing(false));
  };

  const keys = useRef({ decide, undo });
  keys.current = { decide, undo };
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const on = e.target as HTMLElement;
      // While something is being watched, the arrows belong to it.
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || watching() || on.closest('input, textarea, select, video, [contenteditable]')) return;
      const key = e.key.toLowerCase();
      if (key === 'arrowright' || key === 'a') keys.current.decide(true);
      else if (key === 'arrowleft' || key === 'x') keys.current.decide(false);
      else if (key === 'z') keys.current.undo();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);

  const grab = (e: Drag<HTMLElement>) => {
    // The carousel has its own sideways drag: browsing what it learned from never decides.
    if (e.button !== 0 || (e.target as HTMLElement).closest('.reel, button, a')) return;
    start.current = { x: e.clientX, y: e.clientY, at: e.timeStamp, lastX: e.clientX, lastAt: e.timeStamp, speed: 0 };
    setDrag(0);
  };
  const move = (e: Drag<HTMLElement>) => {
    if (drag === null) return;
    const s = start.current;
    if (e.timeStamp > s.lastAt) s.speed = (e.clientX - s.lastX) / (e.timeStamp - s.lastAt);
    s.lastX = e.clientX;
    s.lastAt = e.timeStamp;
    const across = e.clientX - s.x;
    // Mostly up or down is someone scrolling, not deciding.
    if (drag === 0 && (Math.abs(across) < 8 || Math.abs(across) < Math.abs(e.clientY - s.y))) return;
    // Held only once it is a swipe, so a press on the card still works.
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(across);
  };
  const release = (e: Drag<HTMLElement>) => {
    if (drag === null) return;
    const width = e.currentTarget.offsetWidth;
    // A flick counts only if it was still moving when it was let go.
    const speed = e.timeStamp - start.current.lastAt < 80 ? start.current.speed : 0;
    if (Math.abs(drag) > width * 0.3 || (Math.abs(speed) > 0.6 && Math.sign(speed) === Math.sign(drag))) decide(drag > 0, drag);
    else setDrag(null);
  };

  const flagsFor = (idea: Idea) => {
    const turned = refused.find((r) => idea.data.nearIds.includes(r.id) || tooClose(idea.data, r.data));
    return [
      turned ? 'Close to one you turned down' : idea.data.nearIds.length ? 'Close to one already pitched' : '',
      idea.data.aiLook === 'intentionally_ai' ? 'Meant to look AI' : '',
    ].filter(Boolean);
  };
  const like = (idea: Idea, anchor: HTMLElement) => openGenerate(workspace.id, anchor, { id: idea.id, title: idea.data.title });
  const run = front?.data.runId ? research.runs.find((r) => r.id === front.data.runId) : undefined;
  const kept = history.filter((h) => h.kept).length;

  if (settled) return <Settled idea={settled} workspace={workspace} />;
  return (
    <div className="doc-in dk">
      <div className="dk-in">
        <div className="dk-h">
          <div>
            <h2>{run && !run.data.prompt ? 'Today’s ideas' : 'Ideas to decide'}</h2>
            <p>{front && !firstHandoff ? <><b>{history.length + 1} of {total}</b>{run ? ` · researched ${ago(run.data.startedAt)}` : ''}</> : `${history.length} decided`}</p>
          </div>
          {!firstHandoff && <button type="button" className="btn sm" onClick={(e) => openGenerate(workspace.id, e.currentTarget)}>Ask for ideas</button>}
        </div>
        <div className="dk-x">
          {research.running && !firstHandoff && <div className="ask-run" role="status"><i />Researching. New ideas join the deck as they are found. <button type="button" className="lk" onClick={() => go('backlog')}>Watch</button></div>}
          {narrowed && <span className="fchip">{narrowed.data.name}<button type="button" aria-label="Show every idea" onClick={everything}><Icon svg={IC.x} /></button></span>}
        </div>
        <div className="ticks" aria-hidden="true">
          {history.map((h) => <i key={h.id} className={h.kept ? 'acc' : 'rej'} />)}
          {!firstHandoff && stack.length > 0 && open.map((c) => <i key={c.id} className={c.id === front!.id ? 'cur' : ''} />)}
        </div>
        {(!firstHandoff && front) || leaving ? (
          <div className="stack">
            {!firstHandoff && stack.map((idea, at) => {
              const x = at === 0 ? drag : null;
              const back = at === 0 && came?.id === idea.id;
              return (
                <article
                  key={idea.id}
                  className={`ccard${x !== null ? ' drag' : ''}${back ? ' back' : ''}`}
                  data-pos={at}
                  aria-hidden={at > 0}
                  style={{ ...(back ? side(came!.kept) : {}), ...(x !== null ? { transform: `translateX(${x}px) rotate(${clamp((x / 380) * 8, 6)}deg)` } : {}) }}
                  {...(at === 0 ? { onPointerDown: grab, onPointerMove: move, onPointerUp: release, onPointerCancel: () => setDrag(null) } : {})}
                >
                  <i className="dlab r" style={{ opacity: x !== null && x > 40 ? 1 : 0 }}>Keep</i>
                  <i className="dlab l" style={{ opacity: x !== null && x < -40 ? 1 : 0 }}>Not for us</i>
                  <Face idea={idea} flags={flagsFor(idea)} live={at === 0} onLike={at === 0 ? (anchor) => like(idea, anchor) : undefined} />
                </article>
              );
            })}
            {leaving && <article key={`gone-${leaving.id}`} className="ccard gone" aria-hidden="true" style={side(leaving.kept, leaving.x)}><Face idea={leaving.idea} flags={[]} /></article>}
          </div>
        ) : research.running && !firstHandoff ? (
          <div className="dk-end" role="status"><h3>More on the way</h3><i className="bar-load" /><p>Ideas appear here as they are saved.</p></div>
        ) : firstHandoff ? (
          <div className="dk-end dk-first">
            {firstProject ? <>
              <h3>Idea kept</h3>
              <p>{firstProject.data.title}</p>
              <HeadNext label="Open in studio" working={undoing ? 'Undoing' : undefined} onClick={() => go('project', firstProject.id)} />
              <p>Open it in the studio from the top right.</p>
              <div className="row2">
                <button type="button" className="btn sm" disabled={undoing} onClick={undo}>Undo</button>
                <button type="button" className="btn sm" onClick={() => go('backlog')}>Back to Backlog</button>
              </div>
            </> : <p role="status">Keeping your idea…</p>}
          </div>
        ) : history.length > 0 ? (
          <div className="dk-end"><h3>That’s every idea</h3><p>{kept} kept · {history.length - kept} turned down</p><HeadNext label="Back to Backlog" onClick={() => go('backlog')} /></div>
        ) : null}
        {!firstHandoff && <div className="dk-foot">
        {asked?.data.status === 'rejected' && <WhyNot key={asked.id} idea={asked} onDone={() => setWhy('')} />}
        <div className="dk-b">
          <button type="button" className="btn" disabled={!front} onClick={() => decide(false)}><Icon svg={IC.x} /> Not for us <kbd>←</kbd></button>
          <button type="button" className="btn" disabled={!history.length || undoing} onClick={undo}><Icon svg={IC.undo} /> Undo <kbd>Z</kbd></button>
          <button type="button" className="btn pri" disabled={!front} onClick={() => decide(true)}><Icon svg={IC.ok} /> Keep <kbd>→</kbd></button>
        </div>
        </div>}
      </div>
    </div>
  );
}
