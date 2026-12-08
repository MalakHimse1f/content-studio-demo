// The chat path, closed. An agent writes to a piece only as a named step of the piece's workflow: the step the
// person asked for, or the step that owns what is being changed, done again with what they said. A chat about a
// piece can read anything and answer anything. It cannot write the board, a draft or a version: those actions refuse
// outside a step, and the refusal says why and what to do instead, so the agent can tell the person.
import type { Doc } from '@studio/shared/domain';
import { viewsOf, workflowsFor } from '@studio/shared/workflows';
import { StoreError } from '../store/store.ts';
import type { OpContext } from './registry.ts';

/** The actions that make or change what a piece is made of, and the Studio view each belongs to. */
const WRITES: Record<string, 'board' | 'drafts' | 'edit'> = {
  board_add: 'board', board_change: 'board', board_remove: 'board', board_connect: 'board', board_disconnect: 'board',
  draft_save: 'drafts', draft_remove: 'drafts',
  version_start: 'edit', version_put: 'edit', version_finish: 'edit', version_remove: 'edit', video_edit: 'edit', video_join: 'edit', video_caption: 'edit', video_cue: 'edit',
  video_excerpt: 'edit', video_preset: 'edit', motion_render: 'edit', graphic_render: 'edit', screen_set: 'edit', screen_lay: 'edit',
};

/** The piece an action is about, from what it names. Null when it names none. */
function pieceOf(ctx: OpContext, name: string, input: Record<string, unknown>): Doc<'project'> | null {
  const text = (key: string) => (typeof input[key] === 'string' ? input[key] as string : '');
  const find = (id: string) => (id ? ctx.store.find('project', id) ?? null : null);
  if (text('projectId')) return find(text('projectId'));
  if (text('draftId')) return find(ctx.store.find('draft', text('draftId'))?.data.projectId ?? '');
  if (text('versionId')) return find(ctx.store.find('version', text('versionId'))?.data.projectId ?? '');
  const id = text('id');
  if (!id) return null;
  if (name.startsWith('draft_')) return find(ctx.store.find('draft', id)?.data.projectId ?? '');
  if (name === 'board_disconnect') return find(ctx.store.find('connector', id)?.data.projectId ?? '');
  if (name.startsWith('board_')) return find(ctx.store.find('boardItem', id)?.data.projectId ?? '');
  if (name.startsWith('version_')) return find(ctx.store.find('version', id)?.data.projectId ?? '');
  return null;
}

const HOW: Record<'board' | 'drafts' | 'edit', string> = {
  board: 'They can press “Put the board together” in Studio, or comment on the board, or add a sticky and send it: each runs the board step again with what they said.',
  drafts: 'They can press “Write drafts” in Studio and say what they want from it, or comment on a draft: that runs the drafts step again with what they said.',
  edit: 'They can make it from the draft in Studio, or comment on the version: that runs the making step again with what they said.',
};

/**
 * Refuses an agent's write to a piece when its turn is not a step of that piece's workflow. The person's own edits are
 * never stopped here, and neither is an agent with no thread of the app's (nothing the app runs is one).
 */
export function guardPieceWrite(ctx: OpContext, name: string, input: Record<string, unknown>): void {
  const view = WRITES[name];
  if (!view || ctx.actor.type === 'user' || ctx.actor.type === 'system') return;
  if (ctx.actor.type === 'agent' && !ctx.threadId) return;
  const piece = pieceOf(ctx, name, input);
  if (!piece) return;
  const turn = ctx.runner.pieceOfTurn(ctx.threadId);
  if (turn?.projectId === piece.id) return;
  const flow = piece.data.workflowKey ? workflowsFor(ctx.store.list('workflow', piece.workspaceId), piece.workspaceId).find((w) => w.key === piece.data.workflowKey) : undefined;
  const views = flow ? viewsOf(flow.steps) : {};
  const owner = flow?.steps.filter((s) => s.kind === 'agent' && views[s.id] === view).at(-1);
  throw new StoreError('invalid', [
    `This was not saved. Nothing on a piece is written outside the steps of its workflow, and this turn is a chat, not a step${turn ? ' of this piece' : ''}.`,
    flow ? `“${piece.data.title}” is made as “${flow.title}”${owner ? `, and what you tried to change belongs to its step “${owner.title}”` : `, which has no step for this`}.` : `“${piece.data.title}” has no format yet, so it has no steps: they pick its format in Studio first.`,
    `Do not try another way. Tell the person, in plain words, that you cannot do it from chat because every change to a piece runs as a step of its workflow, and what to do instead. ${owner || !flow ? HOW[view] : 'To make it another way they change the piece’s format in Studio.'}`,
    'You can still read the piece and answer questions about it here.',
  ].join(' '));
}
