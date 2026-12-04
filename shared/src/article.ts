import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Data } from './domain.ts';

export type Article = NonNullable<Data<'version'>['article']>;
export type ArticleLayout = NonNullable<Data<'draft'>['article']>;
export type ArticleImage = NonNullable<Article['hero']>;
export type InlineImage = Article['inline'][number];

export const emptyArticle = (): ArticleLayout => ({ headline: '', imageBrief: '', hero: null, inline: [] });

/** Older articles have only a body. Keep it verbatim, including its own headings and citations. */
export function articleOf(draft: Pick<Data<'draft'>, 'body' | 'article'>): Article {
  const { headline, hero, inline } = draft.article ?? emptyArticle();
  return { headline, body: draft.body, hero, inline };
}

export function articleSections(body: string) {
  const headings = fromMarkdown(body).children.filter((node) => node.type === 'heading' && node.depth <= 2 && node.position);
  const occurrences = new Map<string, number>();
  return headings.map((heading, index) => {
    const label = body.slice(heading.position!.start.offset, heading.position!.end.offset)
      .split(/\r?\n/)[0]!.replace(/^ {0,3}#{1,2}\s+|[ \t]+#+[ \t]*$/g, '').trim();
    const occurrence = (occurrences.get(label) ?? 0) + 1;
    occurrences.set(label, occurrence);
    return { key: occurrence + ':' + label, label, end: headings[index + 1]?.position?.start.offset ?? body.length };
  });
}

/** An explicit prompt for the author leaves ordinary Markdown links and bracketed citations intact. */
export function articleGaps(article: Article) {
  return [...new Set([article.headline, article.body, ...articleImages(article).flatMap(({ alt, caption }) => [alt, caption])]
    .flatMap((text) => text.match(/\[\?[ \t]+[^\]\r\n]+\]/g) ?? []))];
}

export const articleImages = ({ hero, inline }: Article): ArticleImage[] => hero ? [hero, ...inline] : inline;

export function articleProblems(article: Article, hasImage: (id: string) => boolean) {
  const problems: string[] = [];
  if (!article.body.trim()) problems.push('Write the article body.');
  if (article.hero && (!article.hero.media || !hasImage(article.hero.media))) problems.push('Choose a hero image or remove its placeholder.');
  const sections = new Set(articleSections(article.body).map((s) => s.key));
  article.inline.forEach((image, index) => {
    if (!image.media || !hasImage(image.media)) problems.push('Choose a file for inline image ' + (index + 1) + ' or remove it.');
    if (image.after !== null && !sections.has(image.after)) problems.push('Choose a new placement for inline image ' + (index + 1) + '.');
  });
  for (const gap of articleGaps(article)) problems.push('Fill in ' + gap.slice(2, -1).trim() + '.');
  return problems;
}

const plain = (value: string) => value.replace(/\s*\r?\n\s*/g, ' ').trim().replace(/[!-/:-@[-\x60{-~]/g, '\\$&');

/** The same document feeds the preview and export. Only the image paths differ. */
export function articleMarkdown(article: Article, path: (id: string) => string) {
  const figure = ({ media, alt, caption }: ArticleImage) => {
    if (!media) return '';
    const image = '![' + plain(alt) + '](<' + path(media) + '>)';
    return caption.trim() ? image + '\n\n*' + plain(caption) + '*' : image;
  };
  const positions = new Map(articleSections(article.body).map(({ key, end }) => [key, end]));
  const figures = new Map<number, string[]>();
  for (const image of article.inline) {
    const at = image.after === null ? article.body.length : positions.get(image.after);
    const shown = figure(image);
    if (at !== undefined && shown) figures.set(at, [...(figures.get(at) ?? []), shown]);
  }
  let body = '';
  let cursor = 0;
  for (const [at, images] of [...figures].sort(([a], [b]) => a - b)) {
    body += article.body.slice(cursor, at).trimEnd() + '\n\n' + images.join('\n\n') + '\n\n';
    cursor = at;
  }
  body += article.body.slice(cursor);
  return [article.headline.trim() && '# ' + plain(article.headline), article.hero && figure(article.hero), body].filter(Boolean).join('\n\n');
}
