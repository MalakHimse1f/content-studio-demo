// A piece's versions as the screen needs them: what each one is doing, and what the buttons ask for.
import { useMemo, useSyncExternalStore } from 'react';

import type { Doc } from '@studio/shared/domain';
import { placesOf, slotOf, stillMissing } from '@studio/shared/media';
import type { ProviderInfo } from '@studio/shared/protocol';
import type { Choice } from '../lib/agents.ts';
import { op } from '../lib/api.ts';
import { getState, useDocs } from '../lib/store.ts';
import { castHold, castOf } from '@studio/shared/roles';
import { workflowsFor } from '@studio/shared/workflows';
import { whenCast } from './Cast.tsx';
import { failed, toast } from '../shell/Toasts.tsx';

type Version = Doc<'version'>;

export function useVersions(workspaceId: string, projectId: string): Version[] {
  const all = useDocs('version', workspaceId);
  return useMemo(() => all.filter((v) => v.data.projectId === projectId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [all, projectId]);
}

/** The spending an agent is waiting on before it can carry on with a version. */
export function useWaiting(workspaceId: string): ReadonlyMap<string, Doc<'estimate'>> {
  const estimates = useDocs('estimate', workspaceId);
  return useMemo(() => new Map(estimates.filter((e) => e.data.status === 'waiting' && e.data.versionId).map((e) => [e.data.versionId!, e])), [estimates]);
}

/** Versions with a video still being drawn, which can outlast the agent's turn. */
export function useDrawing(workspaceId: string): ReadonlySet<string> {
  const jobs = useDocs('job', workspaceId);
  return useMemo(() => new Set(jobs.filter((j) => j.data.status === 'running').flatMap((j) => j.data.targets.slice(0, 1))), [jobs]);
}

export type State = 'making' | 'waiting' | 'incomplete' | 'ready' | 'final';

export function stateOf(version: Version, draft: Doc<'draft'> | undefined, project: Doc<'project'>, waiting: boolean, drawing: boolean): State {
  if (project.data.finalVersionId === version.id) return 'final';
  if (waiting) return 'waiting';
  if (version.data.making || drawing) return 'making';
  return draft && stillMissing(draft.data, version.data).length ? 'incomplete' : 'ready';
}

export function stateWords(state: State, version: Version, draft: Doc<'draft'> | undefined) {
  if (state === 'final') return 'Final';
  if (state === 'waiting') return 'Waiting for your OK';
  if (state === 'making') return 'Being made';
  if (state === 'ready') return 'Ready to look at';
  const n = draft ? stillMissing(draft.data, version.data).length : 0;
  return n === 1 ? '1 still empty' : `${n} still empty`;
}

/** Every file a version shows, in order: slides as posted, or the finished video, or its shots. */
export function shownFiles(version: Version, draft: Doc<'draft'>): string[] {
  const places = placesOf(draft.data);
  const cut = slotOf(version.data, 'cut')?.media;
  if (draft.data.video && cut) return [cut];
  return places.flatMap((p) => {
    const item = slotOf(version.data, p.id);
    return item?.media ? [item.composed ?? item.media] : [];
  });
}

const using = (c: Choice) => ({ provider: c.provider || undefined, model: c.model || undefined, effort: c.effort || undefined });

/**
 * Has the media for a draft made. The studio first asks which Brand asset fills each role of the piece's format, when
 * a required one is open or the picks are not confirmed: nothing is made or priced before that.
 */
export const makeMedia = (draft: Doc<'draft'>, choice: Choice, ask: { instruction?: string; from?: string; versionId?: string; places?: string[]; moving?: boolean } = {}): Promise<Version | void> => {
  const send = () => op<Version>('media_make', { draftId: draft.id, ...ask, ...using(choice) }, draft.workspaceId).catch(failed);
  const docs = getState().docs;
  const project = docs.get(draft.data.projectId);
  if (project?.kind !== 'project' || !project.workspaceId) return send();
  const piece = project as Doc<'project'>;
  const flows = [...docs.values()].filter((d): d is Doc<'workflow'> => d.kind === 'workflow');
  const flow = workflowsFor(flows, piece.workspaceId).find((w) => w.key === piece.data.workflowKey);
  const hold = castHold(flow?.roles ?? [], castOf(piece.data), flow?.title ?? '');
  if (!hold) return send();
  return new Promise((resolve) => whenCast(piece, hold, () => resolve(send()), () => resolve()));
};

/** Everything to paste when posting: the long text of a written piece, then the caption and its tags. */
export const captionText = (caption: string, hashtags: string[]) => [caption, hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')].filter(Boolean).join('\n\n');
/** A version's caption as it goes out: with the line saying someone in it was made with AI, before the tags. */
export const captionOf = (version: Version, includeAiLine = true) => captionText([version.data.caption, includeAiLine ? version.data.aiLine : ''].filter(Boolean).join('\n\n'), version.data.hashtags);
export const textToPost = (version: Version, draft: Doc<'draft'>) => [draft.data.body, captionOf(version)].filter(Boolean).join('\n\n');

export const showVersion = (version: Version) => op('version_show', { draftId: version.data.draftId, versionId: version.id }, version.workspaceId).catch(failed);

/** Saves each file to the person's downloads, numbered in order. */
export function download(files: string[], name: string, mimeOf: (id: string) => string) {
  files.forEach((id, i) => {
    const mime = mimeOf(id);
    const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'video/quicktime' ? 'mov' : mime.split('/')[1] ?? 'file';
    const link = document.createElement('a');
    link.href = `/media/${id}?download=${encodeURIComponent(`${name}${files.length > 1 ? ` ${i + 1}` : ''}.${ext}`)}`;
    link.download = '';
    setTimeout(() => link.click(), i * 350);
  });
}

export const copy = (words: string, done: string) => navigator.clipboard.writeText(words).then(() => toast(done)).catch(() => failed(new Error('Your browser wouldn’t copy that.')));

/** What choosing an agent means for pictures, said before anything is made. */
export function makingWords(provider: ProviderInfo | undefined, drawn: boolean): string {
  if (drawn) return 'This one is drawn in code on your computer. Free.';
  const name = provider?.label ?? 'Your agent';
  return provider?.abilities.includes('Makes images')
    ? `${name} makes photographs with its own image tool, on your subscription. Graphics are drawn here for free. Anything that costs credits shows you the price first.`
    : `${name} has no image tool of its own. It draws graphics here for free; for photographs it asks to use a connected tool, with the price first, or writes prompts you can paste elsewhere.`;
}

/** Which version is open as a post. */
let open: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
/** The slide or shot a preview was opened to show. */
const focus = new Map<string, string>();
export const focusOf = (projectId: string) => focus.get(projectId) ?? '';
export const preview = (projectId: string, versionId: string | null, place = '') => {
  focus.set(projectId, place);
  const next = new Map(open);
  if (versionId) next.set(projectId, versionId);
  else next.delete(projectId);
  open = next;
  for (const l of listeners) l();
};
export const usePreview = (projectId: string) => useSyncExternalStore(subscribe, () => open.get(projectId) ?? null);
export const previewing = (projectId: string) => open.has(projectId);
