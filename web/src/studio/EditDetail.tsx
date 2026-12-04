// Beside the edit: the shot picked on the time line, or the video as a whole.
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { missingRecordings } from '@studio/shared/production';
import type { Doc } from '@studio/shared/domain';
import { FRAMINGS, WORD_PLACES } from '@studio/shared/domain';
import { cutSettings, cutState, gapsIn, shotMedia, slotOf, unfilledShots } from '@studio/shared/media';
import { useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { bring, changeEdit, clockWords, headOf, join, putMedia, setHead, useHead, useJoin } from './edit.ts';
import { Said } from './CommentPop.tsx';
import { Arriving } from './Place.tsx';
import { PersonStart, ScreenSteps } from './Screen.tsx';
import { useShotTimes } from './Preview.tsx';
import { ShotSource, useExcerptIssues } from './Production.tsx';
import { makeMedia, preview, stateOf, useDrawing, useWaiting } from './versions.ts';
import { track } from './send.ts';

type Version = Doc<'version'>;
type Draft = Doc<'draft'>;
type Props = { project: Doc<'project'>; draft: Draft; version: Version };

const FRAMING = { fill: 'Fill', close: 'Closer', whole: 'Whole' } as const;
const PLACE = { top: 'Top', middle: 'Middle', bottom: 'Bottom', off: 'Hidden' } as const;
const round = (n: number) => Math.round(n * 10) / 10;

function Chips<T extends string>({ all, names, value, onPick, disabled }: { all: readonly T[]; names: Record<T, string>; value: T; onPick: (v: T) => void; disabled: boolean }) {
  return <div className="reasons flush">{all.map((v) => <button type="button" key={v} className={`chip${v === value ? ' on' : ''}`} aria-pressed={v === value} disabled={disabled} onClick={() => onPick(v)}>{names[v]}</button>)}</div>;
}

function Steps({ value, unit, less, more, onLess, onMore, disabled, atMost }: { value: number; unit: string; less: string; more: string; onLess: () => void; onMore: () => void; disabled: boolean; atMost?: boolean }) {
  return (
    <div className="stp">
      <button type="button" onClick={onLess} disabled={disabled} aria-label={less}>−</button>
      <b>{value.toFixed(1)} {unit}</b>
      <button type="button" onClick={onMore} disabled={disabled || atMost} aria-label={more}>+</button>
    </div>
  );
}

/** One line of words, saved when the person leaves it or presses Enter. */
function Line({ value, onSave, label, placeholder, disabled }: { value: string; onSave: (v: string) => void; label: string; placeholder: string; disabled: boolean }) {
  const [text, setText] = useState(value);
  const [typing, setTyping] = useState(false);
  useEffect(() => { if (!typing) setText(value); }, [value, typing]);
  const done = () => { setTyping(false); if (text !== value) onSave(text); };
  return <input className="nin" value={text} maxLength={300} disabled={disabled} aria-label={label} placeholder={placeholder} onFocus={() => setTyping(true)} onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

function Sound({ name, onRemove, add, onAdd, disabled }: { name: string | null; onRemove: () => void; add: string; onAdd: (media: string) => unknown; disabled: boolean }) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="esound">
      {name && <span title={name}>{name}</span>}
      {!disabled && <button type="button" className="btn sm" onClick={() => file.current?.click()}>{name ? 'Change' : add}</button>}
      {!disabled && name && <button type="button" className="lk" onClick={onRemove}>Remove</button>}
      <input ref={file} type="file" accept="audio/*" hidden onChange={(e) => { void bring(e.target.files?.[0], onAdd); e.target.value = ''; }} />
    </div>
  );
}

type PartProps = Props & { shotId: string; number: number; start: number; runs: number; from: number; wanted: number; busy: boolean };

