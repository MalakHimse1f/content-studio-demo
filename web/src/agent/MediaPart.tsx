// A file in the conversation, shown as what it is: a picture, a voice or music track to play, a video to watch, or a
// file to open. The same for what the person attaches (a real voice to replace a made one, say) and what the agent sends.
import { useStudio } from '../lib/store.ts';
import { IC, Icon } from '../ui/icons.tsx';

export type MediaKind = 'image' | 'audio' | 'video' | 'file';
export const mediaKind = (mime = ''): MediaKind =>
  mime.startsWith('image/') ? 'image' : mime.startsWith('audio/') ? 'audio' : mime.startsWith('video/') ? 'video' : 'file';

/** One file, played or shown in place. */
export function MediaPart({ id, small }: { id: string; small?: boolean }) {
  const info = useStudio((s) => s.media.get(id));
  const kind = mediaKind(info?.mime);
  const name = info?.name ?? 'File';
  const src = `/media/${id}`;
  if (kind === 'image') return <a className="mp mp-img" href={src} target="_blank" rel="noreferrer" title={name}><img src={src} alt={name} /></a>;
  if (small || kind === 'file') {
    return (
      <a className={`mp mp-file k-${kind}`} href={src} target="_blank" rel="noreferrer" title={name}>
        <Icon svg={kind === 'audio' ? IC.play : kind === 'video' ? IC.clip : IC.add} /><span>{name}</span>
      </a>
    );
  }
  if (kind === 'audio') return <figure className="mp mp-audio"><figcaption>{name}</figcaption><audio controls preload="metadata" src={src} /></figure>;
  return <figure className="mp mp-video"><video controls preload="metadata" src={src} /><figcaption>{name}</figcaption></figure>;
}

/** Several files under a message. */
export function MediaParts({ ids }: { ids: string[] }) {
  if (!ids.length) return null;
  return <div className="mps">{ids.map((id) => <MediaPart key={id} id={id} />)}</div>;
}
