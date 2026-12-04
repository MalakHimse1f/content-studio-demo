import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { PRODUCTION_PRESETS, SOUND_ROLES, SOUND_ROLE_LABEL, type Data, type Doc } from '@studio/shared/domain';
import { productionBooksFor, versionOf, type Playbook } from '@studio/shared/playbooks';
import { activeExcerpts, EXCERPT_AUDIO, EXCERPT_RIGHTS, excerptIssues, licenceLabel, soundForMedia, usedSounds } from '@studio/shared/production';
import { cutSettings, cutState, excerptLength, inFrames, slotOf, type Shot } from '@studio/shared/media';
import { op, upload } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { arrived, useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';
import { setHead } from './edit.ts';

type Draft = Doc<'draft'>;
type Version = Doc<'version'>;
type Take = Doc<'recordingTake'>;
type Asset = Doc<'soundAsset'>;
type Caption = Data<'version'>['edit']['captions'][number];
type Cue = Data<'version'>['edit']['cues'][number];
type Excerpt = Data<'version'>['edit']['excerpts'][string];
type ExcerptSettings = Pick<Excerpt, 'creator' | 'reference' | 'from' | 'to' | 'layout' | 'audio' | 'rights' | 'permission'>;
type Tab = 'Recordings' | 'Source clips' | 'Captions' | 'Sound' | 'Preset';

const audio = 'audio/*,.m4a,.wav,.mp3,.ogg,.aac,.flac';
const camera = 'video/*,.mov,.mp4,.m4v,.webm';
const shotName = (shot: Shot, i: number) => shot.part || `Shot ${i + 1}`;

function useAction() {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  return { busy, error, async run(label: string, action: () => Promise<unknown>) {
    setBusy(label);
    setError('');
    try { await action(); } catch (err) { setError((err as Error).message); } finally { setBusy(''); }
  } };
}

function Feedback({ busy, error }: { busy: string; error: string }) {
  return <>{busy && <p role="status" className="prod-muted">{busy}</p>}{error && <p role="alert" className="prod-warning">{error}</p>}</>;
}

function NumberField({ label, value, set, min = 0, max = 600 }: { label: string; value: number; set: (n: number) => void; min?: number; max?: number }) {
  const [typed, setTyped] = useState<string | null>(null);
  return <label>{label}<input className="nin" type="number" min={min} max={max} step="any" required value={typed ?? (Number.isNaN(value) ? '' : value)}
    onChange={(e) => { setTyped(e.target.value); set(e.target.valueAsNumber); }} onBlur={() => setTyped(null)} /></label>;
}

function ShotSelect({ draft, shotId, set, whole = true, label = 'Timing for' }: { draft: Draft; shotId: string | null; set: (id: string | null) => void; whole?: boolean; label?: string }) {
  return <label>{label}<select value={shotId ?? ''} onChange={(e) => set(e.target.value || null)}>
    {whole && <option value="">Whole video</option>}
    {draft.data.video!.shots.map((s, i) => <option key={s.id} value={s.id}>{shotName(s, i)}</option>)}
  </select></label>;
}

function TakeRow({ take, selected, choose, busy, fit }: { take: Take; selected: boolean; choose: () => void; busy: boolean; fit: string }) {
  const { kind, name, seconds, original, playable } = take.data;
  return <article className={`prod-take${selected ? ' selected' : ''}`}>
    <div className="prod-row"><b>{name}</b><span className="prod-muted">{seconds.toFixed(1)} s</span></div>
    {kind === 'camera' ? <video controls playsInline preload="metadata" src={`/media/${playable}`} aria-label={name} />
      : <audio controls preload="metadata" src={`/media/${playable}`} aria-label={name} />}
    {fit && <p className="prod-warning">{fit}</p>}
    <div className="prod-actions">
      <a className="lk" href={`/media/${original}?download=${encodeURIComponent(name)}`}>Download original</a>
      {selected ? <span className="prod-using">In this cut</span> : <button className="btn sm" disabled={busy} onClick={choose}>Use take</button>}
    </div>
  </article>;
}

function RequestCard({ draft, shot, title, version, ensureVersion }: { draft: Draft; shot: Shot; title: string; version?: Version; ensureVersion: () => Promise<string> }) {
  const takes = useDocs('recordingTake', draft.workspaceId).filter((t) => t.data.draftId === draft.id && t.data.shotId === shot.id && t.data.kind === shot.recording!.kind);
  const { kind, why, direction, seconds, needsSound } = shot.recording!;
  const selected = version?.data.edit.takes[shot.id];
  const setting = cutSettings(draft.data, version?.data, shot.id);
  const excerpt = version?.data.edit.excerpts[shot.id];
  const item = version && slotOf(version.data, shot.id);
  const clip = useStudio((s) => item?.media ? s.media.get(item.media) : undefined);
  const cameraSeconds = kind === 'camera' ? takes.find((take) => take.id === selected?.takeId)?.data.seconds : undefined;
  const clipSeconds = cameraSeconds ?? (clip?.mime.startsWith('video/') ? clip.durationSec : null);
  const shotSeconds = excerpt ? excerptLength(excerpt) : inFrames(clipSeconds ? Math.max(0.3, Math.min(setting.seconds, clipSeconds - setting.from)) : setting.seconds);
  const fit = (take: Take) => {
    if (take.data.kind === 'voice') {
      return take.data.seconds > shotSeconds + 0.15
        ? `This shot uses the first ${shotSeconds.toFixed(1)} s of the voice take.` : '';
    }
    const from = take.data.playable === item?.media ? setting.from : item?.kept?.[take.data.playable]?.from ?? 0;
    const length = inFrames(Math.min(excerpt ? shotSeconds : setting.seconds, Math.max(0.3, take.data.seconds - from)));
    const shortened = length < shotSeconds - 0.05;
    const captions = version?.data.edit.captions.filter((cue) => cue.shotId === shot.id && cue.at + cue.seconds > length + 0.05).length ?? 0;
    if (!shortened && !captions) return '';
    return [
      shortened ? excerpt?.layout === 'stacked' ? `This host take is too short for the ${shotSeconds.toFixed(1)} s source excerpt.` : `This shot would run ${length.toFixed(1)} s instead of ${shotSeconds.toFixed(1)} s.` : '',
      captions ? `${captions} ${captions === 1 ? 'caption goes' : 'captions go'} past the end of this take.` : '',
    ].filter(Boolean).join(' ');
  };
  const uploadInput = useRef<HTMLInputElement>(null);
  const [unprocessed, setUnprocessed] = useState<Array<{ id: string; name: string }>>([]);
  const action = useAction();
  const process = async (file: { id: string; name: string }) => {
    await op('recording_add', { draftId: draft.id, shotId: shot.id, media: file.id, name: file.name.slice(0, 200) }, draft.workspaceId);
  };
  return <section className="prod-card">
    <div className="prod-row"><h4>{title}</h4><span className="prod-muted">{kind === 'camera' ? 'Camera' : 'Voice'} · about {seconds} s</span></div>
    <p>{direction}</p>
    <p className="prod-muted">{why}{kind === 'camera' && needsSound ? ' Keep the microphone on.' : ''}</p>
    <p className="prod-muted">{kind === 'voice' ? 'The take you choose plays over this shot.' : excerpt?.layout === 'source'
      ? 'This shot is playing the source full frame.' : excerpt?.layout === 'stacked' || shot.excerpt === 'stacked'
        ? 'The host take plays below the source clip.' : 'The take you choose fills this shot.'}</p>
    {takes.length > 0 && <div className="prod-takes">{takes.map((take) => <TakeRow key={take.id} take={take} selected={selected?.takeId === take.id} busy={!!action.busy} fit={selected?.takeId === take.id ? '' : fit(take)}
      choose={() => void action.run('Choosing the take…', async () => {
        const versionId = await ensureVersion();
        await op('recording_use', { versionId, takeId: take.id }, draft.workspaceId);
      })} />)}</div>}
    <Feedback {...action} />
    {unprocessed.map((f) => <div className="prod-actions" key={f.id}>
      <a className="lk" href={`/media/${f.id}?download=${encodeURIComponent(f.name)}`}>Original of {f.name}</a>
      <button className="btn sm" disabled={!!action.busy} onClick={() => void action.run('Making a playable copy…', async () => {
        await process(f);
        setUnprocessed((list) => list.filter((item) => item.id !== f.id));
      })}>Retry copy</button>
    </div>)}
    <div className="prod-actions">
      <button className="btn sm pri" disabled={!!action.busy} onClick={() => uploadInput.current?.click()}>{takes.length ? 'Add more takes' : 'Attach takes'}</button>
      <input hidden ref={uploadInput} type="file" aria-label={`Attach ${kind} takes for ${title}`} accept={kind === 'camera' ? camera : audio} multiple onChange={(e) => {
        const files = Array.from(e.currentTarget.files ?? []);
        e.currentTarget.value = '';
        if (!files.length) return;
        void action.run('Uploading and preparing playback…', async () => {
          const errors: string[] = [];
          for (const file of files) {
            try {
              const original = await upload(file);
              const f = { id: original.id, name: file.name };
              try { await process(f); } catch (err) {
                setUnprocessed((list) => list.some((item) => item.id === f.id) ? list : [...list, f]);
                throw err;
              }
            } catch (err) { errors.push(`${file.name}: ${(err as Error).message}`); }
          }
          if (errors.length) throw new Error(errors.join('\n'));
        });
      }} />
    </div>
  </section>;
}

function RequestForm({ draft, close, forShot }: { draft: Draft; close: () => void; forShot?: string }) {
  const shots = draft.data.video!.shots;
  const [shotId, setShot] = useState(shots[0]!.id);
  const [kind, setKind] = useState<'camera' | 'voice'>('camera');
  const [direction, setDirection] = useState('');
  const [why, setWhy] = useState('');
  const [seconds, setSeconds] = useState(3);
  const [needsSound, setNeedsSound] = useState(false);
  const action = useAction();
  const select = (id: string) => {
    const shot = shots.find((s) => s.id === id)!;
    const request = shot.recording;
    setShot(id);
    setKind(request?.kind ?? 'camera');
    setDirection(request?.direction ?? '');
    setWhy(request?.why ?? '');
    setSeconds(request?.seconds ?? Math.max(0.3, shot.to - shot.from));
    setNeedsSound(request?.needsSound ?? false);
  };
  const save = (recording: Shot['recording']) => void action.run('Saving the request…', async () => {
    const video = { ...draft.data.video!, shots: shots.map((s) => s.id === shotId ? { ...s, recording } : s) };
    await op('draft_save', { id: draft.id, rev: draft.rev, draft: { video } }, draft.workspaceId);
    close();
  });
  useEffect(() => { select(forShot ?? shots[0]!.id); }, []);
  return <form className="prod-card prod-form" onSubmit={(e) => { e.preventDefault(); save({ kind, direction, why, seconds, needsSound }); }}>
    {!forShot && <ShotSelect draft={draft} shotId={shotId} set={(id) => select(id!)} whole={false} />}
    <div className="prod-grid"><label>Recording<select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}><option value="camera">Camera</option><option value="voice">Voice</option></select></label>
      <NumberField label="Target seconds" value={seconds} set={setSeconds} min={0.3} /></div>
    <label>What to record<textarea required maxLength={800} value={direction} onChange={(e) => setDirection(e.target.value)} /></label>
    <label>Why it belongs here<textarea required maxLength={800} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
    {kind === 'camera' && <label className="prod-check"><input type="checkbox" checked={needsSound} onChange={(e) => setNeedsSound(e.target.checked)} />Needs camera sound</label>}
    <Feedback {...action} />
    <div className="prod-actions">
      {shots.find((s) => s.id === shotId)?.recording && <button type="button" className="btn sm" disabled={!!action.busy} onClick={() => save(null)}>Remove request</button>}
      <button type="button" className="btn sm" onClick={close}>Cancel</button>
      <button className="btn sm pri" disabled={!!action.busy || !direction.trim() || !why.trim()}>Save request</button>
    </div>
  </form>;
}

