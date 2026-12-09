// Every new idea carries a format decision. Tests that are about something else say the plain one for the kind of
// post: the shipped format with the steps that kind of post was always made with.
import { workflowsFor } from '@studio/shared/workflows';
import { pickOld } from '../src/ops/contentFormats.ts';

type Args = { id?: string; idea?: Record<string, unknown> } & Record<string, unknown>;

export const formatKeyFor = (post: string, platform = 'instagram'): string => pickOld(post as never, platform as never, undefined);

export function inFormat<T>(args: T): T {
  const a = args as Args;
  if (!a || a.id || !a.idea || a.idea.formatKey || a.idea.studyId) return args;
  return { ...a, idea: { ...a.idea, formatKey: formatKeyFor(String(a.idea.format ?? 'text_post'), String(a.idea.platform ?? 'instagram')), formatWhy: 'It is the plain format for this kind of post.' } } as T;
}

/**
 * Nothing is made for a piece until the person has confirmed what fills its format's roles. Tests about something
 * else say so for every piece: each required role gets a new one to be made, and the picks are confirmed.
 */
export function confirmRoles(store: { list: (kind: never, workspaceId?: never) => unknown[]; write: (actor: never, summary: string, work: (w: never) => unknown) => unknown }): void {
  const s = store as unknown as import('../src/store/store.ts').Store;
  for (const p of s.list('project')) {
    if (p.data.cast?.confirmedAt) continue;
    const flow = workflowsFor(s.list('workflow', p.workspaceId ?? undefined), p.workspaceId).find((w) => w.key === p.data.workflowKey);
    const picks = Object.fromEntries((flow?.roles ?? []).filter((r) => r.required).map((r) => [r.key, { assetIds: [], make: `A new ${r.name.toLowerCase()} for this piece`, skipped: false, why: '', by: 'you' as const }]));
    s.write({ type: 'user' }, 'Confirmed what fills the roles', (w) => w.update('project', p.id, { cast: { picks: { ...(p.data.cast?.picks ?? {}), ...picks }, confirmedAt: '2026-01-01T00:00:00.000Z' } }));
  }
}
