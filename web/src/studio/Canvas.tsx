// One canvas per piece: the board, then each draft in its own space. Drag to look around, pinch or
// Ctrl-scroll to zoom. It follows the work as it appears until the person takes the camera.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';

import { commentTarget } from '@studio/shared/commentTarget';
import type { Doc } from '@studio/shared/domain';
import { selectOnCanvas } from '../agent/seeing.ts';
import { op } from '../lib/api.ts';
import { useChoice } from '../lib/ask.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { addPictures, AddMenu } from './AddMenu.tsx';
import { BoardCard } from './BoardCard.tsx';
import { useLeaving } from '../ui/ArrowPop.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { CommentPop, markerOf, type Anchor, type Target } from './CommentPop.tsx';
import { commentElement, highlightComment, isCommentKey, pickComment, quoteLabel, type PickedComment } from './commentMode.tsx';
import { Dock } from './Dock.tsx';
import { draftOrigins, DraftView, leadOf, SPACE } from './Drafts.tsx';
import { Lightbox } from './Lightbox.tsx';
import { pinAt, pinOf } from './pin.ts';
import { previewing, useVersions } from './versions.ts';
import { edge, handPath, type Box } from './hand.ts';
import { arrived, closeComment, goTo, useView, wanted, type Piece } from './piece.ts';
import { sendBoard } from './send.ts';
import { Tools, type Tool } from './Tools.tsx';

type Cam = { x: number; y: number; k: number; anim: boolean };
type Placed = Box & { ws: string; /** The picture inside it, where a comment's spot is measured. */ art: Box | null };

/** Where the camera was left on each piece. */
const kept = new Map<string, Cam>();
const MIN = 0.15;
const MAX = 2.4;
/** The furthest the studio zooms out on its own: below this the hand-written cards can't be read. */
const READABLE = 0.8;
/** A little smaller than that is still better than opening with the right-hand cards cut off. */
const ALL_ACROSS = 0.62;
/** The least room left between cards the studio placed. */
const SETTLE = 12;
/** What the tool bar covers along the bottom of the canvas. */
const TOOLBAR = 92;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

function around(boxes: Placed[]): Box | null {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y - 26));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** What may be put on a draft as well as on the board. */
const LOOSE = ['sticky', 'note', 'reference', 'link'];

/** The part of the piece something on the canvas stands for: a picture note stands for its frame. */
const owner = (bid: string) => (/^(pic|say|same|ref|cut):/.test(bid) ? bid.split(':')[1]! : bid);

