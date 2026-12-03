// A post or video watched where you are: it grows out of what was clicked and goes back into it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { figures } from '../idea/figures.ts';
import { compact } from '../lib/format.ts';
import { go, useRoute } from '../lib/route.ts';
import { useStudio } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';
import { nameOf } from './Thumb.tsx';
import { unwatch, useWatching, type Watched } from './watching.ts';

export const picturesOf = (source: Doc<'capture'>) => {
  const frames = source.data.frames.map((f) => f.media);
  return frames.length ? frames : source.data.thumb ? [source.data.thumb] : [];
};

const GAP = 12;
const STILL = '(prefers-reduced-motion: reduce)';

/** Where it sits: beside the pane when opened from there, otherwise in the middle. */
function place(opener: HTMLElement | null, from: DOMRect | null, ratio: number) {
  const pane = opener?.closest('.right')?.getBoundingClientRect();
  const beside = pane && pane.left > 380 ? pane.left : null;
  const room = (beside ?? innerWidth) - GAP * 2;
  const tallest = Math.min(560, Math.round(innerHeight * 0.56));
  const width = Math.round(Math.min(Math.max(tallest * ratio, 340), 600, room));
  const media = Math.round(Math.min(tallest, width / ratio));
  return { width, media, beside, near: from ? from.top + from.height / 2 : innerHeight / 2 };
}

function Pictures({ pictures }: { pictures: string[] }) {
  const [at, setAt] = useState(0);
  const turn = (by: number) => setAt((n) => (n + by + pictures.length) % pictures.length);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') turn(-1);
      else if (e.key === 'ArrowRight') turn(1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [pictures.length]);
  return (
    <>
      <img src={`/media/${pictures[at]}`} alt={`What was on screen, ${at + 1} of ${pictures.length}`} />
      {pictures.length > 1 && (
        <div className="watch-turn">
          <button type="button" onClick={() => turn(-1)} aria-label="Previous picture"><Icon svg={IC.chev} /></button>
          <span>{at + 1} / {pictures.length}</span>
          <button type="button" onClick={() => turn(1)} aria-label="Next picture"><Icon svg={IC.chev} /></button>
        </div>
      )}
    </>
  );
}

