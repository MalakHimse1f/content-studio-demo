// What a draft needs pictures or video for, and how a finished slide is put together.
import type { Data } from './domain.ts';

type Draft = Data<'draft'>;
type Version = Data<'version'>;
type Project = Data<'project'>;

/** The place the finished video goes. */
export const CUT = 'cut';

export type Aspect = '9:16' | '4:5' | '1:1' | '16:9';
export const PIXELS: Record<Aspect, { w: number; h: number }> = {
  '9:16': { w: 1080, h: 1920 }, '4:5': { w: 1080, h: 1350 }, '1:1': { w: 1080, h: 1080 }, '16:9': { w: 1920, h: 1080 },
};

export function aspectOf(project: Pick<Project, 'format' | 'platform'>, draft?: Pick<Draft, 'video'> | null): Aspect {
  if (draft?.video) return draft.video.aspect;
  if (project.format === 'story') return '9:16';
  if (project.format === 'image_post' && (project.platform === 'linkedin' || project.platform === 'x')) return '1:1';
  return '4:5';
}

export type Place = { id: string; label: string; kind: 'picture' | 'shot' | 'cut' };

export function placesOf(draft: Pick<Draft, 'frames' | 'video'>): Place[] {
  if (draft.video) {
    return [
      ...draft.video.shots.map((s, i): Place => ({ id: s.id, label: s.part || `Shot ${i + 1}`, kind: 'shot' })),
      { id: CUT, label: 'Finished video', kind: 'cut' },
    ];
  }
  return draft.frames.map((f, i): Place => ({ id: f.id, label: draft.frames.length > 1 ? `Slide ${i + 1}` : 'The picture', kind: 'picture' }));
}

export const slotOf = (version: Pick<Version, 'items'>, place: string) => version.items.find((i) => i.frameId === place);

/** What a run of making fills: every slide; every shot; or, for a piece drawn in code, the video itself. */
export function placesToMake(draft: Pick<Draft, 'frames' | 'video'>): Place[] {
  if (!draft.video) return placesOf(draft);
  const wanted = draft.video.style === 'motion' ? 'cut' : 'shot';
  return placesOf(draft).filter((p) => p.kind === wanted);
}

/** What is still missing before this version can be posted. A video needs its finished file, or every shot. */
export function stillMissing(draft: Pick<Draft, 'frames' | 'video'>, version: Pick<Version, 'items'>): Place[] {
  if (draft.video && slotOf(version, CUT)?.media) return [];
  return placesToMake(draft).filter((p) => !slotOf(version, p.id)?.media);
}

/** Slides whose picture carries words the draft has since changed, by their number. */
export function behindWords(draft: Pick<Draft, 'frames'>, version: Pick<Version, 'items'>): Array<{ frameId: string; number: number }> {
  return draft.frames.flatMap((frame, i) => {
    const item = slotOf(version, frame.id);
    const behind = item?.media && !item.typeset && !item.own && (item.headline !== frame.headline || item.sub !== frame.sub);
    return behind ? [{ frameId: frame.id, number: i + 1 }] : [];
  });
}

const PHOTOGRAPHIC = /\b(photo\w*|close[- ]up|camera|window light|lens|shot on)\b/i;

/** Slides the draft planned as photographs that were drawn instead, by their number. */
export function drawnForPhoto(draft: Pick<Draft, 'frames'>, version: Pick<Version, 'items'>): Array<{ frameId: string; number: number }> {
  return draft.frames.flatMap((frame, i) => (slotOf(version, frame.id)?.media && slotOf(version, frame.id)!.tool === 'Drawn in code' && PHOTOGRAPHIC.test(frame.picture)
    ? [{ frameId: frame.id, number: i + 1 }]
    : []));
}

/** How wide a slide is drawn on the canvas, which the studio's lettering is sized against. */
export const slideBase = (frames: number) => (frames > 1 ? 270 : 300);

const escape = (words: string) => words.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * The picture with its words set on it, laid out exactly as the canvas shows it (see `.slide.has` in
 * the web app's styles) and drawn at full size.
 */
export function slideHtml({ picture, headline, sub, first, width, height, base }: {
  picture: string; headline: string; sub: string; first: boolean; width: number; height: number; base: number;
}): string {
  const k = width / base;
  const tall = height / width > 1.5;
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:#000}
#s{position:relative;zoom:${k};width:${base}px;height:${height / k}px;overflow:hidden;font-family:"Geist","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
img{display:block;width:100%;height:100%;object-fit:cover}
.ov{position:absolute;left:0;right:0;bottom:0;padding:34px 14px ${tall ? 62 : 15}px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.6))}
.t{font-size:${first ? 22 : 17}px;font-weight:600;line-height:1.1;letter-spacing:-.03em;text-wrap:balance}
.u{font-size:12px;line-height:1.35;margin-top:6px;text-wrap:pretty}
</style><div id="s"><img src="${picture}" alt="">${headline || sub ? `<div class="ov">${headline ? `<div class="t">${escape(headline)}</div>` : ''}${sub ? `<div class="u">${escape(sub)}</div>` : ''}</div>` : ''}</div>`;
}
