// A shot that shows a real screen recording on a device someone is using, and the real photos pictures start from.
import { useRef, useState } from 'react';

import type { Doc } from '@studio/shared/domain';
import { DEVICES } from '@studio/shared/domain';
import { slotOf } from '@studio/shared/media';
import { DEVICE_NAMES, edgeWords, leadIn, lostWords, recordingWarning, REUSE_WORDS, screenStep } from '@studio/shared/screen';
import { useChoice } from '../lib/ask.ts';
import { op } from '../lib/api.ts';
import { useDoc, useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { bring, changeEdit, setHead } from './edit.ts';
import { makeMedia } from './versions.ts';
import '../styles/screen.css';

type Setup = Doc<'screenDemo'>;
type Settings = Setup['data']['settings'];
type Device = Setup['data']['device'];
type Props = { project: Doc<'project'>; draft: Doc<'draft'>; version: Doc<'version'>; shotId: string; number: number; locked: boolean; busy: boolean; start: number; from: number; wanted: number };

const DEFAULTS: Settings = { key: 0.5, grow: 1, light: 0.5, soft: 0.3, grain: 2, turn: null, from: 0 };
const A_DEVICE: Record<Device, string> = { phone: 'a phone', laptop: 'a laptop', desktop: 'a computer' };
const secs = (n: number) => `${n.toFixed(1)} s`;

export const useSetup = (draft: Doc<'draft'>, shotId: string): Setup | undefined =>
  useDocs('screenDemo', draft.workspaceId).find((d) => d.data.draftId === draft.id && d.data.shotId === shotId);

/** Where a start photo came from and whether it may be reused, beside what was made from it. */
export function StartedFrom({ photoId, title = 'Started from a real photo' }: { photoId: string; title?: string }) {
  const photo = useDoc('startPhoto', photoId);
  if (!photo) return null;
  const p = photo.data;
  const careful = p.reuse === 'ask' || p.reuse === 'no';
  const by = [p.author, p.site].filter(Boolean).join(' on ');
  return (
    <div className={`sfrom${careful ? ' warn' : ''}`}>
      <a className="sfrom-img" href={`/media/${p.media}`} target="_blank" rel="noreferrer" aria-label="Open the start photo"><img src={`/media/${p.media}`} alt="" draggable={false} /></a>
      <div>
        <b>{title}</b>
        <span>{REUSE_WORDS[p.reuse]}{p.licence && p.reuse !== 'own' ? ` · ${p.licence}` : ''}</span>
        {p.reuse !== 'own' && (
          <span className="sfrom-links">
            {p.url && <a href={p.url} target="_blank" rel="noreferrer noopener">{by || 'Where it came from'}</a>}
            {p.licenceUrl && <a href={p.licenceUrl} target="_blank" rel="noreferrer noopener">Licence</a>}
          </span>
        )}
        {p.reuse === 'no' && <span>Replace it before posting.</span>}
      </div>
    </div>
  );
}

/** On a finished picture: the real photo it started from, small in the corner, opening at full size. */
export function StartInset({ photoId }: { photoId: string }) {
  const photo = useDoc('startPhoto', photoId);
  if (!photo) return null;
  const p = photo.data;
  const words = `Started from a real photo. ${REUSE_WORDS[p.reuse]}${p.licence && p.reuse !== 'own' ? ` (${p.licence})` : ''}${p.author ? `, by ${p.author}` : ''}${p.site ? ` on ${p.site}` : ''}.`;
  return (
    <a className={`sinset${p.reuse === 'ask' || p.reuse === 'no' ? ' warn' : ''}`} href={p.url || `/media/${p.media}`} target="_blank" rel="noreferrer noopener" title={words} aria-label={words} onClick={(e) => e.stopPropagation()}>
      <img src={`/media/${p.media}`} alt="" draggable={false} />
      <span>{p.reuse === 'own' ? 'Your photo' : p.reuse === 'free' ? 'Real photo' : 'Check licence'}</span>
    </a>
  );
}

function Step({ n, done, now, title, children, actions }: { n: number; done: boolean; now: boolean; title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <li className={`sstep${done ? ' done' : ''}${now ? ' now' : ''}`}>
      <i aria-hidden="true">{done ? <Icon svg={IC.ok} /> : n}</i>
      <div className="sstep-b">
        <b>{title}</b>
        {children}
      </div>
      {actions && <div className="sstep-a">{actions}</div>}
    </li>
  );
}

function Slider({ label, value, min, max, step, words, onChange }: { label: string; value: number; min: number; max: number; step: number; words: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <label className="sslide">
      <span>{label}<em>{words(value)}</em></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function Adjust({ settings, onLay, onClose, busy, length }: { settings: Settings; onLay: (s: Settings) => void; onClose: () => void; busy: boolean; length: number | null }) {
  const [s, setS] = useState<Settings>(settings);
  const put = (patch: Partial<Settings>) => setS((now) => ({ ...now, ...patch }));
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <div className="sadjust">
      <Slider label="What counts as green" value={s.key} min={0} max={1} step={0.05} words={(v) => (v < 0.35 ? 'Only pure green' : v > 0.65 ? 'Any greenish' : 'Usual')} onChange={(key) => put({ key })} />
      <Slider label="Screen edge" value={s.grow} min={0} max={6} step={0.5} words={(v) => `${v.toFixed(1)} px out`} onChange={(grow) => put({ grow })} />
      <Slider label="Takes the room’s light" value={s.light} min={0} max={1} step={0.05} words={pct} onChange={(light) => put({ light })} />
      <Slider label="Softness" value={s.soft} min={0} max={2} step={0.1} words={(v) => (v < 0.2 ? 'Sharp' : v > 1 ? 'Soft' : 'A little')} onChange={(soft) => put({ soft })} />
      <Slider label="Grain" value={s.grain} min={0} max={10} step={0.5} words={(v) => (v === 0 ? 'None' : v.toFixed(1))} onChange={(grain) => put({ grain })} />
      <Slider label="Recording starts at" value={s.from} min={0} max={Math.max(s.from, length ? Math.max(0, Math.floor((length - 0.1) * 10) / 10) : 60)} step={0.1} words={secs} onChange={(from) => put({ from })} />
      <div className="sturn">
        <span>Which way up</span>
        <div className="reasons flush">
          {([null, 0, 1, 2, 3] as const).map((t) => (
            <button type="button" key={String(t)} className={`chip${s.turn === t ? ' on' : ''}`} aria-pressed={s.turn === t} onClick={() => put({ turn: t })}>{t === null ? 'Work it out' : `${t * 90}°`}</button>
          ))}
        </div>
      </div>
      <div className="sact">
        <button type="button" className="lk" onClick={() => setS(DEFAULTS)}>Usual settings</button>
        <span />
        <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
        <button type="button" className="btn sm pri" disabled={busy} onClick={() => onLay(s)}>Lay it again</button>
      </div>
    </div>
  );
}

/** The screen-recording steps for one shot: the recording, the photo, the green-screen clip, and the free overlay. */
export function ScreenSteps({ project, draft, version, shotId, number, locked, busy, start, from, wanted }: Props) {
  const ws = draft.workspaceId!;
  const media = useStudio((s) => s.media);
  const [choice] = useChoice(ws, `project:${project.id}`);
  const setup = useSetup(draft, shotId);
  const shot = draft.data.video!.shots.find((s) => s.id === shotId)!;
  const job = useDoc('job', setup?.data.jobId ?? null);
  const [adjusting, setAdjusting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [faceAsk, setFaceAsk] = useState(false);
  const recFile = useRef<HTMLInputElement>(null);
  const photoFile = useRef<HTMLInputElement>(null);
  const plateFile = useRef<HTMLInputElement>(null);
  const device = setup?.data.device ?? (shot.screen || null);
  const base = { draftId: draft.id, shotId };
  const set = (patch: Record<string, unknown>, said?: string) => op('screen_set', { ...base, ...patch }, ws).then(() => said && toast(said)).catch(failed);
  const ask = (step: 'photo' | 'plate') => op('screen_ask', { ...base, step, provider: choice.provider || undefined, model: choice.model || undefined, effort: choice.effort || undefined }, ws)
    .then(() => toast(step === 'photo' ? 'Asked. The photo shows here with where it came from.' : 'Asked. You see the price before anything is made.')).catch(failed);
  const lay = (settings?: Settings) => op('screen_lay', { ...base, settings }, ws).then(() => setAdjusting(false)).catch(failed);
  const stop = () => job && void op('job_stop', { id: job.id }, ws).then(() => toast('Stopped. The clip in the shot stays as it was.')).catch(failed);

  if (!device) {
    if (locked) return null;
    return (
      <section className="in-sec">
        <h4>Screen recording</h4>
        {!picking
          ? <p className="sline"><span>Show your app on a device someone is using.</span><button type="button" className="lk" onClick={() => setPicking(true)}>Set it up</button></p>
          : (
            <>
              <p className="sline"><span>Which device is in the shot?</span><button type="button" className="lk" onClick={() => setPicking(false)}>Cancel</button></p>
              <div className="reasons flush">{DEVICES.map((d) => <button type="button" key={d} className="chip" onClick={() => void set({ device: d })}>{DEVICE_NAMES[d]}</button>)}</div>
            </>
          )}
      </section>
    );
  }

  const d: Setup['data'] = setup?.data ?? { projectId: project.id, draftId: draft.id, shotId, device, recording: null, photoId: null, plate: null, plateBy: '', plateFrom: null, plateKeeps: 0, settings: DEFAULTS, status: '', jobId: null, result: null, versionId: null, report: null, looks: [], error: '', laid: '', laidWith: null };
  const step = screenStep(d, { job: job?.data ?? null });
  const rec = d.recording ? media.get(d.recording) : undefined;
  const plate = d.plate ? media.get(d.plate) : undefined;
  const lost = d.report?.lost ?? [];
  const edges = d.report?.edges ?? [];
  const asking = !choice.provider;
  const misfit = recordingWarning(device, rec);
  const seek = (t: number) => setHead(version.id, { t: Math.max(start, start + t - from), playing: false });
  const result = d.result ? media.get(d.result) : undefined;
  const aside = step === 'done' && Boolean(d.result) && slotOf(version.data, shotId)?.media !== d.result;
  const begin = leadIn(d.report);
  const trimmable = step === 'done' && !aside && begin !== null && from < begin - 0.05;
  const skip = () => {
    if (begin === null) return;
    const left = (result?.durationSec ?? d.report?.seconds ?? begin + wanted) - begin;
    void changeEdit(version, { shot: { id: shotId, from: begin, seconds: Math.round(Math.max(0.5, Math.min(wanted, left)) * 10) / 10 } }).then(() => toast(`Shot ${number} now starts at ${secs(begin)}`));
  };
  const putIn = () => void op('version_put', { versionId: version.id, place: shotId, media: d.result, start: d.plateFrom ?? d.photoId }, ws).then(() => toast('Put in the shot')).catch(failed);
  const ownPhoto = () => { setFaceAsk(false); photoFile.current?.click(); };
  const laidWords = step === 'laying' ? `Laying it · ${Math.round((job?.data.progress ?? 0) * 100)}%`
    : step === 'failed' ? (job?.data.error || d.error || 'It didn’t work.')
    : step === 'stale' ? 'Changed since it was laid.'
    : aside ? 'Laid, and kept aside: the shot holds another clip.'
    : step === 'done' ? (lost.length ? 'In the shot, but the clip lost its green:' : 'In the shot. Free to adjust and redo.')
    : 'Free, on this computer, once both are in.';

  return (
    <section className="in-sec">
      <h4>Screen recording on {A_DEVICE[device]}<span>{DEVICE_NAMES[device]}</span></h4>
      <ol className="ssteps">
        <Step n={1} done={Boolean(rec)} now={step === 'recording'} title="Your screen recording"
          actions={!locked && <button type="button" className={`btn sm${step === 'recording' ? ' pri' : ''}`} onClick={() => recFile.current?.click()}>{rec ? 'Change' : 'Add'}</button>}>
          <span>{rec ? `${rec.name}${rec.durationSec ? ` · ${secs(rec.durationSec)}` : ''}` : device === 'phone' ? 'Record it on a phone, in the real mobile app.' : 'Record the app the way it should look on screen.'}</span>
          {misfit && <p className="limit warn" role="note">{misfit}</p>}
        </Step>
        <Step n={2} done={Boolean(d.photoId || d.plate)} now={step === 'photo'} title="A real photo to start from"
          actions={!locked && !d.plate && (
            <>
              <button type="button" className="btn sm" onClick={() => setFaceAsk(true)}>Use mine</button>
              <button type="button" className={`btn sm${step === 'photo' ? ' pri' : ''}`} disabled={asking || busy} title={asking ? 'Choose an agent first' : undefined} onClick={() => void ask('photo')}>{d.photoId ? 'Find another' : 'Find one'}</button>
            </>
          )}>
          {d.photoId ? <StartedFrom photoId={d.photoId} title="Someone using it, no face" /> : <span>{d.plate ? 'Not needed: your clip is in.' : `Someone using ${A_DEVICE[device]}, with no face in it. Free photos come first.`}</span>}
          {faceAsk && (
            <div className="sask">
              <span>Does anyone’s face show in your photo?</span>
              <button type="button" className="btn sm" onClick={() => { setFaceAsk(false); toast('Pick one with no face in it: hands and the screen are enough.'); }}>Yes</button>
              <button type="button" className="btn sm pri" onClick={ownPhoto}>No face</button>
            </div>
          )}
          {d.plate && d.plateFrom && d.photoId && d.plateFrom !== d.photoId && <span>The clip was made from an earlier photo.</span>}
        </Step>
        <Step n={3} done={Boolean(d.plate)} now={step === 'plate'} title="The clip with a green screen"
          actions={!locked && (
            <>
              <button type="button" className="btn sm" onClick={() => plateFile.current?.click()}>{d.plate ? 'Use another' : 'Use mine'}</button>
              {!d.plate && <button type="button" className={`btn sm${step === 'plate' ? ' pri' : ''}`} disabled={asking || busy || !d.photoId} title={!d.photoId ? 'The photo comes first' : asking ? 'Choose an agent first' : undefined} onClick={() => void ask('plate')}>Make it</button>}
            </>
          )}>
          <span>{plate ? `${d.plateBy === 'agent' ? 'Made from the photo' : 'Your clip'}${plate.durationSec ? ` · ${secs(plate.durationSec)}` : ''}` : 'A video model moves the photo and turns the screen green. It costs money: you see the price first.'}</span>
        </Step>
        <Step n={4} done={step === 'done'} now={step === 'stale' || step === 'failed' || step === 'laying'} title="Your recording laid over it"
          actions={!locked && (step === 'laying' ? <button type="button" className="btn sm" onClick={stop}>Stop</button> : d.plate && rec && !adjusting && (
            <>
              <button type="button" className="btn sm" onClick={() => setAdjusting(true)}>Adjust</button>
              {aside && <button type="button" className="btn sm pri" disabled={busy} onClick={putIn}>Put it in</button>}
              {trimmable && <button type="button" className="btn sm pri" onClick={skip}>Start after it</button>}
              {(step === 'stale' || step === 'failed') && <button type="button" className="btn sm pri" disabled={busy} onClick={() => void lay()}>{step === 'failed' ? 'Try again' : 'Lay it again'}</button>}
            </>
          ))}>
          <span>{laidWords}</span>
          {step === 'laying' && <div className="sbar" aria-hidden="true"><i style={{ width: `${Math.round((job?.data.progress ?? 0) * 100)}%` }} /></div>}
          {step === 'done' && lost.map((l) => (
            <p key={l.from} className="sline"><span>{lostWords(l, d.report!.seconds, device)}</span><button type="button" className="lk" onClick={() => seek(l.from)}>See it</button></p>
          ))}
          {step === 'done' && lost.length > 0 && <span>{trimmable ? `Start the shot after it, free, or green the photo’s screen before making the clip again.` : 'To keep the good part, pause before it and end the shot, or remake the rest below.'}</span>}
          {step === 'done' && edges.map((e) => (
            <p key={`e${e.from}`} className="sline"><span>{edgeWords(e)}</span><button type="button" className="lk" onClick={() => seek(e.from)}>See it</button></p>
          ))}
          {step === 'done' && d.report?.recordingEnds != null && <span>Your recording runs out at {secs(d.report.recordingEnds)}; its last frame holds after that.</span>}
        </Step>
      </ol>
      {adjusting && <Adjust settings={d.settings} busy={busy} length={rec?.durationSec ?? null} onClose={() => setAdjusting(false)} onLay={(s) => void lay(s)} />}
      {!locked && <p className="sline end"><button type="button" className="lk" onClick={() => void set({ off: true }, `Shot ${number} is an ordinary shot again`)}>Make it an ordinary shot</button></p>}
      <input ref={recFile} type="file" accept="video/*" hidden onChange={(e) => { void bring(e.target.files?.[0], (m) => set({ recording: m })); e.target.value = ''; }} />
      <input ref={plateFile} type="file" accept="video/*" hidden onChange={(e) => { void bring(e.target.files?.[0], (m) => set({ plate: m })); e.target.value = ''; }} />
      <input ref={photoFile} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => {
        void bring(e.target.files?.[0], (m) => op<{ id: string }>('start_photo_save', { workspaceId: ws, media: m, use: 'screen', device, reuse: 'own', faces: 'none' }, ws).then((p) => set({ photoId: p.id })).catch(failed));
        e.target.value = '';
      }} />
    </section>
  );
}

/**
 * Starting a place's picture from the person's own photo: the photo is kept as theirs, and an agent swaps the
 * person in it for the character. A filled place gets a new version, so the picture there now is kept.
 */
export function useOwnStart(draft: Doc<'draft'>, version: Doc<'version'> | undefined, place: string, label: string) {
  const ws = draft.workspaceId!;
  const [choice] = useChoice(ws, `project:${draft.data.projectId}`);
  const file = useRef<HTMLInputElement>(null);
  const start = (m: string) => {
    if (!version) return;
    const filled = Boolean(slotOf(version.data, place)?.media);
    return op<{ id: string }>('start_photo_save', { workspaceId: ws, media: m, use: 'person', reuse: 'own', faces: 'some' }, ws).then((p) =>
      makeMedia(draft, choice, { ...(filled ? { from: version.id } : { versionId: version.id }), places: [place], instruction: `Start ${label} from their own photo (start photo ${p.id}, file ${m}): keep the scene, replace the person in it with the character from the Library using the character sheet, and pass start ${p.id} to version_put.` })).catch(failed);
  };
  const input = <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { void bring(e.target.files?.[0], start); e.target.value = ''; }} />;
  return { ready: Boolean(choice.provider && version), pick: () => file.current?.click(), input };
}

/** For a shot with a person: where its picture started, and starting it from the person's own photo instead. */
export function PersonStart({ draft, version, shotId, number, startId, locked, busy }: { draft: Doc<'draft'>; version: Doc<'version'>; project: Doc<'project'>; shotId: string; number: number; startId: string | null; locked: boolean; busy: boolean }) {
  const own = useOwnStart(draft, version, shotId, `shot ${number}`);
  if (!startId && locked) return null;
  return (
    <section className="in-sec">
      <h4>Start photo</h4>
      {startId ? <StartedFrom photoId={startId} /> : <p>People are made from a real photo of a similar scene, with the person swapped for your character.</p>}
      {!locked && (
        <p className="sline end">
          <button type="button" className="lk" disabled={!own.ready || busy} onClick={own.pick}>Start it from my own photo</button>
        </p>
      )}
      {own.input}
    </section>
  );
}
