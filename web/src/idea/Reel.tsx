// What an idea learned from, playing on its card: one at a time, quietly, then on to the next.
import { useEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { timesUsual } from '@studio/shared/research';
import { compact } from '../lib/format.ts';
import { picturesOf } from '../research/Watch.tsx';
import { nameOf } from '../research/Thumb.tsx';
import { useWatching, watch } from '../research/watching.ts';
import { IC, Icon } from '../ui/icons.tsx';

type Slide = { key: string; source: Doc<'capture'>; video: string | null; image: string | null; borrow: string };

/** A video is on show this long before the next one has its turn; a picture a little less. */
const VIDEO = 8;
const PICTURE = 3.5;
const TALL = 9 / 16;

function slidesOf(sources: { source: Doc<'capture'>; borrow: string }[]): Slide[] {
  return sources.flatMap(({ source, borrow }): Slide[] => {
    const pictures = picturesOf(source);
    if (source.data.video) return [{ key: source.id, source, borrow, video: source.data.video, image: source.data.thumb ?? pictures[0] ?? null }];
    return (pictures.length ? pictures.slice(0, 3) : [null]).map((image, i) => ({ key: `${source.id}:${i}`, source, borrow, video: null, image }));
  });
}

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Reel({ sources, live }: { sources: { source: Doc<'capture'>; borrow: string }[]; live: boolean }) {
  const slides = slidesOf(sources);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(0);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [width, setWidth] = useState(380);
  const [height, setHeight] = useState(300);
  // A video that won't play takes its turn as the picture of it.
  const [stuck, setStuck] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const swipe = useRef({ x: 0, y: 0, down: false, moved: false });
  const watched = useWatching();
  const now = Math.min(at, slides.length - 1);
  const front = slides[now]!;
  const running = live && !watched && !still();
  const moving = (slide: Slide) => Boolean(slide.video) && !stuck.includes(slide.key);
  const giveUp = (key: string) => setStuck((s) => (s.includes(key) ? s : [...s, key]));

  const go = (to: number) => { setDone(0); setAt((to + slides.length) % slides.length); };

  useEffect(() => {
    const el = box.current!;
    const measure = () => { setWidth(el.offsetWidth); setHeight(el.offsetHeight); };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!el) return;
    // Being interrupted is fine; refusing or not being able to is not.
    if (running) el.play().catch((error: Error) => { if (error.name !== 'AbortError') giveUp(front.key); });
    else el.pause();
  }, [running, front.key]);

  // Pictures have no clock of their own.
  useEffect(() => {
    if (!running || moving(front) || slides.length < 2) return;
    const wait = setTimeout(() => go(now + 1), PICTURE * 1000);
    return () => clearTimeout(wait);
  }, [running, front.key, slides.length, stuck]);

  const played = (el: HTMLVideoElement) => {
    const length = Math.min(el.duration || VIDEO, VIDEO);
    setDone(Math.min(1, el.currentTime / length));
    if (el.currentTime < length - 0.05 && !el.ended) return;
    if (slides.length > 1) go(now + 1);
    else { el.currentTime = 0; void el.play().catch(() => {}); }
  };

  const wide = (key: string) => Math.min((ratios[key] ?? TALL) * (height - 24), width - 56);
  const shift = (i: number) => {
    let by = i - now;
    // The shorter way round, so the one before is on the left.
    if (slides.length > 2 && Math.abs(by) > slides.length / 2) by -= Math.sign(by) * slides.length;
    return by;
  };

  /** Dragged sideways, it moves along. */
  const let_go = (x: number) => {
    const by = x - swipe.current.x;
    if (swipe.current.down && swipe.current.moved && Math.abs(by) > 36 && slides.length > 1) go(now + (by < 0 ? 1 : -1));
    swipe.current.down = false;
  };

  const source = front.source.data;
  const times = timesUsual(source);
  const facts = [times ? `${times}× usual` : '', source.stats.views === null ? '' : `${compact(source.stats.views)} views`, source.stats.saves === null ? '' : `${compact(source.stats.saves)} saves`].filter(Boolean).slice(0, 2);

  return (
    <div className="reel" role="group" aria-roledescription="carousel" aria-label="Inspiration">
      <div
        className="reel-v"
        ref={box}
        onPointerDown={(e) => { if (e.button === 0) swipe.current = { x: e.clientX, y: e.clientY, down: true, moved: false }; }}
        onPointerMove={(e) => {
          const s = swipe.current;
          if (!s.down || s.moved || Math.abs(e.clientX - s.x) < 8 || Math.abs(e.clientX - s.x) < Math.abs(e.clientY - s.y)) return;
          s.moved = true;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerUp={(e) => let_go(e.clientX)}
        onPointerCancel={() => { swipe.current.down = false; }}
        // The end of a drag is not a press.
        onClickCapture={(e) => { if (swipe.current.moved && e.detail > 0) { e.stopPropagation(); swipe.current.moved = false; } }}
      >
        {slides.map((slide, i) => {
          const by = shift(i);
          const on = by === 0;
          const side = Math.sign(by) * (wide(front.key) / 2 + 10 + (wide(slide.key) * 0.86) / 2 + (Math.abs(by) - 1) * (wide(slide.key) * 0.86 + 10));
          const measured = (ratio: number) => ratios[slide.key] !== ratio && setRatios((r) => ({ ...r, [slide.key]: ratio }));
          return (
            <button
              type="button"
              key={slide.key}
              className={`reel-s${on ? ' on' : ''}`}
              tabIndex={live && Math.abs(by) < 2 ? 0 : -1}
              aria-label={on ? `Watch ${nameOf(slide.source)}` : `Show ${nameOf(slide.source)}`}
              style={{ width: wide(slide.key), transform: `translate(-50%, -50%) translateX(${side}px) scale(${on ? 1 : 0.86})`, opacity: on ? 1 : Math.abs(by) === 1 ? 0.5 : 0 }}
              onClick={(e) => (on ? watch(slide.source.id, e.currentTarget, slide.borrow) : go(i))}
            >
              {slide.image ? <img src={`/media/${slide.image}`} alt="" draggable={false} onLoad={(e) => measured(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)} />
                : <span className="reel-w">{(slide.source.data.text || slide.source.data.caption || nameOf(slide.source)).slice(0, 160)}</span>}
              {on && live && moving(slide) && !still() && <video ref={video} key={slide.key} src={`/media/${slide.video}`} muted playsInline preload="auto" onTimeUpdate={(e) => played(e.currentTarget)} onEnded={(e) => played(e.currentTarget)} onError={() => giveUp(slide.key)} />}
              {on && <span className="reel-go"><Icon svg={IC.play} />{slide.video ? 'Watch' : 'Open'}</span>}
            </button>
          );
        })}
        <span className="reel-k">Inspiration</span>
      </div>
      <div className="reel-f">
        <span><b>{source.account || nameOf(front.source)}</b>{facts.length > 0 && ` · ${facts.join(' · ')}`}</span>
        {slides.length > 1 && (
          <span className="reel-d">
            {slides.map((slide, i) => (
              <button type="button" key={slide.key} className={i === now ? 'on' : ''} onClick={() => go(i)} aria-label={`Show ${i + 1} of ${slides.length}`} tabIndex={live ? 0 : -1}>
                <i style={i === now ? (moving(slide) ? { transform: `scaleX(${done})` } : running ? { animation: `reelfill ${PICTURE}s linear forwards` } : { transform: 'scaleX(1)' }) : undefined} />
              </button>
            ))}
          </span>
        )}
      </div>
    </div>
  );
}