function Recordings({ draft, version, ensureVersion }: { draft: Draft; version?: Version; ensureVersion: () => Promise<string> }) {
  const [change, setChange] = useState(false);
  const shots = draft.data.video!.shots;
  return <>
    {shots.map((shot, i) => shot.recording && <RequestCard key={shot.id} draft={draft} shot={shot} title={shotName(shot, i)} version={version} ensureVersion={ensureVersion} />)}
    {!shots.some((shot) => shot.recording) && <p className="prod-muted">This storyboard has no recording requests.</p>}
    {change ? <RequestForm draft={draft} close={() => setChange(false)} /> :
      <div className="prod-actions"><button className="btn sm" onClick={() => setChange(true)}>{shots.some((s) => s.recording) ? 'Edit recording requests' : 'Request a recording'}</button></div>}
  </>;
}

function ExcerptCredit({ excerpt }: { excerpt: Excerpt }) {
  return <>
    <p>{excerpt.creator} · {/^(https?:\/\/)/i.test(excerpt.reference)
      ? <a href={excerpt.reference} target="_blank" rel="noreferrer">{excerpt.reference}</a> : excerpt.reference}</p>
    <p>{excerpt.from}–{excerpt.to} s in source · {excerpt.layout === 'stacked' ? 'Source above host' : 'Full-frame source'} · {excerpt.layout === 'source' && excerpt.audio === 'silent' ? 'Source muted' : EXCERPT_AUDIO[excerpt.audio]}</p>
    <p className={excerpt.rights === 'cleared' ? 'prod-muted' : 'prod-warning'}>
      {EXCERPT_RIGHTS[excerpt.rights]}{excerpt.permission && ` · ${excerpt.permission}`}
    </p>
  </>;
}

