// Starting points that work today, written the way a person would ask.
import type { Doc } from '@studio/shared/domain';

export type Suggestion = { label: string; text: string };

export function suggestions(place: string, workspace: Doc<'workspace'>): Suggestion[] {
  const name = workspace.data.name;
  const site = workspace.data.website;
  if (place === 'brand') {
    return [
      { label: 'Learn the brand', text: `Read ${site || `what you can find about ${name}`} and save the facts we should always get right.` },
      { label: 'Pin down the voice', text: `Ask me five short questions about how ${name} should sound, then save my answers.` },
    ];
  }
  return [
    { label: 'See who’s doing it well', text: `Find five accounts like ${name} whose posts are working right now. Say what each does well, with links.` },
    { label: 'Teach it your taste', text: 'Remember this for everything we make: ' },
    { label: 'Check what it knows', text: `What do you know about ${name}, and what do you still need from me?` },
  ];
}
