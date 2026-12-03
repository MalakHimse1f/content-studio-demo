// One canvas per piece: the board, then each draft in its own space. Drag to look around, pinch or
// Ctrl-scroll to zoom. It follows the work as it appears until the person takes the camera.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { op } from '../lib/api.ts';
import { useChoice } from '../lib/ask.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { addPictures, AddMenu } from './AddMenu.tsx';
import { BoardCard } from './BoardCard.tsx';
import { CommentPop, type Anchor, type Target } from './CommentPop.tsx';
import { draftOrigins, DraftView } from './Drafts.tsx';
import { edge, handPath, type Box } from './hand.ts';
import { arrived, goTo, useView, type Piece } from './piece.ts';
import { sendBoard } from './send.ts';
import { Tools, type Tool } from './Tools.tsx';

type Cam = { x: number; y: number; k: number; anim: boolean };
type Placed = Box & { ws: string };

/** Where the camera was left on each piece. */
const kept = new Map<string, Cam>();
const MIN = 0.15;
const MAX = 2.4;
/** The furthest the studio zooms out on its own: below this the hand-written cards can't be read. */
const READABLE = 0.6;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function around(boxes: Placed[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y - 26));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** What a thing on the canvas is called when someone comments on it. */
function named(piece: Piece, bid: string): { about: string; kind: Anchor['kind'] } {
  const item = piece.board.find((i) => i.id === bid);
  if (item) return { about: `the ${item.data.kind === 'format' ? `${item.data.title} card` : item.data.kind}`, kind: 'item' };
  for (const draft of piece.drafts) {
    const L = draft.data.label;
    if (draft.id === bid) return { about: `the words of draft ${L}`, kind: 'text' };
    const frame = draft.data.frames.findIndex((f) => f.id === bid);
    if (frame >= 0) return { about: draft.data.frames.length > 1 ? `slide ${frame + 1} of draft ${L}` : `draft ${L}`, kind: 'frame' };
    const shot = draft.data.video?.shots.find((s) => s.id === bid);
    if (shot) return { about: `the ${shot.part} shot of draft ${L}`, kind: 'frame' };
  }
  return { about: 'this', kind: 'item' };
}