/** A clip that goes wrong part way: keep what comes before, either by ending there or by remaking the rest. */
function PartWay({ project, version, shotId, number, start, runs, from, wanted, busy }: PartProps) {
  const [choice] = useChoice(project.workspaceId!, `project:${project.id}`);
  const playing = useHead(version.id, (h) => h.playing);
  const into = useHead(version.id, (h) => Math.round((h.t - start) * 10) / 10);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const inside = !playing && into >= 0.3 && into <= runs - 0.2;
  const end = () => void changeEdit(version, { shot: { id: shotId, seconds: into } }).then(() => toast(`Shot ${number} now ends at ${into.toFixed(1)} s`));
  // A fault right at the start is cut off the front.
  const begin = () => void changeEdit(version, { shot: { id: shotId, from: round(from + into), seconds: round(runs - into) } }).then(() => toast(`Shot ${number} now starts ${into.toFixed(1)} s later`));
  const remake = (e: FormEvent) => {
    e.preventDefault();
    setSending(true);
    op<Version & Version['data']>('version_patch', { versionId: version.id, shotId, at: round(from + into), note: note.trim(), provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, project.workspaceId!)
      .then(() => toast('Asked. You see the price before anything is made.')).catch(failed).finally(() => setSending(false));
  };
  return (
    <section className="in-sec">
      <h4>Goes wrong part way?</h4>
      {!inside ? <p>Pause where it goes wrong, and keep what comes before.</p> : (
        <form className="part-way" onSubmit={remake}>
          <p>Good up to <b>{into.toFixed(1)} s</b> into this shot.</p>
          <input className="nin" value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} placeholder="What goes wrong (optional)" aria-label="What goes wrong" />
          <div className="row2">
            <button type="button" className="btn" onClick={end}>End it there</button>
            <button className="btn" disabled={!choice.provider || busy || sending}>Remake the rest</button>
          </div>
          <p className="said">Ending it there is free. Remaking keeps the first {into.toFixed(1)} s and makes only the other {Math.max(0.2, wanted - into).toFixed(1)} s; you see the price first.</p>
          {runs - into >= 0.5 && <button type="button" className="lk" onClick={begin}>Or the start is what’s wrong: begin here</button>}
        </form>
      )}
    </section>
  );
}

/** The comments on moments of this version, oldest first. */
const useRemarks = (version: Version) => useDocs('comment', version.workspaceId!)
  .filter((c) => c.data.anchor.kind === 'time' && c.data.anchor.versionId === version.id)
  .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

function Remark({ project, comment }: { project: Doc<'project'>; comment: Doc<'comment'> }) {
  const workspace = useStudio((s) => s.docs.get(project.workspaceId!) as Doc<'workspace'>);
  return (
    <div className="eremark">
      <Said workspace={workspace} messages={comment.data.messages} />
      {comment.data.resolved
        ? <small>Done</small>
        : <button type="button" className="lk" onClick={() => void op('comment_resolve', { commentId: comment.id, resolved: true }, project.workspaceId!).catch(failed)}>Resolve</button>}
    </div>
  );
}

