// A version as the post it will be, on its platform, under its account's name. Picking the final one
// happens here.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { aspectOf, behindWords, CUT, drawnForPhoto, PIXELS, placesOf, slotOf, stillMissing } from '@studio/shared/media';
import { useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { goTo } from './piece.ts';
import { copy, download, makeMedia, pickFinal, preview, shownFiles, showVersion, stateOf, stateWords, useDrawing, usePreview, useWaiting } from './versions.ts';

type Project = Doc<'project'>;
type Draft = Doc<'draft'>;
type Version = Doc<'version'>;
type Props = { workspace: Doc<'workspace'>; project: Project; drafts: Draft[]; versions: Version[] };

export function Lightbox(props: Props) {
  const openId = usePreview(props.project.id);
  const version = props.versions.find((v) => v.id === openId);
  const draft = props.drafts.find((d) => d.id === version?.data.draftId);
  useEffect(() => () => preview(props.project.id, null), [props.project.id]);
  if (!version || !draft) return null;
  return createPortal(<Open {...props} version={version} draft={draft} />, document.querySelector('.app') ?? document.body);
}

const words = (caption: string, hashtags: string[]) => [caption, hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')].filter(Boolean).join('\n\n');

/** The prototype keeps a video unseen until it has a frame to show. */
const arrived = (e: SyntheticEvent<HTMLVideoElement>) => e.currentTarget.classList.add('on');

/** A picture as posted: the lettered one, or the plain one with its words laid over it. */
function Page({ version, draft, place, index }: { version: Version; draft: Draft; place: string; index: number }) {
  const item = slotOf(version.data, place);
  const mime = useStudio((s) => (item?.media ? s.media.get(item.media)?.mime : undefined));
  const frame = draft.data.frames.find((f) => f.id === place);
  if (!item?.media) return <div className="lb-none"><span>Nothing here yet</span><small>{frame?.picture}</small></div>;
  if (mime?.startsWith('video/')) return <video src={`/media/${item.media}`} controls playsInline loop onLoadedData={arrived} />;
  if (item.composed || !item.typeset) return <img src={`/media/${item.composed ?? item.media}`} alt={frame?.picture ?? ''} />;
  return <><img src={`/media/${item.media}`} alt={frame?.picture ?? ''} /><div className="ov bot"><div className={`ov-t${index ? ' sm' : ''}`}>{item.headline}</div>{item.sub && <div className="ov-s">{item.sub}</div>}</div></>;
}

/** A video as it plays: the finished file, or its shots one after another for as long as each runs. */
function Player({ version, draft, onTime }: { version: Version; draft: Draft; onTime: (t: number, place: string) => void }) {
  const video = draft.data.video!;
  const cut = slotOf(version.data, CUT)?.media;
  const [shot, setShot] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [clock, setClock] = useState(0);
  const film = useRef<HTMLVideoElement>(null);
  const current = video.shots[shot] ?? video.shots[0]!;
  const item = slotOf(version.data, current.id);
  const mime = useStudio((s) => (item?.media ? s.media.get(item.media)?.mime : undefined));
  const length = cut ? video.durationSec : video.shots.reduce((n, s) => n + (s.to - s.from), 0);

  useEffect(() => { setShot(0); setClock(0); setPlaying(true); }, [version.id]);
  useEffect(() => {
    const el = film.current;
    if (!el) return;
    if (playing) void el.play().catch(() => setPlaying(false));
    else el.pause();
  }, [playing, cut, shot]);
  // Without a finished file, the shots keep their own time.
  useEffect(() => {
    if (cut || !playing) return;
    let last = performance.now();
    const tick = setInterval(() => {
      const now = performance.now();
      setClock((c) => (c + (now - last) / 1000) % Math.max(length, 0.1));
      last = now;
    }, 100);
    return () => clearInterval(tick);
  }, [cut, playing, length]);
  useEffect(() => {
    if (cut) return;
    let end = 0;
    const at = video.shots.findIndex((s) => clock < (end += s.to - s.from));
    if (at >= 0 && at !== shot) setShot(at);
  }, [clock, cut]);
  useEffect(() => onTime(Math.round(clock * 10) / 10, cut ? CUT : current.id), [Math.round(clock * 2), shot, cut]);

  return (
    <button type="button" className="lb-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
      {cut
        ? <video ref={film} key={cut} src={`/media/${cut}`} playsInline loop onLoadedData={arrived} onTimeUpdate={(e) => setClock(e.currentTarget.currentTime)} />
        : item?.media
          ? mime?.startsWith('video/') ? <video ref={film} key={item.media} src={`/media/${item.media}`} playsInline muted loop onLoadedData={arrived} /> : <img key={item.media} src={`/media/${item.media}`} alt={current.sees} />
          : <span className="lb-none"><span>{current.part}</span><small>{current.sees}</small></span>}
      {!cut && current.onScreen && <span className="lb-os">{current.onScreen}</span>}
      {!playing && <span className="lb-pause"><Icon svg={IC.play} /></span>}
      <i className="lb-bar" style={{ width: `${Math.min(100, (clock / Math.max(length, 0.1)) * 100)}%` }} />
    </button>
  );
}

function Post({ workspace, project, draft, version, slide, setSlide, onTime }: { workspace: Doc<'workspace'>; project: Project; draft: Draft; version: Version; slide: number; setSlide: (n: number) => void; onTime: (t: number, place: string) => void }) {
  const account = useStudio((s) => (project.data.accountId ? (s.docs.get(project.data.accountId) as Doc<'account'> | undefined) : undefined));
  const name = account?.data.name ?? workspace.data.name;
  const handle = account?.data.platforms.find((p) => p.platform === project.data.platform)?.handle.replace(/^@/, '') || name;
  const face = <i className="av f">{name.slice(0, 1).toUpperCase()}</i>;
  const text = words(version.data.caption, version.data.hashtags);
  const shape = PIXELS[aspectOf(project.data, draft.data)];
  const places = placesOf(draft.data).filter((p) => p.kind === 'picture');

  if (draft.data.video) {
    const tall = shape.h > shape.w;
    return (
      <div className={tall ? 'ttm' : 'lim wide'}>
        {!tall && <div className="ih3">{face}<div><b>{name}</b><small>{account?.data.role ?? PLATFORM_LABEL[project.data.platform]}</small></div></div>}
        <div className="lbv" style={tall ? undefined : { aspectRatio: `${shape.w} / ${shape.h}` }}><Player version={version} draft={draft} onTime={onTime} /></div>
        {tall ? <div className="ttc"><b>{handle}</b>{text}</div> : <div className="lt2">{text}</div>}
      </div>
    );
  }
  if (!places.length) {
    return (
      <div className="lim">
        <div className="ih3">{face}<div><b>{name}</b><small>{account?.data.role ?? PLATFORM_LABEL[project.data.platform]}</small></div></div>
        <div className="lt2">{draft.data.body || text}</div>
      </div>
    );
  }
  const professional = project.data.platform === 'linkedin';
  const width = professional ? 520 : 400;
  const height = Math.min(640, Math.round((width * shape.h) / shape.w));
  const at = Math.min(slide, places.length - 1);
  const pictures = (
    <div className="trk" style={{ width, height }}>
      <div className="rail2" style={{ transform: `translateX(${-at * width}px)` }}>
        {places.map((p, i) => <div className="pg slidepg" key={p.id} style={{ width, height }}><Page version={version} draft={draft} place={p.id} index={i} /></div>)}
      </div>
      {places.length > 1 && <span className="cnt2">{at + 1}/{places.length}</span>}
      {places.length > 1 && <>
        <button type="button" className="lb-turn l" disabled={at === 0} onClick={() => setSlide(at - 1)} aria-label="Previous slide"><Icon svg={IC.al} /></button>
        <button type="button" className="lb-turn r" disabled={at === places.length - 1} onClick={() => setSlide(at + 1)} aria-label="Next slide"><Icon svg={IC.ar} /></button>
      </>}
    </div>
  );
  const dots = places.length > 1 && <div className="dotsr">{places.map((p, i) => <i key={p.id} className={i === at ? 'on' : ''} />)}</div>;
  return professional ? (
    <div className="lim">
      <div className="ih3">{face}<div><b>{name}</b><small>{account?.data.role ?? ''}</small></div></div>
      <div className="lt2">{text}</div>{pictures}{dots}
    </div>
  ) : (
    <div className="igm">
      <div className="ih3">{face}<div><b>{handle}</b><small>{name}</small></div></div>
      {pictures}{dots}
      <div className="cp2"><b>{handle}</b> {text}</div>
    </div>
  );
}

function Open({ workspace, project, drafts, versions, version, draft }: Props & { version: Version; draft: Draft }) {
  const waiting = useWaiting(workspace.id);
  const drawing = useDrawing(workspace.id);
  const state = stateOf(version, draft, project, waiting.has(version.id), drawing.has(version.id));
  const docs = useStudio((s) => s.docs);
  const media = useStudio((s) => s.media);
  const [choice] = useChoice(workspace.id, `project:${project.id}`);
  const [slide, setSlide] = useState(0);
  const [touched, setTouched] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [remark, setRemark] = useState('');
  const [anyway, setAnyway] = useState(false);
  const moment = useRef({ t: 0, place: CUT });
  const [shownAt, setShownAt] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const post = useRef<HTMLDivElement>(null);
  const at = versions.findIndex((v) => v.id === version.id);
  const go = (n: number) => { const next = versions[n]; if (next) preview(project.id, next.id); };
  const slides = draft.data.video ? 0 : draft.data.frames.length;
  const close = () => preview(project.id, null);

  useEffect(() => { setSlide(0); setTouched(false); setLeaving(false); setRemark(''); setAnyway(false); }, [version.id]);
  // Slides turn by themselves until the person takes over.
  useEffect(() => {
    if (slides < 2 || touched) return;
    const turn = setInterval(() => setSlide((n) => (n + 1) % slides), 3200);
    return () => clearInterval(turn);
  }, [slides, touched, version.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape') close();
      else if (e.key === '[') go(at - 1);
      else if (e.key === ']') go(at + 1);
      else if (e.key === 'ArrowLeft' && slides > 1) { setTouched(true); setSlide((n) => Math.max(0, n - 1)); }
      else if (e.key === 'ArrowRight' && slides > 1) { setTouched(true); setSlide((n) => Math.min(slides - 1, n + 1)); }
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  // The post is drawn at its own size and fitted to the room there is.
  useLayoutEffect(() => {
    const fit = () => {
      const room = stage.current;
      const inside = post.current;
      if (!room || !inside) return;
      const k = Math.min(1.1, (room.clientWidth - 120) / inside.offsetWidth, (room.clientHeight - 90) / inside.offsetHeight);
      inside.style.setProperty('--lbk', Math.max(0.35, k).toFixed(3));
    };
    fit();
    const watch = new ResizeObserver(fit);
    for (const el of [stage.current, post.current]) if (el) watch.observe(el);
    return () => watch.disconnect();
  });

  const missing = stillMissing(draft.data, version.data);
  const files = shownFiles(version, draft);
  const behind = state === 'final' ? [] : behindWords(draft.data, version.data);
  const drawn = drawnForPhoto(draft.data, version.data);
  const numbered = (of: Array<{ number: number }>) => (of.length === 1 ? `Slide ${of[0]!.number}` : of.length === slides ? 'Every slide' : `Slides ${of.map((s) => s.number).join(', ')}`);
  /** A new version with just these places made again. */
  const remake = (of: Array<{ frameId: string }>, instruction: string) => { void makeMedia(draft, choice, { from: version.id, places: of.map((s) => s.frameId), instruction }); close(); };
  const pictures = draft.data.video ? [] : placesOf(draft.data).filter((p) => p.kind === 'picture');
  const onSlide = pictures[Math.min(slide, pictures.length - 1)];
  const remarking = draft.data.video ? `at ${shownAt.toFixed(1)}s` : pictures.length > 1 ? `on slide ${Math.min(slide, pictures.length - 1) + 1}` : 'on the picture';
  const items = version.data.items.filter((i) => i.media);
  const sheets = [...new Set(items.flatMap((i) => i.refIds))].flatMap((id) => (docs.get(id) as Doc<'libraryItem'> | undefined)?.data.name ?? []);
  const tools = [...new Set([...items.map((i) => (i.own ? 'Your own files' : i.tool)), ...version.data.madeWith].filter(Boolean))];
  const text = words(version.data.caption, version.data.hashtags);
  const name = `${project.data.title.slice(0, 60).replace(/[^\w -]+/g, '')} ${version.data.label}`.trim();
  const edit = () => { void showVersion(version); goTo(project.id, draft.id); close(); };
  const say = (e: FormEvent) => {
    e.preventDefault();
    if (!remark.trim()) return;
    const { t, place } = moment.current;
    const anchor = draft.data.video
      ? { kind: 'time', targetId: place === CUT ? draft.id : place, x: null, y: null, t, versionId: version.id }
      : { kind: 'frame', targetId: onSlide!.id, x: null, y: null, t: null, versionId: version.id };
    op('comment_ask', {
      projectId: project.id, anchor,
      about: `${version.data.label} ${draft.data.video ? `at ${t}s` : remarking}`, text: remark.trim(),
      provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined,
    }, workspace.id).then(() => { setRemark(''); toast('Sent. The answer lands on the canvas.'); }).catch(failed);
  };
  const section = (title: string, body: ReactNode, more = false) => <section className={`in-sec${more ? ' lb-more' : ''}`}><h4>{title}</h4>{body}</section>;

  return (
    <div className="lb on" role="dialog" aria-modal="true" aria-label={`Version ${version.data.label}`}>
      <div className="lb-sc" onClick={close} />
      <div className="lb-st" ref={stage} onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <button type="button" className="lb-x" onClick={close} aria-label="Close"><Icon svg={IC.x} /></button>
        <span className="lb-lab">{PLATFORM_LABEL[project.data.platform]} · {FORMAT_LABEL[project.data.format]} · preview</span>
        <button type="button" className="lb-nv l" disabled={at <= 0} onClick={() => go(at - 1)} aria-label="Earlier version"><Icon svg={IC.al} /></button>
        <div className="lb-in" ref={post} onPointerDown={() => setTouched(true)}>
          <Post workspace={workspace} project={project} draft={draft} version={version} slide={slide} setSlide={(n) => { setTouched(true); setSlide(n); }}
            onTime={(t, place) => { moment.current = { t, place }; setShownAt(t); }} />
        </div>
        <button type="button" className="lb-nv r" disabled={at >= versions.length - 1} onClick={() => go(at + 1)} aria-label="Later version"><Icon svg={IC.ar} /></button>
      </div>
      <aside className="lb-side">
        <section className="in-sec">
          <div className="in-k"><span>Version {version.data.label} · {at + 1} of {versions.length}</span></div>
          <h3>{stateWords(state, version, draft)}</h3>
          {version.data.note && <p>{version.data.note}</p>}
          {missing.length > 0 && state !== 'making' && <p>Still empty: {missing.map((p) => p.label.toLowerCase()).join(', ')}.</p>}
        </section>
        {versions.length > 1 && section('All versions', (
          <div className="lb-th">
            {versions.map((v) => {
              const own = drafts.find((d) => d.id === v.data.draftId);
              const first = own ? shownFiles(v, own)[0] : undefined;
              const film = first && media.get(first)?.mime.startsWith('video/');
              return <button type="button" key={v.id} className={v.id === version.id ? 'on' : ''} onClick={() => preview(project.id, v.id)} title={v.data.label}>
                {first ? (film ? <video src={`/media/${first}`} muted preload="metadata" /> : <img src={`/media/${first}`} alt="" />) : null}<span>{v.data.label}</span>
              </button>;
            })}
          </div>
        ), true)}
        {version.data.disclosure && <p className="lb-warn" role="note"><b>Before you post</b>{version.data.disclosure}</p>}
        {behind.length > 0 && (
          <div className="lb-warn" role="note"><b>Old words in the picture</b>{numbered(behind)} {behind.length === 1 ? 'was' : 'were'} drawn before the words changed.
            <button type="button" className="btn sm" disabled={!choice.provider || state === 'making'} onClick={() => remake(behind, 'The words changed. Make these again with the draft’s words and change nothing else.')}>Make {behind.length === 1 ? `slide ${behind[0]!.number}` : 'them'} again</button>
          </div>
        )}
        {drawn.length > 0 && state !== 'final' && (
          <div className="lb-warn" role="note"><b>Drawn, not photographed</b>{numbered(drawn)} {drawn.length === 1 ? 'was' : 'were'} planned as {drawn.length === 1 ? 'a photograph' : 'photographs'}. Check the words don’t say otherwise.
            <button type="button" className="btn sm" disabled={!choice.provider || state === 'making'} onClick={() => remake(drawn, 'Make these as photographs, as their picture notes describe.')}>Make {drawn.length === 1 ? 'it' : 'them'} as {drawn.length === 1 ? 'a photograph' : 'photographs'}</button>
          </div>
        )}
        {(sheets.length > 0 || tools.length > 0) && section('Made with', (
          <ul className="lb-made">{sheets.map((s) => <li key={s}>{s}</li>)}{tools.map((t) => <li key={t}>{t}</li>)}</ul>
        ), true)}
        {(draft.data.video || onSlide) && section(`Say what should change ${remarking}`, (
          <form className="gen-f" onSubmit={say}>
            <input className="nin" value={remark} onChange={(e) => setRemark(e.target.value)} onFocus={() => setTouched(true)} maxLength={1000} placeholder={draft.data.video ? 'Pause where you mean, then say it' : 'Turn to the slide, then say it'} aria-label={`What should change ${remarking}`} />
            <button className="btn sm" disabled={!choice.provider || !remark.trim()}>Send</button>
          </form>
        ))}
        <section className="in-sec">
          {state === 'final' ? (
            <div className="fin"><Icon svg={IC.okb} /><span><b>This is the final.</b> The piece is done. Download it and copy the caption to post it.</span></div>
          ) : (
            <p role={anyway ? 'alert' : undefined}>{missing.length ? 'It can be picked once nothing is empty.' : anyway && behind.length ? `${numbered(behind)} still ${behind.length === 1 ? 'shows' : 'show'} the old words. Press again to pick it anyway.` : 'Picking it finishes the piece.'}</p>
          )}
          <div className="in-act">
            {state === 'final'
              ? <button type="button" className="btn wide" onClick={() => void pickFinal(project, { versionId: null })}>Reopen the piece</button>
              : <button type="button" className="btn pri wide" disabled={missing.length > 0 || state === 'making'} onClick={() => (behind.length && !anyway ? setAnyway(true) : void pickFinal(project, { versionId: version.id }))}>{anyway && behind.length ? `Pick ${version.data.label} with the old words` : `Pick ${version.data.label} as final`}</button>}
            {files.length > 0 && <button type="button" className="btn wide" onClick={() => download(files, name, (id) => media.get(id)?.mime ?? '')}><Icon svg={IC.dl} />{files.length > 1 ? `Download ${files.length} files` : 'Download'}</button>}
            {text && <button type="button" className="btn wide" onClick={() => void copy(text, 'Copied the caption')}><Icon svg={IC.copy} />Copy caption</button>}
            <button type="button" className="btn wide" onClick={edit}>Edit on canvas</button>
          </div>
          {state !== 'final' && (leaving
            ? <p className="part-ask"><button type="button" className="btn sm" onClick={() => void op('version_remove', { id: version.id }, workspace.id).then(close).catch(failed)}>Remove {version.data.label}</button><button type="button" className="lk" onClick={() => setLeaving(false)}>Keep it</button></p>
            : <button type="button" className="lk" onClick={() => setLeaving(true)}>Remove this version</button>)}
        </section>
      </aside>
    </div>
  );
}
