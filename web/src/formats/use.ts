// The formats a brand has, as the screens read them: both halves joined, the formats to study, and how a study is
// started from wherever the person is.
import type { Doc } from '@studio/shared/domain';
import { FORMAT_KIND_LABEL, formatMakes, formatsFor, modeForPost, type FormatInForce, type FormatKind } from '@studio/shared/formats';
import { workflowsFor } from '@studio/shared/workflows';
import { go } from '../lib/route.ts';
import { useDocs } from '../lib/store.ts';

export function useFormats(workspaceId: string) {
  const flows = workflowsFor(useDocs('workflow', workspaceId), workspaceId);
  const formats = formatsFor(flows, useDocs('contentFormat', workspaceId), workspaceId);
  const studies = useDocs('formatStudy', workspaceId).filter((s) => s.workspaceId === workspaceId && s.data.status === 'open').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { flows, formats, studies, find: (key: string | null | undefined) => (key ? formats.find((f) => f.key === key) : undefined) };
}

/** The formats that can make this post, on first. */
export const makers = (formats: FormatInForce[], piece: { format: Doc<'concept'>['data']['format']; platform: Doc<'concept'>['data']['platform'] }) =>
  formats.filter((f) => f.active && f.kind && formatMakes(f, piece));

export const KIND_ORDER: FormatKind[] = ['short_video', 'long_video', 'image', 'carousel', 'text_post', 'article'];
export const kindName = (kind: FormatKind | '') => (kind ? FORMAT_KIND_LABEL[kind] : 'Kind not said yet');

/** How a format's origin reads as a short tag. */
export const originTag = (f: FormatInForce): string =>
  f.shipped ? 'Shipped' : f.origin === 'studied' ? `Studied from ${f.captureIds.length} ${f.captureIds.length === 1 ? 'post' : 'posts'}` : f.origin === 'shipped' ? 'Yours, from shipped' : 'Described by you';

/** A study about to be started: what it is a study of, so New workflow opens knowing it. */
export type Studying = { studyId?: string; conceptId?: string; ground?: string; post?: Doc<'concept'>['data']['format'] };
const pending = new Map<string, Studying>();
export const studyingFor = (workspaceId: string) => pending.get(workspaceId);
export const clearStudying = (workspaceId: string) => void pending.delete(workspaceId);
export const modeOf = (s: Studying) => (s.post ? modeForPost(s.post) : 'mode-video');
/** Opens the study screen with what is being studied already in it. */
export function openStudy(workspaceId: string, what: Studying) {
  pending.set(workspaceId, what);
  go('workflows', 'new');
}