function ExcerptForm({ draft, shot, current, ensureVersion, close, version, reuseOnly = false }: {
  draft: Draft; shot: Shot; current?: Excerpt; ensureVersion: () => Promise<string>; close: () => void; version?: Pick<Version, 'id' | 'rev'>; reuseOnly?: boolean;
}) {
  const [observed] = useState(() => version && { id: version.id, rev: version.rev });
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLElement>(reuseOnly ? '[name="reuseDecision"]' : 'select,input')?.focus();
  }, [reuseOnly]);
  const media = useStudio((s) => s.media);
  const concept = useStudio((s) => {
    const project = s.docs.get(draft.data.projectId) as Doc<'project'> | undefined;
    return project?.data.conceptId ? s.docs.get(project.data.conceptId) as Doc<'concept'> | undefined : undefined;
  });
  const captures = useDocs('capture', draft.workspaceId).filter((c) => media.get(c.data.video ?? c.data.file ?? '')?.mime.startsWith('video/'));
  const cited = captures.filter((capture) => concept?.data.inspiredBy.some((source) => source.captureId === capture.id));
  const suggested = !current && cited.length === 1 ? cited[0] : undefined;
  const wanted = Math.round(Math.max(0.3, Math.min(120, shot.to - shot.from)) * 1000) / 1000;
  const layout = shot.excerpt ?? (shot.recording?.kind === 'camera' ? 'stacked' : 'source');
  const [settings, set] = useState<ExcerptSettings>(current ?? {
    creator: suggested?.data.account.slice(0, 200) ?? '',
    reference: (suggested?.data.url || suggested?.data.title || '').slice(0, 1000),
    layout, audio: layout === 'stacked' ? 'host' : 'silent',
    from: 0, to: wanted, rights: 'unreviewed', permission: '',
  });
  const [captureId, setCapture] = useState(suggested?.id ?? '');
  const [local, setLocal] = useState<File | null>(null);
  const [localUrl, setLocalUrl] = useState('');
  const uploadInput = useRef<HTMLInputElement>(null);
  const uploaded = useRef<{ file: File; id: string } | null>(null);
  const action = useAction();
  useEffect(() => {
    if (!local) { setLocalUrl(''); return; }
    const url = URL.createObjectURL(local);
    setLocalUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [local]);
  const capture = captures.find((item) => item.id === captureId);
  const mediaId = capture ? capture.data.video ?? capture.data.file : current?.media;
  const preview = local ? localUrl : mediaId ? `/media/${mediaId}` : '';
  const reset = (creator: string, reference: string) => set({ ...settings, creator, reference, from: 0, to: wanted, rights: 'unreviewed', permission: '' });
  const patch = (changes: Partial<ExcerptSettings>) => set({ ...settings, ...changes });
  const save = () => void action.run(reuseOnly ? 'Saving the reuse decision…' : 'Preparing the source excerpt…', async () => {
    if (version?.id !== observed?.id) throw new Error('The selected version changed. Reopen the source to review this version.');
    if (local && uploaded.current?.file !== local) uploaded.current = { file: local, id: (await upload(local)).id };
    const source = local ? { media: uploaded.current!.id } : captureId ? { captureId } : undefined;
    const versionId = observed?.id ?? await ensureVersion();
    await op('video_excerpt', { versionId, shotId: shot.id, source, excerpt: settings, rev: observed?.rev }, draft.workspaceId);
    close();
  });
  return <form ref={form} className="prod-card prod-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
    {reuseOnly && current ? <ExcerptCredit excerpt={current} /> : <>
      {captures.length > 0 && <label>Choose a saved source<select value={local ? 'uploaded' : captureId} disabled={!!action.busy} onChange={(e) => {
        const match = captures.find((item) => item.id === e.target.value);
        setCapture(e.target.value);
        setLocal(null);
        if (uploadInput.current) uploadInput.current.value = '';
        if (!match && current) set(current);
        else reset((match?.data.account ?? '').slice(0, 200), (match?.data.url || match?.data.title || '').slice(0, 1000));
      }}>
        <option value="">{current ? 'Keep the attached source' : 'Choose a video from Research'}</option>
        {local && <option value="uploaded" disabled>Using your selected file</option>}
        {captures.map((item) => <option key={item.id} value={item.id}>{item.data.title || item.data.url || item.data.account || 'Saved video'}</option>)}
      </select></label>}
      <label>{current ? 'Or replace with a video file' : 'Attach a video file'}<input ref={uploadInput} type="file" accept={camera} disabled={!!action.busy} onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        if (!file) return;
        setLocal(file);
        setCapture('');
        reset('', file.name);
      }} /></label>
      {preview && <video key={preview} className="prod-source-video" controls playsInline preload="metadata" src={preview} aria-label="Original source video"
        onLoadedMetadata={(e) => {
          const duration = e.currentTarget.duration;
          if ((local || captureId) && Number.isFinite(duration) && duration < settings.to) patch({ to: Math.floor(duration * 1000) / 1000 });
        }} />}
      <div className="prod-grid">
        <NumberField key={preview + 'in'} label="Source in (s)" value={settings.from} set={(from) => patch({ from })} max={86400} />
        <NumberField key={preview + 'out'} label="Source out (s)" value={settings.to} set={(to) => patch({ to })} max={86400} />
      </div>
      <p className="prod-muted">Use times from the start of the source file.</p>
      <div className="prod-grid">
        <label>Picture<select value={settings.layout} onChange={(e) => patch(e.target.value === 'stacked' ? { layout: 'stacked' } : { layout: 'source', audio: settings.audio === 'host' ? 'silent' : settings.audio })}>
          <option value="stacked">Source above host</option><option value="source">Full-frame source</option>
        </select></label>
        <label>Clip audio<select value={settings.audio} onChange={(e) => patch({ audio: e.target.value as Excerpt['audio'] })}>
          {settings.layout === 'stacked' && <option value="host">{EXCERPT_AUDIO.host}</option>}
          <option value="source">{EXCERPT_AUDIO.source}</option>
          <option value="silent">{settings.layout === 'source' ? 'Mute source' : EXCERPT_AUDIO.silent}</option>
        </select></label>
      </div>
      <p className="prod-muted">Choose one clip to hear. Voiceover, music and cues use their own controls.</p>
      <div className="prod-grid">
        <label>Creator or rights holder<input className="nin" required maxLength={200} value={settings.creator} onChange={(e) => patch({ creator: e.target.value })} /></label>
        <label>Original link or reference<input className="nin" required maxLength={1000} value={settings.reference} onChange={(e) => patch({ reference: e.target.value })} /></label>
      </div>
    </>}
    <label>Reuse decision<select name="reuseDecision" value={settings.rights} onChange={(e) => patch({ rights: e.target.value as Excerpt['rights'] })}>
      {Object.entries(EXCERPT_RIGHTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select></label>
    {settings.rights !== 'unreviewed' && <label>Permission or reason<input className="nin" required={settings.rights === 'cleared'} maxLength={500} value={settings.permission} onChange={(e) => patch({ permission: e.target.value })} /></label>}
    <Feedback {...action} />
    <div className="prod-actions"><button type="button" className="btn sm" onClick={close}>Cancel</button>
      <button className="btn sm pri" disabled={!!action.busy || !(local || captureId || current)}>{reuseOnly ? 'Save reuse decision' : 'Save source excerpt'}</button></div>
  </form>;
}

export function useExcerptIssues(draft: Draft, version?: Version) {
  const takes = useDocs('recordingTake', draft.workspaceId);
  return excerptIssues(draft.data, version?.data, (id) => takes.find((take) => take.id === id)?.data.seconds);
}

function ExcerptCard({ draft, shot, title, version, ensureVersion }: { draft: Draft; shot: Shot; title: string; version?: Version; ensureVersion: () => Promise<string> }) {
  const current = version?.data.edit.excerpts[shot.id];
  const [editing, setEditing] = useState(!current);
  const [request, setRequest] = useState(false);
  const media = useStudio((s) => s.media);
  const issue = useExcerptIssues(draft, version).find((item) => item.shotId === shot.id);
  const action = useAction();
  const stacked = (current?.layout ?? shot.excerpt) === 'stacked';
  return <>
    {editing ? <ExcerptForm draft={draft} shot={shot} current={current} version={version} ensureVersion={ensureVersion} close={() => setEditing(false)} />
      : <section className="prod-card">
        <h4>{current ? media.get(current.original)?.name ?? 'Source excerpt' : 'Source excerpt'}</h4>
        {current && <ExcerptCredit excerpt={current} />}
        {issue && <p className="prod-warning">{issue.message}</p>}
        <Feedback {...action} />
        <div className="prod-actions">
          {current && <button type="button" className="btn sm" disabled={!!action.busy}
            onClick={() => void action.run('Detaching the excerpt…', async () => {
              await op('video_excerpt', { versionId: version!.id, shotId: shot.id, excerpt: null, rev: version!.rev }, draft.workspaceId);
              setEditing(true);
            })}>Detach</button>}
          {!current && shot.excerpt && <button type="button" className="btn sm" disabled={!!action.busy}
            onClick={() => void action.run('Updating the storyboard…', () => op('draft_save', { id: draft.id, rev: draft.rev, draft: {
              video: { ...draft.data.video, shots: draft.data.video!.shots.map((item) => item.id === shot.id ? { ...item, excerpt: null } : item) },
            } }, draft.workspaceId))}>Skip source request</button>}
          <button type="button" className="btn sm pri" onClick={() => setEditing(true)}>{current ? 'Edit source excerpt' : 'Add source excerpt'}</button>
        </div>
      </section>}
    {stacked && (shot.recording?.kind === 'camera'
      ? <RequestCard draft={draft} shot={shot} title={`Host take for ${title}`} version={version} ensureVersion={ensureVersion} />
      : request ? <RequestForm draft={draft} forShot={shot.id} close={() => setRequest(false)} />
        : <section className="prod-card"><p>Add a camera request to attach and choose the host’s take for this shot.</p>
          <button className="btn sm" onClick={() => setRequest(true)}>Request host camera</button></section>)}
  </>;
}

function SourceClips({ draft, version, ensureVersion }: { draft: Draft; version?: Version; ensureVersion: () => Promise<string> }) {
  const shots = draft.data.video!.shots;
  const [id, setId] = useState(shots.find((shot) => shot.excerpt && !version?.data.edit.excerpts[shot.id])?.id
    ?? shots.find((shot) => version?.data.edit.excerpts[shot.id])?.id ?? shots[0]!.id);
  const shot = shots.find((item) => item.id === id) ?? shots[0]!;
  return <><div className="prod-form"><ShotSelect draft={draft} shotId={shot.id} set={(value) => setId(value!)} whole={false} label="Source clip for shot" /></div>
    <ExcerptCard key={shot.id} draft={draft} shot={shot} title={shotName(shot, shots.indexOf(shot))} version={version} ensureVersion={ensureVersion} /></>;
}

function CaptionForm({ draft, version, entry, close }: { draft: Draft; version: Version; entry?: Caption; close: () => void }) {
  const [text, setText] = useState(entry?.words ?? '');
  const [shotId, setShot] = useState(entry?.shotId ?? null);
  const [at, setAt] = useState(entry?.at ?? 0);
  const [seconds, setSeconds] = useState(entry?.seconds ?? 1.5);
  const [motion, setMotion] = useState<Caption['motion']>(entry?.motion ?? 'pop');
  const action = useAction();
  const save = (caption: Omit<Caption, 'id'> | null) => void action.run('Saving the caption…', async () => {
    await op('video_caption', { versionId: version.id, id: entry?.id, caption }, draft.workspaceId);
    close();
  });
  return <form className="prod-card prod-form" onSubmit={(e) => { e.preventDefault(); save({ words: text, shotId, at, seconds, motion }); }}>
    <label>Caption text<textarea maxLength={110} required value={text} onChange={(e) => setText(e.target.value)} /></label>
    <ShotSelect draft={draft} shotId={shotId} set={setShot} />
    <div className="prod-grid"><NumberField label="Starts at (s)" value={at} set={setAt} />
      <NumberField label="Duration (s)" min={0.1} max={30} value={seconds} set={setSeconds} />
      <label>Motion<select value={motion} onChange={(e) => setMotion(e.target.value as Caption['motion'])}><option value="pop">Pop in</option><option value="fade">Fade</option><option value="hold">Hold</option></select></label></div>
    <Feedback {...action} />
    <div className="prod-actions">{entry && <button className="btn sm" type="button" disabled={!!action.busy} onClick={() => save(null)}>Remove</button>}
      <button className="btn sm" type="button" onClick={close}>Cancel</button><button className="btn sm pri" disabled={!!action.busy || !text.trim()}>Save caption</button></div>
  </form>;
}

const position = (draft: Draft, cue: { at: number; shotId: string | null }) => {
  const part = draft.data.video?.shots.find((s) => s.id === cue.shotId)?.part;
  return cue.shotId ? `${part ?? 'Earlier shot'} + ${cue.at} s` : `${cue.at} s into video`;
};

function Captions({ draft, version }: { draft: Draft; version: Version }) {
  const [editing, setEditing] = useState('');
  return <>
    <p className="prod-muted">Set each phrase against the recording. Choose a shot if the caption should move with it.</p>
    {version.data.edit.captions.map((caption) => editing === caption.id
      ? <CaptionForm key={caption.id} draft={draft} version={version} entry={caption} close={() => setEditing('')} />
      : <div className="prod-card prod-row" key={caption.id}><div><b>{caption.words}</b><p className="prod-muted">{position(draft, caption)} · {caption.seconds} s</p></div>
        <button className="btn sm" onClick={() => setEditing(caption.id)}>Edit caption</button></div>)}
    {editing === 'new' ? <CaptionForm draft={draft} version={version} close={() => setEditing('')} /> :
      <div className="prod-actions"><button className="btn sm pri" onClick={() => setEditing('new')}>Add caption</button></div>}
  </>;
}

function SoundOptions({ assets }: { assets: Asset[] }) {
  return <>{assets.map(({ id, data }) => <option value={data.media} key={id} disabled={data.rights === 'restricted'}>{data.name} · {licenceLabel(data.rights)}</option>)}</>;
}

function CueForm({ draft, version, assets, entry, close }: { draft: Draft; version: Version; assets: Asset[]; entry?: Cue; close: () => void }) {
  const [media, setMedia] = useState(entry?.media ?? '');
  const [shotId, setShot] = useState(entry?.shotId ?? null);
  const [at, setAt] = useState(entry?.at ?? 0);
  const [from, setFrom] = useState(entry?.from ?? 0);
  const [seconds, setSeconds] = useState(entry?.seconds ?? NaN);
  const [volume, setVolume] = useState((entry?.volume ?? 0.6) * 100);
  const action = useAction();
  const save = (cue: Omit<Cue, 'id'> | null) => void action.run('Saving the cue…', async () => {
    await op('video_cue', { versionId: version.id, id: entry?.id, cue }, draft.workspaceId);
    close();
  });
  const chosen = assets.find((s) => s.data.media === media)?.data;
  return <form className="prod-card prod-form" onSubmit={(e) => {
    e.preventDefault();
    save({ media, shotId, at, from, seconds: Number.isNaN(seconds) ? null : seconds, volume: volume / 100 });
  }}>
    <label>Sound for this cue<select required value={media} onChange={(e) => setMedia(e.target.value)}><option value="">Choose a sound</option><SoundOptions assets={assets} /></select></label>
    {chosen && <p className={chosen.rights === 'unreviewed' ? 'prod-warning' : 'prod-muted'}>{licenceLabel(chosen.rights)} · {chosen.source}</p>}
    <ShotSelect draft={draft} shotId={shotId} set={setShot} />
    <div className="prod-grid"><NumberField label="Starts at (s)" value={at} set={setAt} />
      <NumberField label="Starts into sound (s)" value={from} set={setFrom} max={3600} />
      <NumberField label="Level (%)" value={volume} set={setVolume} max={100} /></div>
    <label>Limit length in seconds (optional)<input className="nin" type="number" min={0.1} max={120} step="any" value={Number.isNaN(seconds) ? '' : seconds} onChange={(e) => setSeconds(e.target.valueAsNumber)} /></label>
    <Feedback {...action} />
    <div className="prod-actions">{entry && <button type="button" className="btn sm" disabled={!!action.busy} onClick={() => save(null)}>Remove</button>}
      <button type="button" className="btn sm" onClick={close}>Cancel</button><button className="btn sm pri" disabled={!!action.busy || !chosen || chosen.rights === 'restricted'}>Save cue</button></div>
  </form>;
}

function SoundForm({ asset, workspaceId, close }: { asset: Asset; workspaceId: string | null; close: () => void }) {
  const [data, setData] = useState(asset.data);
  const action = useAction();
  return <form className="prod-card prod-form" onSubmit={(e) => {
    e.preventDefault();
    void action.run('Saving the source…', async () => { await op('sound_asset_save', { id: asset.id, sound: data }, workspaceId); close(); });
  }}>
    <label>Name<input className="nin" required value={data.name} maxLength={200} onChange={(e) => setData({ ...data, name: e.target.value })} /></label>
    <label>Source<input className="nin" required value={data.source} maxLength={400} onChange={(e) => setData({ ...data, source: e.target.value })} /></label>
    <div className="prod-grid"><label>Kind<select value={data.role} onChange={(e) => setData({ ...data, role: e.target.value as Asset['data']['role'] })}>
      {SOUND_ROLES.map((role) => <option key={role} value={role}>{SOUND_ROLE_LABEL[role]}</option>)}
    </select></label>
    <label>Licence status<select value={data.rights} onChange={(e) => setData({ ...data, rights: e.target.value as Asset['data']['rights'] })}>
      <option value="unreviewed">Unreviewed</option><option value="cleared">Cleared</option><option value="restricted">Restricted</option>
    </select></label></div>
    <label>Licence or permission<input className="nin" required={data.rights === 'cleared'} value={data.licence} maxLength={400} onChange={(e) => setData({ ...data, licence: e.target.value })} /></label>
    <Feedback {...action} />
    <div className="prod-actions"><button type="button" className="btn sm" onClick={close}>Cancel</button><button className="btn sm pri" disabled={!!action.busy}>Save sound details</button></div>
  </form>;
}

function SoundLibrary({ assets, workspaceId }: { assets: Asset[]; workspaceId: string | null }) {
  const action = useAction();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const shown = assets.filter((s) => s.id === editing || [s.data.name, s.data.source].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  const importSounds = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []).filter((f) => !f.webkitRelativePath || /\.(m4a|wav|mp3|ogg|aac|flac)$/i.test(f.name));
    input.value = '';
    if (!files.length) return;
    void action.run('Importing sounds…', async () => {
      const errors: string[] = [];
      for (const file of files) {
        try {
          const original = await upload(file);
          await op('sound_asset_save', { original: original.id, sound: {
            name: file.name.slice(0, 200), source: `Local file: ${file.webkitRelativePath || file.name}`.slice(0, 400), role: 'effect', rights: 'unreviewed',
          } }, workspaceId);
        } catch (err) { errors.push(`${file.name}: ${(err as Error).message}`); }
      }
      if (errors.length) throw new Error(errors.join('\n'));
    });
  };
  return <>
    <div className="prod-row">
      <input className="nin" placeholder="Find a sound" aria-label="Find a sound" value={search} onChange={(e) => setSearch(e.target.value)} />
      <div className="prod-actions">
        <button className="btn sm" disabled={!!action.busy} onClick={() => folder.current?.click()}>Import folder</button>
        <button className="btn sm pri" disabled={!!action.busy} onClick={() => input.current?.click()}>Import files</button>
      </div>
      <input hidden ref={input} type="file" aria-label="Import sound files" accept={audio} multiple onChange={(e) => importSounds(e.currentTarget)} />
      <input hidden ref={folder} type="file" aria-label="Import a sound folder" {...{ webkitdirectory: '' }} multiple onChange={(e) => importSounds(e.currentTarget)} />
    </div>
    <Feedback {...action} />
    {shown.map((asset) => editing === asset.id
      ? <SoundForm key={asset.id} asset={asset} workspaceId={workspaceId} close={() => setEditing('')} />
      : <section className="prod-card" key={asset.id}>
        <div className="prod-row"><h4>{asset.data.name}</h4><span className="prod-muted">{SOUND_ROLE_LABEL[asset.data.role]}</span></div>
        <p>{asset.data.source}</p>
        <p className={asset.data.rights === 'cleared' ? 'prod-muted' : 'prod-warning'}>{licenceLabel(asset.data.rights)}{asset.data.licence && ` · ${asset.data.licence}`}</p>
        <audio controls preload="none" src={`/media/${asset.data.media}`} aria-label={asset.data.name} />
        <div className="prod-actions"><button className="btn sm" onClick={() => setEditing(asset.id)}>Edit sound details</button></div>
      </section>)}
    {!shown.length && <p className="prod-muted">{assets.length ? 'No sounds match.' : 'Add audio files from your computer. New sounds start with an unreviewed licence.'}</p>}
  </>;
}

