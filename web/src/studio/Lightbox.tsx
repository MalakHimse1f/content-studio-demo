// A version as the post it will be, on its platform, under its account's name. Approving the final one
// happens here: as the piece's last step, or in a look over the canvas.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { overlayBehind } from '@studio/shared/screen';
import { aiPerson, pictureTells } from '@studio/shared/tells';
import { aspectOf, behindWords, CUT, cutState, drawnForPhoto, madeWithWords, PIXELS, placesOf, postedGaps, slotOf, stillMissing, stillShots, stillWords } from '@studio/shared/media';
import { useChoice } from '../lib/ask.ts';
import { useFinal } from '../schedule/tasks.ts';
import { op } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { pieceSlot } from '../schedule/moved.tsx';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { Checks, useChecks } from './Checks.tsx';
import { Approved } from './Final.tsx';
import { editOf, hasEdit, join, useJoin, useRunning } from './edit.ts';
import { goTo } from './piece.ts';
import { arrived, lengthOf, Preview, useShotTimes } from './Preview.tsx';
import { captionOf, copy, download, focusOf, makeMedia, preview, shownFiles, showVersion, stateOf, stateWords, useDrawing, usePreview, useWaiting } from './versions.ts';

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

/** A shot to stop on. */
type Seek = { place: string };

/** A video as it plays: the finished file, or before there is one, its shots as the edit has them. */
function Player({ version, draft, seek, onTime }: { version: Version; draft: Draft; seek: Seek; onTime: (t: number, place: string) => void }) {
  const cut = slotOf(version.data, CUT)?.media ?? null;
  const times = useShotTimes(draft, version);
  const filmed = useStudio((s) => (cut ? s.media.get(cut)?.durationSec : null));
  const length = filmed ?? lengthOf(times);
  const [playing, setPlaying] = useState(true);
  const [clock, setClock] = useState(0);
  useEffect(() => { setClock(0); setPlaying(true); }, [version.id]);
  useEffect(() => {
    const wanted = times.find((s) => s.id === seek.place);
    if (wanted) { setPlaying(false); setClock(wanted.start + 0.05); }
  }, [seek]);
  useRunning(playing, length, setClock);
  const shot = times.find((s) => clock < s.start + s.length) ?? times.at(-1);
  useEffect(() => onTime(Math.round(clock * 10) / 10, cut ? CUT : shot?.id ?? CUT), [Math.round(clock * 2), shot?.id, cut]);

  return (
    <button type="button" className="lb-play" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'}>
      <Preview draft={draft} version={version} t={clock} playing={playing} film={cut} />
      {!playing && <span className="lb-pause"><Icon svg={IC.play} /></span>}
      <i className="lb-bar" style={{ width: `${Math.min(100, (clock / Math.max(length, 0.1)) * 100)}%` }} />
    </button>
  );
}

