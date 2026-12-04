import { useEffect, useRef, useState, type ReactNode } from 'react';

import { PRODUCTION_PRESETS, SOUND_ROLES, SOUND_ROLE_LABEL, type Data, type Doc } from '@studio/shared/domain';
import { playbooksFor, versionOf } from '@studio/shared/playbooks';
import { licenceLabel, soundForMedia, usedSounds } from '@studio/shared/production';
import { cutSettings, inFrames, slotOf, type Shot } from '@studio/shared/media';
import { op, upload } from '../lib/api.ts';
import { go } from '../lib/route.ts';
import { arrived, useDocs, useStudio } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';
import { IC, Icon } from '../ui/icons.tsx';

type Draft = Doc<'draft'>;
type Version = Doc<'version'>;
type Take = Doc<'recordingTake'>;
type Asset = Doc<'soundAsset'>;
type Caption = Data<'version'>['edit']['captions'][number];
type Cue = Data<'version'>['edit']['cues'][number];
type Tab = 'Recordings' | 'Captions' | 'Sound' | 'Preset';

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

function ShotSelect({ draft, shotId, set, whole = true }: { draft: Draft; shotId: string | null; set: (id: string | null) => void; whole?: boolean }) {
  return <label>Timing for<select value={shotId ?? ''} onChange={(e) => set(e.target.value || null)}>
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
  const item = version && slotOf(version.data, shot.id);
  const clip = useStudio((s) => item?.media ? s.media.get(item.media) : undefined);
  const cameraSeconds = kind === 'camera' ? takes.find((take) => take.id === selected?.takeId)?.data.seconds : undefined;
  const clipSeconds = cameraSeconds ?? (clip?.mime.startsWith('video/') ? clip.durationSec : null);
  const shotSeconds = inFrames(clipSeconds ? Math.max(0.3, Math.min(setting.seconds, clipSeconds - setting.from)) : setting.seconds);
  const fit = (take: Take) => {
    if (take.data.kind === 'voice') {
      return take.data.seconds > shotSeconds + 0.15
        ? `This shot uses the first ${shotSeconds.toFixed(1)} s of the voice take.` : '';
    }
    const from = take.data.playable === item?.media ? setting.from : item?.kept?.[take.data.playable]?.from ?? 0;
    const length = inFrames(Math.min(setting.seconds, Math.max(0.3, take.data.seconds - from)));
    const shortened = length < shotSeconds - 0.05;
    const captions = version?.data.edit.captions.filter((cue) => cue.shotId === shot.id && cue.at + cue.seconds > length + 0.05).length ?? 0;
    if (!shortened && !captions) return '';
    return [
      shortened ? `This shot would run ${length.toFixed(1)} s instead of ${shotSeconds.toFixed(1)} s.` : '',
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
    <p className="prod-muted">{kind === 'camera' ? 'The take you choose fills this shot.' : 'The take you choose plays over this shot.'}</p>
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

function RequestForm({ draft, close }: { draft: Draft; close: () => void }) {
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
  useEffect(() => { select(shots[0]!.id); }, []);
  return <form className="prod-card prod-form" onSubmit={(e) => { e.preventDefault(); save({ kind, direction, why, seconds, needsSound }); }}>
    <ShotSelect draft={draft} shotId={shotId} set={(id) => select(id!)} whole={false} />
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

function Preset({ draft }: { draft: Draft }) {
  const docs = useDocs('playbook');
  const books = playbooksFor(docs, draft.workspaceId).filter((p) => PRODUCTION_PRESETS.some((key) => key === p.key));
  const selected = books.find((p) => p.key === draft.data.preset?.key);
  const [pending, setPending] = useState<string | null>(null);
  const key = pending ?? selected?.key ?? '';
  const current = books.find((p) => p.key === key);
  const applied = pending === null ? draft.data.preset : null;
  const stale = selected && versionOf(selected) !== draft.data.preset?.revision;
  const action = useAction();
  return <form className="prod-card prod-form" onSubmit={(e) => {
    e.preventDefault();
    void action.run('Saving the preset…', async () => { await op('video_preset', { draftId: draft.id, key: key || null }, draft.workspaceId); setPending(null); });
  }}>
    <label>Production preset<select value={key} onChange={(e) => setPending(e.target.value)}><option value="">No preset</option>
      {books.map((p) => <option key={p.key} value={p.key}>{p.title}</option>)}
    </select></label>
    {current ? <><p className="prod-muted">{applied?.purpose || current.purpose}</p><p>{applied?.body || current.body}</p></> : <p className="prod-muted">Build around the storyboard and choose your own recordings, captions and sound.</p>}
    {stale && key === selected?.key && <p className="prod-warning">The Library has a newer revision of this preset. Save it here to use those directions.</p>}
    <Feedback {...action} />
    <div className="prod-actions">
      {current && <button className="btn sm" type="button" onClick={() => go('library', 'how-' + current.key)}>Edit in Library</button>}
      <button className="btn sm pri" disabled={!!action.busy || (pending === null && !stale)}>Save preset</button>
    </div>
  </form>;
}

function Dialog({ title, tab, choose, close, children }: { title: string; tab: Tab; choose: (tab: Tab) => void; close: () => void; children: ReactNode }) {
  const el = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = el.current!;
    dialog.showModal();
    return () => { dialog.close(); };
  }, []);
  useEffect(() => { if (body.current) body.current.scrollTop = 0; }, [tab]);
  return <dialog className="prod-dialog" ref={el} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }}>
    <header className="prod-head"><h3>{title}</h3><button autoFocus className="btn sm" onClick={close}>Done</button></header>
    <nav aria-label="Production sections" className="prod-nav">
      {(['Recordings', 'Captions', 'Sound', 'Preset'] as const).map((name) => <button key={name} className="btn sm" aria-pressed={tab === name} onClick={() => choose(name)}>{name}</button>)}
    </nav>
    <div className="prod-body" ref={body}>{children}</div>
  </dialog>;
}

export function ProductionEntry({ draft, version, editing, missing, next }: { draft: Draft; version?: Version; editing: boolean; missing: number; next: boolean }) {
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
  return <>
    <button type="button" className={`btn sm${next ? ' pri next prod-next' : ''}`} aria-haspopup="dialog"
      aria-label={next ? `Next: Recordings (${missing} left)` : undefined}
      onClick={() => setTab(missing ? 'Recordings' : editing ? 'Captions' : draft.data.video?.shots.some((s) => s.recording) ? 'Recordings' : 'Preset')}>
      {next ? <><span><span className="prod-next-prefix">Next: </span>Recordings ({missing}<span className="prod-next-left"> left</span>)</span><Icon svg={IC.ar} /></>
        : missing ? `Recordings (${missing})` : editing ? 'Captions and sound' : 'Production'}
    </button>
    {tab && <Dialog title={`Production for draft ${draft.data.label}`} tab={tab} choose={setTab} close={() => setTab(null)}>
      {tab === 'Recordings' ? <Recordings draft={draft} version={version} ensureVersion={ensureVersion} />
        : tab === 'Preset' ? <Preset draft={draft} />
        : version ? tab === 'Captions' ? <Captions draft={draft} version={version} /> : <Sounds draft={draft} version={version} />
        : <div className="prod-card"><p>Start an edit to set captions and mix sound for this draft.</p>
          <Feedback {...create} /><div className="prod-actions"><button type="button" className="btn sm pri" onClick={() => void create.run('Starting the edit…', ensureVersion)} disabled={!!create.busy}>Start edit</button></div></div>}
    </Dialog>}
  </>;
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