function Sounds({ draft, version }: { draft: Draft; version: Version }) {
  const [library, setLibrary] = useState(false);
  const [editing, setEditing] = useState('');
  const assets = useDocs('soundAsset', draft.workspaceId);
  const current = version.data.edit;
  const ad = draft.data.preset?.key === 'ad-reel';
  const music = assets.find((s) => s.data.media === current.music)?.data;
  const apply = (settings: Record<string, unknown>) => void op('video_edit', { versionId: version.id, ...settings }, draft.workspaceId).catch(failed);
  if (library) return <><div className="prod-row"><h4>Sound library</h4><button className="btn sm" onClick={() => setLibrary(false)}>Back to mix</button></div>
    <SoundLibrary assets={assets} workspaceId={draft.workspaceId} /></>;
  return <>
    <div className="prod-row"><h4>Music and cues</h4><button className="btn sm" onClick={() => setLibrary(true)}>Sound library</button></div>
    {ad && <p className="prod-muted">This ad reel uses light whooshes for transition sounds.</p>}
    <div className="prod-card prod-form">
      <label>Music bed<select value={current.music ?? ''} onChange={(e) => apply({ music: e.target.value || null })}>
        <option value="">No music</option>{current.music && !music && <option value={current.music}>Attached music · Licence unreviewed</option>}
        <SoundOptions assets={assets.filter((s) => s.data.role === 'music' || s.data.media === current.music)} />
      </select></label>
      {current.music && <p className={music?.rights === 'cleared' ? 'prod-muted' : 'prod-warning'}>{licenceLabel(music?.rights)}{music && ` · ${music.source}`}</p>}
      {current.music && <label>Music level ({Math.round(current.musicVolume * 100)}%)<input type="range" min={0} max={100} value={Math.round(current.musicVolume * 100)} onChange={(e) => apply({ musicVolume: e.target.valueAsNumber / 100 })} /></label>}
    </div>
    {current.cues.map((cue) => {
      const sound = assets.find((s) => s.data.media === cue.media)?.data;
      return editing === cue.id
        ? <CueForm key={cue.id} draft={draft} version={version} assets={assets.filter((s) => !ad || s.data.role === 'light_whoosh')} entry={cue} close={() => setEditing('')} />
        : <div className="prod-card prod-row" key={cue.id}><div><b>{sound?.name ?? 'Sound cue'}</b>
          <p className="prod-muted">{position(draft, cue)} · {licenceLabel(sound?.rights)}</p></div><button className="btn sm" onClick={() => setEditing(cue.id)}>Edit cue</button></div>;
    })}
    {editing === 'new' ? <CueForm draft={draft} version={version} assets={assets.filter((s) => !ad || s.data.role === 'light_whoosh')} close={() => setEditing('')} />
      : <div className="prod-actions"><button className="btn sm pri" onClick={() => setEditing('new')}>Add sound cue</button></div>}
    <section className="prod-card">
      <h4>Zoom on a cut</h4>
      {draft.data.video!.shots.map((shot, i) => <label className="prod-check" key={shot.id}>
        <input type="checkbox" checked={!!current.shots[shot.id]?.zoomIn} onChange={(e) => apply({ shot: { id: shot.id, zoomIn: e.target.checked } })} />{shotName(shot, i)}
      </label>)}
    </section>
  </>;
}

