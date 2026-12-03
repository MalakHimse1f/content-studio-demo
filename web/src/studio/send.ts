// What a piece can have an agent do, asked the same way from every button.
import type { Choice } from '../lib/agents.ts';
import { op } from '../lib/api.ts';
import { failed } from '../shell/Toasts.tsx';

const using = (c: Choice) => ({ provider: c.provider || undefined, model: c.model || undefined, effort: c.effort || undefined });

export const buildBoard = (workspaceId: string, projectId: string, choice: Choice) =>
  op('board_build', { projectId, ...using(choice) }, workspaceId).catch(failed);

export const sendBoard = (workspaceId: string, projectId: string, choice: Choice) =>
  op('board_send', { projectId, ...using(choice) }, workspaceId).catch(failed);

export const makeDrafts = (workspaceId: string, projectId: string, choice: Choice, count: number, instruction = '') =>
  op('drafts_make', { projectId, count, instruction, ...using(choice) }, workspaceId).catch(failed);
