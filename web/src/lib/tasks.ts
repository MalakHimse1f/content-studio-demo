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

export const firstIdea = (workspace: Doc<'workspace'>) => ({
  label: 'Ask for one post idea',
  text: `Give me one post idea for ${workspace.data.name}: the hook, what it shows and why this audience would care. Make it specific to them, not generic. Keep it short.`,
});
