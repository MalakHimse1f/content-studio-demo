// What stands in a slide, a shot or the finished video: the picture once it arrives, or the truth
// about why there isn't one yet.
import { useRef, useState, type CSSProperties, type DragEvent } from 'react';

import type { Doc } from '@studio/shared/domain';
import { behindWords, cutState, slotOf, unfilledShots } from '@studio/shared/media';
import { useChoice } from '../lib/ask.ts';
import { op, upload } from '../lib/api.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { failed, toast } from '../shell/Toasts.tsx';
import { hasEdit, join } from './edit.ts';
import { StartInset, useOwnStart } from './Screen.tsx';
import { copy, makeMedia, type State } from './versions.ts';
import { placeLabel, ReplaceButton } from './replace.tsx';

/** A file as it arrives on screen: out of a blur, in its turn. */
export function Arriving({ media, turn = 0, sound = false }: { media: string; turn?: number; sound?: boolean }) {
  const mime = useStudio((s) => s.media.get(media)?.mime ?? '');
  const [ready, setReady] = useState(false);
  const clip = mime.startsWith('video/');
  return (
    <div className={`med arrive${ready ? ' ready' : ''}`} style={{ '--turn': `${turn * 280}ms` } as CSSProperties}>
      {clip
        ? <video src={`/media/${media}`} muted={!sound} loop playsInline preload="metadata" onLoadedData={() => setReady(true)}
            onPointerEnter={(e) => void e.currentTarget.play().catch(() => {})} onPointerLeave={(e) => e.currentTarget.pause()} />
        : <img src={`/media/${media}`} alt="" draggable={false} onLoad={() => setReady(true)} />}
    </div>
  );
}

type Props = {
  draft: Doc<'draft'>;
  version: Doc<'version'> | undefined;
  state: State | null;
  place: string;
  turn?: number;
  /** Nothing can be changed: it is the final pick. */
  settled?: boolean;
};

/** Swaps the person's own file into a place. */
function usePut(version: Doc<'version'> | undefined, place: string) {
  const [sending, setSending] = useState(false);
  const put = async (file: File | undefined) => {
    if (!file || !version) return;
    setSending(true);
    try {
      const added = await upload(file);
      await op('version_put', { versionId: version.id, place, media: added.id }, version.workspaceId);
    } catch (error) {
      failed(error as Error);
    } finally {
      setSending(false);
    }
  };
  const drop = {
    onDragOver: (e: DragEvent) => { if (version && e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); } },
    onDrop: (e: DragEvent) => { if (!version) return; e.preventDefault(); e.stopPropagation(); void put(e.dataTransfer.files[0]); },
  };
  return { sending, put, drop };
}