function ShotDetail({ project, draft, version, shotId, locked, busy }: Props & { shotId: string; locked: boolean; busy: boolean }) {
  const media = useStudio((s) => s.media);
  const [choice] = useChoice(project.workspaceId!, `project:${project.id}`);
  const times = useShotTimes(draft, version);
  const video = draft.data.video!;
  const index = video.shots.findIndex((s) => s.id === shotId);
  const shot = video.shots[index]!;
  const when = times[index]!;
  const item = slotOf(version.data, shotId);
  const excerpt = version.data.edit.excerpts[shotId];
  const sourceOnly = excerpt?.layout === 'source';
  const set = cutSettings(draft.data, version.data, shotId);
  const primary = shotMedia(version.data, shotId);
  const info = primary ? media.get(primary) : undefined;
  const clip = Boolean(info?.mime.startsWith('video/'));
  const [remark, setRemark] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const remarks = useRemarks(version).filter((c) => c.data.anchor.targetId === shotId);
  // A reply carries on an open comment; once that is dealt with, the next remark starts its own.
  const talking = remarks.filter((c) => !c.data.resolved).at(-1);
  const change = (patch: Record<string, unknown>) => void changeEdit(version, { shot: { id: shotId, ...patch } });
  const onScreen = version.data.reviewOf ? item?.headline ?? shot.onScreen : shot.onScreen;
  const words = (text: string) => void track(version.data.reviewOf
    ? op('version_put', { versionId: version.id, place: shotId, headline: text }, draft.workspaceId)
    : op('draft_save', { id: draft.id, rev: draft.rev, draft: { video: { ...video, shots: video.shots.map((s) => (s.id === shotId ? { ...s, onScreen: text } : s)) } } }, draft.workspaceId)).catch(failed);
  const say = (e: FormEvent) => {
    e.preventDefault();
    if (!remark.trim()) return;
    const head = headOf(version.id).t;
    const t = round(head >= when.start && head < when.start + when.length ? head : when.start);
    op('comment_ask', {
      projectId: project.id, commentId: talking?.id, anchor: talking ? undefined : { kind: 'time', targetId: shotId, x: null, y: null, t, versionId: version.id },
      about: `shot ${index + 1} of ${version.data.label}, at ${t}s`, text: remark.trim(),
      provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined,
    }, project.workspaceId).then(() => { setRemark(''); toast('Sent. The answer shows with the shot.'); }).catch(failed);
  };
  const newTake = () => void makeMedia(draft, choice, { versionId: version.id, places: [shotId], instruction: `A ${clip ? 'whole new take' : 'new take'} of shot ${index + 1}, different from the one there now.`, moving: clip });
  const full = clip && info?.durationSec ? info.durationSec - set.from : null;
  const runs = full === null ? set.seconds : Math.min(set.seconds, full);
  const sound = set.sound ? media.get(set.sound) : undefined;
  return (
    <>
      <section className="in-sec">
        <div className="in-k"><span>Shot {index + 1} of {video.shots.length}</span><button type="button" className="lk" onClick={() => setHead(version.id, { shot: '' })}>Back to the video</button></div>
        <h3>{shot.part || `Shot ${index + 1}`}</h3>
        <p>{shot.sees}</p>
        <p>{clockWords(when.start)} to {clockWords(when.start + when.length)} · {sourceOnly ? 'source clip' : excerpt ? 'source and host' : item?.media ? (clip ? `clip, ${info?.durationSec?.toFixed(1) ?? '?'} s long` : 'still picture') : 'nothing in it yet'}</p>
        {shot.camera && <p>{shot.camera}</p>}
      </section>
      <ShotSource key={shotId} draft={draft} version={version} shot={shot} title={shot.part || `shot ${index + 1}`} locked={locked} />
      <section className="in-sec">
        <h4>Words on screen</h4>
        <Line value={onScreen} onSave={words} label="Words on screen" placeholder="Nothing on screen" disabled={locked} />
        {onScreen && <Chips all={WORD_PLACES} names={PLACE} value={set.words} onPick={(v) => change({ words: v })} disabled={locked} />}
        {!locked && set.words !== 'off' && gapsIn(onScreen).length > 0 && <p className="egap">Put the real thing in place of {gapsIn(onScreen).join(' and ')}.</p>}
      </section>
      {!sourceOnly && <section className="in-sec">
        <h4>Length</h4>
        {excerpt ? <p>The source in and out points set this shot’s length.</p> :
          <Steps value={runs} unit="s" less="Shorter" more="Longer" disabled={locked} atMost={full !== null && runs >= full - 0.05} onLess={() => change({ seconds: Math.max(0.5, round(runs - 0.5)) })} onMore={() => change({ seconds: Math.min(120, round(runs + 0.5)) })} />}
        {!excerpt && full !== null && set.seconds >= full - 0.05 && <p>That is all the clip has from where it starts.</p>}
        {clip && (
          <>
            <h4 className="sub-h">{excerpt ? 'Host starts at' : 'Starts, into the clip'}</h4>
            <Steps value={set.from} unit="s" less="Start earlier" more="Start later" disabled={locked} onLess={() => change({ from: Math.max(0, round(set.from - 0.5)) })} onMore={() => change({ from: round(Math.min(Math.max(0, (info?.durationSec ?? 600) - 0.5), set.from + 0.5)) })} />
          </>
        )}
      </section>}
      {!excerpt && <ScreenSteps project={project} draft={draft} version={version} shotId={shotId} number={index + 1} locked={locked} busy={busy} start={when.start} from={set.from} wanted={set.seconds} />}
      {!excerpt && !shot.screen && (item?.start || video.style === 'ugc') && <PersonStart project={project} draft={draft} version={version} shotId={shotId} number={index + 1} startId={item?.start ?? null} locked={locked} busy={busy} />}
      {!excerpt && clip && !locked && <PartWay project={project} draft={draft} version={version} shotId={shotId} number={index + 1} start={when.start} runs={runs} from={set.from} wanted={set.seconds} busy={busy} />}
      {!sourceOnly && <section className="in-sec">
        <h4>{excerpt ? 'Host framing' : 'Framing'}</h4>
        <Chips all={FRAMINGS} names={FRAMING} value={set.framing} onPick={(v) => change({ framing: v })} disabled={locked} />
        {item?.media && !clip && <Chips all={['drift', 'hold'] as const} names={{ drift: 'Drifts in', hold: 'Holds still' }} value={set.push ? 'drift' : 'hold'} onPick={(v) => change({ push: v === 'drift' })} disabled={locked} />}
      </section>}
      <section className="in-sec">
        <h4>Sound with this shot</h4>
        {clip && !excerpt && <Chips all={['on', 'off'] as const} names={{ on: 'Clip’s own sound', off: 'Muted' }} value={set.keepSound ? 'on' : 'off'} onPick={(v) => change({ keepSound: v === 'on' })} disabled={locked} />}
        <Sound name={sound?.name ?? null} add="Add a voice line or sound" disabled={locked} onAdd={(m) => changeEdit(version, { shot: { id: shotId, sound: m } })} onRemove={() => change({ sound: null })} />
        {shot.voice && <p className="said">Planned voice: “{shot.voice}”</p>}
      </section>
      {locked && remarks.length > 0 && <section className="in-sec"><h4>Comments</h4>{remarks.map((c) => <Remark key={c.id} project={project} comment={c} />)}</section>}
      {!locked && (
        <section className="in-sec">
          <h4>This shot</h4>
          {remarks.map((c) => <Remark key={c.id} project={project} comment={c} />)}
          <form className="gen-f flush" onSubmit={say}>
            <input className="nin" value={remark} onChange={(e) => setRemark(e.target.value)} maxLength={1000} placeholder={talking ? 'Reply' : 'Say what should change'} aria-label="What should change in this shot" />
            <button className="btn sm" disabled={!choice.provider || !remark.trim()}>Send</button>
          </form>
          {!excerpt && !shot.excerpt && <div className="in-act">
            <div className="row2">
              {!shot.screen && <button type="button" className="btn" disabled={!choice.provider || busy} onClick={newTake} title={clip ? 'Makes the whole clip again; you see the price first. To keep the good part, pause where it goes wrong.' : undefined}><Icon svg={IC.rewrite} />{clip ? 'Whole new take' : item?.media ? 'New take' : 'Make it'}</button>}
              <button type="button" className="btn" onClick={() => file.current?.click()}>Use my file</button>
            </div>
            <input ref={file} type="file" accept="image/*,video/*" hidden onChange={(e) => { void bring(e.target.files?.[0], (m) => putMedia(version, shotId, m)); e.target.value = ''; }} />
          </div>}
        </section>
      )}
      {!excerpt && item && item.earlier.length > 0 && !locked && (
        <section className="in-sec">
          <h4>Earlier takes<span>{item.earlier.length}</span></h4>
          <div className="agrid">{[...item.earlier].reverse().map((m) => <button type="button" key={m} className="take" onClick={() => void putMedia(version, shotId, m)} aria-label="Use this take"><Arriving media={m} /></button>)}</div>
        </section>
      )}
    </>
  );
}

