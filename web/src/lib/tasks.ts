// Things a button asks an agent to do, so the same request reads the same wherever the button is.
import type { Doc } from '@studio/shared/domain';

export function readSite(workspace: Doc<'workspace'>) {
  const site = workspace.data.website.trim();
  if (!site) return null;
  const host = site.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]!;
  return {
    label: `Read ${host}`,
    text: `Read ${site}. Save the facts we must always get right about ${workspace.data.name} to notes (topic "facts"), one fact per note, in plain words. If their description is empty, write it. Say shortly what you could not find.`,
  };
}

export const findIdeas = (workspace: Doc<'workspace'>) => ({
  label: 'Find ideas',
  text: `Find three content ideas for ${workspace.data.name} that are worth making. First read the team notes, concepts_list and captures_list. Then research what is working right now for businesses and creators like this: search, scan accounts for posts far above their usual, and read the best examples with capture_url. Look at their frames, read their comments, and save a breakdown of each with capture_analyze. Save each idea with concept_save, citing what it borrows. Finish with two sentences on what you found, including anything you could not read.`,
});

export const findSources = (workspace: Doc<'workspace'>) => ({
  label: 'Find posts worth learning from',
  text: `Find four recent posts that are working unusually well for businesses or creators like ${workspace.data.name}. Prefer posts far above what is usual for their account. Read each with capture_url, look at its frames, and save a breakdown with capture_analyze. Finish with the one pattern they share, in two sentences.`,
});

export const breakDown = (source: Doc<'capture'>) => ({
  label: 'Break this one down',
  text: `Study source ${source.id}. Read it with capture_get and look at it with capture_frames (look at more moments with \`at\` if the opening or a transition is unclear). Save your reading with capture_analyze: the hook, the beats with times, framing, light, sound, pacing, on-screen text, what commenters keep saying, and why it works. Then say in two sentences what is worth borrowing.`,
});
