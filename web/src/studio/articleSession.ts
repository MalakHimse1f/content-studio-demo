import { useSyncExternalStore } from 'react';
import { articlePlacement, articleSections, type ArticleLayout, type InlineImage } from '@studio/shared/article';
import type { MediaInfo } from '@studio/shared/domain';
import { onChanges } from '../lib/store.ts';

export type ArticleFields = ArticleLayout & { body: string };
export type ArticleSession = {
  base: ArticleFields;
  value: ArticleFields;
  uploaded: MediaInfo[];
  busy: 'Uploading image…' | 'Saving draft…' | null;
  savedRev?: number;
};

// Editor buffers live for the app session, independently of the selected project or studio step.
const edits = new Map<string, ArticleSession>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));

export function setArticleEdit(id: string, edit: ArticleSession | undefined) {
  if (edit) edits.set(id, edit);
  else if (!edits.delete(id)) return;
  for (const listener of listeners) listener();
}

export const useArticleEdit = (id: string | undefined) => useSyncExternalStore(subscribe, () => edits.get(id ?? ''));
export function updateArticleEdit(id: string, update: (edit: ArticleSession) => ArticleSession, initial?: ArticleSession) {
  const current = edits.get(id) ?? initial;
  if (current) setArticleEdit(id, update(current));
}
onChanges(({ changes }) => {
  for (const change of changes) if (change.type === 'delete') setArticleEdit(change.id, undefined);
});

const labels = { body: 'body', headline: 'headline', imageBrief: 'image brief', hero: 'hero image', inline: 'inline images' } satisfies Record<keyof ArticleFields, string>;
const keys = Object.keys(labels) as (keyof ArticleFields)[];
const same = (a: unknown, b: unknown) =>
  a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

export const hasArticleEdits = ({ base, value }: ArticleSession) => keys.some((key) => !same(base[key], value[key]));

function mergeValue<T>(base: T, mine: T, saved: T, preferSaved: boolean, conflict: () => void): T {
  if (same(base, mine)) return saved;
  if (same(base, saved) || same(mine, saved)) return mine;
  conflict();
  return preferSaved ? saved : mine;
}

type Order = Map<string, Set<string>>;
const positions = (images: InlineImage[]) => new Map(images.map(({ id }, index) => [id, index]));
function precedes(indices: ReturnType<typeof positions>, a: string, b: string) {
  const first = indices.get(a);
  const second = indices.get(b);
  return first === undefined || second === undefined ? undefined : first < second;
}

function reaches(order: Order, start: string, target: string) {
  const seen = new Set<string>();
  const pending = [start];
  while (pending.length) {
    const id = pending.pop()!;
    if (id === target) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    pending.push(...order.get(id)!);
  }
  return false;
}

function sortedIds(order: Order) {
  const remaining = new Set(order.keys());
  const result: string[] = [];
  while (remaining.size) {
    const next = [...remaining].find((id) => ![...remaining].some((before) => order.get(before)!.has(id)));
    if (next === undefined) return null;
    remaining.delete(next);
    result.push(next);
  }
  return result;
}

/** Merge relative order for surviving IDs, including inserts. A cycle means the reorders cannot all stand. */
function figureOrder(ids: string[], base: InlineImage[], mine: InlineImage[], saved: InlineImage[], preferSaved: boolean, conflict: () => void) {
  const [before, local, remote] = [positions(base), positions(mine), positions(saved)];
  const order: Order = new Map(ids.map((id) => [id, new Set()]));
  for (const [index, a] of ids.entries()) {
    for (const b of ids.slice(index + 1)) {
      const old = precedes(before, a, b);
      const left = precedes(local, a, b);
      const right = precedes(remote, a, b);
      const first = left === undefined || right === undefined ? left ?? right ?? old : mergeValue(old, left, right, preferSaved, conflict);
      if (first !== undefined) order.get(first ? a : b)!.add(first ? b : a);
    }
  }
  const sorted = sortedIds(order);
  if (sorted) return sorted;

  conflict();
  const preferred = preferSaved ? remote : local;
  const compatible: Order = new Map(ids.map((id) => [id, new Set()]));
  const cyclic: [string, string][] = [];
  for (const [a, following] of order) {
    for (const b of following) {
      if (reaches(order, b, a)) cyclic.push([a, b]);
      else compatible.get(a)!.add(b);
    }
  }
  // Resolve only the cyclic relationships. Keep independent reorders and anchor other-side inserts where possible.
  const unplaced: [string, string][] = [];
  for (const [a, b] of cyclic) {
    const first = precedes(preferred, a, b);
    if (first === undefined) unplaced.push([a, b]);
    else compatible.get(first ? a : b)!.add(first ? b : a);
  }
  for (const [a, b] of unplaced) if (!reaches(compatible, b, a)) compatible.get(a)!.add(b);
  return sortedIds(compatible)!;
}