function Post({ workspace, project, draft, version, slide, setSlide, seek, onTime }: { workspace: Doc<'workspace'>; project: Project; draft: Draft; version: Version; slide: number; setSlide: (n: number) => void; seek: Seek; onTime: (t: number, place: string) => void }) {
  const account = useStudio((s) => (project.data.accountId ? (s.docs.get(project.data.accountId) as Doc<'account'> | undefined) : undefined));
  const name = account?.data.name ?? workspace.data.name;
  const handle = account?.data.platforms.find((p) => p.platform === project.data.platform)?.handle.replace(/^@/, '') || name;
  const face = <i className="av f">{name.slice(0, 1).toUpperCase()}</i>;
  const text = captionOf(version);
  /** A vertical video folds its caption away, as the apps do; opening it shows every line that goes out. */
  const [unfolded, setUnfolded] = useState(false);
  const folds = text.length > 70 || text.includes('\n');
  const shape = PIXELS[aspectOf(project.data, draft.data)];
  const places = placesOf(draft.data).filter((p) => p.kind === 'picture');

  if (draft.data.video) {
    const tall = shape.h > shape.w;
    return (
      <div className={tall ? 'ttm' : 'lim wide'}>
        {!tall && <div className="ih3">{face}<div><b>{name}</b><small>{account?.data.role ?? PLATFORM_LABEL[project.data.platform]}</small></div></div>}
        <div className="lbv" style={tall ? undefined : { aspectRatio: `${shape.w} / ${shape.h}` }}><Player version={version} draft={draft} seek={seek} onTime={onTime} /></div>
        {tall ? (
          <div className={unfolded ? 'ttc unfolded' : 'ttc'}>
            <b>{handle}</b><span>{text}</span>
            {folds && <button type="button" className="ttc-more" aria-expanded={unfolded} onClick={() => setUnfolded(!unfolded)}>{unfolded ? 'Less' : 'More'}</button>}
          </div>
        ) : <div className="lt2">{text}</div>}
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

/** Shown as the piece's Final step rather than over the canvas: how to turn to another version there. */
type Inline = { pick: (versionId: string) => void };

/** The line an AI person owes whoever watches. It goes out with the post. Where one is surely shown it is
 * written before approval; where one only may be (`maybe`), the person writes it or says nobody here is. */
function AiLine({ version, workspaceId, noun, locked, required, maybe }: { version: Version; workspaceId: string; noun: string; locked: boolean; required: boolean; maybe: { key: string; quote: string } | undefined }) {
  const usual = `The person in this ${noun} was made with AI.`;
  const [line, setLine] = useState(version.data.aiLine || usual);
  const [editing, setEditing] = useState(false);
  /** A line that isn't owed can be taken off again. */
  const removable = Boolean(version.data.aiLine) && !required;
  const save = (e: FormEvent) => {
    e.preventDefault();
    void op('version_disclose', { versionId: version.id, line }, workspaceId).then(() => { setEditing(false); if (!line.trim()) setLine(usual); }).catch(failed);
  };
  const nobody = () => void op('flag_wave', { projectId: version.data.projectId, key: maybe!.key, quote: maybe!.quote }, workspaceId).catch(failed);
  if (version.data.aiLine && !editing) {
    return (
      <div className="lb-warn lb-disc" role="note">
        <b>Goes out with the post</b>{version.data.aiLine}
        {!locked && <button type="button" className="btn sm" onClick={() => setEditing(true)}>Change</button>}
      </div>
    );
  }
  return (
    <form className="lb-warn lb-disc" onSubmit={save}>
      <b>{maybe ? 'Is a person here made with AI?' : 'A person made with AI'}</b>{maybe ? 'If so, say it in a line that goes out with the post, and turn on the platform’s AI label.' : 'This line goes out with the post. Turn on the platform’s AI label too.'}
      <textarea className="nin" rows={2} value={line} onChange={(e) => setLine(e.target.value)} maxLength={300} aria-label="Line saying a person was made with AI" />
      <div className="lb-ask">
        {maybe && <button type="button" className="btn sm" onClick={nobody}>No, nobody is</button>}
        <button className="btn sm" disabled={!line.trim() && !removable}>{!line.trim() && removable ? 'Take it off' : version.data.aiLine ? 'Save the line' : 'Add the line'}</button>
      </div>
    </form>
  );
}

export function Open({ workspace, project, drafts, versions, version, draft, inline }: Props & { version: Version; draft: Draft; inline?: Inline }) {
  const waiting = useWaiting(workspace.id);
  const drawing = useDrawing(workspace.id);
  const state = stateOf(version, draft, project, waiting.has(version.id), drawing.has(version.id));
  // A piece that went out is finished, whether or not a final was ever picked for it.
  const posted = pieceSlot(useDocs('slot', workspace.id), project.id)?.data.status === 'posted';
  const done = state === 'final' || posted;
  const docs = useStudio((s) => s.docs);
  const media = useStudio((s) => s.media);
  const [choice] = useChoice(workspace.id, `project:${project.id}`);
  const pickFinal = useFinal(workspace.id, project.id);
  const [slide, setSlide] = useState(0);
  const [touched, setTouched] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [remark, setRemark] = useState('');
  const [anyway, setAnyway] = useState(false);
  const [seek, setSeek] = useState<Seek>({ place: '' });
  const moment = useRef({ t: 0, place: CUT });
  const [shownAt, setShownAt] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const post = useRef<HTMLDivElement>(null);
  const at = versions.findIndex((v) => v.id === version.id);
  const turn = (versionId: string) => (inline ? inline.pick(versionId) : preview(project.id, versionId));
  const go = (n: number) => { const next = versions[n]; if (next) turn(next.id); };
  const slides = draft.data.video ? 0 : draft.data.frames.length;
  /** Back to the canvas, where whatever was just asked for lands. */
  const close = () => (inline ? goTo(project.id, draft.id) : preview(project.id, null));

  /** Turns the post to a slide, or stops the video on a shot. */
  const turnTo = (place: string) => {
    if (draft.data.video) return setSeek({ place });
    const i = draft.data.frames.findIndex((f) => f.id === place);
    if (i >= 0) { setTouched(true); setSlide(i); }
  };
  useEffect(() => { setSlide(0); setTouched(false); setLeaving(false); setRemark(''); setAnyway(false); turnTo(focusOf(project.id)); }, [version.id]);
  // Slides turn by themselves until the person takes over.
  useEffect(() => {
    if (slides < 2 || touched) return;
    const turn = setInterval(() => setSlide((n) => (n + 1) % slides), 3200);
    return () => clearInterval(turn);
  }, [slides, touched, version.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Escape' && !inline) close();
      else if (e.key === 'Escape') return;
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
  const cut = hasEdit(draft) ? cutState(draft.data, version.data) : 'whole';
  const stale = !done && cut === 'behind';
  // A video made of shots is posted as one file.
  const unjoined = hasEdit(draft) && !done && cut === 'none' && !missing.length;
  const stills = done ? [] : stillShots(draft.data, version.data, (m) => media.get(m)?.mime);
  const joining = useJoin(version);
  const behind = done ? [] : behindWords(draft.data, version.data);
  const drawn = drawnForPhoto(draft.data, version.data);
  const blanks = done ? [] : postedGaps(draft.data, version.data).all;
  const photos = useDocs('startPhoto', workspace.id);
  const cast = useDocs('libraryItem', workspace.id);
  const presenter = aiPerson(draft.data, version.data, photos, cast);
  const setups = useDocs('screenDemo', workspace.id).filter((d) => d.data.draftId === draft.id && overlayBehind(d.data));
  /** The first shot still showing a screen overlay from before a change. */
  const oldOverlay = done ? 0 : 1 + (draft.data.video?.shots ?? []).findIndex((s) => s.screen && setups.some((d) => d.data.shotId === s.id && d.data.result === slotOf(version.data, s.id)?.media));
  const unsaid = !done && Boolean(presenter) && !version.data.aiLine.trim();
  /** Footage that may show a person made with AI, though nothing says for certain. */
  const maybe = done || presenter || version.data.aiLine ? undefined : pictureTells(draft.data, version.data, photos, cast).find((t) => t.key.startsWith('disclose:') && !project.data.waved.some((w) => w.key === t.key));
  const checks = useChecks(project, draft, version, unsaid || Boolean(maybe));
  /** What the server will not let through. */
  const owed = oldOverlay ? `It can be approved once the screen recording on shot ${oldOverlay} is laid again.` : stale ? 'It can be approved once the video is joined again.' : blanks.length ? 'It can be approved once the blanks are filled in.' : unsaid ? 'It can be approved once the AI line is written.' : maybe ? 'It can be approved once you say whether anyone here is made with AI.' : '';
  const numbered = (of: Array<{ number: number }>) => (of.length === 1 ? `Slide ${of[0]!.number}` : of.length === slides ? 'Every slide' : `Slides ${of.map((s) => s.number).join(', ')}`);
  /** What is worth a second press before this is made the final. */
  const doubt = behind.length ? { why: `${numbered(behind)} still ${behind.length === 1 ? 'shows' : 'show'} the old words.`, pick: 'with the old words' }
    : checks.look?.data.status === 'looking' ? { why: 'A fresh reader is still looking.', pick: 'without waiting' }
    : checks.open ? { why: `${checks.open === 1 ? 'Something is' : `${checks.open} things are`} still flagged above.`, pick: 'anyway' }
    : null;
  /** A new version with just these places made again. */
  const remake = (of: Array<{ frameId: string }>, instruction: string) => { void makeMedia(draft, choice, { from: version.id, places: of.map((s) => s.frameId), instruction }); close(); };
  const pictures = draft.data.video ? [] : placesOf(draft.data).filter((p) => p.kind === 'picture');
  const onSlide = pictures[Math.min(slide, pictures.length - 1)];
  const remarking = draft.data.video ? `at ${shownAt.toFixed(1)}s` : pictures.length > 1 ? `on slide ${Math.min(slide, pictures.length - 1) + 1}` : 'on the picture';
  const items = version.data.items.filter((i) => i.media);
  const sheets = [...new Set(items.flatMap((i) => i.refIds))].flatMap((id) => (docs.get(id) as Doc<'libraryItem'> | undefined)?.data.name ?? []);
  // Said in plain words, also for versions made before the studio translated tool names.
  const tools = madeWithWords([...items.map((i) => (i.own ? 'Your own files' : i.tool)), ...version.data.madeWith]);
  const text = captionOf(version);
  const name = `${project.data.title.slice(0, 60).replace(/[^\w -]+/g, '')} ${version.data.label}`.trim();
  const edit = () => { void showVersion(version); if (!inline) preview(project.id, null); goTo(project.id, hasEdit(draft) ? editOf(draft.id) : draft.id); };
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
    <div className={`lb on${inline ? ' inline' : ''}`} {...(inline ? { role: 'region' } : { role: 'dialog', 'aria-modal': true })} aria-label={inline ? 'Final' : `Version ${version.data.label}`}>
      {!inline && <div className="lb-sc" onClick={close} />}
      <div className="lb-st" ref={stage} onClick={(e) => { if (!inline && e.target === e.currentTarget) close(); }}>
        {!inline && <button type="button" className="lb-x" onClick={close} aria-label="Close"><Icon svg={IC.x} /></button>}
        <span className="lb-lab">{PLATFORM_LABEL[project.data.platform]} · {FORMAT_LABEL[project.data.format]} · as it will look</span>
        <button type="button" className="lb-nv l" disabled={at <= 0} onClick={() => go(at - 1)} aria-label="Earlier version"><Icon svg={IC.al} /></button>
        <div className="lb-in" ref={post} onPointerDown={() => setTouched(true)}>
          <Post workspace={workspace} project={project} draft={draft} version={version} slide={slide} setSlide={(n) => { setTouched(true); setSlide(n); }} seek={seek}
            onTime={(t, place) => { moment.current = { t, place }; setShownAt(t); }} />
        </div>
        <button type="button" className="lb-nv r" disabled={at >= versions.length - 1} onClick={() => go(at + 1)} aria-label="Later version"><Icon svg={IC.ar} /></button>
      </div>
      <aside className="lb-side">
        <section className="in-sec">
          <div className="in-k"><span>Version {version.data.label} · {at + 1} of {versions.length}</span></div>
          <h3>{posted ? 'Posted' : stateWords(state, version, draft)}</h3>
          {version.data.note && <p>{version.data.note}</p>}
          {missing.length > 0 && state !== 'making' && <p>Still empty: {missing.map((p) => p.label.toLowerCase()).join(', ')}.</p>}
        </section>
        {versions.length > 1 && section('All versions', (
          <div className="lb-th">
            {versions.map((v) => {
              const own = drafts.find((d) => d.id === v.data.draftId);
              const first = own ? shownFiles(v, own)[0] : undefined;
              const film = first && media.get(first)?.mime.startsWith('video/');
              return <button type="button" key={v.id} className={v.id === version.id ? 'on' : ''} onClick={() => turn(v.id)} title={v.data.label}>
                {first ? (film ? <video src={`/media/${first}`} muted preload="metadata" /> : <img src={`/media/${first}`} alt="" />) : null}<span>{v.data.label}</span>
              </button>;
            })}
          </div>
        ), true)}
        {version.data.disclosure && <p className="lb-warn" role="note"><b>Before you post</b>{version.data.disclosure}</p>}
        {(version.data.aiLine || (presenter && !done) || maybe) && !missing.length && state !== 'making' && <AiLine key={`say-${version.id}`} version={version} workspaceId={workspace.id} noun={draft.data.video ? 'video' : 'post'} locked={done} required={Boolean(presenter)} maybe={maybe} />}
        {behind.length > 0 && (
          <div className="lb-warn" role="note"><b>Old words in the picture</b>{numbered(behind)} {behind.length === 1 ? 'was' : 'were'} drawn before the words changed.
            <button type="button" className="btn sm" disabled={!choice.provider || state === 'making'} onClick={() => remake(behind, 'The words changed. Make these again with the draft’s words and change nothing else.')}>Make {behind.length === 1 ? `slide ${behind[0]!.number}` : 'them'} again</button>
          </div>
        )}
        {stale && (
          <div className="lb-warn" role="note"><b>Changed since it was joined</b>This video doesn’t have your latest changes.
            <button type="button" className="btn sm" disabled={state === 'making'} onClick={() => void join(version)}>{joining.running !== null ? `Joining · ${joining.running}%` : 'Join again'}</button>
          </div>
        )}
        {blanks.length > 0 && (
          <div className="lb-warn" role="note"><b>Blanks still in it</b>{blanks.slice(0, 4).join(', ')}{blanks.length > 4 ? ` and ${blanks.length - 4} more` : ''}
            <button type="button" className="btn sm" onClick={edit}>Fill them in</button>
          </div>
        )}
        {stills.length > 0 && (
          <div className="lb-warn" role="note"><b>Still pictures, not footage</b>{stillWords(stills, draft.data.video!.shots.length)}
            <button type="button" className="btn sm" disabled={!choice.provider || state === 'making'} onClick={() => { void makeMedia(draft, choice, { versionId: version.id, places: stills.map((s) => s.id), moving: true }); edit(); }}>Make {stills.length === 1 ? 'it' : 'them'} move</button>
          </div>
        )}
        {drawn.length > 0 && !done && (
          <div className="lb-warn" role="note"><b>Drawn, not photographed</b>{numbered(drawn)} {drawn.length === 1 ? 'was' : 'were'} planned as {drawn.length === 1 ? 'a photograph' : 'photographs'}. Check the words don’t say otherwise.
            <button type="button" className="btn sm" disabled={!choice.provider || state === 'making'} onClick={() => remake(drawn, 'Make these as photographs, as their picture notes describe.')}>Make {drawn.length === 1 ? 'it' : 'them'} as {drawn.length === 1 ? 'a photograph' : 'photographs'}</button>
          </div>
        )}
        {!missing.length && state !== 'making' && (
          <Checks key={version.id} boxed={unsaid || Boolean(maybe)} project={project} draft={draft} version={version} lookable={!unjoined} notYet="Join the shots into one video first." onSent={close} settled={done} out={posted} onPick={turnTo} />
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
        {(files.length > 0 || text || !inline) && (
          <section className="in-sec lb-also">
            <div className="tries">
              {!done && (leaving
                ? <span className="part-ask"><button type="button" className="lk" onClick={() => setLeaving(false)}>Keep it</button><button type="button" className="btn sm" onClick={() => void op('version_remove', { id: version.id }, workspace.id).then(close).catch(failed)}>Remove {version.data.label}</button></span>
                : <button type="button" className="lk lb-rm" onClick={() => setLeaving(true)}>Remove this version</button>)}
              {files.length > 0 && <button type="button" className="btn sm" onClick={() => download(files, name, (id) => media.get(id)?.mime ?? '')}><Icon svg={IC.dl} />{files.length > 1 ? `Download ${files.length} files` : 'Download'}</button>}
              {text && <button type="button" className="btn sm" onClick={() => void copy(text, blanks.length ? 'Copied. It still has blanks to fill in.' : 'Copied the caption')}><Icon svg={IC.copy} />{blanks.length ? 'Copy draft caption' : 'Copy caption'}</button>}
              {!inline && done && <button type="button" className="btn sm" onClick={edit}>{hasEdit(draft) ? 'Open the edit' : 'Edit on canvas'}</button>}
            </div>
          </section>
        )}
        <div className="lb-foot">
          {done ? (
            <Approved project={project} workspace={workspace} brief={Boolean(inline)} onReopen={state === 'final' && !posted ? () => void pickFinal({ versionId: null }) : undefined} />
          ) : (
            <>
              <p role={anyway ? 'alert' : undefined}>{missing.length ? 'It can be approved once nothing is empty.' : unjoined ? (joining.error || 'Join the shots into one video, then approve it.') : owed ? owed : anyway && doubt ? `${doubt.why} Press again to approve it anyway.` : 'Approving it finishes the piece, ready to schedule.'}</p>
              <div className="tries">
                <button type="button" className="btn sm" onClick={edit}>{hasEdit(draft) ? 'Open the edit' : 'Edit on canvas'}</button>
                {unjoined
                  ? <button type="button" className="btn sm pri" disabled={state === 'making'} onClick={() => void join(version)}>{joining.running !== null ? `Joining · ${joining.running}%` : 'Join the video'}</button>
                  : <button type="button" className="btn sm pri" disabled={missing.length > 0 || state === 'making' || Boolean(owed)} onClick={() => (doubt && !anyway ? setAnyway(true) : void pickFinal({ versionId: version.id }))}><Icon svg={IC.ok} />{anyway && doubt ? `Approve ${version.data.label} ${doubt.pick}` : `Approve ${version.data.label} as final`}</button>}
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
