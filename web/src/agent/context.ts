// What the right pane says about the thing on screen, and what is worth asking about it.
import type { Doc } from '@studio/shared/domain';

/** `run` asks straight away; otherwise the words go into the box to be finished. */
export type Try = { label: string; text: string; run: boolean };

export type Context = { eyebrow: string; title: string; blurb: string; placeholder: string; tries: Try[] };

export function contextFor(place: string, workspace: Doc<'workspace'>): Context {
  const name = workspace.data.name;
  if (place === 'brand') {
    return {
      eyebrow: 'Brand',
      title: name,
      blurb: 'Everything saved here is read before anything gets written.',
      placeholder: 'Say what to add or fix',
      tries: [
        { label: 'Pin down the voice', run: true, text: `Ask me five short questions about how ${name} should sound. When I answer, save what you learn to notes.` },
        { label: 'Find what’s missing', run: true, text: `Look at what the studio knows about ${name} and tell me, shortly, the three most useful things still missing.` },
      ],
    };
  }
  return {
    eyebrow: 'Backlog',
    title: name,
    blurb: 'Ask for something, or say what to change. It happens here.',
    placeholder: 'Ask for ideas, or say what you like',
    tries: [
      { label: 'See who’s doing it well', run: true, text: `Find five accounts like ${name} whose posts are working right now. Say what each does well, with links. Only report numbers you actually saw.` },
      { label: 'Teach it your taste', run: false, text: 'Remember this for everything we make: ' },
    ],
  };
}