export function Canvas({ workspace, piece }: { workspace: Doc<'workspace'>; piece: Piece & { project: Doc<'project'> } }) {
  const { project, board, connectors, drafts, comments } = piece;
  const view = useView(project.id);
  const [choice] = useChoice(workspace.id, `project:${project.id}`);
  const wrap = useRef<HTMLDivElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const [cam, setCamState] = useState<Cam | null>(() => kept.get(project.id) ?? null);
  const camera = useRef(cam);
  camera.current = cam;
  /** Until the person moves it, the camera keeps what is being looked at in view. */
  const held = useRef(kept.has(project.id));
  const [tool, setTool] = useState<Tool>('sel');
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState('');
  const [boxes, setBoxes] = useState<ReadonlyMap<string, Placed>>(new Map());
  const [moved, setMoved] = useState<{ id: string; x: number; y: number } | null>(null);
  const [linking, setLinking] = useState<{ from: string; x: number; y: number; over: string } | null>(null);
  const [fresh, setFresh] = useState('');
  const [commenting, setCommenting] = useState<Target | null>(null);
  const [, redraw] = useState(0);

  const setCam = useCallback((next: Cam) => {
    kept.set(project.id, next);
    setCamState(next);
  }, [project.id]);
  const toWorld = (cx: number, cy: number) => {
    const r = wrap.current!.getBoundingClientRect();
    const c = camera.current ?? { x: 0, y: 0, k: 1 };
    return { x: (cx - r.left - c.x) / c.k, y: (cy - r.top - c.y) / c.k };
  };

  // Measure what is on the canvas, for the spaces around each part, the connectors and the camera.
  useLayoutEffect(() => {
    const next = new Map<string, Placed>();
    for (const el of world.current?.querySelectorAll<HTMLElement>(':scope > [data-bid]') ?? []) next.set(el.dataset.bid!, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, ws: el.dataset.ws ?? 'board' });
    const same = next.size === boxes.size && [...next].every(([k, b]) => { const o = boxes.get(k); return o && o.x === b.x && o.y === b.y && o.w === b.w && o.h === b.h; });
    if (!same) setBoxes(next);
  });
  useEffect(() => {
    const watch = new ResizeObserver(() => redraw((n) => n + 1));
    for (const el of world.current?.querySelectorAll(':scope > [data-bid]') ?? []) watch.observe(el);
    return () => watch.disconnect();
  }, [board.length, drafts]);

  const spaces = ['board', ...drafts.map((d) => d.id)];
  const rectOf = (ws: string) => around([...boxes.values()].filter((b) => b.ws === ws));
  /** `whole` shows all of it however small; otherwise it stays readable and starts at its left edge. */
  const fit = (ws: string, anim: boolean, whole = false) => {
    const rect = rectOf(ws) ?? rectOf('board');
    const el = wrap.current;
    if (!rect || !el) return;
    const W = el.clientWidth;
    const H = el.clientHeight;
    const k = clamp(Math.min((W - 110) / (rect.w + 40), (H - 170) / (rect.h + 40)), whole ? MIN : Math.min(READABLE, (W - 40) / 330), 1);
    const left = rect.w * k > W - 90 ? 55 : (W - rect.w * k) / 2;
    setCam({ x: left - rect.x * k, y: Math.max((H - rect.h * k) / 2 - 10, 62) - rect.y * k, k, anim });
  };

  const here = view.ws && spaces.includes(view.ws) ? view.ws : (drafts[0]?.id ?? 'board');
  const bounds = rectOf(here);
  const shape = bounds ? `${here}:${Math.round(bounds.x)}:${Math.round(bounds.y)}:${Math.round(bounds.w)}:${Math.round(bounds.h)}` : '';
  useEffect(() => {
    if (shape && !held.current) fit(here, camera.current !== null);
  }, [shape]);
  useEffect(() => {
    if (!view.goal) return;
    held.current = false;
    fit(view.goal.ws, true);
  }, [view.goal?.n]);
  // A draft that appears is worth gliding to.
  const known = useRef<string[] | null>(null);
  useEffect(() => {
    const ids = drafts.map((d) => d.id);
    const added = known.current && ids.find((d) => !known.current!.includes(d));
    known.current = ids;
    if (added) goTo(project.id, added);
  }, [drafts.map((d) => d.id).join()]);
  useEffect(() => arrived(project.id, here), [here]);

  const zoom = (factor: number, px?: number, py?: number) => {
    const c = camera.current;
    const el = wrap.current;
    if (!c || !el) return;
    held.current = true;
    const x = px ?? el.clientWidth / 2;
    const y = py ?? el.clientHeight / 2;
    const k = clamp(c.k * factor, MIN, MAX);
    setCam({ x: x - (x - c.x) * (k / c.k), y: y - (y - c.y) * (k / c.k), k, anim: false });
  };
  useEffect(() => {
    const el = wrap.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const c = camera.current;
      if (!c) return;
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) return zoom(Math.exp(-e.deltaY * 0.008), e.clientX - r.left, e.clientY - r.top);
      held.current = true;
      setCam({ ...c, x: c.x - (e.shiftKey ? e.deltaY : e.deltaX), y: c.y - (e.shiftKey ? 0 : e.deltaY), anim: false });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  const place = (kind: 'sticky' | 'note', x: number, y: number, about?: string) =>
    op<Array<{ id: string }>>('board_add', { projectId: project.id, items: [{ kind, x: Math.round(x), y: Math.round(y), about }] }, workspace.id)
      .then(([made]) => { setFresh(made!.id); setSelected(made!.id); }).catch(failed);
  const connect = (from: string, to: string) => op('board_connect', { projectId: project.id, from, to }, workspace.id).catch(failed);

  const comment = (bid: string, spot?: { x: number; y: number }) => {
    const { about, kind } = named(piece, bid);
    setCommenting({ commentId: null, bid, about, anchor: { kind: spot ? 'spot' : kind, targetId: bid, x: spot?.x ?? null, y: spot?.y ?? null, t: null } });
  };

  /** Follows a drag until the button comes up. */
  const follow = (start: ReactPointerEvent, move: (dx: number, dy: number, e: PointerEvent) => void, end: (dragged: boolean, e: PointerEvent) => void) => {
    const { clientX: x0, clientY: y0 } = start;
    let dragged = false;
    const during = (e: PointerEvent) => {
      if (!dragged && Math.hypot(e.clientX - x0, e.clientY - y0) < 4) return;
      dragged = true;
      move(e.clientX - x0, e.clientY - y0, e);
    };
    const done = (e: PointerEvent) => {
      removeEventListener('pointermove', during);
      removeEventListener('pointerup', done);
      removeEventListener('pointercancel', done);
      end(dragged, e);
    };
    addEventListener('pointermove', during);
    addEventListener('pointerup', done);
    addEventListener('pointercancel', done);
  };

  const down = (e: ReactPointerEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('.tools, .cpop, .addm, .cpin, a, button, input, textarea, [data-editing]')) return;
    if (e.button > 1) return;
    setAdding(false);
    const el = e.button === 0 ? t.closest<HTMLElement>('.world [data-bid]') : null;
    const bid = el?.dataset.bid ?? '';
    const real = bid && !bid.includes(':');
    const point = toWorld(e.clientX, e.clientY);
    if (el && real && (t.closest('.chandle') || tool === 'con')) {
      e.preventDefault();
      let over = '';
      follow(e, (_x, _y, ev) => {
        const under = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.world [data-bid]')?.dataset.bid ?? '';
        over = under && under !== bid && !under.includes(':') ? under : '';
        setLinking({ from: bid, ...toWorld(ev.clientX, ev.clientY), over });
      }, (dragged, ev) => {
        setLinking(null);
        if (!dragged) return;
        if (over) return void connect(bid, over);
        const at = toWorld(ev.clientX, ev.clientY);
        void place('sticky', at.x - 88, at.y - 30, bid);
        setTool('sel');
      });
      return;
    }
    if (!el && e.button === 0 && (tool === 'stk' || tool === 'note')) {
      e.preventDefault();
      void place(tool === 'stk' ? 'sticky' : 'note', point.x - 40, point.y - 20);
      setTool('sel');
      return;
    }
    if (tool === 'com' && el && real) {
      // Or the click that asked for the comment takes the focus back from it.
      e.preventDefault();
      const art = t.closest<HTMLElement>('.slide, .vw');
      const r = art?.getBoundingClientRect();
      comment(bid, r ? { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) } : undefined);
      return;
    }
    if (tool === 'sel' && el) {
      setSelected(real ? bid : '');
      setCommenting(null);
      const item = el.dataset.drag === 'item' ? board.find((i) => i.id === bid) : undefined;
      if (!item) return;
      let at = { id: item.id, x: item.data.x, y: item.data.y };
      follow(e, (dx, dy) => {
        const k = camera.current?.k ?? 1;
        at = { id: item.id, x: Math.round(item.data.x + dx / k), y: Math.round(item.data.y + dy / k) };
        held.current = true;
        setMoved(at);
      }, (dragged) => {
        if (!dragged) return;
        op('board_change', { id: at.id, x: at.x, y: at.y }, workspace.id).catch(failed).finally(() => setMoved(null));
      });
      return;
    }
    // Anywhere else moves the view.
    const from = camera.current;
    if (!from) return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur?.();
    wrap.current?.classList.add('drag');
    follow(e, (dx, dy) => {
      held.current = true;
      setCam({ ...from, x: from.x + dx, y: from.y + dy, anim: false });
    }, (dragged) => {
      wrap.current?.classList.remove('drag');
      if (!dragged) { setSelected(''); setCommenting(null); }
    });
  };

  const removeSelected = () => {
    if (selected.startsWith('line:')) return void op('board_disconnect', { id: selected.slice(5) }, workspace.id).then(() => setSelected('')).catch(failed);
    const item = board.find((i) => i.id === selected);
    if (!item) return;
    op('board_remove', { id: item.id }, workspace.id).then(() => { setSelected(''); toast('Removed from the board'); }).catch(failed);
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (piece.unsent) void sendBoard(workspace.id, project.id, choice);
        return;
      }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const pick: Record<string, Tool> = { v: 'sel', s: 'stk', t: 'note', l: 'con', c: 'com' };
      if (pick[k]) { setTool(pick[k]!); setAdding(false); }
      else if (k === 'a') setAdding((on) => !on);
      else if (k === '0') { held.current = true; fit(here, true, true); }
      else if (k === '+' || k === '=') zoom(1.2);
      else if (k === '-') zoom(1 / 1.2);
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); removeSelected(); }
      else if (e.key === 'Escape') { setCommenting(null); setSelected(''); setAdding(false); setTool('sel'); }
    };
    const paste = (e: ClipboardEvent) => {
      if (typing(e.target)) return;
      const files = [...(e.clipboardData?.files ?? [])];
      if (files.length) { e.preventDefault(); addPictures(project, files).catch(failed); }
    };
    addEventListener('keydown', key);
    addEventListener('paste', paste);
    return () => { removeEventListener('keydown', key); removeEventListener('paste', paste); };
  });

  const items = moved ? board.map((i) => (i.id === moved.id ? { ...i, data: { ...i.data, x: moved.x, y: moved.y } } : i)) : board;
  const boardRight = Math.max(0, ...board.map((i) => i.data.x + (boxes.get(i.id)?.w ?? i.data.w)));
  const origins = draftOrigins(drafts, boardRight);

  const wire = (from: Box, to: Box, seed: string) => {
    const [x1, y1] = edge(from, to.x + to.w / 2, to.y + to.h / 2);
    const [x2, y2] = edge(to, from.x + from.w / 2, from.y + from.h / 2);
    return handPath(x1, y1, x2, y2, seed);
  };

  // Comments pinned where they were made, numbered in the order they came.
  const pins = comments.flatMap((c, i) => {
    const box = boxes.get(c.data.anchor.targetId);
    if (!box) return [];
    const { x, y } = c.data.anchor;
    return [{ comment: c, n: i + 1, left: x === null ? box.x + box.w - 12 : box.x + x * box.w, top: y === null ? box.y + 8 : box.y + y * box.h }];
  });

  const open = commenting ? (commenting.commentId ? comments.find((c) => c.id === commenting.commentId) ?? null : null) : null;
  const popAt = (): CSSProperties => {
    const box = commenting && boxes.get(commenting.bid);
    const el = wrap.current;
    if (!box || !cam || !el) return { right: 16, top: 60 };
    const right = cam.x + (box.x + box.w) * cam.k + 14;
    const left = right + 316 > el.clientWidth - 8 ? Math.max(cam.x + box.x * cam.k - 330, 8) : right;
    return { left: clamp(left, 8, Math.max(el.clientWidth - 324, 8)), top: clamp(cam.y + box.y * cam.k, 8, Math.max(el.clientHeight - 340, 8)) };
  };

  const grid = cam ? { backgroundPosition: `${cam.x}px ${cam.y}px`, backgroundSize: `${20 * cam.k}px ${20 * cam.k}px` } : undefined;
  return (
    <div ref={wrap} className={`canvas studio tool-${tool}${cam?.anim ? ' cam' : ''}`} style={grid} onPointerDown={down}
      onDoubleClick={(e) => { if (e.target === wrap.current) { held.current = true; fit(here, true, true); } }}>
      <div ref={world} className={`world on${cam?.anim ? ' cam' : ''}`} style={{ transform: cam ? `translate(${cam.x}px,${cam.y}px) scale(${cam.k})` : undefined, opacity: cam ? 1 : 0 }}>
        {spaces.map((ws, i) => {
          const r = rectOf(ws);
          if (!r) return null;
          const draft = drafts[i - 1];
          return [
            <div className="wsec" key={`sec${ws}`} style={{ left: r.x - 44, top: r.y - 28, width: r.w + 88, height: r.h + 72 }} />,
            <button type="button" className="wlab" key={`lab${ws}`} style={{ left: r.x - 38, top: r.y - 62 }} onClick={() => goTo(project.id, ws)}>
              <span className="hand">{draft ? `Draft ${draft.data.label}` : 'Board'}</span>
              {draft?.data.note && <span>{draft.data.note}</span>}
              <em>{draft ? 'text only · no media yet' : 'ideas and inputs'}</em>
            </button>,
          ];
        })}
        <svg className="hwires">
          {connectors.map((c) => {
            const from = boxes.get(c.data.from);
            const to = boxes.get(c.data.to);
            if (!from || !to) return null;
            const p = wire(from, to, c.id);
            const key = `line:${c.id}`;
            return (
              <g key={c.id} className={selected === key ? 'sel' : ''}>
                <path className={c.data.author === 'agent' ? 'ai' : ''} d={p.line} />
                <path className={c.data.author === 'agent' ? 'ai' : ''} d={p.head} />
                <path className="hit" d={p.line} onPointerDown={(e) => { e.stopPropagation(); setSelected(key); }} />
              </g>
            );
          })}
          {linking && boxes.get(linking.from) && <path className="tmp" d={wire(boxes.get(linking.from)!, linking.over ? boxes.get(linking.over)! : { x: linking.x, y: linking.y, w: 1, h: 1 }, 'tmp').line} />}
        </svg>
        {items.map((i) => <BoardCard key={i.id} item={i} project={project} selected={selected === i.id || linking?.over === i.id} fresh={fresh === i.id} onDropped={() => op('board_remove', { id: i.id }, workspace.id).catch(failed)} />)}
        {drafts.map((d, i) => <DraftView key={d.id} draft={d} project={project} x={origins[i]!} selected={linking?.over || selected} />)}
        {pins.map((p) => (
          <button type="button" key={p.comment.id} className={`cpin${p.comment.data.resolved ? ' done' : ''}`} style={{ left: p.left, top: p.top }}
            aria-label={`Comment ${p.n}${p.comment.data.resolved ? ', resolved' : ''}`}
            onClick={() => setCommenting({ commentId: p.comment.id, bid: p.comment.data.anchor.targetId, anchor: p.comment.data.anchor, about: named(piece, p.comment.data.anchor.targetId).about })}>
            {p.n}
          </button>
        ))}
      </div>
      {commenting && <CommentPop key={commenting.commentId ?? commenting.bid} workspace={workspace} project={project} target={commenting} thread={open} style={popAt()}
        onMade={(id) => setCommenting({ ...commenting, commentId: id })} onClose={() => setCommenting(null)} />}
      {adding && <AddMenu workspace={workspace} project={project} onClose={() => setAdding(false)} />}
      <Tools tool={tool} adding={adding} zoom={cam?.k ?? 1}
        onTool={(t) => { setTool(t); setAdding(false); if (t === 'com' && selected && !selected.includes(':')) comment(selected); }}
        onAdd={() => setAdding((on) => !on)} onZoom={zoom} onFit={() => { held.current = true; fit(here, true, true); }} />
    </div>
  );
}