function NewPreset({ draft, from, close, onSaved }: {
  draft: Draft; from?: Pick<Playbook, 'purpose' | 'body'>; close: () => void; onSaved: (key: string) => void;
}) {
  const [key] = useState(() => `video-${crypto.randomUUID()}`);
  const [title, setTitle] = useState('');
  const [purpose, setPurpose] = useState(from?.purpose ?? '');
  const [body, setBody] = useState(from?.body ?? '');
  const action = useAction();
  const save = () => void action.run('Saving to the Library…', async () => {
    await op('playbook_save', { key, title: title.trim(), purpose: purpose.trim(), body: body.trim(), changeNote: 'Saved a production preset', scope: 'workspace' }, draft.workspaceId);
    onSaved(key);
  });
  return <form className="prod-card prod-form" onSubmit={(e) => { e.preventDefault(); save(); }}>
    <label>Preset name<input className="nin" autoFocus maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
    <label>When to use it<input className="nin" maxLength={400} value={purpose} onChange={(e) => setPurpose(e.target.value)} /></label>
    <label>How to make it<textarea rows={9} maxLength={30000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
    <Feedback {...action} />
    <div className="prod-actions">
      <button type="button" className="btn sm" disabled={!!action.busy} onClick={close}>Cancel</button>
      <button className="btn sm pri" disabled={!!action.busy || title.trim().length < 3 || !purpose.trim() || body.trim().length < 40}>Save reusable copy to Library</button>
    </div>
  </form>;
}

function Preset({ draft }: { draft: Draft }) {
  const docs = useDocs('playbook');
  const books = productionBooksFor(docs, draft.workspaceId);
  const builtIn = (book: Playbook) => PRODUCTION_PRESETS.some((key) => key === book.key);
  const standard = books.filter(builtIn);
  const custom = books.filter((book) => !builtIn(book));
  const saved = draft.data.preset;
  const selected = books.find((p) => p.key === saved?.key);
  const [pending, setPending] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newCopy, setNewCopy] = useState('');
  const key = pending ?? saved?.key ?? '';
  const current = books.find((p) => p.key === key);
  const shown = saved && key === saved.key && (pending === null || !current) ? saved : current;
  const stale = selected && versionOf(selected) !== saved?.revision;
  const canChange = key !== (saved?.key ?? '') || Boolean(stale && key === saved?.key);
  const action = useAction();
  if (creating) return <NewPreset draft={draft} from={shown} close={() => setCreating(false)} onSaved={(made) => {
    setCreating(false);
    setPending(made);
    setNewCopy(made);
  }} />;
  return <form className="prod-card prod-form" onSubmit={(e) => {
    e.preventDefault();
    if (!canChange || (key && !current)) return;
    void action.run(key ? 'Applying preset…' : 'Removing preset…', async () => {
      await op('video_preset', { draftId: draft.id, key: key || null }, draft.workspaceId);
      setPending(null);
      setNewCopy('');
    });
  }}>
    <label>Production preset<select value={key} onChange={(e) => setPending(e.target.value)}><option value="">No preset</option>
      {saved && !selected && <option value={saved.key}>{saved.title} (saved with draft)</option>}
      <optgroup label="Studio presets">{standard.map((book) => <option key={book.key} value={book.key}>{book.title}</option>)}</optgroup>
      {custom.length > 0 && <optgroup label="Custom Library playbooks">
        {custom.map((book) => <option key={book.key} value={book.key}>{book.title}</option>)}</optgroup>}
    </select></label>
    {shown ? <><p className="prod-muted">{shown.purpose}</p><p>{shown.body}</p></> : <p className="prod-muted">You can continue with your storyboard and choose your own recordings, captions and sound.</p>}
    {saved && !selected && key === saved.key && <p className="prod-muted">This draft keeps the saved instructions from the removed playbook.</p>}
    {stale && key === saved?.key && <p className="prod-warning">The Library has a newer revision of this preset. Apply it to use those directions.</p>}
    {newCopy && key === newCopy && key !== saved?.key && <p className="prod-muted" role="status">Saved to Library. Ready to apply to this draft.</p>}
    <Feedback {...action} />
    <div className="prod-actions">
      <button className="btn sm" type="button" onClick={() => setCreating(true)}>{shown ? 'Save a new copy' : 'New preset'}</button>
      {current && <button className="btn sm" type="button" onClick={() => go('library', 'how-' + current.key)}>Edit in Library</button>}
      {canChange && <button className="btn sm pri" disabled={!!action.busy || Boolean(key && !current)}>
        {key ? 'Apply to this draft' : 'Remove from this draft'}
      </button>}
    </div>
  </form>;
}

