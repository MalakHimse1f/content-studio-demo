// A workflow on its canvas: the steps top to bottom, joined by hand-drawn wires, and a loop around the steps each
// check can send the work back through. It pans and zooms like the piece canvas.
import { SkillChips } from './SkillChips.tsx';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';

import type { Doc, StepKind } from '@studio/shared/domain';
import { readsOf } from '@studio/shared/knowledge';
import { placeName } from '@studio/shared/workflows';
import { STAGE_LABEL } from '@studio/shared/labels';
import { LiveStatus } from '../agent/Activity.tsx';
import { go } from '../lib/route.ts';
import { clamp, follow, gridOf, MIN, useWheel, zoomedAt, type Cam } from '../studio/camera.ts';
import { handPath, wireBetween } from '../studio/hand.ts';
import { Zoom } from '../studio/Tools.tsx';
import { IC, Icon, W } from '../ui/icons.tsx';
import { Chips } from './Know.tsx';
import { backLine, KINDS, loopBox, loopsOf, reachOf, roomOf, triesLabel, type Loop } from './layout.ts';
import type { NodeLook, Screen } from './live.ts';
import { MARK_LABEL, type Marked } from './proposal.ts';

type Box = { x: number; y: number; w: number; h: number };

export const KIND_ICON: Record<StepKind, string> = { agent: IC.ai, studio: IC.tune, you: IC.person, check: IC.ok, workflow: IC.flow };

/** Where the camera was left on each workflow. */
const kept = new Map<string, Cam>();
/** It opens no smaller than this, so the words on the steps can be read. */
const READABLE = 0.8;
/** What the tool bar covers along the bottom. */
const TOOLBAR = 76;
const TOP = 40;
/** Space kept between a banner over the canvas and the first step. */
const UNDER_BANNER = 18;
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** The small mark that says what kind of step it is. */
export function KindMark({ kind }: { kind: StepKind }) {
  return <span className={`wf-mk k-${kind}`} aria-hidden="true"><Icon svg={KIND_ICON[kind]} /></span>;
}

/** A run on the canvas: where each step is, the try each loop is on, and what a node's action does. */
export type Live = {
  looks: Record<string, NodeLook>;
  /** Who is doing the agent steps, for the live line. */
  agent: string;
  loopLabel: (loop: Loop) => string | null;
  /** A step waiting on the person: open the screen that answers it, or the step itself to answer in words. */
  onAnswer: (stepId: string, screen: Screen | null) => void;
};

type Props = {
  id: string; items: Marked[]; selected: string; editable: boolean;
  /** The title of the workflow a Workflow step runs. */
  titleOf: (key: string) => string | null;
  /** The brand whose knowledge the chips on each node open. */
  workspace?: Doc<'workspace'>;
  onSelect: (id: string) => void; onAdd?: () => void;
  live?: Live;
  /** A note over the top of the canvas. The steps start below it. */
  banner?: ReactNode;
};

