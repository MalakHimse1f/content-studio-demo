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

export function shotMedia(version: Pick<Version, 'items'> & Partial<Pick<Version, 'edit'>>, shotId: string) {
  const excerpt = version.edit?.excerpts?.[shotId];
  return excerpt?.layout === 'source' ? excerpt.media : slotOf(version, shotId)?.media;
}

/** What a run of making fills: every slide; every shot; or, for a piece drawn in code, the video itself. */
export function placesToMake(draft: Pick<Draft, 'frames' | 'video'>): Place[] {
  if (!draft.video) return placesOf(draft);
  const wanted = draft.video.style === 'motion' ? 'cut' : 'shot';
  return placesOf(draft).filter((p) => p.kind === wanted);
}

/** What is still missing before this version can be posted. A video needs its finished file, or every shot. */
export function stillMissing(draft: Pick<Draft, 'frames' | 'video'>, version: Pick<Version, 'items'> & Partial<Pick<Version, 'edit'>>): Place[] {
  if (draft.video && slotOf(version, CUT)?.media) return [];
  return placesToMake(draft).filter((p) => !shotMedia(version, p.id));
}

/** Slides whose picture carries words the draft has since changed, by their number. */
export function behindWords(draft: Pick<Draft, 'frames'>, version: Pick<Version, 'items'>): Array<{ frameId: string; number: number }> {
  return draft.frames.flatMap((frame, i) => {
    const item = slotOf(version, frame.id);
    const behind = item?.media && !item.typeset && !item.own && (item.headline !== frame.headline || item.sub !== frame.sub);
    return behind ? [{ frameId: frame.id, number: i + 1 }] : [];
  });
}

export type Shot = NonNullable<Draft['video']>['shots'][number];
export type CutSettings = Required<Omit<NonNullable<Version['edit']['shots'][string]>, 'sound'>> & { sound: string | null };

/** How one shot goes into the finished video: what was set, and otherwise what suits the kind of video. */
export function cutSettings(draft: Pick<Draft, 'video'>, version: Pick<Version, 'edit'> | undefined, shotId: string): CutSettings {
  const shot = draft.video?.shots.find((s) => s.id === shotId);
  const set = version?.edit.shots[shotId] ?? {};
  const ugc = draft.video?.style === 'ugc';
  const timed = shot && shot.to > shot.from ? shot.to - shot.from : 3;
  return {
    from: set.from ?? 0,
    seconds: set.seconds ?? Math.round(Math.min(120, Math.max(0.3, timed)) * 10) / 10,
    framing: set.framing ?? 'fill',
    words: set.words ?? (ugc ? 'top' : 'bottom'),
    // A phone clip made to look unpolished holds still; a brand still drifts in.
    push: set.push ?? !ugc,
    keepSound: set.keepSound ?? true,
    zoomIn: set.zoomIn ?? false,
    sound: set.sound ?? null,
  };
}

/** The shots with nothing in them yet. A video is joined once there are none. */
export const unfilledShots = (draft: Pick<Draft, 'video'>, version: Pick<Version, 'items' | 'edit'>) =>
  (draft.video?.shots ?? []).flatMap((s, i) => (shotMedia(version, s.id) ? [] : [{ id: s.id, number: i + 1 }]));

/** A whole video takes the place of its planned shots. A joined video uses the shots in order. */
export function goingOut(draft: Pick<Draft, 'frames' | 'video'>, version: Pick<Version, 'items' | 'edit'>): Place[] {
  const places = placesOf(draft);
  if (!draft.video) return places;
  const whole = cutState(draft, version) === 'whole';
  return places.filter((p) => (p.id === CUT) === whole);
}

/** The files themselves and their recorded inputs, visited at most once. */
export function mediaSources(ids: Iterable<string>, sources: (id: string) => Iterable<string>): Set<string> {
  const all = new Set(ids);
  for (const id of all) for (const source of sources(id)) all.add(source);
  return all;
}