function WholeDetail({ draft, version, locked, busy, project }: Props & { locked: boolean; busy: boolean }) {
  const media = useStudio((s) => s.media);
  const times = useShotTimes(draft, version);
  const state = cutState(draft.data, version.data);
  const joining = useJoin(version);
  const empty = unfilledShots(draft.data, version.data);
  const sourceIssues = useExcerptIssues(draft, version);
  const { edit } = version.data;
  const cut = slotOf(version.data, 'cut');
  const remarks = useRemarks(version).filter((c) => !c.data.resolved);
  const shots = draft.data.video!.shots;
  const looking = useHead(version.id, (h) => h.look);
  const [volume, setVolume] = useState<number | null>(null);
  const says = joining.running !== null ? `Joining · ${joining.running}%`
    : empty.length ? `${empty.length === 1 ? '1 shot is' : `${empty.length} shots are`} still empty`
    : state === 'current' ? 'Joined and up to date'
    : state === 'behind' ? 'Changed since it was joined'
    : state === 'whole' ? 'Another finished file is in place'
    : 'Ready to join';
  const level = () => { if (volume !== null) void changeEdit(version, { musicVolume: volume }); setVolume(null); };
  return (
    <>
      <section className="in-sec">
        <div className="in-k"><span>The edit of {version.data.label}</span></div>
        <h3>{says}</h3>
        <p>{locked ? 'This version is the final, so its edit is kept as it is.' : state === 'whole' ? 'It is what plays as the finished video. Joining the shots takes its place, and it moves to the earlier cuts.' : 'Pick a shot on the time line to trim, frame or reword it. Drag a file onto a shot to swap it.'}</p>
        <div className="in-act">
          {!locked && state !== 'whole' && missingRecordings(draft.data, version.data).length > 0 && <p className="prod-warning">Choose the requested takes in Recordings before joining.</p>}
          {!locked && sourceIssues.map((issue) => <button key={issue.shotId} type="button" className="btn sm wide" onClick={() => setHead(version.id, { shot: issue.shotId, t: times.find((time) => time.id === issue.shotId)?.start ?? 0, playing: false })}>{issue.message}</button>)}
          {!locked && state !== 'current' && <button type="button" className="btn pri wide" disabled={empty.length > 0 || joining.running !== null || busy || sourceIssues.length > 0 || missingRecordings(draft.data, version.data).length > 0} onClick={() => void join(version)}>{state === 'behind' ? 'Join again' : state === 'whole' ? 'Join the shots instead' : 'Join the video'}</button>}
          {cut?.media && <button type="button" className={`btn wide${state === 'current' ? ' pri' : ''}`} onClick={() => preview(project.id, version.id)}>See it as a post</button>}
        </div>
      </section>
      {remarks.length > 0 && (
        <section className="in-sec">
          <h4>Comments<span>{remarks.length}</span></h4>
          {remarks.map((c) => {
            const at = shots.findIndex((s) => s.id === c.data.anchor.targetId);
            const sound = c.data.anchor.targetId === 'music' || c.data.anchor.targetId === 'voice' ? c.data.anchor.targetId : '';
            if (at < 0) return <div key={c.id}>{sound && <p className="said">On the {sound} at {clockWords(c.data.anchor.t ?? 0)}</p>}<Remark project={project} comment={c} /></div>;
            const last = c.data.messages.at(-1);
            return (
              <button type="button" key={c.id} className="eremark-go" onClick={() => setHead(version.id, { shot: shots[at]!.id, playing: false, t: c.data.anchor.t ?? 0 })}>
                <b>Shot {at + 1}{last?.by === 'agent' ? ' · answered' : ''}</b><span>{last?.text}</span>
              </button>
            );
          })}
        </section>
      )}
      <section className="in-sec">
        <h4>Music</h4>
        <Sound name={edit.music ? media.get(edit.music)?.name ?? 'Music' : null} add="Add music" disabled={locked} onAdd={(m) => changeEdit(version, { music: m })} onRemove={() => void changeEdit(version, { music: null })} />
        {edit.music && !locked && (
          <label className="evol"><span>Loudness</span>
            <input type="range" min={0} max={1} step={0.05} value={volume ?? edit.musicVolume} onChange={(e) => setVolume(Number(e.target.value))} onPointerUp={level} onKeyUp={level} onBlur={level} />
            <em>{Math.round((volume ?? edit.musicVolume) * 100)}%</em>
          </label>
        )}
        {draft.data.video!.music && <p className="said">The draft asks for: {draft.data.video!.music}</p>}
      </section>
      <section className="in-sec">
        <h4>Voice over the whole video</h4>
        <Sound name={edit.voice ? media.get(edit.voice)?.name ?? 'Voice' : null} add="Add a recording" disabled={locked} onAdd={(m) => changeEdit(version, { voice: m })} onRemove={() => void changeEdit(version, { voice: null })} />
      </section>
      {cut && cut.earlier.length > 0 && (
        <section className="in-sec">
          <h4>Earlier cuts<span>{cut.earlier.length}</span></h4>
          <div className="agrid">{[...cut.earlier].reverse().map((m) => <button type="button" key={m} className="take" aria-pressed={looking === m} onClick={() => setHead(version.id, { look: m, t: 0, playing: true })} aria-label="Watch this earlier cut"><Arriving media={m} /></button>)}</div>
        </section>
      )}
    </>
  );
}

export function EditDetail(props: Props) {
  const picked = useHead(props.version.id, (h) => h.shot);
  const waiting = useWaiting(props.project.workspaceId!);
  const drawing = useDrawing(props.project.workspaceId!);
  const state = stateOf(props.version, props.draft, props.project, waiting.has(props.version.id), drawing.has(props.version.id));
  const locked = state === 'final';
  const busy = state === 'making';
  return picked && props.draft.data.video!.shots.some((s) => s.id === picked)
    ? <ShotDetail key={`${props.version.id}${picked}`} {...props} shotId={picked} locked={locked} busy={busy} />
    : <WholeDetail key={props.version.id} {...props} locked={locked} busy={busy} />;
}
