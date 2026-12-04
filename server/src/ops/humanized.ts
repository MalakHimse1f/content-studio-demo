// The humanizer's surest tells are refused from agents at the door, so they fix them before anyone reads
// the words. The person's own wording is never refused, and what already stands is not reopened.
import type { Data } from '@studio/shared/domain';
import { screenWords } from '@studio/shared/media';
import { surelyAi, writesWithDashes } from '@studio/shared/tells';
import { StoreError } from '../store/store.ts';
import type { OpContext } from './registry.ts';

type Idea = Record<string, any>;

/** The words of an idea that a person reads. */
export const ideaWords = (i: Idea) => [i.title, i.topic, i.angle, i.hook, i.altHooks, i.originality, i.whyNow, i.risks, i.questions,
  i.sketch?.lines?.map((l: Idea) => l.text), i.inspiredBy?.map((u: Idea) => u.borrow)];

type Draft = Data<'draft'>;

/** The words of a draft that get published, and what its maker says of it. */
export const draftWords = (d: Draft) => [d.note, d.body, d.caption, d.hashtags,
  d.frames.map((f) => [f.headline, f.sub]), d.video?.shots.map((s) => [screenWords(s.onScreen), screenWords(s.voice)])];

const strings = (value: unknown, into: string[] = []): string[] => {
  if (typeof value === 'string') { if (value.trim()) into.push(value); }
  else if (value && typeof value === 'object') for (const v of Object.values(value)) strings(v, into);
  return into;
};

/** `words` is what is about to be saved, `before` what already stands; both may be any nesting of strings. */
export function humanized(ctx: OpContext, workspaceId: string, words: unknown, before?: unknown) {
  if (ctx.actor.type === 'user') return;
  const standing = new Set(strings(before));
  const dashes = writesWithDashes(
    ctx.store.list('capture', workspaceId).filter((c) => c.workspaceId === workspaceId),
    ctx.store.list('note', workspaceId).filter((n) => n.workspaceId === workspaceId || n.data.scope === 'everyone'),
  );
  const found = strings(words).filter((t) => !standing.has(t)).flatMap((t) => surelyAi(t, { dashes }));
  if (!found.length) return;
  throw new StoreError('invalid', `Not saved: this still reads as AI-written (playbook_get humanizer). Rewrite and save again. ${found.slice(0, 4).map((f) => `“${f.quote}”: ${f.why}`).join('; ')}${found.length > 4 ? `; and ${found.length - 4} more` : ''}.`);
}
