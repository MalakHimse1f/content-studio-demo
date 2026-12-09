// What the screen that makes a new workflow is called, kept in one place so the top bar's crumb, the screen's heading,
// its next step and the Workflows page's button never disagree.
import { useSyncExternalStore } from 'react';

import { go } from '../lib/route.ts';

/**
 * What the create screen is called, and its next step says: "Study a format" when what is made is a format (the Making
 * shelf), "New workflow" when it is not (Research, Upkeep).
 */
export const createName = (makesFormat: boolean) => (makesFormat ? 'Study a format' : 'New workflow');
export type CreateShelf = 'making' | 'research' | 'upkeep';
let naming: CreateShelf = 'making';
const heard = new Set<() => void>();
const presets = new Map<string, CreateShelf>();
/** The shelf the create screen is making a workflow for. Set by the screen as the person changes it. */
export const nameCreate = (shelf: CreateShelf) => { if (shelf !== naming) { naming = shelf; for (const l of heard) l(); } };
export const useCreateName = () => createName(useSyncExternalStore((l) => (heard.add(l), () => void heard.delete(l)), () => naming) === 'making');
/** The shelf the create screen opens on for this brand, taken once. */
export const takeCreateShelf = (workspaceId: string): CreateShelf => {
  const s = presets.get(workspaceId) ?? 'making';
  // Cleared after this render, not in it: a render may run twice, and both must read the same shelf.
  setTimeout(() => presets.delete(workspaceId), 0);
  return s;
};
/** Opens the create screen for a shelf: Study a format for Making, New workflow for the others. */
export function openCreate(workspaceId: string, shelf: CreateShelf) {
  presets.set(workspaceId, shelf);
  nameCreate(shelf);
  go('workflows', 'new');
}