function Dialog({ title, tab, choose, close, children }: { title: string; tab?: Tab; choose?: (tab: Tab) => void; close: () => void; children: ReactNode }) {
  const el = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = el.current!;
    dialog.showModal();
    return () => { dialog.close(); };
  }, []);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [tab]);
  return <dialog className="prod-dialog" ref={el} aria-label={title} onKeyDown={(e) => e.stopPropagation()} onCancel={(e) => { e.preventDefault(); close(); }}>
    <header className="prod-head"><h3>{title}</h3><button autoFocus className="btn sm" onClick={close}>Done</button></header>
    {choose && <nav aria-label="Production sections" className="prod-nav">
      {(['Recordings', 'Source clips', 'Captions', 'Sound', 'Preset'] as const).map((name) => <button key={name} className="btn sm" aria-pressed={tab === name} onClick={() => choose(name)}>{name}</button>)}
    </nav>}
    <div className="prod-body" ref={body}>{children}</div>
  </dialog>;
}

export function ProductionEntry({ draft, version, editing, missing, next, sourcesLeft }: { draft: Draft; version?: Version; editing: boolean; missing: number; next: boolean; sourcesLeft: number }) {
  const [tab, setTab] = useState<Tab | null>(null);
  const starting = useRef<Promise<string> | null>(null);
  const ensureVersion = () => {
    if (version) return Promise.resolve(version.id);
    starting.current ??= op<{ id: string }>('version_start', { draftId: draft.id }, draft.workspaceId).then(async ({ id }) => {
      await arrived(id);
      return id;
    }).finally(() => { starting.current = null; });
    return starting.current;
  };
  const create = useAction();
  const needed = sourcesLeft ? 'Source clips' : 'Recordings';
  const left = sourcesLeft || missing;
  return <>
    <button type="button" className={`btn sm${next ? ' pri next prod-next' : ''}`} aria-haspopup="dialog"
      aria-label={next ? `Next: ${needed} (${left} left)` : undefined}
      onClick={() => setTab(left ? needed : editing ? 'Captions' : draft.data.video?.shots.some((s) => s.recording) ? 'Recordings' : 'Preset')}>
      {next ? <><span><span className="prod-next-prefix">Next: </span>{needed} ({left}<span className="prod-next-left"> left</span>)</span><Icon svg={IC.ar} /></>
        : left ? `${needed} (${left})` : editing ? 'Captions and sound' : 'Production'}
    </button>
    {tab && <Dialog title={`Production for draft ${draft.data.label}`} tab={tab} choose={setTab} close={() => setTab(null)}>
      {tab === 'Recordings' ? <Recordings draft={draft} version={version} ensureVersion={ensureVersion} />
        : tab === 'Source clips' ? <SourceClips draft={draft} version={version} ensureVersion={ensureVersion} />
        : tab === 'Preset' ? <Preset draft={draft} />
        : version ? tab === 'Captions' ? <Captions draft={draft} version={version} /> : <Sounds draft={draft} version={version} />
        : <div className="prod-card"><p>Start an edit to set captions and mix sound for this draft.</p>
          <Feedback {...create} /><div className="prod-actions"><button type="button" className="btn sm pri" onClick={() => void create.run('Starting the edit…', ensureVersion)} disabled={!!create.busy}>Start edit</button></div></div>}
    </Dialog>}
  </>;
}