/** Edits attached to shots that still exist. An old cue remains available to move to another shot. */
export function productionEdits(draft: Pick<Draft, 'video'>, version: Pick<Version, 'edit'>) {
  const shots = new Map((draft.video?.shots ?? []).map((shot) => [shot.id, shot]));
  const { captions, cues, takes } = version.edit;
  return {
    captions: captions.filter((cue) => !cue.shotId || shots.has(cue.shotId)),
    cues: cues.filter((cue) => !cue.shotId || shots.has(cue.shotId)),
    takes: Object.fromEntries(Object.entries(takes).filter(([id, take]) => shots.get(id)?.recording?.kind === take.kind)),
  };
}

/** The source files used to make a cut, including its sound. */
export function cutInputs(draft: Pick<Draft, 'video'>, version: Pick<Version, 'items' | 'edit'>): string[] {
  const { takes, cues } = productionEdits(draft, version);
  return [
    ...(draft.video?.shots ?? []).flatMap((shot) => [shotMedia(version, shot.id), cutSettings(draft, version, shot.id).sound, version.edit.excerpts?.[shot.id]?.media]),
    version.edit.voice, version.edit.music,
    ...Object.values(takes).filter((take) => take.kind === 'voice').map((take) => take.media),
    ...cues.map((cue) => cue.media),
  ].filter((id): id is string => Boolean(id));
}

/** Shots that are still pictures where moving footage was meant, by their number. */
export function stillShots(draft: Pick<Draft, 'video'>, version: Pick<Version, 'items' | 'edit'>, mimeOf: (media: string) => string | undefined) {
  if (!draft.video || draft.video.style === 'motion') return [];
  return draft.video.shots.flatMap((s, i) => {
    const media = shotMedia(version, s.id);
    return media && mimeOf(media)?.startsWith('image/') ? [{ id: s.id, number: i + 1 }] : [];
  });
}

export const FPS = 30;
/** A length in whole frames, as the join cuts it. */
export const inFrames = (seconds: number) => Math.max(1, Math.floor(seconds * FPS + 0.01)) / FPS;
export const excerptLength = (excerpt: Pick<NonNullable<Version['edit']['excerpts'][string]>, 'from' | 'to'>) => inFrames(excerpt.to - excerpt.from);

/** When each shot starts and how long it runs, as the join will have it: never longer than its clip. */
export function shotTimes(draft: Pick<Draft, 'video'>, version: Pick<Version, 'items' | 'edit'>, clipSeconds: (media: string) => number | null | undefined) {
  const rendered = version.edit.joined?.shotLengths;
  const lengths = rendered?.length === draft.video?.shots.length && cutState(draft, version) === 'current' ? rendered : undefined;
  let start = 0;
  return (draft.video?.shots ?? []).map((shot, index) => {
    const set = cutSettings(draft, version, shot.id);
    const media = slotOf(version, shot.id)?.media;
    const clip = media ? clipSeconds(media) : null;
    const excerpt = version.edit.excerpts?.[shot.id];
    const length = lengths?.[index] ?? (excerpt ? excerptLength(excerpt) : inFrames(clip ? Math.max(0.3, Math.min(set.seconds, clip - set.from)) : set.seconds));
    const at = { id: shot.id, start, length };
    start += length;
    return at;
  });
}

/** A short mark of everything that goes into the finished video. */
export function cutMark(draft: Pick<Draft, 'video'>, version: Pick<Version, 'items' | 'edit'>): string {
  const { voice, music, musicVolume, musicFrom } = version.edit;
  const { captions, cues, takes } = productionEdits(draft, version);
  const whole = JSON.stringify([
    draft.video?.aspect, draft.video?.style,
    (draft.video?.shots ?? []).map((s) => {
      const item = slotOf(version, s.id);
      const set = cutSettings(draft, version, s.id);
      const excerpt = version.edit.excerpts?.[s.id];
      if (excerpt) {
        const stacked = excerpt.layout === 'stacked';
        return [shotMedia(version, s.id), set.words === 'off' ? '' : item?.headline ?? s.onScreen,
          [set.words, set.zoomIn, set.sound, ...(stacked ? [set.from, set.framing] : [])],
          [excerpt.media, excerpt.from, excerpt.to, excerpt.layout, excerpt.audio]];
      }
      // Omit the default to keep the mark of cuts joined before this setting was added.
      const { zoomIn, ...original } = set;
      return [item?.media ?? null, set.words === 'off' ? '' : item?.headline ?? '', zoomIn ? set : original, ...(s.excerpt ? [s.excerpt] : [])];
    }),
    voice, music, music ? [musicVolume, musicFrom] : null,
    ...(captions.length || cues.length || Object.keys(takes).length || draft.video?.shots.some((s) => s.recording)
      ? [captions, cues, takes, draft.video?.shots.map((s) => s.recording?.kind ?? null)] : []),
  ]);
  return mediaMark(whole);
}

