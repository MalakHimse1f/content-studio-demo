// What gives writing away as machine-made, checked the same way for the person and for agents. These
// rules are free and instant. A reader who didn't make the piece (ops/review.ts) looks for the rest.
import type { Data, Doc } from './domain.ts';
import { screenWords, slotOf } from './media.ts';
import { playbooksFor } from './playbooks.ts';

type Draft = Data<'draft'>;
type Version = Data<'version'>;

export type Words = { place: string; label: string; text: string };

export type Tell = {
  /** Stays the same across versions, so what the person waved through stays waved. */
  key: string;
  place: string;
  label: string;
  /** The words it is about. */
  quote: string;
  why: string;
};

/** Every word that would be published, with where it sits. A version's words are the ones on its pictures. */
export function postedWords(draft: Draft, version?: Pick<Version, 'items' | 'caption' | 'hashtags'> | null): Words[] {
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
  draft.video?.shots.forEach((shot, i) => add(shot.id, shot.part || `Shot ${i + 1}`, screenWords(shot.onScreen), screenWords(shot.voice)));
  add('body', 'The text', draft.body);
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
/** The phrase as whole words, allowing the endings people write it with. */
const phrase = (words: string) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(flat(words.replace(/[.,!?]+$/, '')))}(?:s|d|ed|ing)?(?![\\p{L}\\p{N}])`, 'u');

const CLAIM = /\b(?:I|we)(?:['’]ve| have)?\s+(?:just\s+|actually\s+)?(?:tried|tested|measured|photographed|filmed|compared|timed|surveyed|interviewed)\b[^.!?\n]{0,60}/i;
const NUMBER = /(?<![\p{L}\p{N}.])(?:[$€£]\s?\d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?\s?%|\d+(?:\.\d+)?[x×](?![\p{L}\p{N}])|\d{1,3}(?:,\d{3})+|\d{4,})/gu;
const BULLET = /^\s*\p{Extended_Pictographic}/u;

const plainNumbers = (text: string) => flat(text).replace(/(\d),(?=\d{3})/g, '$1');

/** Whether a number appears in anything the studio has read or been told. */
function backed(number: string, evidence: string): boolean {
  const digits = /\d+(?:\.\d+)?/.exec(plainNumbers(number))![0];
  const lead = `(?<![\\d.])${escape(digits)}`;
  if (number.includes('%')) return new RegExp(`${lead}\\s?(?:%|percent)`).test(evidence);
  if (/[x×]$/i.test(number)) return new RegExp(`${lead}\\s?(?:x(?!\\d)|×|times)`).test(evidence);
  return new RegExp(`${lead}(?!\\d|\\.\\d)`).test(evidence);
}

export type TellRules = {
  /** From the writing playbook. */
  phrases: string[];
  /** Words the team's notes say never to use. */
  never: string[];
  /** Everything read or told, for checking numbers against. */
  evidence: string;
};

export function tellsIn(words: Words[], rules: TellRules): Tell[] {
  const found = new Map<string, Tell>();
  const add = (key: string, at: Words, quote: string, why: string) => {
    if (!found.has(key)) found.set(key, { key: key.slice(0, 300), place: at.place, label: at.label, quote: quote.slice(0, 160), why });
  };
  const evidence = plainNumbers(rules.evidence);
  for (const at of words) {
    const text = flat(at.text);
    for (const p of rules.never) if (phrase(p).test(text)) add(`never:${flat(p)}`, at, p, `Your notes say never to use “${p}”.`);
    for (const p of rules.phrases) if (phrase(p).test(text)) add(`phrase:${flat(p)}`, at, p, `“${p}” is on the writing playbook’s cut list.`);
    const claim = CLAIM.exec(at.text)?.[0]?.trim();
    if (claim) add(`claim:${flat(claim)}`, at, claim, 'It says something happened. Post it only if it did.');
    for (const [number] of at.text.matchAll(NUMBER)) {
      if (/^(?:19|20)\d\d$/.test(number)) continue;
      if (!backed(number, evidence)) add(`number:${plainNumbers(number).replace(/\s/g, '')}`, at, number, `Nothing the studio has read or been told says ${number}. Check where it comes from.`);
    }
    if (at.text.split('\n').filter((line) => BULLET.test(line)).length >= 2) add(`bullets:${at.place}`, at, at.label, 'Emoji used as bullet points reads as machine-written.');
    if ((at.text.match(/—/g)?.length ?? 0) >= 3) add(`dashes:${at.place}`, at, at.label, 'Three or more long dashes in one piece of text is a common machine tell.');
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
  const notes = docs.notes.filter((n) => (n.workspaceId === ws || n.data.scope === 'everyone') && n.data.active && !n.data.proposed);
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
    phrases: cutPhrases(writing?.body ?? ''),
    never: notes.filter((n) => n.data.voiceKind === 'avoid' && n.data.text.trim().length <= 40).map((n) => n.data.text.trim().replace(/^["“]|["”.]+$/g, '')).filter((t) => t.length >= 3),
    evidence: evidence.join('\n'),
  };
}

/** Names exactly what a reader looked at, so a later change shows. */
export function lookMark(draft: Draft, version?: Pick<Version, 'items' | 'caption' | 'hashtags'> | null): string {
  const text = JSON.stringify([
    postedWords(draft, version).map((w) => [w.place, w.text]),
    version?.items.map((i) => [i.frameId, i.media]).filter(([, m]) => m),
  ]);
  let sum = 5381;
  for (let i = 0; i < text.length; i++) sum = ((sum * 33) ^ text.charCodeAt(i)) >>> 0;
  return `${sum.toString(36)}.${text.length}`;
}
