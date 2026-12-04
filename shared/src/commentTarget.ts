import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { articleImages, articleMarkdown, articleOf } from './article.ts';
import type { Doc } from './domain.ts';
import { CUT, slotOf } from './media.ts';

type Anchor = Doc<'comment'>['data']['anchor'];
type Sources = { board: Doc<'boardItem'>[]; drafts: Doc<'draft'>[]; versions: Doc<'version'>[] };

export const commentQuote = (words: string) => words.replace(/\s+/g, ' ').trim();
export function uniqueQuote(text: string, quote: string) {
  const words = commentQuote(text);
  const selected = commentQuote(quote);
  return Boolean(selected) && words.indexOf(selected) >= 0 && words.indexOf(selected) === words.lastIndexOf(selected);
}

function markdownWords(node: { type: string; value?: string; children?: unknown[] }): string {
  if (node.type === 'break') return ' ';
  if (node.value !== undefined) return node.value;
  const separator = node.type === 'table' || node.type === 'tableRow' ? ' ' : '';
  return node.children?.map((child) => markdownWords(child as typeof node)).join(separator) ?? '';
}

/** Resolve within the original owner before interpreting the card, field, text, or image. */
export function commentTarget(sources: Sources, anchor: Anchor) {
  const { targetId, card = targetId, field, artwork, quote } = anchor;
  const item = sources.board.find((doc) => doc.id === targetId);
  const draft = sources.drafts.find((doc) => doc.id === targetId || doc.data.frames.some((f) => f.id === targetId) || doc.data.video?.shots.some((s) => s.id === targetId));
  const version = sources.versions.find((doc) => doc.id === (anchor.versionId ?? (artwork !== undefined ? draft?.data.showing : null)) && doc.data.draftId === draft?.id);
  if ((!item && !draft) || (anchor.versionId && !version)) return;
  const data = draft?.data;
  const frame = data?.frames.find((f) => f.id === targetId);
  const shot = data?.video?.shots.find((s) => s.id === targetId);
  const base = { item, draft, version };
  let value: string | undefined;
  let file: string | null | undefined;
  if (item && card === item.id) {
    if (field === 'title' || field === 'text') value = item.data[field];
    file = item.data.media;
  } else if (data && draft) {
    if (card === 'pic:' + targetId && frame) value = frame.picture;
    else if (card === 'say:' + targetId && shot?.voice) value = shot.voice;
    else if (card === 'same:' + draft.id && targetId === draft.id && data.video) {
      if (field === 'music') value = data.video.music;
      else if (field) value = Object.entries(data.video.continuity).find(([key]) => key === field)?.[1] || undefined;
    } else if (card === 'cut:' + draft.id && targetId === draft.id && data.video && version) {
      file = slotOf(version.data, CUT)?.media ?? null;
    } else if (card.startsWith('ref:' + targetId + ':') && (frame || shot)) {
      if (!(frame ?? shot)?.refIds.includes(card.slice(('ref:' + targetId + ':').length))) return;
    } else if (card === targetId || (field === 'caption' && targetId === draft.id && data.frames.length === 1 && card === data.frames[0]?.id)) {
      if (targetId === draft.id) {
        if (field === 'caption' || field === 'body') value = data[field];
        if (field === 'article-brief') value = data.article?.imageBrief;
        if (field === 'article' || field?.startsWith('figure:')) {
          // Drafts renders the currently shown version of a legacy illustrated article.
          const shown = sources.versions.find((doc) => doc.id === data.showing && doc.data.draftId === draft.id);
          const article = articleOf(data, shown?.data);
          if (field === 'article') {
            const markdown = articleMarkdown(article, () => '/media/image');
            value = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }).children.map(markdownWords).join('\n\n');
          } else {
            const image = articleImages(article).find((img) => 'figure:' + img.id === field);
            if (image?.media) { file = image.media; value = ''; }
          }
        }
      } else {
        if (frame && (field === 'headline' || field === 'sub')) value = frame[field];
        if (shot && (field === 'sees' || field === 'camera' || field === 'onScreen')) value = shot[field];
        const slot = version && slotOf(version.data, targetId);
        file = slot?.media ?? null;
      }
    } else return;
  } else return;
  if (field && value === undefined) return;
  // Legacy writing comments already have a quote but no field.
  if (quote && !uniqueQuote(value ?? data?.caption ?? '', quote)) return;
  if (artwork !== undefined && file !== artwork) return;
  return { ...base, value, file };
}
