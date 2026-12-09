// The breakdown on its canvas: what the mode's agent learned from what was given, before any workflow is drafted.
// Groups are dashed sections, real frames and pictures sit with their notes, and a sticky points at what it is
// about with a hand-drawn arrow. Everything says how the agent knows it. It pans and zooms like the other canvases.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from 'react';

import type { Breakdown, BreakdownItem, BreakdownSource, Doc } from '@studio/shared/domain';
import { partsNotice } from '@studio/shared/modes';
import { timesUsual } from '@studio/shared/research';
import { compact } from '../lib/format.ts';
import { go } from '../lib/route.ts';
import { clamp, follow, gridOf, MIN, useWheel, zoomedAt, type Cam } from '../studio/camera.ts';
import { edge, handPath, jitter, wireBetween, type Box } from '../studio/hand.ts';
import { Zoom } from '../studio/Tools.tsx';
import { IC, Icon, W } from '../ui/icons.tsx';
import { NeedsYou, needsYou } from '../ui/NeedsYou.tsx';

/** What a workflow may take from an item: the format carries over, the particulars of the example do not. */
export const USE: Record<Exclude<BreakdownItem['use'], ''>, { name: string; means: string }> = {
  format: { name: 'Carries over', means: 'Part of the format, or a reason it works. The workflow is built from these, for any subject.' },
  example: { name: 'This example only', means: 'A particular of this one piece: its topic, words, people, objects or shots. Kept as evidence, and left out of the workflow.' },
  kept: { name: 'You chose to keep', means: 'A particular you asked to keep. The workflow keeps it.' },
};
export const BASIS: Record<BreakdownItem['basis'], { name: string; means: string }> = {
  seen: { name: 'Seen', means: 'It is in the picture or the frames.' },
  heard: { name: 'Heard', means: 'It is in what was said.' },
  read: { name: 'Read', means: 'It is in the words on the page or the post.' },
  measured: { name: 'Measured', means: 'The studio counted or timed it.' },
  told: { name: 'You said', means: 'It comes from what you wrote or said in the conversation.' },
  given: { name: 'You gave', means: 'It rests on something you pasted or attached because the agent could not read it itself.' },
  inferred: { name: 'Agent’s reading', means: 'A judgement, not a fact. Correct it if it is wrong.' },
};

export const clockOf = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};
export const whenOf = (item: Pick<BreakdownItem, 'at' | 'to'>) => (item.at === null ? '' : item.to !== null && item.to > item.at ? `${clockOf(item.at)} to ${clockOf(item.to)}` : clockOf(item.at));
export const nameOf = (item: Pick<BreakdownItem, 'title' | 'text'>) => item.title || (item.text.length > 60 ? `${item.text.slice(0, 57)}...` : item.text) || 'this picture';

const kept = new Map<string, Cam>();
const READABLE = 0.72;
const TOOLBAR = 76;
const TOP = 28;

type Props = {
  doc: Doc<'breakdown'>; captures: Doc<'capture'>[]; selected: string; working: string;
  /** Room kept clear at the top for what sits over the canvas. */
  top?: number;
  /** Offered wherever something could not be read: the person gives it, for one item or for the whole. */
  onGive?: (itemId: string) => void;
  /** The canvas waits on the person, so a question not yet decided is theirs to answer (in the Agent chat). */
  looking?: boolean;
  /** Comments can be saved: the selected item offers to comment on it, in the Agent chat. */
  onComment?: () => void;
  onSelect: (id: string) => void;
};

/** A source as the canvas shows it: read from the studio's record while it is there, and from the copy kept with the breakdown after. */
function sourceOf(capture: Doc<'capture'>): BreakdownSource & { live: boolean } {
  const c = capture.data;
  return {
    id: capture.id, title: c.title || c.url, url: c.url, account: c.account, platform: c.platform, kind: c.kind, status: c.status, durationSec: c.durationSec, thumb: c.thumb ?? c.frames[0]?.media ?? null, problem: c.problem,
    stats: { views: c.stats.views ?? null, likes: c.stats.likes ?? null, comments: c.stats.comments ?? null, shares: c.stats.shares ?? null, saves: c.stats.saves ?? null },
    timesUsual: timesUsual(c), missing: c.missing, needsSignIn: c.needsSignIn, live: true,
  };
}