/** Where the picture sits inside a frame or shot. */
function artIn(el: HTMLElement): Box | null {
  const art = el.querySelector<HTMLElement>('.slide, .vw');
  if (!art) return null;
  let x = 0;
  let y = 0;
  for (let n: HTMLElement | null = art; n && n !== el; n = n.offsetParent as HTMLElement | null) { x += n.offsetLeft; y += n.offsetTop; }
  return { x, y, w: art.offsetWidth, h: art.offsetHeight };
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
  const article = project.data.format === 'blog_post';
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
  // The agent sees which card is selected.
  useEffect(() => selectOnCanvas(project.id, selected.startsWith('line:') ? '' : selected), [project.id, selected]);
  useEffect(() => () => selectOnCanvas(project.id, ''), [project.id]);
  const [boxes, setBoxes] = useState<ReadonlyMap<string, Placed>>(new Map());
  const [moved, setMoved] = useState<{ id: string; x: number; y: number } | null>(null);
  const [linking, setLinking] = useState<{ from: string; x: number; y: number; over: string } | null>(null);
  const [fresh, setFresh] = useState('');
  const [commenting, setCommenting] = useState<Target | null>(null);
  const [composer, nextComposer] = useState(0);
  const restoreFocus = useRef<HTMLElement | null>(null);
  const focusedGoal = useRef(0);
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
    for (const el of world.current?.querySelectorAll<HTMLElement>(':scope > [data-bid]') ?? []) next.set(el.dataset.bid!, { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, ws: el.dataset.ws ?? 'board', art: artIn(el) });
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
  const fit = (ws: string, anim: boolean, whole = false, picked?: Box | null) => {
    const rect = picked ?? rectOf(ws) ?? rectOf('board');
    const el = wrap.current;
    if (!rect || !el) return;
    const W = el.clientWidth;
    const H = el.clientHeight - (!article && versions.length ? 116 : 0);
    // Room between the labels at the top and the tool bar at the bottom, so nothing opens hidden under it.
    const top = 62;
    const room = H - top - TOOLBAR;
    const across = (W - 110) / (rect.w + 40);
    const least = whole ? MIN : Math.min(READABLE, (W - 40) / 330, across >= ALL_ACROSS ? across : 1);
    const k = clamp(Math.min(across, room / (rect.h + 40)), least, 1);
    const left = rect.w * k > W - 90 ? 55 : (W - rect.w * k) / 2;
    setCam({ x: left - rect.x * k, y: top + Math.max((room - rect.h * k) / 2, 0) - rect.y * k, k, anim });
  };

  const here = view.ws && spaces.includes(view.ws) ? view.ws : (drafts[0]?.id ?? 'board');
  const versions = useVersions(workspace.id, project.id);
  const onShow = (draft: Doc<'draft'>) => {
    const shown = versions.find((v) => v.id === draft.data.showing);
    if (shown) return `${shown.data.label} on show${project.data.finalVersionId === shown.id ? ' · final' : ''}`;
    return draft.data.frames.length || draft.data.video ? 'words so far · nothing made yet' : 'words';
  };
  const bounds = rectOf(here);
  const shape = bounds ? `${here}:${Math.round(bounds.x)}:${Math.round(bounds.y)}:${Math.round(bounds.w)}:${Math.round(bounds.h)}` : '';
  useEffect(() => {
    if (shape && !held.current) fit(here, camera.current !== null);
  }, [shape]);
  useEffect(() => {
    const goal = view.goal;
    if (!goal || focusedGoal.current === goal.n || !boxes.size) return;
    focusedGoal.current = goal.n;
    const target = goal.comment?.stage === 'canvas' ? goal.comment : undefined;
    const cards = goal.cards?.flatMap((id) => boxes.get(id) ?? []) ?? [];
    const onBoard = cards.filter((b) => b.ws === 'board');
    const picked = target ? around(boxes.get(target.bid) ? [boxes.get(target.bid)!] : []) : around(onBoard.length ? onBoard : cards);
    held.current = Boolean(picked);
    fit(goal.ws, true, Boolean(picked), picked);
    setSelected(cards.length === 1 ? goal.cards![0]! : '');
    if (goal.comment || goal.cards) setCommenting(null);
  }, [view.goal?.n, boxes]);
  // A draft that appears is worth gliding to.
  const known = useRef<string[] | null>(null);
  useEffect(() => {
    const ids = drafts.map((d) => d.id);
    const added = known.current && ids.find((d) => !known.current!.includes(d));
    known.current = ids;
    // Only from the board, or when they asked for another: never away from a draft they are reading.
    if (added && !view.goal?.comment && !view.goal?.cards && (wanted.delete(project.id) || here === 'board')) goTo(project.id, added);
  }, [drafts.map((d) => d.id).join()]);
  useEffect(() => {
    arrived(project.id, here);
    setTool((t) => t === 'com' ? 'sel' : t);
    setCommenting(null);
  }, [here]);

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

  /** Drafts stand side by side, so how far across a spot is says whose it is, however far down. */
  const spaceAt = (x: number) => [...drafts].reverse().find((d) => x >= originOf(d.id) - leadOf(d) - SPACE / 2)?.id ?? 'board';
  const place = (kind: 'sticky' | 'note', at: { x: number; y: number }, offset: { x: number; y: number }, about?: string) => {
    const space = spaceAt(at.x + offset.x);
    return op<Array<{ id: string }>>('board_add', { projectId: project.id, items: [{ kind, space, x: Math.round(at.x + offset.x - originOf(space)), y: Math.round(at.y + offset.y), about }] }, workspace.id)
      .then(([made]) => { setFresh(made!.id); setSelected(made!.id); }).catch(failed);
  };
  const connect = (from: string, to: string) => op('board_connect', { projectId: project.id, from, to }, workspace.id).catch(failed);

  const comment = ({ el, label, field, quote, spot, point }: PickedComment) => {
    const card = el.closest<HTMLElement>('[data-bid]');
    if (!card || card.dataset.ws !== here) return;
    const bid = card.dataset.bid!;
    const targetId = el.closest<HTMLElement>('[data-owner]')?.dataset.owner ?? owner(bid);
    const draft = drafts.find((d) => d.id === here);
    const anchor: Anchor = {
      kind: spot ? 'spot' : field ? 'text' : named(piece, targetId).kind,
      targetId, stage: here === 'board' ? 'board' : 'drafts', card: bid, field, quote, pin: pinOf(point, card.getBoundingClientRect()),
      x: spot?.x ?? null, y: spot?.y ?? null, t: null,
      versionId: (spot || bid.startsWith('cut:')) && !board.some((item) => item.id === targetId) ? draft?.data.showing ?? null : null,
    };
    const sources = { board, drafts, versions };
    const resolved = commentTarget(sources, { ...anchor, quote: undefined });
    if (spot && resolved) anchor.artwork = resolved.file ?? null;
    restoreFocus.current = el;
    nextComposer((n) => n + 1);
    setCommenting({ commentId: null, bid, about: quoteLabel(label, quote).slice(0, 200), anchor });
    if (view.goal?.comment) closeComment(project.id, view.goal.n, false);
  };
  const closeLocal = () => {
    setCommenting(null);
    const target = restoreFocus.current;
    requestAnimationFrame(() => (target?.isConnected ? target : wrap.current?.querySelector<HTMLElement>('[aria-keyshortcuts="C"]'))?.focus({ preventScroll: true }));
  };
  const changeTool = (next: Tool) => {
    if (next === 'com' && tool !== 'com') {
      setTool('com');
      setAdding(false);
      wrap.current?.querySelector<HTMLElement>('[aria-keyshortcuts="C"]')?.focus({ preventScroll: true });
    } else {
      setTool(next === 'com' ? 'sel' : next);
      setAdding(false);
      setCommenting(null);
    }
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
    if (tool === 'com' && e.button === 0 && t.closest('[data-comment][tabindex="0"]')) return;
    if (t.closest('.tools, .cpop, .addm, .cpin, .dock, .lb, a, button, input, textarea, [data-editing]')) return;
    if (e.button > 1) return;
    setAdding(false);
    const el = e.button === 0 ? t.closest<HTMLElement>('.world [data-bid]') : null;
    const touched = el?.dataset.bid ?? '';
    const bid = owner(touched);
    const real = bid && !bid.includes(':');
    const point = toWorld(e.clientX, e.clientY);
    if (el && real && (t.closest('.chandle') || tool === 'con')) {
      e.preventDefault();
      let over = '';
      follow(e, (_x, _y, ev) => {
        const under = owner(document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>('.world [data-bid]')?.dataset.bid ?? '');
        over = under && under !== bid && !under.includes(':') ? under : '';
        setLinking({ from: bid, ...toWorld(ev.clientX, ev.clientY), over });
      }, (dragged, ev) => {
        setLinking(null);
        if (!dragged) return;
        if (over) return void connect(bid, over);
        void place('sticky', toWorld(ev.clientX, ev.clientY), { x: -88, y: -30 }, bid);
        setTool('sel');
      });
      return;
    }
    if (!el && e.button === 0 && (tool === 'stk' || tool === 'note')) {
      e.preventDefault();
      void place(tool === 'stk' ? 'sticky' : 'note', point, { x: -40, y: -20 });
      setTool('sel');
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
        // A loose thing carried over to a draft stays with that draft from then on.
        const from = originOf(spaceOf(item));
        const space = LOOSE.includes(item.data.kind) ? spaceAt(from + at.x) : spaceOf(item);
        op('board_change', { id: at.id, x: Math.round(from + at.x - originOf(space)), y: at.y, space }, workspace.id).catch(failed).finally(() => setMoved(null));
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
      // The post preview has the keys while it is open.
      if (previewing(project.id)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        // Whatever is being typed on the canvas is finished first, and goes with the rest.
        const writing = document.activeElement instanceof HTMLElement && document.activeElement.hasAttribute('data-editing') ? document.activeElement : null;
        writing?.blur();
        if (writing || piece.unsent) void sendBoard(workspace.id, project.id, choice);
        return;
      }
      if (isCommentKey(e)) { e.preventDefault(); changeTool('com'); return; }
      if (e.key === 'Escape' && tool === 'com') {
        e.preventDefault();
        if (commenting) closeLocal();
        else {
          changeTool('sel');
          wrap.current?.querySelector<HTMLElement>('[aria-keyshortcuts="C"]')?.focus({ preventScroll: true });
        }
        return;
      }
      if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const pick: Record<string, Tool> = { v: 'sel', s: 'stk', t: 'note', l: 'con' };
      if (pick[k]) changeTool(pick[k]!);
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

  const spaceOf = (item: Doc<'boardItem'>) => (drafts.some((d) => d.id === item.data.space) ? item.data.space : 'board');
  /** Where the studio put a card was worked out before its words were drawn, so a card that grew can sit on another.
   * Measured, what an agent placed moves down until it is clear; what the person placed stays where they put it. */
  function settle(): Map<string, number> {
    const out = new Map<string, number>();
    const ids = new Set(board.map((i) => i.id));
    const fixed: Box[] = [...boxes].filter(([key]) => !ids.has(key) && !key.startsWith('empty:')).map(([, b]) => b);
    const sized = board.flatMap((i) => {
      const b = boxes.get(i.id);
      return b ? [{ i, box: { x: originOf(spaceOf(i)) + i.data.x, y: i.data.y, w: b.w, h: b.h } }] : [];
    });
    // Worked out from where cards are saved, so the others hold still while one is dragged.
    const placed = (i: Doc<'boardItem'>) => i.data.author === 'agent';
    fixed.push(...sized.filter((s) => !placed(s.i)).map((s) => s.box));
    const hits = (a: Box, b: Box) => a.x < b.x + b.w + SETTLE && b.x < a.x + a.w + SETTLE && a.y < b.y + b.h + SETTLE && b.y < a.y + a.h + SETTLE;
    for (const { i, box } of sized.filter((s) => placed(s.i)).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
      const at = { ...box };
      for (let n = 0; n < 200; n++) {
        const hit = fixed.find((t) => hits(at, t));
        if (!hit) break;
        at.y = hit.y + hit.h + SETTLE * 2;
      }
      if (at.y !== box.y) out.set(i.id, at.y - box.y);
      fixed.push(at);
    }
    return out;
  }
  const boardRight = Math.max(0, ...board.filter((i) => spaceOf(i) === 'board').map((i) => i.data.x + (boxes.get(i.id)?.w ?? i.data.w)));
  const origins = draftOrigins(drafts, boardRight);
  /** Where a space begins: things on a draft are kept relative to it, so they travel with it. */
  function originOf(ws: string) {
    const i = drafts.findIndex((d) => d.id === ws);
    return i < 0 ? 0 : origins[i]!;
  }
  const nudges = settle();
  const items = board.map((i) => (moved && i.id === moved.id ? { ...i, data: { ...i.data, x: moved.x, y: moved.y } }
    : nudges.has(i.id) ? { ...i, data: { ...i.data, y: i.data.y + nudges.get(i.id)! } } : i));

  const wire = (from: Box, to: Box, seed: string) => {
    const [x1, y1] = edge(from, to.x + to.w / 2, to.y + to.h / 2);
    const [x2, y2] = edge(to, from.x + from.w / 2, from.y + from.h / 2);
    return handPath(x1, y1, x2, y2, seed);
  };

  /** Where a comment's marker stands: where it was clicked, or for one made before that was kept, by what it is on. */
  const markAt = (anchor: Anchor, bid: string) => {
    const box = boxes.get(bid);
    if (!box) return null;
    if (anchor.pin) return pinAt(anchor.pin, box);
    const { x, y } = anchor;
    const target = commentElement(world.current, anchor, bid);
    const r = target?.getBoundingClientRect();
    const origin = world.current?.getBoundingClientRect();
    const zoom = cam?.k ?? 1;
    const at = r && origin && (anchor.field || anchor.artwork !== undefined)
      ? { x: (r.left - origin.left) / zoom, y: (r.top - origin.top) / zoom, w: r.width / zoom, h: r.height / zoom }
      : box.art ? { ...box.art, x: box.x + box.art.x, y: box.y + box.art.y } : box;
    return { left: x === null ? (r ? at.x + at.w : box.x + box.w) - 12 : at.x + x * at.w, top: y === null ? (r ? at.y : box.y) + 8 : at.y + y * at.h };
  };
  // Comments pinned where they were made, numbered in the order they came.
  const pins = comments.flatMap((c, i) => {
    const { targetId, versionId } = c.data.anchor;
    if (c.data.anchor.review || c.data.anchor.kind === 'time' || c.data.anchor.stage === 'final') return [];
    if (!commentTarget({ board, drafts, versions }, c.data.anchor)) return [];
    const draft = drafts.find((d) => d.id === targetId || d.data.frames.some((f) => f.id === targetId) || d.data.video?.shots.some((s) => s.id === targetId));
    // What was said about one version's pictures stays with it.
    if (versionId && draft && draft.data.showing !== versionId) return [];
    const bid = c.data.anchor.card ?? (versionId && draft?.id === targetId && draft.data.video ? `cut:${targetId}` : targetId);
    const at = markAt(c.data.anchor, bid);
    return at ? [{ comment: c, bid, n: i + 1, ...at }] : [];
  });

  const goal = view.goal?.comment?.stage === 'canvas' ? view.goal : null;
  const reached = goal && comments.find((c) => c.id === goal.comment?.id);
  useLayoutEffect(() => {
    const target = reached && goal?.comment;
    if (!target || !world.current || commentElement(world.current, reached.data.anchor, target.bid)) return;
    goTo(project.id, goal.ws, { versionId: goal.versionId, comment: { ...target, stage: 'saved' } });
  }, [goal, reached, board, drafts, versions, project.id]);
  const shownComment = reached && goal.comment
    ? { commentId: reached.id, bid: goal.comment.bid, about: goal.comment.about, anchor: reached.data.anchor } : commenting;
  const open = comments.find((c) => c.id === shownComment?.commentId) ?? null;
  const unavailable = Boolean(shownComment && !commentTarget({ board, drafts, versions }, shownComment.anchor));
  useLayoutEffect(() => {
    if (!shownComment || unavailable) return;
    const element = commentElement(world.current, shownComment.anchor, shownComment.bid);
    if (element) return highlightComment(element, shownComment.anchor.quote);
  }, [shownComment, unavailable, drafts, board, tool]);
  // The one being written has its marker from the click, until the saved one takes its place.
  const [popped, leaving] = useLeaving(shownComment && { target: shownComment, thread: open, unavailable, key: goal ? 'goal:' + goal.n : 'local:' + composer });
  const pending = popped && !comments.some((c) => c.id === popped.target.commentId) && !popped.unavailable ? markAt(popped.target.anchor, popped.target.bid) : null;

  const grid = cam ? { backgroundPosition: `${cam.x}px ${cam.y}px`, backgroundSize: `${20 * cam.k}px ${20 * cam.k}px` } : undefined;
  return (
    <div ref={wrap} className={`canvas studio tool-${tool}${cam?.anim ? ' cam' : ''}${versions.length ? ' has-dock' : ''}`} style={grid} onPointerDown={down}
      onClickCapture={(e) => { if (tool === 'com') pickComment(e, comment); }}
      onKeyDownCapture={(e) => {
        if (tool !== 'com') return;
        if (e.key === 'Tab' && !e.shiftKey && e.target === wrap.current?.querySelector('[aria-keyshortcuts="C"]')) {
          const first = world.current?.querySelector<HTMLElement>('[data-comment][tabindex="0"]');
          if (first) { e.preventDefault(); first.focus({ preventScroll: true }); }
          return;
        }
        pickComment(e, comment);
      }}
      onFocusCapture={(e) => {
        if (tool !== 'com' || !e.target.matches('[data-comment][tabindex="0"]')) return;
        const rect = e.target.getBoundingClientRect();
        const area = wrap.current!.getBoundingClientRect();
        const box = boxes.get(e.target.closest<HTMLElement>('[data-bid]')?.dataset.bid ?? '');
        wrap.current!.scrollLeft = wrap.current!.scrollTop = 0;
        if (box && (rect.left < area.left || rect.right > area.right || rect.top < area.top || rect.bottom > area.bottom - TOOLBAR)) {
          fit(here, false, true, around([box]));
        }
      }}
      onDoubleClick={(e) => { if (e.target === wrap.current) { held.current = true; fit(here, true, true); } }}>
      <div ref={world} className={`world on${cam?.anim ? ' cam' : ''}`} style={{ transform: cam ? `translate(${cam.x}px,${cam.y}px) scale(${cam.k})` : undefined, opacity: cam ? 1 : 0, '--inv': 1 / (cam?.k ?? 1) } as CSSProperties}>
        {spaces.map((ws, i) => {
          const r = rectOf(ws);
          if (!r) return null;
          const draft = drafts[i - 1];
          return [
            <div className="wsec" key={`sec${ws}`} style={{ left: r.x - 44, top: r.y - 28, width: r.w + 88, height: r.h + 72 }} />,
            <button type="button" className="wlab" key={`lab${ws}`} style={{ left: r.x - 38, top: r.y - 62 }} onClick={() => goTo(project.id, ws)}>
              <span className="hand">{draft ? `Draft ${draft.data.label}` : 'Board'}</span>
              {draft?.data.note && <span>{draft.data.note}</span>}
              <em>{draft ? onShow(draft) : 'ideas and inputs'}</em>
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
          {[...boxes].filter(([key]) => key.startsWith('ref:')).map(([key, from]) => {
            const to = boxes.get(owner(key));
            if (!to) return null;
            const p = wire(from, to, key);
            return <g key={key}><path className="ai" d={p.line} /><path className="ai" d={p.head} /></g>;
          })}
          {linking && boxes.get(linking.from) && <path className="tmp" d={wire(boxes.get(linking.from)!, linking.over ? boxes.get(linking.over)! : { x: linking.x, y: linking.y, w: 1, h: 1 }, 'tmp').line} />}
        </svg>
        {drafts.length > 0 && !board.some((i) => spaceOf(i) === 'board') && (
          // An empty board still has a place, so the Board step shows it and not a draft.
          <div className="bempty" data-bid="empty:board" data-ws="board" style={{ left: 0, top: 0 }}>
            <h3>The board is empty</h3>
            <p>Stickies, notes, pictures, links and Library sheets for this piece go here.</p>
            <div className="acts">
              <button type="button" className="btn sm" onClick={() => setAdding(true)}>Add…</button>
              <button type="button" className="btn sm pri" onClick={() => setTool('stk')}>Add a sticky</button>
            </div>
          </div>
        )}
        {items.map((i) => <BoardCard key={i.id} item={i} commenting={tool === 'com' && spaceOf(i) === here} ws={spaceOf(i)} from={originOf(spaceOf(i))} project={project} selected={selected === i.id || linking?.over === i.id || Boolean(view.goal?.cards?.includes(i.id))} fresh={fresh === i.id} onDropped={() => op('board_remove', { id: i.id }, workspace.id).catch(failed)} />)}
        {drafts.map((d, i) => <DraftView key={d.id} draft={d} commenting={tool === 'com' && d.id === here} project={project} x={origins[i]!} selected={linking?.over || selected} />)}
        {pins.map((p) => (
          <button type="button" key={p.comment.id} className={`cpin${p.comment.data.resolved ? ' done' : ''}`} style={{ left: p.left, top: p.top }}
            data-pin={p.comment.id} aria-expanded={!leaving && popped?.target.commentId === p.comment.id}
            aria-label={`Comment ${p.n}${p.comment.data.resolved ? ', resolved' : ''}`}
            onClick={(e) => { restoreFocus.current = e.currentTarget; nextComposer((n) => n + 1); if (goal) closeComment(project.id, goal.n, false); setCommenting({ commentId: p.comment.id, bid: p.bid, anchor: p.comment.data.anchor, about: p.comment.data.about || named(piece, p.comment.data.anchor.targetId).about }); }}>
            {p.n}
          </button>
        ))}
        {pending && <i className="cpin new" data-pin="new" style={{ left: pending.left, top: pending.top }} aria-hidden="true"><Icon svg={IC.chat} /></i>}
      </div>
      {popped && <CommentPop key={popped.key} workspace={workspace} project={project} target={popped.target} thread={popped.thread}
        saved={Boolean(popped.thread && popped.unavailable)} unavailable={popped.unavailable && !popped.thread} leaving={leaving}
        at={() => markerOf(world.current, popped.target.commentId) ?? markerOf(world.current, null) ?? commentElement(world.current, popped.target.anchor, popped.target.bid)}
        within={() => wrap.current}
        onMade={(id) => { if (!goal) setCommenting((current) => current && !current.commentId ? { ...current, commentId: id } : current); }} onClose={() => goal ? closeComment(project.id, goal.n) : closeLocal()} />}
      {adding && <AddMenu workspace={workspace} project={project} onClose={() => setAdding(false)} />}
      <Tools tool={tool} adding={adding} zoom={cam?.k ?? 1}
        onTool={changeTool}
        onAdd={() => setAdding((on) => !on)} onZoom={zoom} onFit={() => { held.current = true; fit(here, true, true); }} />
      {!article && versions.length > 0 && <Dock project={project} drafts={drafts} versions={versions} />}
      {!article && <Lightbox workspace={workspace} project={project} drafts={drafts} versions={versions} />}
    </div>
  );
}
