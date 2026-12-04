import { Zip, ZipPassThrough, strToU8 } from 'fflate';

import { articleImages, articleMarkdown, type Article } from '@studio/shared/article';

export const mediaUrl = (id: string) => '/media/' + encodeURIComponent(id);

export function articleExport(article: Article, mimeOf: (file: string) => string | undefined) {
  const paths = new Map<string, string>();
  for (const { media } of articleImages(article)) {
    if (!media || paths.has(media)) continue;
    const mime = mimeOf(media);
    const type = mime === 'image/jpeg' ? 'jpg' : mime === 'image/svg+xml' ? 'svg' : mime?.split('/')[1];
    paths.set(media, 'images/' + encodeURIComponent(media) + '.' + (type || 'img'));
  }
  return { markdown: articleMarkdown(article, (id) => paths.get(id)!), paths };
}

type Handoff = ReturnType<typeof articleExport>;

/** Build an uncompressed ZIP in chunks so each image can stream straight into it. */
export async function articleArchive({ markdown, paths }: Handoff, read = fetch) {
  const chunks: ArrayBuffer[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    chunks.push(Uint8Array.from(data).buffer);
  });
  const add = (name: string) => {
    const file = new ZipPassThrough(name);
    zip.add(file);
    return file;
  };
  add('article.md').push(strToU8(markdown), true);
  for (const [id, path] of paths) {
    const response = await read(mediaUrl(id));
    if (!response.ok || !response.body) throw new Error('An article image could not be downloaded.');
    const file = add(path);
    const reader = response.body.getReader();
    try {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) file.push(chunk.value);
      file.push(new Uint8Array(), true);
    } finally {
      reader.releaseLock();
    }
  }
  zip.end();
  return new Blob(chunks, { type: 'application/zip' });
}

export async function downloadArticle(handoff: Handoff, title: string) {
  const hasImages = handoff.paths.size > 0;
  const blob = hasImages ? await articleArchive(handoff) : new Blob([handoff.markdown], { type: 'text/markdown;charset=utf-8' });
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 72) || 'article';
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name + (hasImages ? '.zip' : '.md');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
