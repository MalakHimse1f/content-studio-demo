import { fromMarkdown } from 'mdast-util-from-markdown';
import type { Data } from './domain.ts';

export type Article = NonNullable<Data<'version'>['article']>;
export type ArticleLayout = Omit<NonNullable<Data<'draft'>['article']>, 'inheritFrames' | 'legacyAlt'>;
export type ArticleImage = NonNullable<Article['hero']>;
export type InlineImage = Article['inline'][number];

export const emptyArticle = (): ArticleLayout => ({ headline: '', imageBrief: '', hero: null, inline: [] });

type LegacyMedia = Pick<Data<'version'>, 'items' | 'caption' | 'hashtags' | 'aiLine'>;
export const hasLegacyArticleFrames = (draft: Data<'draft'>) => (!draft.article || draft.article.inheritFrames === true) && draft.frames.length > 0;
export const sameArticleImage = (a: Pick<ArticleImage, 'id' | 'media'>, b: Pick<ArticleImage, 'id' | 'media'>) => a.id === b.id && a.media === b.media;
export const canOmitArticleAlt = (draft: Data<'draft'>, image: InlineImage) =>
  hasLegacyArticleFrames(draft) || Boolean(draft.article?.legacyAlt?.some((original) => sameArticleImage(original, image)));

/** Keep body-only drafts verbatim. Older illustrated drafts placed their saved pictures in frame order. */
export function articleOf(draft: Data<'draft'>, version?: LegacyMedia): Article {
  if (hasLegacyArticleFrames(draft)) {
    const from = version ?? draft;
    const tags = from.hashtags.map((tag) => tag.startsWith('#') ? tag : '#' + tag).join(' ');
    const body = [draft.body, from.caption, version?.aiLine, tags].filter(Boolean).join('\n\n');
    const inline = draft.frames.map((frame) => {
      const item = version?.items.find(({ frameId }) => frameId === frame.id);
      return {
        id: frame.id, media: item?.composed ?? item?.media ?? null, after: null, alt: '',
        caption: item?.composed ? '' : [item?.headline ?? frame.headline, item?.sub ?? frame.sub].filter(Boolean).join(' '),
      };
    });
    return { headline: draft.article?.headline ?? '', body, hero: draft.article?.hero ?? null, inline };
  }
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

/** The final section and the end of the document share the same insertion point. */
export const articlePlacement = (after: string | null, sections: ReturnType<typeof articleSections>) =>
  after === sections.at(-1)?.key ? null : after;

export function articleProblems(article: Article, hasImage: (id: string) => boolean, canOmitAlt: (image: InlineImage) => boolean = () => false) {
  const problems: string[] = [];
  if (!article.body.trim()) problems.push('Write the article body.');
  if (article.hero && (!article.hero.media || !hasImage(article.hero.media))) problems.push('Choose a hero image or remove its placeholder.');
  else if (article.hero && !article.hero.alt.trim()) problems.push('Describe the hero image in its alt text.');
  const sections = new Set(articleSections(article.body).map((s) => s.key));
  article.inline.forEach((image, index) => {
    if (!image.media || !hasImage(image.media)) problems.push('Choose a file for inline image ' + (index + 1) + ' or remove it.');
    else if (!image.alt.trim() && !canOmitAlt(image)) problems.push('Describe inline image ' + (index + 1) + ' in its alt text.');
    if (image.after !== null && !sections.has(image.after)) problems.push('Choose a new placement for inline image ' + (index + 1) + '.');
  });
  for (const gap of articleGaps(article)) problems.push('Fill in ' + gap.slice(2, -1).trim() + '.');
  return problems;
}

const plain = (value: string) => value.replace(/\s*\r?\n\s*/g, ' ').trim().replace(/[!-/:-@[-\x60{-~]/g, '\\$&');

/** The same document feeds the preview and export. Only the image paths differ. */
export function articleMarkdown(article: Article, path: (id: string, figure: string) => string) {
  const figure = ({ id, media, alt, caption }: ArticleImage) => {
    if (!media) return '';
    const image = '![' + plain(alt) + '](<' + path(media, id) + '>)';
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
