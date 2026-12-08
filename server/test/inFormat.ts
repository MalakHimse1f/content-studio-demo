// Every new idea carries a format decision. Tests that are about something else say the plain one for the kind of
// post: the shipped format with the steps that kind of post was always made with.
import { pickOld } from '../src/ops/contentFormats.ts';

type Args = { id?: string; idea?: Record<string, unknown> } & Record<string, unknown>;

export const formatKeyFor = (post: string, platform = 'instagram'): string => pickOld(post as never, platform as never, undefined);

export function inFormat<T>(args: T): T {
  const a = args as Args;
  if (!a || a.id || !a.idea || a.idea.formatKey || a.idea.studyId) return args;
  return { ...a, idea: { ...a.idea, formatKey: formatKeyFor(String(a.idea.format ?? 'text_post'), String(a.idea.platform ?? 'instagram')), formatWhy: 'It is the plain format for this kind of post.' } } as T;
}