function mergeInline(base: InlineImage[], mine: InlineImage[], saved: InlineImage[], body: string, preferSaved: boolean, conflicts: string[]) {
  const byId = (images: InlineImage[]) => new Map(images.map((image) => [image.id, image]));
  const [before, local, remote] = [byId(base), byId(mine), byId(saved)];
  const combined = new Map<string, InlineImage>();
  const ids = new Set([...local.keys(), ...remote.keys()]);
  for (const [index, id] of [...ids].entries()) {
    const old = before.get(id);
    const left = local.get(id);
    const right = remote.get(id);
    let hasConflict = false;
    const conflict = () => { hasConflict = true; };
    const pick = <T,>(previous: T, changed: T, latest: T) => mergeValue(previous, changed, latest, preferSaved, conflict);
    let image: InlineImage | undefined;
    if (!old || !left || !right) image = pick(old, left, right);
    else {
      const { after: previous, ...oldContent } = old;
      const { after: mineAfter, ...mineContent } = left;
      const { after: savedAfter, ...savedContent } = right;
      // A replacement travels with its own description and credit.
      const content = old.media !== left.media || old.media !== right.media
        ? pick(oldContent, mineContent, savedContent)
        : { id, media: old.media, alt: pick(old.alt, left.alt, right.alt), caption: pick(old.caption, left.caption, right.caption) };
      image = { ...content, after: pick(previous, mineAfter, savedAfter) };
    }
    if (image) combined.set(id, image);
    if (hasConflict) conflicts.push('inline image ' + (index + 1));
  }
  const sections = articleSections(body);
  const placement = (image: InlineImage) => articlePlacement(image.after, sections);
  const groups = new Map<string | null, string[]>();
  for (const [id, image] of combined) {
    const section = placement(image);
    const group = groups.get(section);
    if (group) group.push(id);
    else groups.set(section, [id]);
  }
  const orderConflict = () => {
    if (!conflicts.includes('inline image order')) conflicts.push('inline image order');
  };
  for (const [section, ids] of groups) {
    const inSection = (images: InlineImage[]) => images.filter((image) => placement(image) === section);
    groups.set(section, figureOrder(ids, inSection(base), inSection(mine), inSection(saved), preferSaved, orderConflict));
  }
  // Preserve the order of section slots in the editor, even when earlier drafts interleaved them.
  return [...combined.values()].map((image) => combined.get(groups.get(placement(image))!.shift()!)!);
}

/** Merge independent changes. Competing edits to one field require the owner's choice. */
export function mergeArticleEdit(edit: ArticleSession, latest: ArticleFields, preferSaved = false) {
  const value = { ...latest };
  const conflicts: string[] = [];
  for (const key of keys) {
    if (key === 'inline' && !same(edit.base.inline, edit.value.inline) && !same(edit.base.inline, latest.inline)) {
      value.inline = mergeInline(edit.base.inline, edit.value.inline, latest.inline, value.body, preferSaved, conflicts);
    } else {
      Object.assign(value, { [key]: mergeValue(edit.base[key], edit.value[key], latest[key], preferSaved, () => conflicts.push(labels[key])) });
    }
  }
  return { value, conflicts };
}
