import { Fragment, type KeyboardEvent as ReactKey, type MouseEvent as ReactClick } from 'react';

import { commentQuote } from '@studio/shared/commentTarget';
import { COMMENT_QUOTE_LIMIT } from '@studio/shared/domain';
import type { Anchor } from './CommentPop.tsx';

export const commentMark = (active: boolean, label: string, field?: string, part?: 'quote' | 'spot') => ({
  'data-comment': label, 'data-field': field, 'data-part': part, tabIndex: active ? 0 : undefined,
  role: active ? 'group' as const : undefined,
  'aria-label': active ? 'Comment on ' + label : undefined,
});

export function CommentText({ value, active, field, label }: { value: string; active: boolean; field: string; label: string }) {
  return value.split(/(\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*)/).map((part, i) => i % 2 || !part.trim()
    ? <Fragment key={i}>{part}</Fragment>
    : <span key={i} {...commentMark(active, label + ': ' + commentQuote(part).slice(0, 80), field, 'quote')}>{part}</span>);
}

export function isCommentKey(e: KeyboardEvent | ReactKey) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.repeat || e.key.toLowerCase() !== 'c') return false;
  return !(e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input, textarea, select, [role="dialog"]')));
}

export type PickedComment = {
  el: HTMLElement; label: string; field?: string; quote?: string; spot?: { x: number; y: number }; at: DOMRect;
  /** Where it was clicked on the screen, or the middle of what was picked from the keyboard. */
  point: { x: number; y: number };
};

export function pickComment(e: ReactClick | ReactKey, open: (picked: PickedComment) => void) {
  if (!(e.target instanceof Element)) return;
  // Keep source links, preview buttons and native controls usable inside commentable cards.
  if (e.target.closest('a[href], button, input, select, textarea, summary, [role="button"], [role="link"], audio[controls], video[controls]')) return;
  const el = e.target.closest<HTMLElement>('[data-comment][tabindex="0"]');
  if (!el || !e.currentTarget.contains(el)) return;
  const pointer = 'clientX' in e;
  if (!pointer && (e.target !== el || (e.key !== 'Enter' && e.key !== ' '))) return;
  e.preventDefault();
  e.stopPropagation();
  const selection = getSelection();
  const selected = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : null;
  const within = selected && el.contains(selected.startContainer) && el.contains(selected.endContainer);
  if (pointer && selected && el.dataset.field && !within) return;
  const text = within ? selected.toString() : el.dataset.part === 'quote' ? el.textContent ?? '' : '';
  const quote = commentQuote(text).slice(0, COMMENT_QUOTE_LIMIT).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  if (el.dataset.part === 'quote' && !quote) return;
  const r = el.getBoundingClientRect();
  const ratio = (point: number, start: number, length: number) => Math.max(0, Math.min(1, (point - start) / length));
  const spot = el.dataset.part === 'spot'
    ? { x: pointer ? ratio(e.clientX, r.left, r.width) : 0.5, y: pointer ? ratio(e.clientY, r.top, r.height) : 0.5 }
    : undefined;
  const at = within ? selected.getBoundingClientRect() : r;
  selection?.removeAllRanges();
  const point = pointer ? { x: e.clientX, y: e.clientY } : { x: at.left + at.width / 2, y: at.top + at.height / 2 };
  open({ el, label: el.dataset.comment!, field: el.dataset.field, quote: quote || undefined, spot, at, point });
}

export const quoteLabel = (label: string, quote?: string) => quote ? label.split(': ')[0] + ' · “' + (quote.length > 62 ? quote.slice(0, 61) + '…' : quote) + '”' : label;

/** Finds the visible field or paragraph only inside the resolved owner. */
export function commentElement(root: HTMLElement | null, anchor: Anchor, bid?: string) {
  const scope = root && bid ? root.querySelector<HTMLElement>('[data-bid="' + CSS.escape(bid) + '"]') : root;
  if (!scope || (!anchor.field && anchor.artwork === undefined && !anchor.quote)) return scope;
  const fields = [...scope.querySelectorAll<HTMLElement>(anchor.field
    ? '[data-field="' + CSS.escape(anchor.field) + '"]'
    : anchor.artwork !== undefined ? '[data-part="spot"]' : '[data-part="quote"], [data-field="caption"]')];
  if (!anchor.quote) return fields[0] ?? null;
  const matching = fields.filter((el) => commentQuote(el.textContent ?? '').includes(commentQuote(anchor.quote!)));
  return matching.find((el) => el.dataset.part === 'quote' && !matching.some((other) => other !== el && el.contains(other))) ?? matching[0] ?? null;
}

export function highlightComment(el: HTMLElement, quote?: string) {
  if (quote && typeof Highlight === 'function') {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const text: Text[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) text.push(node as Text);
    const full = text.map((node) => node.data).join('');
    const pattern = commentQuote(quote).split(' ').map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    const found = [...full.matchAll(new RegExp(pattern, 'g'))];
    const locate = (offset: number) => {
      for (const node of text) {
        if (offset <= node.length) return { node, offset };
        offset -= node.length;
      }
    };
    const match = found.length === 1 ? found[0] : undefined;
    const start = match && locate(match.index);
    const end = match && locate(match.index + match[0].length);
    if (start && end) {
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      CSS.highlights.set('studio-comment', new Highlight(range));
      return () => { CSS.highlights.delete('studio-comment'); };
    }
  }
  el.setAttribute('data-comment-current', '');
  return () => el.removeAttribute('data-comment-current');
}
