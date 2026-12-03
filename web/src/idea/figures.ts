// The numbers read off a source, as short lines. Only what was actually read.
import type { Data } from '@studio/shared/domain';
import { PLATFORM_LABEL, PLATFORM_UNIT } from '@studio/shared/labels';
import { timesUsual } from '@studio/shared/research';

export function figures(source: Data<'capture'>, short: (n: number) => string): string[] {
  const platform = source.platform as keyof typeof PLATFORM_LABEL;
  const times = timesUsual(source);
  const who = [
    source.account,
    PLATFORM_LABEL[platform] ?? '',
    source.audience === null ? '' : `${short(source.audience)} ${PLATFORM_UNIT[platform] ?? 'followers'}`,
    source.postedAt ? new Date(source.postedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '',
  ];
  const did = [
    times ? `${times}× usual` : '',
    ...(['views', 'likes', 'comments', 'shares', 'saves'] as const).map((k) => (source.stats[k] === null ? '' : `${short(source.stats[k]!)} ${k}`)),
  ];
  return [who, did].map((line) => line.filter(Boolean).join(' · ')).filter(Boolean);
}
