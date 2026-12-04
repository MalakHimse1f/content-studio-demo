// The picture that stands for a source.
import type { Doc } from '@studio/shared/domain';
import { isTextPost } from '@studio/shared/research';

export const pictureOf = (source: Doc<'capture'>) => source.data.thumb ?? source.data.frames[0]?.media ?? null;

export const nameOf = (source: Doc<'capture'>) => source.data.title || source.data.url.replace(/^https?:\/\/(www\.)?/, '');

export function Thumb({ source }: { source: Doc<'capture'> }) {
  const media = pictureOf(source);
  const reading = source.data.status === 'reading';
  // A post made of words is shown as its words: its page picture is mostly the site's own furniture.
  if (isTextPost(source.data)) return <span className="thumb words"><q>{source.data.caption.slice(0, 260)}</q></span>;
  return (
    <span className={`thumb${media ? '' : reading ? ' loading' : ' none'}${source.data.video ? ' vid' : ''}`}>
      {media ? <img src={`/media/${media}`} alt="" loading="lazy" /> : reading ? null : <b>{source.data.platform === 'web' ? 'Page' : source.data.kind === 'video' ? 'Video' : 'Post'}</b>}
    </span>
  );
}
