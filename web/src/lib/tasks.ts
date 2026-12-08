// Things a button asks an agent to do, so the same request reads the same wherever the button is. A research or
// making button starts its workflow (run_start, with `workflow`); `text` is the built-in's words, for a label or a
// look at what it asks. The Library sheet jobs keep theirs here for now.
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

export const makeViews = (item: Doc<'libraryItem'>, canDraw: boolean) => {
  const missing = missingViews(item.data).join(', ');
  const open = `Open sheet ${item.id} with library_get, look at its pictures with media_view, and read the playbooks "sheets" and "images".`;
  return canDraw
    ? { label: item.data.media.length ? 'Make the missing views' : 'Make the first views', text: `${open} Make these missing views: ${missing}. Use your own image tool with the existing pictures as references; if it would cost money, propose an estimate first. Bring each result in with media_import, compare it with the others, and add it with library_picture under its view name only if it is clearly the same ${sheetOf(item.data.kind).one}. Say shortly which you added and which you couldn't make.` }
    : { label: item.data.media.length ? 'Make the missing views' : 'Make the first views', text: `${open} Missing views: ${missing}. If an image tool is connected here, propose an estimate and, once I approve it, make them, bring each in with media_import and add the ones that clearly match with library_picture. If none is connected, write the exact image prompt for each, following those playbooks and repeating the sheet's promptText, in your reply under its view name, ready to paste.` };
};

export const describeSheet = (item: Doc<'libraryItem'>) => ({
  label: 'Write its prompt words',
  text: `Open sheet ${item.id} with library_get and look at its pictures with media_view. Following the "sheets" playbook, write promptText, a short description and only the details you can actually see, with library_save. Say what you need from me, such as real dimensions.`,
});

export const checkSheet = (item: Doc<'libraryItem'>) => ({
  label: 'Check the views match',
  text: `Look at every picture on sheet ${item.id} side by side (library_get, media_view). Say in at most three sentences whether they are clearly the same ${sheetOf(item.data.kind).one}, and name any view that drifts and why. Change nothing.`,
});

export function sheetsFromSite(workspace: Doc<'workspace'>) {
  const site = workspace.data.website.trim();
  if (!site) return null;
  return {
    label: 'Start sheets from the website',
    text: `Look through ${site} for the products, and any recurring people or places, that content about ${workspace.data.name} would show. Make up to three sheets with library_save, bring in real photos from the site with media_import and add them with library_picture, and record only what the site states. Say shortly what is missing.`,
  };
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