export function ShotSource({ draft, version, shot, title, locked }: { draft: Draft; version: Version; shot: Shot; title: string; locked: boolean }) {
  const [open, setOpen] = useState(false);
  const excerpt = version.data.edit.excerpts[shot.id];
  if (locked && !excerpt) return null;
  return <section className="in-sec">
    <h4>Source clip</h4>
    {excerpt && <ExcerptCredit excerpt={excerpt} />}
    {!locked && <button type="button" className="btn sm" aria-haspopup="dialog" onClick={() => { setHead(version.id, { playing: false }); setOpen(true); }}>
      {excerpt ? 'Edit source clip' : 'Attach or choose a source clip'}
    </button>}
    {open && !locked && <Dialog title={`Source clip for ${title}`} close={() => setOpen(false)}>
      <ExcerptCard draft={draft} shot={shot} title={title} version={version} ensureVersion={() => Promise.resolve(version.id)} />
    </Dialog>}
  </section>;
}

export function ExcerptReview({ draft, version, onEdit, onPause }: { draft: Draft; version: Version; onEdit?: (shotId: string) => void; onPause: () => void }) {
  const [review, setReview] = useState<{ versionId: string; rev: number; shot: Shot; title: string; excerpt: Excerpt } | null>(null);
  const state = cutState(draft.data, version.data);
  if (state === 'whole') return null;
  const excerpts = state === 'behind' ? version.data.edit.joined?.excerpts ?? {} : activeExcerpts(draft.data, version.data);
  const entries = Object.entries(excerpts);
  if (!entries.length) return null;
  return <section className="prod-card prod-review"><h4>Source excerpts</h4>
    {entries.map(([id, excerpt]) => {
      const index = draft.data.video?.shots.findIndex((shot) => shot.id === id) ?? -1;
      const shot = draft.data.video?.shots[index];
      const title = shot ? shotName(shot, index) : 'Earlier shot';
      const reviewable = state !== 'behind' && excerpt.rights !== 'cleared';
      return <div key={id}>
        <b>{title}</b>
        <ExcerptCredit excerpt={excerpt} />
        {onEdit && shot && <button type="button" className="btn sm" aria-haspopup={reviewable ? 'dialog' : undefined} onClick={() => {
          if (!reviewable) { onEdit(id); return; }
          onPause();
          setReview({ versionId: version.id, rev: version.rev, shot, title, excerpt });
        }}>{reviewable ? 'Review reuse' : 'Open shot'}</button>}
      </div>;
    })}
    {onEdit && review?.versionId === version.id && <Dialog title={`Review reuse for ${review.title}`} close={() => setReview(null)}>
      <ExcerptForm draft={draft} shot={review.shot} current={review.excerpt} ensureVersion={() => Promise.resolve(version.id)}
        reuseOnly version={{ id: review.versionId, rev: review.rev }} close={() => setReview(null)} />
    </Dialog>}
  </section>;
}

export function ProductionSoundReview({ draft, version }: { draft: Draft; version: Version }) {
  const assets = useDocs('soundAsset', draft.workspaceId);
  const used = usedSounds(draft.data, version.data);
  if (!used.length) return null;
  return <section className="prod-card prod-review"><h4>Sound sources</h4>
    {used.map((media) => {
      const sound = soundForMedia(assets, media)?.data;
      return <div key={media} className={sound?.rights === 'cleared' ? '' : 'prod-warning'}>
        <b>{sound?.name ?? 'Attached sound'}</b><p>{licenceLabel(sound?.rights)}{sound && ` · ${sound.source}`}{sound?.licence && ` · ${sound.licence}`}</p>
      </div>;
    })}
  </section>;
}