/** A short mark of ordered media and settings. */
export function mediaMark(whole: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < whole.length; i++) {
    a = Math.imul(a ^ whole.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ whole.charCodeAt(whole.length - 1 - i), 0x01000193);
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/**
 * How the finished video stands: not there, joined from the shots as they are, joined from shots that
 * have since changed, or a file of its own (drawn in code, or the person's).
 */
export function cutState(draft: Pick<Draft, 'video'>, version: Pick<Version, 'items' | 'edit'>): 'none' | 'current' | 'behind' | 'whole' {
  const media = slotOf(version, CUT)?.media;
  if (!media) return 'none';
  if (version.edit.joined?.media !== media) return 'whole';
  return version.edit.joined.from === cutMark(draft, version) ? 'current' : 'behind';
}

/** Notes on how words should look, which a writer sometimes leaves beside them: “(white text, dark outline)”. */
const STYLING = /\s*\([^()]*\b(?:(?:white|black|yellow|bold|large|small|big|on[- ]screen) text|text (?:overlay|sticker|at|on)|font|outlined?|lettering|drop shadow|lower[- ]third|typewriter|fades? (?:in|out)|pops? (?:in|up|on)|cent(?:er|re)d)\b[^()]*\)/gi;
export const stylingIn = (words: string) => (words.match(STYLING) ?? []).map((note) => note.trim());
/** The words a viewer reads. */
export const screenWords = (words: string) => words.replace(STYLING, '').replace(/[ \t]{2,}/g, ' ').trim();

/** The [bracketed gaps] still to be filled in some words, each once. */
export const gapsIn = (...words: string[]) => [...new Set(words.join('\n').match(/\[[^\][\n]{2,60}\]/g) ?? [])];

/** The gaps that would be posted with a version: in its caption or text, or lettered onto its pictures and shots. */
export function postedGaps(draft: Pick<Draft, 'frames' | 'video' | 'body'>, version: Pick<Version, 'items' | 'edit' | 'caption' | 'hashtags'>) {
  const shots = (cutState(draft, version) === 'whole' ? [] : draft.video?.shots ?? []).flatMap((shot, i) => {
    const item = slotOf(version, shot.id);
    const words = item && cutSettings(draft, version, shot.id).words !== 'off' ? screenWords(item.headline) : '';
    return gapsIn(words).length ? [{ id: shot.id, number: i + 1, gaps: gapsIn(words) }] : [];
  });
  const slides = draft.frames.flatMap((frame) => { const item = slotOf(version, frame.id); return item?.typeset ? [item.headline, item.sub] : []; });
  const written = draft.video || draft.frames.length ? '' : draft.body;
  const captions = cutState(draft, version) === 'whole' ? [] : productionEdits(draft, version).captions.map((cue) => cue.words);
  return { shots, all: gapsIn(...captions, ...shots.flatMap((s) => s.gaps), ...slides, version.caption, ...version.hashtags, written) };
}

/** “Shot 3 is a still picture.” */
export function stillWords(stills: Array<{ number: number }>, total: number) {
  if (stills.length === total) return 'Every shot is a still picture.';
  if (stills.length === 1) return `Shot ${stills[0]!.number} is a still picture.`;
  return `${stills.length > 4 ? `${stills.length} shots` : `Shots ${stills.map((s) => s.number).join(', ')}`} are still pictures.`;
}

/**
 * The words over a shot, sized from the frame's shorter side. The same rules draw them in the studio's
 * preview and in the finished video.
 */
export const WORDS_CSS = `.cutw{position:absolute;inset:0;container-type:size;pointer-events:none;font-family:"Geist","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.cutw>p{position:absolute;left:0;right:0;margin:0;padding:0 7cqw;text-wrap:balance;overflow-wrap:anywhere}
.cutw.at-top>p{top:15cqh}
.cutw.at-middle>p{top:50cqh;transform:translateY(-50%)}
.cutw.at-bottom>p{bottom:23cqh}
.cutw.wide.at-top>p{top:9cqh}
.cutw.wide.at-bottom>p{bottom:11cqh}
.cutw.brand>p,.cutw.motion>p{color:#fff;font-size:6.6cqmin;font-weight:600;line-height:1.14;letter-spacing:-.025em;text-shadow:0 .2cqmin .6cqmin rgba(0,0,0,.35),0 .4cqmin 4cqmin rgba(0,0,0,.5)}
.cutw.ugc>p{text-align:center;font-size:4.8cqmin;font-weight:600;line-height:1.62}
.cutw.ugc>p>span{color:#000;background:#fff;border-radius:1.2cqmin;padding:.7cqmin 1.9cqmin;box-decoration-break:clone;-webkit-box-decoration-break:clone}`;

export const wordsClass = (draft: Pick<Draft, 'video'>, at: string) =>
  `cutw ${draft.video?.style ?? 'brand'} at-${at}${draft.video && PIXELS[draft.video.aspect].h < PIXELS[draft.video.aspect].w * 1.5 ? ' wide' : ''}`;

/** A see-through page holding just a shot's words, to lay over it. */
export function wordsHtml(draft: Pick<Draft, 'video'>, words: string, at: string, width: number, height: number): string {
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:transparent}
body{position:relative}
${WORDS_CSS}
</style><div class="${wordsClass(draft, at)}"><p><span>${escape(words)}</span></p></div>`;
}

const PHOTOGRAPHIC = /\b(photo\w*|close[- ]up|camera|window light|lens|shot on)\b/i;

/** Slides the draft planned as photographs that were drawn instead, by their number. */
export function drawnForPhoto(draft: Pick<Draft, 'frames'>, version: Pick<Version, 'items'>): Array<{ frameId: string; number: number }> {
  return draft.frames.flatMap((frame, i) => (slotOf(version, frame.id)?.media && madeWithWords([slotOf(version, frame.id)!.tool])[0] === 'Drawn in code' && PHOTOGRAPHIC.test(frame.picture)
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
export function slideHtml({ picture, headline, sub, first, width, height, base, typeface = '' }: {
  picture: string; headline: string; sub: string; first: boolean; width: number; height: number; base: number; typeface?: string;
}): string {
  const brand = typeface.replace(/[^\w .'-]/g, '').trim();
  const k = width / base;
  const tall = height / width > 1.5;
  return `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden;background:#000}
#s{position:relative;zoom:${k};width:${base}px;height:${height / k}px;overflow:hidden;font-family:${brand ? `"${brand}",` : ''}"Geist","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
img{display:block;width:100%;height:100%;object-fit:cover}
.ov{position:absolute;left:0;right:0;bottom:0;padding:34px 14px ${tall ? 62 : 15}px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.6))}
.t{font-size:${first ? 22 : 17}px;font-weight:600;line-height:1.1;letter-spacing:-.03em;text-wrap:balance}
.u{font-size:12px;line-height:1.35;margin-top:6px;text-wrap:pretty}
</style><div id="s"><img src="${picture}" alt="">${headline || sub ? `<div class="ov">${headline ? `<div class="t">${escape(headline)}</div>` : ''}${sub ? `<div class="u">${escape(sub)}</div>` : ''}</div>` : ''}</div>`;
}

/** What a person would call the tools used: the studio's own actions are one thing to them, or nothing. A longer
 * description of something already named ("Drawn in code (HTML, CSS and SVG) by ...") is the same thing. */
export function madeWithWords(named: string[]): string[] {
  const words = [...new Set(named.flatMap((name) => {
    const tool = name.replace(/^mcp__studio__/, '').trim();
    if (!tool) return [];
    if (/^(graphic_render|motion_render)$|^drawn in code/i.test(tool)) return ['Drawn in code'];
    if (/^(media|version|project|library|playbook|job|fonts|clip|video)_[a-z_]+$/.test(tool)) return [];
    // Any other name written as code is said in words.
    return [/^[a-z0-9]+(_[a-z0-9]+)+$/.test(tool) ? tool.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : tool];
  }))];
  return words.filter((w) => !words.some((o) => o !== w && w.toLowerCase().startsWith(`${o.toLowerCase()} (`)));
}

// ---- Replacing a made asset with the person's real one ------------------------------------------------------------

/** The sounds laid under a whole video, which a person's own recording can take the place of. */
export const SOUNDS = ['voice', 'music'] as const;
export type SoundPlace = typeof SOUNDS[number];
export const isSoundPlace = (place: string): place is SoundPlace => (SOUNDS as readonly string[]).includes(place);

/**
 * How a version used to record that its voice or music was the person's own: a line in what it was made with. It is
 * read once into `edit.yours` when a version saved that way is loaded (see `ownSounds`), and never written again.
 */
export const LEGACY_YOURS: Record<SoundPlace, string> = { voice: 'Your own voice recording', music: 'Your own music' };

/** A version saved before `edit.yours`: which of its sounds were the person's own, and its made-with list without those lines. */
export function ownSounds(version: { edit?: { voice?: string | null; music?: string | null }; madeWith?: string[] }): { yours: Record<SoundPlace, boolean>; madeWith: string[] } {
  const said = version.madeWith ?? [];
  return {
    yours: { voice: Boolean(version.edit?.voice) && said.includes(LEGACY_YOURS.voice), music: Boolean(version.edit?.music) && said.includes(LEGACY_YOURS.music) },
    madeWith: said.filter((m) => m !== LEGACY_YOURS.voice && m !== LEGACY_YOURS.music),
  };
}

/** Whether the voice or music under a version is the person's own file. */
export const yoursSound = (version: Pick<Version, 'edit'>, place: SoundPlace): boolean =>
  Boolean(version.edit[place]) && Boolean(version.edit.yours?.[place]);

/** Whether what fills a place (a slide, a shot, the finished video, the voice or the music) is the person's own. */
export function isYours(version: Pick<Version, 'items' | 'edit'>, place: string): boolean {
  if (isSoundPlace(place)) return yoursSound(version, place);
  const item = slotOf(version, place);
  return Boolean(item?.media && item.own);
}

/** What kind of file replaces what is in a place, in words: the file picker's filter and the person's words. */
export function replaceKind(draft: Pick<Draft, 'video'>, place: string): { accept: string; word: string } {
  if (place === 'voice') return { accept: 'audio/*', word: 'voice recording' };
  if (place === 'music') return { accept: 'audio/*', word: 'music track' };
  if (place === CUT) return { accept: 'video/*', word: 'video' };
  if (draft.video) return { accept: 'image/png,image/jpeg,image/webp,video/*', word: 'clip or picture' };
  return { accept: 'image/png,image/jpeg,image/webp', word: 'picture' };
}

/** Whether a file of this type can take this place. Empty when it can, else why not in the person's words. */
export function replaceFits(draft: Pick<Draft, 'video'>, place: string, mime: string): string {
  const picture = mime.startsWith('image/') && mime !== 'image/svg+xml';
  const clip = mime.startsWith('video/');
  if (isSoundPlace(place)) return mime.startsWith('audio/') ? '' : `The ${place} takes a sound file.`;
  if (!draft.video && place !== CUT) return picture ? '' : 'This place takes a picture (PNG, JPEG or WebP).';
  if (place === CUT) return clip ? '' : 'The finished video has to be a video file.';
  return picture || clip ? '' : 'A shot takes a picture or a video clip.';
}
