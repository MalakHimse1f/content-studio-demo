// What a workflow step's placeholders are filled with, for a piece or a brand.
import type { Doc } from '@studio/shared/domain';
import type { FillContext } from '@studio/shared/fill';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { playbooksFor } from '@studio/shared/playbooks';
import { rulesOf } from '@studio/shared/posts';
import { builtinWorkflow, pieceName, stepText } from '@studio/shared/workflows';
import type { OpContext } from '../ops/registry.ts';

type Reads = Pick<OpContext, 'store'>;

/** The making rules in force for this brand: the playbook "making-rules", changed here or as shipped. */
export const makingRules = (ctx: Reads, workspaceId: string | null) =>
  playbooksFor(ctx.store.list('playbook', workspaceId), workspaceId).find((p) => p.key === 'making-rules')?.body ?? '';

export function brandContext(ctx: Reads, workspaceId: string): FillContext {
  const workspace = ctx.store.get('workspace', workspaceId);
  return { brand: workspace.data.name, site: workspace.data.website.trim() };
}

export function pieceContext(ctx: Reads, project: Doc<'project'>): FillContext {
  const fold = rulesOf(project.data.platform);
  const account = project.data.accountId ? ctx.store.find('account', project.data.accountId)?.data.name ?? '' : '';
  return {
    ...(project.workspaceId ? brandContext(ctx, project.workspaceId) : {}),
    piece: pieceName(project), projectId: project.id, title: project.data.title,
    format: FORMAT_LABEL[project.data.format].toLowerCase(), platform: PLATFORM_LABEL[project.data.platform], account,
    'fold.chars': fold.foldChars, 'fold.lines': fold.foldLines, more: fold.more, limit: fold.limit,
    rules: makingRules(ctx, project.workspaceId),
  };
}

/** A built-in step's words, filled. Until runs carry them (slice 2), the old entry points ask for these. */
export const builtinStep = (key: string, stepId: string, context: FillContext) => stepText(builtinWorkflow(key), stepId, context);
