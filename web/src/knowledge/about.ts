// What is said about a note: its kind, who it is for and where it came from. Shared by the card and the reader.
import type { Data, Doc } from '@studio/shared/domain';
import { useDocs, useStudio } from '../lib/store.ts';

export type Note = Doc<'note'>;
export type Topic = Data<'note'>['topic'];

export const TOPICS: Array<[Topic, string]> = [['taste', 'Taste'], ['voice', 'Voice'], ['visual', 'Visual'], ['video', 'Video'], ['process', 'Process'], ['facts', 'Fact'], ['other', 'Other']];
export const topicName = (topic: Topic) => TOPICS.find(([t]) => t === topic)![1];
export const VOICE_NAME: Record<Data<'note'>['voiceKind'], string> = { '': '', rule: 'Rule', prefer: 'Word to use', avoid: 'Never', good_example: 'Sounds right', bad_example: 'Sounds wrong' };

/** A title in the note's own words until an agent writes one: its first sentence, cut short at a word. */
export function ownTitle(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return 'Empty note';
  const first = flat.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? flat;
  const plain = first.replace(/[.!]$/, '');
  if (plain.length <= 64) return plain;
  const cut = plain.slice(0, 62);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 40)).replace(/[\s,;:(—-]+$/, '')}…`;
}
export const titleOf = (note: Note) => note.data.title || ownTitle(note.data.text);

/** How a card reads. With a written title: title, then the note. Without one, nothing is said twice: a short
 * first sentence heads the rest, and a long one is simply the note. */
export function cardWords(note: Note): { title: string; body: string; whole: boolean } {
  if (note.data.title) return { title: note.data.title, body: note.data.text, whole: false };
  const flat = note.data.text.replace(/\s+/g, ' ').trim();
  const first = flat.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? flat;
  if (!flat || first.length > 64) return { title: flat || 'Empty note', body: '', whole: Boolean(flat) };
  return { title: first.replace(/[.!]$/, ''), body: flat.slice(first.length).trim(), whole: false };
}

/** "Everyone", the client, or the client and the one account it is about. */
export function useScope() {
  const docs = useStudio((s) => s.docs);
  return (note: Note) => {
    if (note.data.scope === 'everyone') return 'Everyone';
    const client = (note.workspaceId && (docs.get(note.workspaceId) as Doc<'workspace'> | undefined)?.data.name) || 'This client';
    if (!note.data.accountId) return client;
    return `${client} · ${(docs.get(note.data.accountId) as Doc<'account'> | undefined)?.data.name ?? 'a removed account'}`;
  };
}

export function webSource(source: string): URL | null {
  try {
    const url = new URL(source);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

export type From = { icon: 'link' | 'person'; words: string };

export function provenance(note: Note): From | null {
  const url = webSource(note.data.source);
  if (url) return { icon: 'link', words: url.hostname.replace(/^www\./, '') };
  if (note.data.conceptId) return { icon: 'link', words: 'From a turned-down idea' };
  if (note.data.source === 'setup') return { icon: 'person', words: 'From setting up' };
  if (note.data.source) return { icon: 'link', words: note.data.source };
  const who = savedBy(note);
  return who ? { icon: 'person', words: who } : null;
}

/** Who put it there. The studio's own notes need no name. */
export function savedBy(note: Note): string {
  if (!note.createdBy || note.createdBy === 'studio') return '';
  return note.createdBy === 'you' ? 'Added by you' : `Saved by ${note.createdBy}`;
}

/** Notes the person has just answered or deleted here: their going away is no news. */
export const settled = new Set<string>();

/** The agent that would write a title: the chosen one if it is ready, else any that is. */
export function useTitleAgent() {
  const providers = useStudio((s) => s.providers);
  const chosen = useStudio((s) => s.prefs.provider);
  return providers.find((p) => p.id === chosen && p.state === 'ready') ?? providers.find((p) => p.state === 'ready') ?? null;
}

/** The notes this client's agents are told, and those waiting to be, with everyone's. */
export function useNotes(workspaceId: string) {
  const all = useDocs('note', workspaceId);
  return {
    saved: all.filter((n) => n.data.active && !n.data.proposed).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)),
    waiting: all.filter((n) => n.data.proposed).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
  };
}

const plain = (words: string) => words.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Every word asked for is somewhere in what is known about it. */
export function matches(note: Note, query: string, scope: string): boolean {
  const about = plain([note.data.title, note.data.text, note.data.original, topicName(note.data.topic), VOICE_NAME[note.data.voiceKind], scope, note.data.source, note.createdBy].join(' \n '));
  return plain(query).split(/\s+/).filter(Boolean).every((word) => about.includes(word));
}
