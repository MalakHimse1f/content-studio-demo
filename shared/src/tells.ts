// What gives writing away as machine-made, checked the same way for the person and for agents. These
// rules are free and instant. A reader who didn't make the piece (ops/review.ts) looks for the rest.
import type { Data, Doc } from './domain.ts';
import { articleImages, articleOf } from './article.ts';
import { CUT, cutInputs, cutSettings, cutState, goingOut, madeWithWords, mediaMark, screenWords, shotMedia, slotOf, productionEdits } from './media.ts';
import { playbooksFor } from './playbooks.ts';

type Draft = Data<'draft'>;
type Version = Data<'version'>;

export type Words = { place: string; label: string; text: string };

/** The source of a note written when something flagged is waved through: it vouches for nothing. */
export const WAVED = 'Said it is fine when it was flagged';

export type Tell = {
  /** One per thing in one place. */
  id: string;
  /** Stays the same across versions, so what the person waved through stays waved. */
  key: string;
  place: string;
  label: string;
  /** The words it is about. */
  quote: string;
  why: string;
};

/** Every word that would be published, with where it sits. A version's words are the ones on its pictures. */
export function postedWords(draft: Draft, version?: Pick<Version, 'items' | 'edit' | 'caption' | 'hashtags'> | null): Words[] {
  const out: Words[] = [];
  const add = (place: string, label: string, ...texts: Array<string | undefined>) => {
    const text = texts.map((t) => (t ?? '').trim()).filter(Boolean).join('\n');
    if (text) out.push({ place, label, text });
  };
  draft.frames.forEach((frame, i) => {
    const item = version ? slotOf(version, frame.id) : undefined;
    const words = item?.media && !item.own ? item : frame;
    add(frame.id, draft.frames.length > 1 ? `Slide ${i + 1}` : 'On the picture', words.headline, words.sub);
  });
  if (!version || cutState(draft, version) !== 'whole') {
    draft.video?.shots.forEach((shot, i) => add(shot.id, shot.part || `Shot ${i + 1}`, screenWords(shot.onScreen), screenWords(shot.voice)));
  }
  const article = draft.article ? articleOf(draft) : null;
  if (article) add('body', 'The text', article.headline, article.body, ...articleImages(article).flatMap(({ alt, caption }) => [alt, caption]));
  else add('body', 'The text', draft.body);
  const from = version ?? draft;
  add('caption', 'Caption', from.caption, from.hashtags.join(' '));
  return out;
}

