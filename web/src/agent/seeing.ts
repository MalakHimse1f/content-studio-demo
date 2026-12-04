// What the agent can see: the page, the step, and what is open or selected. Every message to an agent
// carries it, and the chat shows it in a line.
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import type { Doc } from '@studio/shared/domain';
import { seeingLine, seenThings, type Seeing } from '@studio/shared/seeing';
import type { Route } from '../lib/route.ts';
import { useDocs, useStudio } from '../lib/store.ts';
import { useView } from '../studio/piece.ts';

/** The card selected on each piece's canvas. */
let cards: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export function selectOnCanvas(projectId: string, id: string) {
  if ((cards.get(projectId) ?? '') === id) return;
  cards = new Map(cards).set(projectId, id);
  for (const l of listeners) l();
}

let current: Seeing | null = null;
/** What is on screen right now, for whatever sends a message. */
export const onScreen = () => current;

export function useSeeing(route: Route, workspaceId: string): { seeing: Seeing; line: string } {
  const projectId = route.page === 'project' ? route.id : '';
  const view = useView(projectId);
  const card = useSyncExternalStore(subscribe, () => cards.get(projectId) ?? '');
  const docs = useStudio((s) => s.docs);
  const drafts = useDocs('draft', workspaceId);
  const seeing = useMemo<Seeing>(() => {
    const open = [route.id];
    const selected: string[] = [];
    let step = '';
    if (projectId) {
      // Where the piece opens when nothing was picked, as its header shows it.
      const first = drafts.filter((d) => d.data.projectId === projectId).sort((a, b) => a.data.label.localeCompare(b.data.label))[0];
      const ws = view.ws || first?.id || 'board';
      step = ws === 'board' ? 'board' : ws.startsWith('final') ? 'final' : ws.startsWith('edit:') ? 'edit' : 'draft';
      open.push(step === 'final' ? ws.slice(6) : step === 'edit' ? ws.slice(5) : step === 'draft' ? ws : '');
      if (step === 'final' && !ws.slice(6)) open.push((docs.get(first?.id ?? '') as Doc<'draft'> | undefined)?.data.showing ?? '');
      selected.push(card, view.goal?.comment?.id ?? '');
    }
    const real = (ids: string[]) => [...new Set(ids)].filter((i) => i && docs.has(i));
    return { page: route.page, step, open: real(open), selected: real(selected) };
  }, [route.page, route.id, projectId, view, card, docs, drafts]);
  const line = useMemo(() => seeingLine(seeing, seenThings(seeing, (i) => docs.get(i), workspaceId)), [seeing, docs, workspaceId]);
  useEffect(() => {
    current = seeing;
  }, [seeing]);
  return { seeing, line };
}
