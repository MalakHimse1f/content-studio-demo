// The edit of a video: where the playhead is, which shot is picked, and what the screen asks the studio to do.
import { useEffect, useState, useSyncExternalStore } from 'react';

import type { Doc } from '@studio/shared/domain';
import { slotOf } from '@studio/shared/media';
import { op, upload } from '../lib/api.ts';
import { useDocs } from '../lib/store.ts';
import { failed } from '../shell/Toasts.tsx';

/** A draft made of shots has an edit; a motion piece is drawn whole. */
export const hasEdit = (draft: Doc<'draft'> | undefined): boolean => Boolean(draft?.data.video && draft.data.video.style !== 'motion');
export const editOf = (draftId: string) => `edit:${draftId}`;
export const editedDraft = (ws: string, drafts: Doc<'draft'>[]) => (ws.startsWith('edit:') ? drafts.find((d) => d.id === ws.slice(5) && hasEdit(d)) : undefined);

/** `look` is an earlier cut being watched in place of the edit. */
type Head = { t: number; playing: boolean; shot: string; look: string };
const REST: Head = { t: 0, playing: false, shot: '', look: '' };
let heads: ReadonlyMap<string, Head> = new Map();
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export const headOf = (versionId: string) => heads.get(versionId) ?? REST;
export function setHead(versionId: string, change: Partial<Head>) {
  // Picking anything in the edit leaves the earlier cut.
  heads = new Map(heads).set(versionId, { ...headOf(versionId), ...(change.shot === undefined ? {} : { look: '' }), ...change });
  for (const l of listeners) l();
}
export const useHead = <T>(versionId: string, pick: (h: Head) => T): T => useSyncExternalStore(subscribe, () => pick(headOf(versionId)));

/** Moves the playhead on while something is playing, and back to the start at the end. */
export function useRunning(playing: boolean, length: number, advance: (move: (t: number) => number) => void) {
  useEffect(() => {
    if (!playing || length <= 0) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const passed = Math.min((now - last) / 1000, 0.25);
      last = now;
      advance((t) => (t + passed >= length ? 0 : t + passed));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, length]);
}

/** The joining of a version, as it stands: under way, or how the last one went. */
export function useJoin(version: Doc<'version'>) {
  const jobs = useDocs('job', version.workspaceId);
  const last = jobs.filter((j) => j.data.kind === 'video' && j.data.targets[0] === version.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1);
  return {
    running: last?.data.status === 'running' ? Math.round((last.data.progress ?? 0) * 100) : null,
    // A failure is old news once the edit has changed.
    error: last?.data.status === 'failed' && last.updatedAt >= version.updatedAt ? last.data.error : '',
    notes: last?.data.status === 'done' && slotOf(version.data, 'cut')?.media === last.data.result ? last.data.issues : [],
    id: last?.id,
  };
}

export const join = (version: Doc<'version'>) => op('video_join', { versionId: version.id }, version.workspaceId).catch(failed);

export const changeEdit = (version: Doc<'version'>, change: Record<string, unknown>) => op('video_edit', { versionId: version.id, ...change }, version.workspaceId).catch(failed);

export const putMedia = (version: Doc<'version'>, place: string, media: string | null) => op('version_put', { versionId: version.id, place, media }, version.workspaceId).catch(failed);

/** Brings a file of theirs into the studio, then does something with it. */
export const bring = (file: File | undefined, then: (media: string) => unknown) => (file ? upload(file).then((m) => then(m.id)).catch(failed) : undefined);

/** What is being dragged from the bin. */
export const DRAG = 'text/x-studio-media';

const waves = new Map<string, Promise<number[]>>();
async function measure(media: string): Promise<number[]> {
  const bytes = await (await fetch(`/media/${media}`)).arrayBuffer();
  const context = new OfflineAudioContext(1, 1, 8000);
  const sound = await context.decodeAudioData(bytes);
  const samples = sound.getChannelData(0);
  const bars = 160;
  const size = Math.max(1, Math.floor(samples.length / bars));
  const peaks = Array.from({ length: bars }, (_, i) => {
    let top = 0;
    for (let j = i * size; j < Math.min(samples.length, (i + 1) * size); j += 4) top = Math.max(top, Math.abs(samples[j]!));
    return top;
  });
  const most = Math.max(...peaks, 0.001);
  return peaks.map((p) => p / most);
}

/** The shape of a sound file, from the sound itself. Empty until it has been read. */
export function useWave(media: string | null): number[] {
  const [peaks, setPeaks] = useState<number[]>([]);
  useEffect(() => {
    setPeaks([]);
    if (!media) return;
    let here = true;
    let found = waves.get(media);
    if (!found) waves.set(media, (found = measure(media).catch(() => [])));
    void found.then((p) => here && setPeaks(p));
    return () => { here = false; };
  }, [media]);
  return peaks;
}

export const clockWords = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