/** The phrases the writing playbook in force says to cut: everything it quotes under "Cut on sight". */
export function cutPhrases(playbook: string): string[] {
  const section = /^##\s*Cut on sight\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(playbook)?.[1] ?? '';
  return [...new Set([...section.matchAll(/["“]([^"“”\n]{3,40})["”]/g)].map((m) => m[1]!.trim()))];
}

const flat = (text: string) => text.replace(/[‘’]/g, '\'').toLowerCase();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A verb with the endings people give it: unlock, unlocks, unlocking; elevate, elevating; dive, diving. */
const bent = (word: string) => (word.length > 2 && word.endsWith('e')
  ? `${escape(word.slice(0, -1))}(?:e|es|ed|ing)`
  : `${escape(word)}(?:s|es|d|ed|ing|${escape(word.slice(-1))}ed|${escape(word.slice(-1))}ing)?`);
/** The phrase as whole words: the first may take a verb's endings, the last a plural. */
function phrase(words: string): RegExp {
  const parts = flat(words.replace(/[.,!?]+$/, '')).trim().split(/\s+/);
  const body = parts.map((w, i) => (i === 0 ? bent(w) : i === parts.length - 1 ? `${escape(w)}(?:s|es)?` : escape(w))).join('\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'u');
}

const CLAIM = /\b(?:I|we)(?:['’]ve| have)?\s+(?:just\s+|actually\s+)?(tried|tested|measured|photographed|filmed|compared|timed|surveyed|interviewed)\b[^.!?\n]{0,60}/i;
/** Something done with the hands, said in the first person and in the past, to a real thing: "we left one loaf
 * on the counter", "I sliced the loaf". It is only believable over pictures the person took themselves. */
const DID_VERBS = 'left|stored|baked|cooked|checked|sliced|weighed|tasted|wrapped|toasted|froze|reheated|poured|counted|sampled|tracked|logged|recorded';
const DID = new RegExp(`\\b(?:I|we|both of us|the two of us)(?:['’]ve| have)?\\s+(?:(?:just|actually|then|also|each|both|all|first|really)\\s+)*(${DID_VERBS})\\s+(?:(?:a|an|the|one|two|three|four|five|six|our|my|it|them|this|that|these|those|every|each|some|half)\\b|\\d)[^.!?\\n]{0,60}`, 'i');
const PEOPLE = 'customers?|people|clients?|users?|buyers?|members?|orders?|reviews?|sales|followers?|subscribers?|families|businesses';
/** Figures a reader takes as fact: money, shares, multiples, crowds and anything large. */
const NUMBER = new RegExp(`(?<![\\p{L}\\p{N}.])(?:[$€£]\\s?\\d+(?:,\\d{3})*(?:\\.\\d+)?|\\d+(?:\\.\\d+)?\\s?(?:%|percent\\b)|\\d+ out of \\d+|\\d+(?:\\.\\d+)?(?:[x×](?![\\p{L}\\p{N}])| times (?:more|faster|better|longer|as)\\b)|\\d[\\d,]*\\+? (?:${PEOPLE})\\b|\\d{1,3}(?:,\\d{3})+|\\d{4,})`, 'giu');
const BULLET = /^\s*\p{Extended_Pictographic}/u;
const DASH = /—|–|\s--\s/;
/** The tells of blader/humanizer that a rule can be sure of: chatbot residue (§22) and a staged run-up (§4). */
const RESIDUE = /\b(?:i hope this helps|great question\b|as an ai\b|let me know if you(?:['’]d)? (?:like|want) me to)/i;
const RUNUP = /\b(?:let['’]s dive in|let['’]s break (?:this|it) down|here['’]s the thing|without further ado|let that sink in|here['’]s what you need to know)\b/i;
/** "Not just X, but Y" (§1). A real correction can look like this, so it is flagged and never refused. */
const CONTRAST = /\bnot (?:just|only|merely)\b[^.!?\n]{1,90}?\bbut\b|\b(?:it|this|that)(?:['’]s| is) not (?:just |only |about )?[^.!?\n]{1,60}[.,;]\s+(?:it|this|that)(?:['’]s| is)\b/i;

/** What makes a line certain to read as AI-written, with the words that show it. `dashes`: the person's own writing uses them. */
export function surelyAi(text: string, { dashes = false }: { dashes?: boolean } = {}): Array<{ quote: string; why: string }> {
  const out: Array<{ quote: string; why: string }> = [];
  const around = (at: RegExpExecArray) => text.slice(Math.max(0, at.index - 24), at.index + at[0].length + 24).replace(/\s+/g, ' ').trim();
  const dash = dashes ? null : DASH.exec(text);
  if (dash) out.push({ quote: around(dash), why: 'a long dash (use a comma, period, colon or brackets)' });
  const residue = RESIDUE.exec(text);
  if (residue) out.push({ quote: around(residue), why: 'chatbot residue' });
  const runup = RUNUP.exec(text);
  if (runup) out.push({ quote: around(runup), why: 'a staged run-up before the point' });
  return out;
}

const CALENDAR = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december']);

/** A title With Every Main Word Capitalised (humanizer, headings). `names`: brands, people and products, which keep theirs. */
export function titleCased(title: string, names: string[] = []): boolean {
  const known = new Set(names.join(' ').toLowerCase().match(/[\p{L}]+/gu) ?? []);
  // The first word of the title, and of whatever follows a colon, is capitalised either way.
  const words = title.split(/[:?!.]/).flatMap((part) => (part.match(/[\p{L}][\p{L}'’]*/gu) ?? []).slice(1))
    .map((w) => w.replace(/['’]s$/, ''))
    .filter((w) => w.length >= 4 && !known.has(w.toLowerCase()) && !CALENDAR.has(w.toLowerCase()) && w !== w.toUpperCase());
  return words.length >= 3 && words.filter((w) => /^\p{Lu}/u.test(w)).length >= words.length * 0.8;
}

/** Whether the person's own writing here uses long dashes, so theirs are left alone. */
export const writesWithDashes = (captures: Doc<'capture'>[], notes: Doc<'note'>[]) =>
  captures.some((c) => c.data.ownBy && DASH.test(`${c.data.text}\n${c.data.caption}`))
  || notes.some((n) => n.data.active && !n.data.proposed && n.data.voiceKind === 'good_example' && DASH.test(n.data.text));
const MONEY: Record<string, string> = { $: 'dollars?|usd', '€': 'euros?|eur', '£': 'pounds?|gbp' };

/** Thousands commas and empty cents don't make a number a different one. */
const plainNumbers = (text: string) => flat(text).replace(/(\d),(?=\d{3})/g, '$1').replace(/(\d)\.00(?!\d)/g, '$1');

/** Whether a figure appears, as the same kind of figure, in anything the studio has read or been told. */
function backed(figure: string, evidence: string): boolean {
  const said = plainNumbers(figure);
  const digits = /\d+(?:\.\d+)?/.exec(said)![0];
  const lead = `(?<![\\d.])${escape(digits)}`;
  const has = (pattern: string) => new RegExp(pattern).test(evidence);
  const sign = /^[$€£]/.exec(said)?.[0];
  if (sign) return has(`${escape(sign)}\\s?${escape(digits)}(?!\\d|\\.\\d)`) || has(`${lead}\\s?(?:${MONEY[sign]})`);
  if (/%|percent/.test(said)) return has(`${lead}\\s?(?:%|percent)`);
  if (/ out of /.test(said)) return has(`(?<![\\d.])${escape(said).replace(' out of ', '(?: out of |\\s?/\\s?)')}(?!\\d)`);
  if (/[x×]$| times /.test(said)) return has(`${lead}\\s?(?:x(?!\\d)|×|times)`);
  const crowd = / ([a-z]+)$/.exec(said)?.[1];
  if (crowd) return has(`${lead}\\+?(?!\\d)[^.\\n]{0,24}${escape(crowd.replace(/(?:ies|y|s)$/, ''))}`);
  return has(`${lead}(?!\\d|\\.\\d)`);
}

const short = (text: string) => {
  let sum = 5381;
  for (let i = 0; i < text.length; i++) sum = ((sum * 33) ^ text.charCodeAt(i)) >>> 0;
  return sum.toString(36);
};

export type TellRules = {
  /** From the writing playbook. */
  phrases: string[];
  /** Words the team's notes say never to use. */
  never: string[];
  /** Everything read or told, for checking numbers against. */
  evidence: string;
  /** Their own writing uses long dashes. */
  dashes?: boolean;
};

/** Whether the words in a place go out with the person's own file: that picture for words on it, and
 * every picture for words about the whole post. A finished video they brought covers all of it. */
export function ownPictures(version: Pick<Version, 'items'> | null | undefined, place: string): boolean {
  const filled = version?.items.filter((i) => i.media) ?? [];
  if (filled.some((i) => i.frameId === CUT && i.own)) return true;
  const here = filled.find((i) => i.frameId === place);
  if (here) return here.own;
  const pictures = filled.filter((i) => i.frameId !== CUT);
  return pictures.length > 0 && pictures.every((i) => i.own);
}

type MediaDraft = Pick<Draft, 'frames' | 'video'>;
type MediaVersion = Pick<Version, 'items' | 'edit'>;

type PersonSource = Pick<Version['items'][number], 'own' | 'tool' | 'refIds'> & { start?: string | null | undefined };

export function showsAiPerson(item: PersonSource, photos: Array<Doc<'startPhoto'>>, sheets: Array<Doc<'libraryItem'>>): boolean {
  return photos.some((photo) => photo.id === item.start && photo.data.use === 'person')
    || (!item.own && madeWithWords([item.tool])[0] !== 'Drawn in code'
      && sheets.some((sheet) => sheet.data.kind === 'character' && sheet.data.isAi && item.refIds.includes(sheet.id)));
}

/** Pictures on the sheet of a character made with AI show that person, wherever they are used. */
export function aiSheetPictures(sheets: Array<Doc<'libraryItem'>>): Set<string> {
  return new Set(sheets.filter((sheet) => sheet.data.kind === 'character' && sheet.data.isAi).flatMap((sheet) => sheet.data.media.map((m) => m.media)));
}

/** The first place with a known AI person, including people in reused files. */
export function aiPerson(draft: MediaDraft, version: MediaVersion, photos: Array<Doc<'startPhoto'>>, sheets: Array<Doc<'libraryItem'>>, known: (media: string) => boolean = () => false): { place: string; label: string } | null {
  const cut = slotOf(version, CUT)?.media;
  for (const p of goingOut(draft, version)) {
    if (p.kind === 'shot' && version.edit.excerpts?.[p.id]?.layout === 'source') continue;
    const item = slotOf(version, p.id);
    if (item?.media && (known(item.media) || showsAiPerson(item, photos, sheets))) return { place: p.id, label: p.label };
  }
  if (draft.video && cutState(draft, version) !== 'whole' && ((cut && cutState(draft, version) === 'current' && known(cut)) || cutInputs(draft, version).some(known))) {
    return { place: CUT, label: 'Finished video' };
  }
  return null;
}

/** The question is answered for the files and edits that go out. The studio can redraw words or
 * rejoin the same footage without changing that answer. */
export function disclosureTell(draft: MediaDraft, version: MediaVersion): Tell | undefined {
  const places = goingOut(draft, version);
  const filled = places.flatMap((p) => {
    const media = shotMedia(version, p.id);
    return media ? [{ ...p, media }] : [];
  });
  const first = filled[0];
  if (!first) return;

  const edit = version.edit;
  const { cues, takes } = productionEdits(draft, version);
  const output = draft.video && first.id !== CUT
    ? [draft.video.aspect, filled.map(({ id, media }) => {
        const { from, seconds, framing, push, keepSound, sound, zoomIn } = cutSettings(draft, version, id);
        return [media, from, seconds, framing, push, keepSound, sound, ...(zoomIn ? [true] : [])];
      }), edit.voice, edit.music ? [edit.music, edit.musicVolume, edit.musicFrom] : null,
      ...(cues.length || Object.keys(takes).length ? [cues, takes] : [])]
    : filled.map(({ media }) => media);
  const excerpts = first.id === CUT ? [] : filled.flatMap(({ id }) => {
    const excerpt = edit.excerpts?.[id];
    return excerpt ? [[id, excerpt.media, excerpt.from, excerpt.to, excerpt.layout, excerpt.audio]] : [];
  });
  const key = 'disclose:media:' + mediaMark(JSON.stringify(excerpts.length ? [...output, excerpts] : output));
  return {
    id: key + '@' + first.id, key, place: first.id, label: first.label, quote: first.label,
    why: 'If anyone here was made with AI, add a line on the Final step and turn on the platform’s AI label.',
  };
}

/** What a version's pictures owe whoever sees them. */
export function pictureTells(draft: Draft, version: Version | null | undefined, photos: Array<Doc<'startPhoto'>>): Tell[] {
  if (!version) return [];
  const out: Tell[] = [];
  const phoneClip = draft.video?.style === 'ugc';
  let started = false;
  for (const p of goingOut(draft, version)) {
    const item = slotOf(version, p.id);
    if (!item?.media) continue;
    const photo = item.start ? photos.find((x) => x.id === item.start) : undefined;
    const made = !item.own && madeWithWords([item.tool])[0] !== 'Drawn in code';
    if (photo && (photo.data.reuse === 'ask' || photo.data.reuse === 'no')) {
      const from = [photo.data.site, photo.data.author].filter(Boolean).join(', ') || 'a photo from elsewhere';
      out.push({ id: `photo:${photo.id}@${p.id}`, key: `photo:${photo.id}`, place: p.id, label: p.label, quote: from, why: photo.data.reuse === 'no'
        ? 'It starts from a photo that may not be reused or changed. Posting it can get the post taken down or claimed. Use your own photo or one whose licence allows it.'
        : 'It starts from a photo whose licence doesn’t clearly allow reuse and changes. Check it, or use your own photo or one that allows it.' });
    }
    // A shot that carries on from the one before starts where that one did.
    const carried = started && Boolean(draft.video?.shots.find((s) => s.id === p.id)?.chain);
    if (phoneClip && made && p.id !== CUT && !item.start && !carried) {
      out.push({ id: `start:${p.id}@${p.id}`, key: `start:${p.id}`, place: p.id, label: p.label, quote: p.label, why: 'This should pass as a real phone clip, but it didn’t start from a real photo. Start it from one, or leave it if nobody is in it.' });
    }
    if (item.start) started = true;
  }
  const disclosure = disclosureTell(draft, version);
  if (disclosure && version.aiAnswer !== disclosure.key) out.push(disclosure);
  return out;
}

/** `version` is what the words go out with: a claim of having done something needs a picture the person took. */
export function tellsIn(words: Words[], rules: TellRules, version?: Pick<Version, 'items'> | null): Tell[] {
  const found = new Map<string, Tell>();
  const add = (key: string, at: Words, quote: string, why: string) => {
    const id = `${key.slice(0, 300)}@${at.place}`;
    if (!found.has(id)) found.set(id, { id, key: key.slice(0, 300), place: at.place, label: at.label, quote: quote.slice(0, 160), why });
  };
  const evidence = plainNumbers(rules.evidence);
  for (const at of words) {
    const text = flat(at.text);
    for (const p of rules.never) if (phrase(p).test(text)) add(`never:${flat(p)}`, at, p, `Your notes say never to use “${p}”.`);
    for (const p of rules.phrases) if (phrase(p).test(text)) add(`phrase:${flat(p)}`, at, p, `“${p}” is on the writing playbook’s cut list.`);
    const claim = CLAIM.exec(at.text);
    if (claim) {
      // What was claimed, not how the sentence ran on: a later edit doesn't bring a waved one back.
      const words = flat(claim[0]).split(/\s+/);
      const verb = words.findIndex((w) => w.startsWith(flat(claim[1]!)));
      add(`claim:${words.slice(0, verb + 3).join(' ').replace(/[,;:]+$/, '')}`, at, claim[0].trim(), 'It says something happened. Post it only if it did.');
    }
    const did = ownPictures(version, at.place) ? null : DID.exec(at.text);
    if (did && !(claim && claim.index === did.index)) {
      const words = flat(did[0]).split(/\s+/);
      const verb = words.findIndex((w) => w === flat(did[1]!));
      add(`did:${words.slice(0, verb + 3).join(' ').replace(/[,;:]+$/, '')}`, at, did[0].trim(), 'It says you did this yourselves, and the pictures with it aren’t ones you took. Post it only if it happened, ideally with your own photo of it.');
    }
    for (const [figure] of at.text.matchAll(NUMBER)) {
      if (/^(?:19|20)\d\d$/.test(figure)) continue;
      if (!backed(figure, evidence)) add(`number:${plainNumbers(figure).replace(/\s/g, '')}`, at, figure, `Nothing the studio has read or been told says ${figure}. Check where it comes from.`);
    }
    // These are about how a text is written, so waving one covers that text and not the next.
    if (at.text.split('\n').filter((line) => BULLET.test(line)).length >= 2) add(`bullets:${at.place}:${short(at.text)}`, at, at.label, 'Emoji used as bullet points reads as machine-written.');
    for (const sure of surelyAi(at.text, { dashes: rules.dashes })) add(`ai:${sure.why.slice(0, 12)}:${at.place}:${short(at.text)}`, at, sure.quote, `It reads as AI-written: ${sure.why}.`);
    const contrast = CONTRAST.exec(at.text);
    if (contrast) add(`contrast:${at.place}:${short(at.text)}`, at, contrast[0], 'Setting up a “not this” to knock down is the most common AI habit. Say the point directly.');
  }
  return [...found.values()];
}

export type TellDocs = {
  workspace: Doc<'workspace'>;
  playbooks: Doc<'playbook'>[];
  notes: Doc<'note'>[];
  captures: Doc<'capture'>[];
  sheets: Doc<'libraryItem'>[];
  strategies: Doc<'strategy'>[];
  checkins: Doc<'checkin'>[];
  boardItems: Doc<'boardItem'>[];
  comments: Doc<'comment'>[];
};

/**
 * The rules in force for one piece. Only what tools read or the person said counts as evidence: an
 * agent's own brief or board card can't vouch for a number it made up.
 */
export function rulesFor(project: Doc<'project'>, docs: TellDocs): TellRules {
  const ws = project.workspaceId;
  const here = <T extends Doc>(list: T[]) => list.filter((d) => d.workspaceId === ws);
  const notes = docs.notes.filter((n) => (n.workspaceId === ws || n.data.scope === 'everyone') && n.data.active && !n.data.proposed && n.data.source !== WAVED);
  const writing = playbooksFor(docs.playbooks, ws).find((p) => p.key === 'writing');
  const strategy = here(docs.strategies).filter((s) => s.data.locked).sort((a, b) => b.data.version - a.data.version)[0];
  const said: unknown[] = [
    docs.workspace.data.about, docs.workspace.data.name,
    notes.filter((n) => n.data.voiceKind !== 'avoid' && n.data.voiceKind !== 'bad_example').map((n) => n.data.text),
    here(docs.captures).map(({ data: c }) => [c.title, c.caption, c.text, c.transcript.map((t) => t.text), c.stats, c.audience]),
    here(docs.sheets).map(({ data: s }) => s),
    strategy?.data,
    here(docs.checkins).filter((c) => c.data.status === 'done').map((c) => c.data.metrics),
    here(docs.boardItems).filter((i) => i.data.projectId === project.id && (i.data.author === 'user' || i.data.edited)).map((i) => [i.data.title, i.data.text]),
    here(docs.comments).filter((c) => c.data.projectId === project.id).map((c) => c.data.messages.filter((m) => m.by === 'user').map((m) => m.text)),
  ];
  const evidence: string[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'string' || typeof value === 'number') evidence.push(String(value));
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(said);
  return {
    dashes: writesWithDashes(here(docs.captures), notes),
    phrases: cutPhrases(writing?.body ?? ''),
    never: notes.filter((n) => n.data.voiceKind === 'avoid').flatMap((n) => {
      // The words they quoted, or the note itself when it is just the words.
      const quoted = [...n.data.text.matchAll(/["“]([^"“”\n]{3,60})["”]/g)].map((m) => m[1]!);
      const whole = n.data.text.trim().replace(/\.+$/, '');
      return quoted.length ? quoted : whole.length <= 60 ? [whole] : [];
    }).map((t) => t.trim()).filter((t) => t.length >= 3),
    evidence: evidence.join('\n'),
  };
}

/** Names exactly what a reader looked at, so a later change shows. */
export function lookMark(draft: Draft, version?: Pick<Version, 'items' | 'edit' | 'caption' | 'hashtags'> | null): string {
  const text = JSON.stringify([
    postedWords(draft, version).map((w) => [w.place, w.text]),
    version && goingOut(draft, version).map(({ id }) => [id, slotOf(version, id)?.media]).filter(([, media]) => media),
    version && slotOf(version, CUT)?.media,
    ...(draft.article ? [[draft.article.hero?.media, draft.article.inline.map(({ media, after }) => [media, after])]] : []),
  ]);
  return `${short(text)}.${text.length}`;
}