export function PlaceArt({ draft, version, state, place, turn = 0, settled = false }: Props) {
  const item = version && slotOf(version.data, place);
  const jobs = useDocs('job', draft.workspaceId);
  const drawing = version ? jobs.filter((j) => j.data.targets[0] === version.id && j.data.targets[1] === place).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1) : undefined;
  const [choice] = useChoice(draft.workspaceId!, `project:${draft.data.projectId}`);
  const { sending, put, drop } = usePut(version, place);
  const file = useRef<HTMLInputElement>(null);
  const picker = <input ref={file} type="file" accept={place === 'cut' ? 'video/*' : draft.data.video ? 'image/*,video/*' : 'image/*'} hidden onChange={(e) => { void put(e.target.files?.[0]); e.target.value = ''; }} />;
  const running = drawing?.data.status === 'running';
  const joining = drawing?.data.kind === 'video';
  const joinable = place === 'cut' && hasEdit(draft);
  // A picture with a person can start from their own photo; shots do this in the edit.
  const own = useOwnStart(draft, version, place, `slide ${Math.max(1, draft.data.frames.findIndex((f) => f.id === place) + 1)}`);
  const ownStart = !draft.data.video && place !== 'cut';

  if (item?.media) {
    const behind = !settled && behindWords(draft.data, version!.data).some((b) => b.frameId === place);
    const redraw = () => void makeMedia(draft, choice, { from: version!.id, places: [place], instruction: 'The words on this slide changed. Make it again with the draft’s words and change nothing else.' });
    return (
      <div className="art" {...(settled ? {} : drop)}>
        <Arriving key={item.media} media={item.media} turn={turn} />
        {item.start && <StartInset photoId={item.start} />}
        {item.own && <span className="art-yours" title="Your own file. No agent replaces it unless you ask.">Yours</span>}
        {running && <span className="art-note">{joining ? 'Joining again' : 'Drawing again'} · {Math.round((drawing.data.progress ?? 0) * 100)}%</span>}
        {joinable && !settled && !running && cutState(draft.data, version!.data) === 'behind' && <button type="button" className="art-note art-behind" onClick={() => void join(version!)}>Shots changed · Join again</button>}
        {behind && state !== 'making' && <button type="button" className="art-note art-behind" disabled={!choice.provider} onClick={redraw}>Words changed · Make it again</button>}
        {!settled && (
          <span className="art-act">
            <ReplaceButton draft={draft} version={version} place={place} label={placeLabel(draft, place)} compact />
            {ownStart && <button type="button" disabled={!own.ready || state === 'making'} title="Keeps your photo’s scene and swaps the person for your character" onClick={own.pick}>Start from my photo</button>}
            {ownStart && own.input}
            {item.earlier.length > 0 && <button type="button" onClick={() => void op('version_put', { versionId: version!.id, place, media: item.earlier.at(-1) }, draft.workspaceId).then(() => toast('Put the one before back')).catch(failed)}>Previous one</button>}
            {picker}
          </span>
        )}
      </div>
    );
  }
  if (!version) return <div className="hatch"><small>{draft.data.video ? 'no footage yet' : 'no picture yet'}</small></div>;
  // A motion piece is drawn whole, so its shots never get pictures of their own.
  const wholeOnly = draft.data.video?.style === 'motion' && place !== 'cut';
  if (wholeOnly) return <div className="hatch"><small>drawn as one video</small></div>;
  if (running || (state === 'making' && !(place === 'cut' && draft.data.video?.style !== 'motion'))) {
    return (
      <div className="art" aria-busy="true">
        <div className="med" />
        <span className="art-note">{running ? `${joining ? 'Joining' : 'Drawing'} · ${Math.round((drawing.data.progress ?? 0) * 100)}%` : 'On its way'}</span>
      </div>
    );
  }
  if (state === 'waiting') return <div className="hatch"><small>waiting for your OK</small></div>;
  return (
    <div className="art vacant" {...(settled ? {} : drop)}>
      <div className="hatch" />
      {!settled && (
        <div className="vac">
          {drawing?.data.status === 'failed' && <p role="alert">{drawing.data.error}</p>}
          {item?.prompt && !item.media && <button type="button" className="btn sm" onClick={() => void copy(item.prompt, 'Copied the prompt')}>Copy the prompt</button>}
          {!joinable && <button type="button" className="btn sm" disabled={!choice.provider} onClick={() => void makeMedia(draft, choice, { versionId: version.id, places: [place] })}>Make it</button>}
          {joinable && (unfilledShots(draft.data, version.data).length
            ? <p>Joined once every shot is filled.</p>
            : <button type="button" className="btn sm" onClick={() => void join(version)}>Join the shots</button>)}
          <button type="button" className="btn sm" onClick={() => file.current?.click()}>{sending ? 'Adding…' : 'Use my file'}</button>
          {ownStart && <button type="button" className="btn sm" disabled={!own.ready} title="Keeps your photo’s scene and swaps the person for your character" onClick={own.pick}>Start from my photo</button>}
          {ownStart && own.input}
          {picker}
        </div>
      )}
    </div>
  );
}
