// Things a button asks an agent to do, so the same request reads the same wherever the button is.
import type { Doc } from '@studio/shared/domain';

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