export function Flow({ id, items, selected, editable, titleOf, onSelect, onAdd, live, banner, workspace }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const [cam, setCamState] = useState<Cam | null>(() => kept.get(id) ?? null);
  const camera = useRef(cam);
  camera.current = cam;
  const held = useRef(kept.has(id));
  const [nodes, setNodes] = useState<Box[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const bannerRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(TOP);

  const setCam = useCallback((next: Cam) => {
    kept.set(id, next);
    setCamState(next);
  }, [id]);

  // A removed step in a proposal stands where it was, but loops are drawn for what would be.
  const steps = items.map((m) => (m.mark === 'removed' ? { ...m.step, kind: 'agent' as const, backTo: undefined } : m.step));
  const loops = loopsOf(steps);
  const room = roomOf(steps.length, loops);
  const reach = reachOf(loops);

  useLayoutEffect(() => {
    const els = [...(column.current?.querySelectorAll<HTMLElement>(':scope > [data-step]') ?? [])];
    const next = els.map((el) => ({ x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }));
    const same = next.length === nodes.length && next.every((b, i) => b.x === nodes[i]!.x && b.y === nodes[i]!.y && b.w === nodes[i]!.w && b.h === nodes[i]!.h);
    if (!same) setNodes(next);
    const w = column.current?.offsetWidth ?? 0;
    const h = column.current?.offsetHeight ?? 0;
    if (w !== size.w || h !== size.h) setSize({ w, h });
    const b = bannerRef.current;
    const nextTop = b ? Math.max(TOP, b.offsetTop + b.offsetHeight + UNDER_BANNER) : TOP;
    if (nextTop !== top) setTop(nextTop);
  });

  /** `whole` shows all of it however small; otherwise it stays readable and starts at the top. */
  const fit = (anim: boolean, whole = false) => {
    const el = wrap.current;
    if (!el || !size.w) return;
    const W = el.clientWidth;
    const room = el.clientHeight - top - TOOLBAR;
    const across = (W - 80) / size.w;
    const down = room / size.h;
    const k = clamp(Math.min(across, down, 1), whole ? MIN : Math.min(READABLE, across), 1);
    setCam({ x: (W - size.w * k) / 2, y: top + Math.max((room - size.h * k) / 2, 0), k, anim });
  };
  useEffect(() => {
    if (size.w && !held.current) fit(camera.current !== null);
  }, [size.w, size.h, top]);
  useEffect(() => {
    const el = wrap.current!;
    const seen = new ResizeObserver(() => { if (!held.current) fit(false); });
    seen.observe(el);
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
    const node = t.closest<HTMLElement>('[data-step]')?.dataset.step ?? '';
    wrap.current?.classList.add('drag');
    follow(e, (dx, dy) => {
      held.current = true;
      setCam({ ...from, x: from.x + dx, y: from.y + dy, anim: false });
    }, (dragged) => {
      wrap.current?.classList.remove('drag');
      if (!dragged) onSelect(node);
    });
  };

  /** A step reached with the keyboard comes into view; the canvas itself never scrolls. */
  const reveal = (e: FocusEvent) => {
    const el = wrap.current;
    const node = (e.target as HTMLElement).closest<HTMLElement>('[data-step]');
    const c = camera.current;
    if (!el || !node || !c) return;
    el.scrollLeft = el.scrollTop = 0;
    const r = node.getBoundingClientRect();
    const area = el.getBoundingClientRect();
    if (r.top >= area.top + top && r.bottom <= area.bottom - TOOLBAR && r.left >= area.left && r.right <= area.right) return;
    held.current = true;
    setCam({ ...c, x: c.x + (area.left + area.width / 2 - (r.left + r.width / 2)), y: c.y + (area.top + top + (area.height - top - TOOLBAR) / 2 - (r.top + r.height / 2)), anim: true });
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal')) return;
      if (e.key === '0') { held.current = true; fit(true, true); }
      else if (e.key === '+' || e.key === '=') zoom(1.2);
      else if (e.key === '-') zoom(1 / 1.2);
      else if (e.key === 'Escape' && selected) onSelect('');
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });

  const ready = nodes.length === items.length;
  return (
    <div ref={wrap} className={`canvas flow${live ? ' live' : ''}${cam?.anim ? ' cam' : ''}`} style={gridOf(cam)} onPointerDown={down} onFocusCapture={reveal}
      onDoubleClick={(e) => { if (e.target === wrap.current) { held.current = true; fit(true, true); } }}>
      <div className={`world on${cam?.anim ? ' cam' : ''}`} style={{ transform: cam ? `translate(${cam.x}px,${cam.y}px) scale(${cam.k})` : undefined, opacity: cam ? 1 : 0 }}>
        {ready && loops.map((loop) => {
          const box = loopBox(loop, loops, nodes);
          return [
            <div className="wsec wf-loop" key={`box${loop.check}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />,
            <span className="wf-loop-l" key={`lab${loop.check}`} style={{ left: box.x + 14, top: box.y + 5 }}>{live?.loopLabel(loop) ?? triesLabel(loop.tries)}</span>,
          ];
        })}
        <svg className="hwires" aria-hidden="true">
          {ready && items.slice(1).map((m, i) => {
            const p = wireBetween(nodes[i]!, nodes[i + 1]!, `${items[i]!.step.id}>${m.step.id}`);
            const faint = m.mark === 'removed' || items[i]!.mark === 'removed';
            return <g key={`${items[i]!.step.id}>${m.step.id}`}><path className={faint ? 'tmp' : ''} d={p.line} /><path className={faint ? 'tmp' : ''} d={p.head} /></g>;
          })}
          {ready && loops.map((loop) => {
            const { from, to } = backLine(loop, nodes);
            const p = handPath(from[0], from[1], to[0], to[1], loop.check, 1);
            return <g key={`back${loop.check}`}><path className="ai" d={p.line} /><path className="ai" d={p.head} /></g>;
          })}
        </svg>
        <div ref={column} className="wf-col" style={{ paddingLeft: reach.left + 24, paddingRight: reach.right + 24 }}>
          {items.map((m, i) => (
            <Node key={m.step.id} marked={m} n={i + 1} selected={selected === m.step.id} titleOf={titleOf} onSelect={() => onSelect(m.step.id)} workspace={workspace}
              look={live?.looks[m.step.id]} agent={live?.agent ?? ''} onAnswer={live ? (screen) => live.onAnswer(m.step.id, screen) : undefined}
              style={{ marginTop: room[i]!.above, marginBottom: room[i]!.below, '--at': `${Math.min(i, 12) * 35}ms` } as CSSProperties} />
          ))}
        </div>
      </div>
      {banner && <div ref={bannerRef} className="wf-banner" role="status">{banner}</div>}
      <div className="tools" role="toolbar" aria-label="Canvas tools">
        {editable && onAdd && <><button type="button" className="tl" onClick={onAdd} title="Add a step after the one selected">
          <span className="icn" aria-hidden="true"><Icon svg={IC.plus} /></span>Add a step
        </button><span className="tl-sep" /></>}
        <Zoom zoom={cam?.k ?? 1} onZoom={zoom} onFit={() => { held.current = true; fit(true, true); }} />
      </div>
    </div>
  );
}

type NodeProps = {
  marked: Marked; n: number; selected: boolean; titleOf: (key: string) => string | null; onSelect: () => void; style: CSSProperties; workspace?: Doc<'workspace'>;
  look?: NodeLook; agent: string; onAnswer?: (screen: Screen | null) => void;
};

/** Where a step is in a run, in its top row. */
function StateChip({ look }: { look: NodeLook }) {
  return (
    <span key={look.status} className={`wf-st s-${look.status}`}>
      {look.status === 'done' && <Icon svg={IC.ok} />}
      {look.status === 'running' && <i aria-hidden="true" />}
      {look.status === 'waiting' && <Icon svg={IC.you} />}
      {look.word}{look.kept ? ', kept' : ''}
    </span>
  );
}

function Node({ marked, n, selected, titleOf, onSelect, style, look, agent, onAnswer, workspace }: NodeProps) {
  const { step, mark } = marked;
  const reads = readsOf(step);
  const runs = step.kind === 'workflow' && step.workflow ? (step.workflow === 'by-format' ? null : titleOf(step.workflow)) : null;
  const state = look ? ` s-${look.status}` : '';
  return (
    <article className={`bcard wf-node k-${step.kind}${selected ? ' sel' : ''}${mark !== 'same' ? ` m-${mark}` : ''}${state}`} data-step={step.id} style={style}
      aria-label={`Step ${n}, ${KINDS[step.kind].name}: ${step.title}${look ? `, ${look.word}` : ''}`}>
      <div className="bk">
        <span className="wf-kind"><KindMark kind={step.kind} /><b>{KINDS[step.kind].name}</b></span>
        {mark !== 'same' && <span className={`tag${mark === 'added' ? ' f' : mark === 'removed' ? ' d' : ''}`}>{MARK_LABEL[mark]}</span>}
        {look && <StateChip look={look} />}
        <span className="wf-n">{n}</span>
      </div>
      <div className="bb">
        <h3><button type="button" onClick={onSelect} aria-pressed={selected}>{step.title}</button></h3>
        <p>{step.says}</p>
        {step.kind === 'workflow' && (step.workflow === 'by-format'
          ? <small className="wf-runs">Runs the making workflow that fits each piece</small>
          : step.workflow && <button type="button" className="lk wf-runs" onClick={() => go('workflow', step.workflow!)}>Runs {runs ? `“${runs}”` : step.workflow}</button>)}
        {step.stage && !look && <small className="wf-moves">Moves the piece to {STAGE_LABEL[step.stage]}</small>}
        {step.on === 'comments' && !look && <small className="wf-moves">Off the line. Runs each time you press Act on your comments</small>}
        {workspace && reads.length > 0 && <div className="rd"><span className="l">Reads</span><Chips workspace={workspace} brand={reads} max={3} read={look?.read} /></div>}
        <SkillChips step={step} look={look} />
        {!look && (step.writes ?? []).map((w) => <span className="wr" key={`${w.to}:${w.what}`}><Icon svg={W.out} />Adds to {placeName(w.to)}{placeName(w.to).toLowerCase().endsWith(w.what.toLowerCase()) ? '' : `: ${w.what.toLowerCase()}`}</span>)}
        {look && <NodeLive look={look} title={step.title} agent={agent} onAnswer={onAnswer} />}
        {look && look.children.length > 0 && <Kids look={look} />}
      </div>
    </article>
  );
}


/** The runs a Workflow step started, each opening its own run page. */
function Kids({ look }: { look: NodeLook }) {
  return (
    <ul className="wf-kids" aria-label="Runs it started">
      {look.children.map((kid) => (
        <li key={kid.id}>
          <button type="button" className={`wf-kid s-${kid.status}`} onClick={() => go('run', kid.id)}>
            <i aria-hidden="true" /><b>{kid.title}</b><small>{kid.words}</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The live part of a node: the agent's line while it runs, the reason it failed, what it waits for and the way to answer. */
function NodeLive({ look, title, agent, onAnswer }: { look: NodeLook; title: string; agent: string; onAnswer?: (screen: Screen | null) => void }) {
  if (look.status === 'running') {
    if (look.activity?.state === 'thinking') return <div className="wf-live"><LiveStatus activity={look.activity} agent={agent} /></div>;
    return <div className="wf-live"><div className={`live-line ${look.activity?.state ?? 'working'}`} role="status"><i aria-hidden="true" /><span>{look.line}</span></div></div>;
  }
  if (look.status === 'waiting') {
    const answer = look.answer;
    return (
      <div className="wf-wait">
        {onAnswer && (
          <div className="wf-wait-a">
            {answer?.screen && <button type="button" className="btn sm pri" onClick={() => onAnswer(answer.screen)}>{title}<Icon svg={IC.ar} /></button>}
            {(answer?.words || answer?.done) && <button type="button" className={`btn sm${answer.screen ? '' : ' pri'}`} onClick={() => onAnswer(null)}>{answer.screen ? 'Answer here' : 'Answer'}</button>}
          </div>
        )}
      </div>
    );
  }
  if (look.status === 'failed') return <p className="wf-why">{look.line}</p>;
  if (look.line) return <small className={`wf-res s-${look.status}`}>{look.line}</small>;
  return null;
}
