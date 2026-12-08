// What a workflow step's placeholders are filled with, for a piece or a brand.
import type { Doc } from '@studio/shared/domain';
import type { FillContext } from '@studio/shared/fill';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { playbooksFor } from '@studio/shared/playbooks';
import { asksFor, rulesOf, typesAsk, typesFor, typesInWords, wantsText, type Ask } from '@studio/shared/posts';
import { builtinWorkflow, pieceName, stepText, workflowsFor } from '@studio/shared/workflows';
import type { OpContext } from '../ops/registry.ts';

type Reads = Pick<OpContext, 'store'>;

/** The making rules in force for this brand: the playbook "making-rules", changed here or as shipped. */
export const bookBody = (ctx: Reads, workspaceId: string | null, key: string) =>
  playbooksFor(ctx.store.list('playbook', workspaceId), workspaceId).find((p) => p.key === key)?.body ?? '';
export const makingRules = (ctx: Reads, workspaceId: string | null) => bookBody(ctx, workspaceId, 'making-rules');

export function brandContext(ctx: Reads, workspaceId: string): FillContext {
  const workspace = ctx.store.get('workspace', workspaceId);
  return { brand: workspace.data.name, site: workspace.data.website.trim() };
}

export function pieceContext(ctx: Reads, project: Doc<'project'>): FillContext {
  const fold = rulesOf(project.data.platform, bookBody(ctx, project.workspaceId, 'text-limits'));
  const account = project.data.accountId ? ctx.store.find('account', project.data.accountId)?.data.name ?? '' : '';
  return {
    ...(project.workspaceId ? brandContext(ctx, project.workspaceId) : {}),
    piece: pieceName(project), projectId: project.id, title: project.data.title,
    format: FORMAT_LABEL[project.data.format].toLowerCase(), platform: PLATFORM_LABEL[project.data.platform], account,
    'fold.chars': fold.foldChars, 'fold.lines': fold.foldLines, more: fold.more, limit: fold.limit,
    rules: makingRules(ctx, project.workspaceId),
  };
}

export type Steer = { prompt: string; links: string[]; images: number };
/** Who the brand already watches, and who the person removed. */
export type Sources = { listed: Array<{ kind: 'competitor' | 'creator'; name: string }>; dropped: string[] };

const wantedOf = (asks: Ask[]) => asks.map((a) => `${a.count} ${typesInWords([a.type])}${a.note ? ` (they want: “${a.note}”)` : ''}`).join('; ');

/** What the Generate ideas step is filled with for one request. */
export function researchContext(name: string, asks: Ask[], steer: Steer, sources: Sources = { listed: [], dropped: [] }) {
  const types = asks.map((a) => a.type);
  const named = (kind: 'competitor' | 'creator') => sources.listed.filter((p) => p.kind === kind).map((p) => p.name);
  return {
    brand: name, wanted: wantedOf(asks), types: typesAsk(types),
    prompt: steer.prompt, links: steer.links, images: steer.images, oneImage: steer.images === 1, steered: Boolean(steer.prompt || steer.links.length || steer.images),
    listed: sources.listed.length, listedMany: sources.listed.length >= 3, competitors: named('competitor'), creators: named('creator'), dropped: sources.dropped,
    onlyText: types.length === 1 && types[0] === 'text_post', wantsText: wantsText(types),
  };
}

/** The competitors and creators the brand lists, and the ones the person removed. */
export function sourcesOf(ctx: Reads, workspaceId: string): Sources {
  return {
    listed: ctx.store.list('peer', workspaceId).filter((p) => p.workspaceId === workspaceId).map((p) => ({ kind: p.data.kind, name: p.data.name })),
    dropped: ctx.store.get('workspace', workspaceId).data.droppedPeers.map((d) => d.name),
  };
}

/**
 * What Generate ideas is filled with when the person said nothing more: the kinds of posts the brand asks for, who it
 * lists and who was removed. So it runs the same from a button, a workflow page, or as a step in a chain.
 */
export function ideasContext(ctx: Reads, workspaceId: string): FillContext {
  const workspace = ctx.store.get('workspace', workspaceId);
  const { types } = typesFor(workspace, ctx.store.list('account', workspaceId), ctx.store.list('strategy', workspaceId));
  const asks = asksFor(workspace, types);
  return { ...researchContext(workspace.data.name, asks, { prompt: '', links: [], images: 0 }, sourcesOf(ctx, workspaceId)), asks };
}

/** A default step's words, filled, as the studio ships them. */
export const builtinStep = (key: string, stepId: string, context: FillContext) => stepText(builtinWorkflow(key), stepId, context);

/**
 * A step's words as this brand has them, filled: its own version of the workflow when it has one, else the default.
 * A version that no longer has the step falls back to the default's, so an old entry point always has words to send.
 */
export function stepWords(ctx: Reads, workspaceId: string | null, key: string, stepId: string, context: FillContext): string {
  const mine = workflowsFor(ctx.store.list('workflow', workspaceId), workspaceId).find((w) => w.key === key);
  return mine?.steps.some((s) => s.id === stepId) ? stepText(mine, stepId, context) : builtinStep(key, stepId, context);
}