function Popover({ asked, source }: { asked: Watched; source: Doc<'capture'> }) {
  const s = source.data;
  const pictures = picturesOf(source);
  const box = useRef<HTMLDivElement>(null);
  const [ratio, setRatio] = useState(asked.ratio ?? 9 / 16);
  const [spot, setSpot] = useState(() => place(asked.opener, asked.from, asked.ratio ?? 9 / 16));
  const [top, setTop] = useState(0);
  const [broken, setBroken] = useState(false);
  const leaving = useRef(false);

  useEffect(() => {
    const fit = () => setSpot(place(asked.opener, asked.from, ratio));
    fit();
    addEventListener('resize', fit);
    return () => removeEventListener('resize', fit);
  }, [ratio, asked]);

  useLayoutEffect(() => {
    const el = box.current!;
    setTop(Math.round(Math.max(GAP, Math.min(spot.near - el.offsetHeight / 2, innerHeight - el.offsetHeight - GAP))));
  }, [spot]);

  /** The move between where it was clicked and where it rests. */
  const path = useCallback(() => {
    const el = box.current!;
    const to = el.getBoundingClientRect();
    const from = asked.origin?.isConnected ? asked.origin.getBoundingClientRect() : asked.from;
    if (!from || matchMedia(STILL).matches) return [{ opacity: 0 }, { opacity: 1, transform: 'none' }];
    const x = from.left + from.width / 2 - (to.left + to.width / 2);
    const y = from.top + from.height / 2 - (to.top + to.height / 2);
    const scale = Math.max(0.12, Math.min(1, from.width / to.width));
    return [{ opacity: 0, transform: `translate(${x}px, ${y}px) scale(${scale})` }, { opacity: 1, transform: 'none' }];
  }, [asked]);

  useLayoutEffect(() => {
    // After the first placing, so it grows toward where it will rest.
    const frame = requestAnimationFrame(() => {
      box.current!.style.visibility = 'visible';
      box.current!.animate(path(), { duration: 380, easing: 'cubic-bezier(.2,.9,.25,1.08)' });
      // On the video, so Space plays and pauses it.
      (box.current!.querySelector('video') ?? box.current!).focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [path]);

  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    box.current!.querySelector('video')?.pause();
    const out = box.current!.animate(path().reverse(), { duration: 220, easing: 'cubic-bezier(.5,0,.7,.4)', fill: 'forwards' });
    const done = () => { unwatch(); if (asked.opener?.isConnected) asked.opener.focus({ preventScroll: true }); };
    out.finished.then(done, done);
  }, [path, asked]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        // The focus stays in here until it is closed.
        const stops = [...box.current!.querySelectorAll<HTMLElement>('video, button, a[href]')];
        const next = stops.indexOf(document.activeElement as HTMLElement) + (e.shiftKey ? -1 : 1);
        e.preventDefault();
        stops.at(next % stops.length)?.focus();
        return;
      }
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [close]);

  const online = /^https?:\/\//.test(s.url);
  return (
    <>
      <div className="watch-veil" onPointerDown={close} />
      <div
        ref={box}
        className="watch"
        role="dialog"
        aria-modal="true"
        aria-label={nameOf(source)}
        tabIndex={-1}
        style={{ width: spot.width, top, visibility: 'hidden', ...(spot.beside === null ? { left: Math.round((innerWidth - spot.width) / 2) } : { left: Math.round(spot.beside - spot.width - GAP) }) }}
      >
        <div className="watch-m" style={{ height: s.video || pictures.length ? spot.media : undefined }}>
          {s.video && !broken ? (
            <video
              src={`/media/${s.video}`}
              poster={pictures[0] ? `/media/${pictures[0]}` : undefined}
              controls
              autoPlay
              playsInline
              onError={() => setBroken(true)}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth) setRatio(v.videoWidth / v.videoHeight);
                // Carries on from where it had played to.
                if (asked.at > 0.5 && asked.at < v.duration - 1) v.currentTime = asked.at;
              }}
            />
          ) : pictures.length ? <Pictures pictures={pictures} /> : <p className="watch-words">{(s.text || s.caption).slice(0, 900) || 'Nothing to show for this one.'}</p>}
          <button type="button" className="watch-x" onClick={close} aria-label="Close"><Icon svg={IC.x} /></button>
        </div>
        {broken && <p className="watch-no">The video file couldn’t be played here.</p>}
        <div className="watch-b">
          <h4>{nameOf(source)}</h4>
          {figures(s, compact).map((line) => <small key={line}>{line}</small>)}
          {asked.borrow && <><h5>What we borrow</h5><p>{asked.borrow}</p></>}
          {s.analysis?.hook && <><h5>How it opens</h5><p>{s.analysis.hook}</p></>}
          {!asked.borrow && s.analysis?.whyItWorks && <><h5>Why it works</h5><p>{s.analysis.whyItWorks}</p></>}
        </div>
        <div className="watch-f">
          {online && <a className="lk" href={s.url} target="_blank" rel="noreferrer">Original post</a>}
          <button type="button" className="btn sm" onClick={() => { unwatch(); go('research', source.id); }}>Full reading</button>
        </div>
      </div>
    </>
  );
}

export function Watch() {
  const asked = useWatching();
  const source = useStudio((state) => (asked ? state.docs.get(asked.captureId) : undefined));
  const route = useRoute();
  // Going somewhere else puts it away.
  useEffect(() => unwatch(), [route.page, route.id]);
  const gone = Boolean(asked) && source?.kind !== 'capture';
  useEffect(() => { if (gone) unwatch(); }, [gone]);
  if (!asked || source?.kind !== 'capture') return null;
  return <Popover key={asked.captureId} asked={asked} source={source as Doc<'capture'>} />;
}
