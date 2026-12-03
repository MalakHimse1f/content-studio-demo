// Things a button asks an agent to do, so the same request reads the same wherever the button is.
import type { Doc } from '@studio/shared/domain';
import type { Playbook } from '@studio/shared/playbooks';
import { missingViews, sheetOf } from '@studio/shared/sheets';

export function readSite(workspace: Doc<'workspace'>) {
  const site = workspace.data.website.trim();
  if (!site) return null;
  const host = site.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]!;
  return {
    label: `Read ${host}`,
    text: `Read ${site}. Save the facts we must always get right about ${workspace.data.name} to notes (topic "facts"), one fact per note, in plain words, starting with one that says what they do and for whom. They will wait for the person to check them. Say shortly what you could not find.`,
  };
}

export const findIdeas = (workspace: Doc<'workspace'>) => ({
  label: 'Find ideas',
  text: `Find three content ideas for ${workspace.data.name} that are worth making. First read the team notes, concepts_list, captures_list and any formats already learned (read kind recipe). Then research what is working right now for businesses and creators like this: scan at least three accounts, including a direct competitor, for posts far above their usual, read the best with capture_url, look at their frames and comments, and save a breakdown of each with capture_analyze. Where several share a shape, save it as a format with recipe_save. For each idea write several openings, drop any that another business could post just as well, keep the strongest as the hook and two or three others in altHooks. Save each with concept_save, citing what it borrows. Put anything only the person can answer in that idea's questions. Finish with two sentences on what you found, including anything you could not read.`,
});

export const learnFormat = (workspace: Doc<'workspace'>) => ({
  label: 'Learn a format',
  text: `Learn one repeatable format that is working for businesses or creators like ${workspace.data.name}. Find at least three posts that share a shape, from at least two accounts, each far above what is usual for its account, and one ordinary post from one of those accounts to compare. Read each with capture_url, study it with capture_frames and save a breakdown with capture_analyze. Then save the format with recipe_save: the posts that worked in captureIds, the ordinary one in contrastIds. Finish with one sentence on when to use it.`,
});

export const findSources = (workspace: Doc<'workspace'>) => ({
  label: 'Find posts worth learning from',
  text: `Find four recent posts that are working unusually well for businesses or creators like ${workspace.data.name}. Prefer posts far above what is usual for their account. Read each with capture_url, look at its frames, and save a breakdown with capture_analyze. Finish with the one pattern they share, in two sentences.`,
});

export const breakDown = (source: Doc<'capture'>) => ({
  label: 'Break this one down',
  text: `Study source ${source.id}. Read it with capture_get and look at it with capture_frames (look at more moments with \`at\` if the opening or a transition is unclear). Save your reading with capture_analyze: the hook, the beats with times, framing, light, sound, pacing, on-screen text, what commenters keep saying, and why it works. Then say in two sentences what is worth borrowing.`,
});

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

export const tryPlaybook = (workspace: Doc<'workspace'>, book: Playbook) => ({
  label: 'Preview a sample prompt',
  text: `Read the playbook "${book.key}" (playbook_get) and look in the Library. Write the exact prompt, or the exact words for a writing playbook, that you would use for one sample piece for ${workspace.data.name}. Put it in your reply, then name in one line the two rules that shaped it most. Generate nothing and save nothing.`,
});
