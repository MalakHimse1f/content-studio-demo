import { useSyncExternalStore } from 'react';
import type { ArticleLayout } from '@studio/shared/article';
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
const same = (a: ArticleFields[keyof ArticleFields], b: ArticleFields[keyof ArticleFields]) =>
  a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b));

export const hasArticleEdits = ({ base, value }: ArticleSession) => keys.some((key) => !same(base[key], value[key]));

/** Merge independent changes. Competing edits to one field require the owner's choice. */
export function mergeArticleEdit(edit: ArticleSession, latest: ArticleFields, preferSaved = false) {
  const value = { ...latest };
  const conflicts: string[] = [];
  for (const key of keys) {
    const mine = edit.value[key];
    if (same(edit.base[key], mine)) continue;
    const conflict = !same(edit.base[key], latest[key]) && !same(mine, latest[key]);
    if (conflict) conflicts.push(labels[key]);
    if (!conflict || !preferSaved) Object.assign(value, { [key]: mine });
  }
  return { value, conflicts };
}
