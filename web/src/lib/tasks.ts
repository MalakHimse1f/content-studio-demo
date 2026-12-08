// Things a button asks an agent to do, so the same request reads the same wherever the button is. A research or
// making button starts its workflow (run_start, with `workflow`); `text` is the built-in's words, for a label or a
// look at what it asks. The sheet jobs are upkeep workflows, started the same way.
import type { Doc } from '@studio/shared/domain';
import type { FillContext } from '@studio/shared/fill';
import type { Playbook } from '@studio/shared/playbooks';
import { missingViews, sheetOf } from '@studio/shared/sheets';
import { builtinWorkflow, workflowText } from '@studio/shared/workflows';

/** The words of a built-in workflow, filled and run together. */
const asked = (key: string, context: FillContext) => workflowText(builtinWorkflow(key), context);

/** A button that starts a workflow, and what it starts it with. */
export type Task = { label: string; text: string; workflow?: { key: string; inputs: FillContext } };
const task = (label: string, key: string, inputs: FillContext): Task => ({ label, text: asked(key, inputs), workflow: { key, inputs } });

export function readSite(workspace: Doc<'workspace'>) {
  const site = workspace.data.website.trim();
  if (!site) return null;
  const host = site.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]!;
  return task(`Read ${host}`, 'read-website', { site, brand: workspace.data.name });
}

export const draftPlan = (workspace: Doc<'workspace'>) => task('Draft the strategy', 'draft-strategy', { brand: workspace.data.name });

export const changePlan = (workspace: Doc<'workspace'>, wanted: string) => task(`Change the strategy: ${wanted}`, 'change-strategy', { brand: workspace.data.name, instruction: wanted });

export const recheckIdeas = (version: number, count: number) => task(`Check ${count === 1 ? 'the waiting idea' : `the ${count} waiting ideas`} against v${version}`, 'recheck-ideas', { version });

export const findAccounts = (workspace: Doc<'workspace'>) => {
  const site = workspace.data.website.trim();
  return site ? task('Find them from the website', 'find-accounts', { site, brand: workspace.data.name }) : null;
};

export const findCompetitors = (workspace: Doc<'workspace'>) => task('Find competitors', 'find-competitors', { brand: workspace.data.name });

export const findCreators = (workspace: Doc<'workspace'>) => task('Find creators', 'find-creators', { brand: workspace.data.name });

export const readPeer = (peer: Doc<'peer'>) => task(`Read ${peer.data.name}’s latest posts`, 'read-peer', { peer: peer.data.name, peerId: peer.id });

export const learnVoice = (account: Doc<'account'>) => task(
  account.data.type === 'person' ? 'Learn their voice from their posts' : 'Learn the voice from its posts',
  'learn-voice', { account: account.data.name, accountId: account.id, person: account.data.type === 'person' },
);

export const checkNumbers = (account: Doc<'account'>) => task('Check follower counts', 'check-numbers', { account: account.data.name, accountId: account.id });

export const learnFormat = (workspace: Doc<'workspace'>) => task('Learn a format', 'learn-format', { brand: workspace.data.name });

export const findSources = (workspace: Doc<'workspace'>) => task('Find posts worth learning from', 'find-sources', { brand: workspace.data.name });

export const breakDown = (source: Doc<'capture'>) => task('Break this one down', 'break-down', { source: source.id, sourceId: source.id });

const sheetIn = (item: Doc<'libraryItem'>) => ({ sheet: item.data.name, sheetId: item.id, one: sheetOf(item.data.kind).one });

export const makeViews = (item: Doc<'libraryItem'>, canDraw: boolean) =>
  task(item.data.media.length ? 'Make the missing views' : 'Make the first views', 'sheet-views', { ...sheetIn(item), missing: missingViews(item.data).join(', '), canDraw });

export const describeSheet = (item: Doc<'libraryItem'>) => task('Write its prompt words', 'describe-sheet', sheetIn(item));

/** A file added without a name gets one suggested from what it shows. The person accepts or changes it. */
export const nameAsset = (id: string, name: string) => task('Suggest a name', 'name-asset', { sheet: name, sheetId: id, one: 'file' });

export const checkSheet = (item: Doc<'libraryItem'>) => task('Check the views match', 'check-sheet', sheetIn(item));

export function sheetsFromSite(workspace: Doc<'workspace'>) {
  const site = workspace.data.website.trim();
  return site ? task('Start sheets from the website', 'sheets-from-site', { site, brand: workspace.data.name }) : null;
}

export const tryPlaybook = (workspace: Doc<'workspace'>, book: Playbook) => task('Preview a sample prompt', 'try-playbook', { playbook: book.key, brand: workspace.data.name });

/** Has an agent study an example (links, pictures, video) and craft a style of a type from it. CS-021 tunes the wording. */
export const styleFromExample = (workspace: Doc<'workspace'>, ask: { links: string[]; files: number; type: string; typeName: string; note: string; brandOnly: boolean }) => task(
  `Make a style from ${ask.links.length + ask.files === 1 ? 'an example' : 'these examples'}${ask.type ? `: ${ask.typeName}` : ''}`,
  'style-from-example', {
    brand: workspace.data.name, links: ask.links.join(' and '), both: ask.links.length > 0 && ask.files > 0, files: ask.files, oneFile: ask.files === 1,
    type: ask.type, typeName: ask.typeName, note: ask.note, brandOnly: ask.brandOnly,
  },
);
