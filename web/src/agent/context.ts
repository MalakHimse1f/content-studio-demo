// What the right pane says about the thing on screen, and what can be done about it.
import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import { breakDown, findIdeas, findSources, learnFormat } from '../lib/tasks.ts';

/** `run` asks an agent straight away; `learning` opens what agents know. */
export type Action = { label: string } & ({ kind: 'run'; text: string } | { kind: 'learning' });

export type Context = { eyebrow: string; title: string; blurb: string; placeholder: string; actions: Action[] };

const run = (task: { label: string; text: string }): Action => ({ kind: 'run', ...task });
const remember: Action = { label: 'Teach it your taste', kind: 'learning' };

/** `gap` is what a format on screen still lacks, if anything. */
export function contextFor(place: string, workspace: Doc<'workspace'>, thing: Doc | null, gap = ''): Context {
  const name = workspace.data.name;
  if (thing?.kind === 'concept') {
    const idea = (thing as Doc<'concept'>).data;
    return {
      eyebrow: `Idea · ${PLATFORM_LABEL[idea.platform]} ${FORMAT_LABEL[idea.format].toLowerCase()}`,
      title: idea.title,
      blurb: 'Say what to change and the idea updates.',
      placeholder: 'Say what to change about this idea',
      actions: [
        run({ label: 'Sharpen the hook', text: `Make the hook of idea ${thing.id} stronger: more specific, more surprising, still true. Revise it with concept_save and say what changed in one sentence.` }),
        run({ label: 'Find proof it works', text: `Find and read (capture_url) up to two more real posts that show idea ${thing.id} can work, or that show it won't. Update its inspiredBy, strength and risks to match what you actually read.` }),
      ],
    };
  }
  if (thing?.kind === 'recipe') {
    const format = (thing as Doc<'recipe'>).data;
    return {
      eyebrow: `Format · ${PLATFORM_LABEL[format.platform]} ${FORMAT_LABEL[format.format].toLowerCase()}`,
      title: format.name,
      blurb: gap ? `Not ready for new ideas: it ${gap}.` : 'Say what to change, or make something in it.',
      placeholder: 'Say what to change about this format',
      actions: [
        gap
          ? run({ label: 'Find what it’s missing', text: `Format ${thing.id} ${gap}. Find and read what is needed, break each down with capture_analyze, and update the format with recipe_save: posts that worked in captureIds, ordinary ones in contrastIds.` })
          : run({ label: 'Pitch an idea in this format', text: `Read format ${thing.id}, the team notes and concepts_list, then pitch one idea for ${name} made in this format. Save it with concept_save with recipeId ${thing.id}, citing the examples you borrow from.` }),
        run({ label: 'Test it against more posts', text: `Read format ${thing.id}. Find two more posts that use it, one that did well and one that did not, read and break them down, and correct the format with recipe_save to match: posts that worked in captureIds, ordinary ones in contrastIds.` }),
      ],
    };
  }
  if (thing?.kind === 'capture') {
    const source = thing as Doc<'capture'>;
    return {
      eyebrow: 'Source',
      title: source.data.title || source.data.url,
      blurb: 'Ask anything about it, or turn it into an idea.',
      placeholder: 'Ask about this source',
      actions: source.data.status === 'blocked' || source.data.status === 'reading' ? [] : [
        run(breakDown(source)),
        run({ label: 'Make an idea from it', text: `Study source ${source.id} (capture_get and capture_frames), then pitch one idea for ${name} that borrows what makes it work without copying it. Save it with concept_save, citing this source.` }),
      ],
    };
  }
  if (place === 'research') {
    return {
      eyebrow: 'Research',
      title: name,
      blurb: 'Posts and pages worth learning from.',
      placeholder: 'Say what to look into',
      actions: [run(findSources(workspace)), run(learnFormat(workspace))],
    };
  }
  if (place === 'brand') {
    return {
      eyebrow: 'Brand',
      title: name,
      blurb: 'Everything saved here is read before anything gets written.',
      placeholder: 'Say what to add or fix',
      actions: [run({ label: 'Find what’s missing', text: `Look at what the studio knows about ${name} and tell me, shortly, the three most useful things still missing.` }), remember],
    };
  }
  return {
    eyebrow: 'Backlog',
    title: name,
    blurb: 'Ideas land on the page. Open one to change it.',
    placeholder: 'Say what you want ideas about',
    actions: [run(findIdeas(workspace)), remember],
  };
}