/** A box inside the world, whatever it is nested in. */
function boxIn(el: HTMLElement, root: HTMLElement): Box {
  let x = 0;
  let y = 0;
  for (let at: HTMLElement | null = el; at && at !== root; at = at.offsetParent as HTMLElement | null) {
    x += at.offsetLeft;
    y += at.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

export function BreakdownCanvas({ doc, captures, selected, working, top = TOP, onGive, looking = false, onComment, onSelect }: Props) {
  const b = doc.data;
  const wrap = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [cam, setCamState] = useState<Cam | null>(() => kept.get(doc.id) ?? null);
  const camera = useRef(cam);
  camera.current = cam;
  const held = useRef(kept.has(doc.id));
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [wires, setWires] = useState<Array<{ key: string; line: string; head: string; faint: boolean }>>([]);
  const setCam = useCallback((next: Cam) => { kept.set(doc.id, next); setCamState(next); }, [doc.id]);

  const sources = b.sources.flatMap((id) => {
    const live = captures.find((c) => c.id === id);
    const held = b.kept?.sources.find((k) => k.id === id);
    return live ? sourceOf(live) : held ? { ...held, live: false } : [];
  });
  const notice = partsNotice(b.parts);
  const counts = new Map<string, number>();
  for (const c of b.comments) if (c.itemId && c.state !== 'done') counts.set(c.itemId, (counts.get(c.itemId) ?? 0) + 1);

  useLayoutEffect(() => {
    const root = world.current;
    if (!root) return;
    const w = root.offsetWidth;
    const h = root.offsetHeight;
    if (w !== size.w || h !== size.h) setSize({ w, h });
    const next: typeof wires = [];
    for (const item of b.items) {
      if (!item.about) continue;
      const from = root.querySelector<HTMLElement>(`[data-item="${item.id}"]`);
      const to = root.querySelector<HTMLElement>(`[data-item="${item.about}"]`);
      if (!from || !to) continue;
      const a = boxIn(from, root);
      const pic = item.spot ? to.querySelector<HTMLElement>('img') : null;
      if (pic && item.spot) {
        const p = boxIn(pic, root);
        const x = p.x + p.w * item.spot.x;
        const y = p.y + p.h * item.spot.y;
        const [x1, y1] = edge(a, x, y);
        next.push({ key: item.id, ...handPath(x1, y1, x, y, item.id), faint: item.basis === 'inferred' });
      } else next.push({ key: item.id, ...wireBetween(a, boxIn(to, root), item.id), faint: item.basis === 'inferred' });
    }
    if (JSON.stringify(next) !== JSON.stringify(wires)) setWires(next);
  });

  const fit = (anim: boolean, whole = false) => {
    const el = wrap.current;
    if (!el || !size.w) return;
    const across = (el.clientWidth - 48) / size.w;
    const room = el.clientHeight - top - TOOLBAR;
    const k = clamp(Math.min(across, room / size.h, 1), whole ? MIN : Math.min(READABLE, across), 1);
    setCam({ x: Math.max((el.clientWidth - size.w * k) / 2, 16), y: top, k, anim });
  };
  useEffect(() => { if (size.w && !held.current) fit(camera.current !== null); }, [size.w, size.h, top]);
  useEffect(() => {
    const seen = new ResizeObserver(() => { if (!held.current) fit(false); });
    seen.observe(wrap.current!);
    return () => seen.disconnect();
  }, [size.w, size.h]);

  const zoom = (factor: number, px?: number, py?: number) => {
    const c = camera.current;
    const el = wrap.current;
    if (!c || !el) return;
    held.current = true;
    setCam(zoomedAt(c, factor, px ?? el.clientWidth / 2, py ?? el.clientHeight / 2));
  };
  useWheel(wrap, camera, zoom, (next) => { held.current = true; setCam(next); });

  const down = (e: ReactPointerEvent) => {
    const t = e.target as HTMLElement;
    if (e.button > 1 || t.closest('.tools, a, button, input, textarea')) return;
    const from = camera.current;
    if (!from) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    const item = t.closest<HTMLElement>('[data-item]')?.dataset.item ?? '';
    wrap.current?.classList.add('drag');
    follow(e, (dx, dy) => {
      held.current = true;
      setCam({ ...from, x: from.x + dx, y: from.y + dy, anim: false });
    }, (dragged) => {
      wrap.current?.classList.remove('drag');
      if (!dragged) onSelect(item === selected ? '' : item);
    });
  };

  // A sticky sits beside what it is about when both are in one group. From another group it stays in its own, and its arrow crosses over.
  const beside = (i: BreakdownItem) => i.kind === 'sticky' && Boolean(i.about) && b.items.some((t) => t.id === i.about && t.group === i.group && t.kind !== 'sticky');
  const notesOn = (id: string) => b.items.filter((i) => i.about === id && beside(i));
  const empty = b.items.length === 0;
  return (
    <div ref={wrap} className={`canvas flow bd${cam?.anim ? ' cam' : ''}`} style={gridOf(cam)} onPointerDown={down}
      onDoubleClick={(e) => { if (e.target === wrap.current) { held.current = true; fit(true, true); } }}>
      <div className={`world on${cam?.anim ? ' cam' : ''}`} style={{ transform: cam ? `translate(${cam.x}px,${cam.y}px) scale(${cam.k})` : undefined, opacity: cam ? 1 : 0 }}>
        <svg className="hwires" aria-hidden="true">{wires.map((w) => <g key={w.key}><path className={w.faint ? 'ai' : ''} d={w.line} /><path className={w.faint ? 'ai' : ''} d={w.head} /></g>)}</svg>
        <div ref={world} className="bd-world">
          <div className="bd-top">
            <div className="bd-head">
              <span className="mono">{b.modeTitle} mode · breakdown{b.laid > 1 ? ` · changed ${b.laid - 1} ${b.laid === 2 ? 'time' : 'times'}` : ''}</span>
              <h2>{b.title || 'What the agent learned'}</h2>
              {b.summary && <p>{b.summary}</p>}
            </div>
            <div className="bd-given">
              {b.given.wanted && <div className="stk bd-stk" style={{ '--r': `${jitter(`${doc.id}w`, 1.2)}deg` } as CSSProperties}><span>{b.given.wanted.length > 260 ? `${b.given.wanted.slice(0, 257)}...` : b.given.wanted}</span><div className="by">you asked</div></div>}
              {sources.map((s) => <SourceCard key={s.id} source={s} onGive={onGive} gave={b.comments.filter((c) => c.gave && c.outcome).length} />)}
              {b.given.media.slice(0, sources.length ? 0 : 6).map((m) => (
                <div className="refc bd-src" key={m}><div className="bd-pic"><img src={`/media/${m}`} alt="" onError={(e) => { (e.target as HTMLElement).style.display = 'none'; }} /></div><div className="rs2">you gave this</div></div>
              ))}
            </div>
          </div>
          {notice && (
            <div className="bd-notice" role="alert" {...needsYou(Boolean(onGive), `Attach the ${b.parts!.unit}s`)}>
              {onGive ? <NeedsYou>Attach the {b.parts!.unit}s</NeedsYou> : <span className="tag warn"><Icon svg={W.x} />Not all of it was read</span>}
              <b>{notice.title}</b>
              <p>{notice.text}</p>
              {onGive ? <p><button type="button" className="btn sm" onClick={() => onGive('')}>Attach them in the Agent chat</button><span>{notice.offer}</span></p> : !b.outcome && !b.approvedAt && <p><span>You can attach the {b.parts!.unit}s when the agent has finished what it is doing.</span></p>}
            </div>
          )}
          {empty ? (
            <div className="bd-wait">{working ? <><i className="bar-load" role="status" aria-label="Working" /><b>{working}</b>What it learns shows here as it goes. Nothing is drafted until you ask.</> : <><b>Nothing on the canvas</b>The mode ended without laying anything out. Open the run to see what happened.</>}</div>
          ) : (
            <div className="bd-groups" style={{ '--cols': Math.min(3, Math.max(1, b.groups.length)) } as CSSProperties}>
              {b.groups.map((g) => {
                const own = b.items.filter((i) => i.group === g.id);
                const rows = own.filter((i) => !beside(i));
                const loose = rows.filter((i) => i.kind === 'sticky');
                if (!own.length) return null;
                return (
                  <section className="bd-g" key={g.id} aria-label={g.title}>
                    <div className="bd-gh"><b>{g.title}</b>{g.says && <span>{g.says}</span>}</div>
                    {rows.filter((i) => i.kind !== 'sticky').map((item) => (
                      <div className="bd-row" key={item.id}>
                        <Item item={item} selected={selected === item.id} count={counts.get(item.id) ?? 0} onGive={onGive} looking={looking} onComment={onComment} />
                        {notesOn(item.id).length > 0 && <div className={`bd-notes${notesOn(item.id).length > 3 ? ' many' : ''}`}>{notesOn(item.id).map((n) => <Item key={n.id} item={n} selected={selected === n.id} count={counts.get(n.id) ?? 0} onGive={onGive} looking={looking} onComment={onComment} />)}</div>}
                      </div>
                    ))}
                    {loose.length > 0 && <div className="bd-loose">{loose.map((n) => <Item key={n.id} item={n} selected={selected === n.id} count={counts.get(n.id) ?? 0} onGive={onGive} looking={looking} onComment={onComment} />)}</div>}
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
      <div className="tools" role="toolbar" aria-label="Canvas tools">
        <Zoom zoom={cam?.k ?? 1} onZoom={zoom} onFit={() => { held.current = true; fit(true, true); }} />
      </div>
    </div>
  );
}

/** A source as the studio read it. Its numbers come from the reading, never from the agent. */
function SourceCard({ source: c, onGive, gave }: { source: BreakdownSource & { live: boolean }; onGive?: (itemId: string) => void; gave: number }) {
  const short = c.needsSignIn || c.missing.length > 0 || c.status === 'blocked';
  const stats = ([['views', c.stats.views], ['likes', c.stats.likes], ['comments', c.stats.comments], ['shares', c.stats.shares], ['saves', c.stats.saves]] as const).filter(([, n]) => n !== null);
  const yours = short && Boolean(onGive) && gave === 0;
  return (
    <div className="refc bd-src" {...needsYou(yours, 'Give the agent what it could not read')}>
      {yours && <NeedsYou>Give what is missing</NeedsYou>}
      <div className={`bd-pic${c.thumb ? '' : ' nopic'}`}>{c.thumb ? <img src={`/media/${c.thumb}`} alt="" /> : c.kind}</div>
      <div className="rl">{c.title || c.url}</div>
      <div className="rs2">{[c.account, c.platform, c.durationSec ? clockOf(c.durationSec) : ''].filter(Boolean).join(' · ')}</div>
      {stats.length > 0 ? <div className="bd-stats">{stats.map(([k, n]) => <span key={k}><b>{compact(n!)}</b>{k}</span>)}{c.timesUsual !== null && <span><b>{c.timesUsual.toFixed(1)}x</b>usual</span>}</div>
        : <div className="rs2">No numbers could be read for it.</div>}
      {short && <div className="bd-miss">{c.needsSignIn ? 'The site wanted a sign-in. ' : ''}{c.status === 'blocked' ? (c.problem || 'It could not be read.') : c.missing.slice(0, 3).join(' ')}{gave > 0 && <span className="bd-since">You have given the agent {gave === 1 ? 'something' : `${gave} things`} since. What rests on it is marked You gave.</span>}{onGive && <button type="button" className="lk" onClick={() => onGive('')}>{gave > 0 ? 'Give it more' : 'Give it what is missing'}</button>}</div>}
      {c.live ? <button type="button" className="lk" onClick={() => go('research', c.id)}>Open the source</button>
        : c.url.startsWith('http') ? <a className="lk" href={c.url} target="_blank" rel="noreferrer">Open the original</a> : <span className="rs2">As it was read then</span>}
    </div>
  );
}

function Item({ item, selected, count, onGive, looking, onComment }: { item: BreakdownItem; selected: boolean; count: number; onGive?: (itemId: string) => void; looking: boolean; onComment?: () => void }) {
  const when = whenOf(item);
  const say = selected && onComment ? <button type="button" className="btn sm bd-cmt" onClick={onComment}><Icon svg={IC.ai} />Comment on it</button> : null;
  const pin = count > 0 && <span className="bd-pin" title={`${count} ${count === 1 ? 'comment' : 'comments'} waiting`}>{count}</span>;
  const basis = <span className={`bd-basis b-${item.basis}`} title={BASIS[item.basis].means}>{BASIS[item.basis].name}</span>;
  const use = item.use ? <span className={`bd-use u-${item.use}`} title={USE[item.use].means}>{USE[item.use].name}</span> : null;
  const cls = `bd-item k-${item.kind}${item.use ? ` use-${item.use}` : ''}${selected ? ' sel' : ''}`;
  if (item.kind === 'sticky') {
    return (
      <div className={`stk ai bd-stk ${cls}`} data-item={item.id} style={{ '--r': `${jitter(item.id, 1.6)}deg` } as CSSProperties}>
        {pin}{item.title && <b>{item.title}</b>}<span>{item.text}</span>
        <div className="by"><span className="ai2"><Icon svg={IC.ai} /></span>{BASIS[item.basis].name.toLowerCase()}{when && ` · ${when}`}{use}</div>
        {say}
      </div>
    );
  }
  if (item.kind === 'frame') {
    return (
      <div className={`refc bd-frame ${cls}`} data-item={item.id}>
        {pin}
        <div className="bd-pic">{item.media && <img src={`/media/${item.media}`} alt={item.title} draggable={false} />}{when && <em>{when}</em>}</div>
        {item.title && <div className="rl">{item.title}</div>}
        {item.text && <p>{item.text}</p>}
        <div className="bd-f">{basis}{use}<span className="rs2">a real frame</span></div>
        {say}
      </div>
    );
  }
  if (item.kind === 'question') {
    // Questions are asked and answered in the Agent chat. The canvas keeps what was decided, and an open one is yellow.
    const open = !item.answer && looking;
    return (
      <div className={`bcard bd-card ${cls}`} data-item={item.id} {...needsYou(open, 'Answer in the Agent chat')}>
        {pin}
        <div className="bk"><b>{item.answer ? 'You decided' : 'Asked'}</b>{item.answer ? <span className="tag ink">In the conversation</span> : open ? <NeedsYou>Answer in the Agent chat</NeedsYou> : <span className="tag">Not decided</span>}</div>
        <div className="bb">
          <span className="hk">{item.title || item.text}</span>
          {item.title && item.text && <span>{item.text}</span>}
          {item.answer ? <span className="bd-ans">{item.answer}</span> : <span className="rs2">{open ? 'Answer it in the Agent chat, or go on to the draft without.' : 'Not decided.'}</span>}
          {say}
        </div>
      </div>
    );
  }
  // Something that could not be read is the person's to give, while it can still be given.
  const give = item.kind === 'gap' && Boolean(onGive);
  return (
    <div className={`bcard bd-card ${cls}`} data-item={item.id} {...needsYou(give, 'Give the agent what it could not read')}>
      {pin}
      <div className="bk">{item.kind === 'gap' ? (give ? <NeedsYou>Give what is missing</NeedsYou> : <span className="tag warn"><Icon svg={W.x} />Could not be read</span>) : <>{basis}{use}</>}{when && <span>{when}</span>}</div>
      <div className="bb">{item.title && <span className="hk">{item.title}</span>}{item.text && <span>{item.text}</span>}
        {give && <button type="button" className="btn sm bd-give" onClick={() => onGive!(item.id)}>Give it in the Agent chat</button>}
        {say}
      </div>
    </div>
  );
}
