// What the right pane says about the thing on screen, and what can be done about it.
import { learnTask, planTask, replaceTask, resultsOf, unreplaced, type Piece } from '@studio/shared/campaign';
import type { Doc } from '@studio/shared/domain';
import { FORMAT_LABEL, LIBRARY_LABEL, PLATFORM_LABEL } from '@studio/shared/labels';
import type { Playbook } from '@studio/shared/playbooks';
import { missingViews } from '@studio/shared/sheets';
import { findTime } from '../schedule/tasks.ts';
import { checkNumbers, learnVoice, readPeer, breakDown, checkSheet, describeSheet, findSources, learnFormat, makeViews, sheetsFromSite, tryPlaybook } from '../lib/tasks.ts';

/** `run` asks an agent straight away; `learning` opens Knowledge. */
export type Action = { label: string } & ({ kind: 'run'; text: string; workflow?: { key: string; inputs: Record<string, unknown> } } | { kind: 'learning' } | { kind: 'research' } | { kind: 'fill'; text: string });

export type Context = { eyebrow: string; title: string; blurb: string; placeholder: string; actions: Action[] };

const run = (task: { label: string; text: string; workflow?: { key: string; inputs: Record<string, unknown> } }): Action => ({ kind: 'run', ...task });
const remember: Action = { label: 'Teach it your taste', kind: 'learning' };

type Extra = {
  /** What a format on screen still lacks, if anything. */
  gap?: string;
  /** Whether the chosen agent can make pictures itself. */
  canDraw?: boolean;
  /** The playbook on screen. */
  book?: Playbook;
  /** The version whose edit is on screen. */
  editing?: string;
  /** The number of the shot picked in the edit. */
  editingShot?: number;
  /** The piece a slot on the schedule is for. */
  slotPiece?: Doc<'project'>;
  /** The pieces of the campaign on screen. */
  pieces?: Piece[];
  /** An agent is working on the thing on screen. */
  busy?: boolean;
  /** Where the strategy stands. */
  strategy?: { locked: Doc<'strategy'> | null; draft: Doc<'strategy'> | null; proposal: Doc<'proposal'> | null };
};

const ASKS: Record<string, string> = {
  images: 'e.g. make our product photos get this light',
  video: 'e.g. make our videos get this kind of light',
  'multi-shot': 'e.g. plan longer videos around one location',
  ugc: 'e.g. make creator videos feel like this one',
  motion: 'e.g. slower, softer easing, like this',
  carousels: 'e.g. our slides should look like this set',
  writing: 'e.g. shorter captions, no questions at the end',
  sheets: 'e.g. add a back view to product sheets',
};

export function contextFor(place: string, workspace: Doc<'workspace'>, thing: Doc | null, { gap = '', canDraw = false, book, strategy, editing = '', editingShot = 0, slotPiece, pieces = [], busy = false }: Extra = {}): Context {
  const name = workspace.data.name;
  if (thing?.kind === 'campaign') {
    const campaign = thing as Doc<'campaign'>;
    const deciding = pieces.filter((p) => p.stand === 'decide').length;
    const turned = unreplaced(pieces);
    const results = resultsOf(pieces);
    return {
      eyebrow: 'Campaign',
      title: campaign.data.name,
      blurb: busy && !pieces.length ? 'Planning from what has been read. Pieces show on the page as they are ready.'
        : !pieces.length ? 'Nothing planned yet. Plan it, or say what you have in mind first.'
        : deciding ? `Keep the pieces you want. Say why when one isn’t right: agents learn from it.`
        : results.checked ? 'Ask what worked, or what to change next time.'
        : 'Say what to change in the plan: a day, a piece, the thread.',
      placeholder: pieces.length ? 'e.g. move the launch to Friday, one more TikTok' : 'e.g. lean on the limited run, no discounts',
      actions: [
        ...(!pieces.length && !busy ? [run(planTask(campaign, name))] : []),
        ...(turned.length ? [run(replaceTask(campaign, turned))] : []),
        ...(results.checked ? [run(learnTask(campaign))] : []),
      ],
    };
  }
  if (place === 'campaign') {
    return { eyebrow: 'New campaign', title: name, blurb: 'Fill in what you know. Or describe it here and the agent fills it in.', placeholder: 'Describe the campaign', actions: [] };
  }
  if (book) {
    return {
      eyebrow: book.locked ? 'Playbook · locked' : book.doc ? `Playbook · ${name}’s version` : 'Playbook · default',
      title: book.title,
      blurb: book.locked ? 'This one is read only. Ask what it means or how it is applied.' : `Say what should be different, or attach an example. It changes ${name} only, and the default is kept.`,
      placeholder: ASKS[book.key] ?? 'Say what should be different',
      actions: [run(tryPlaybook(workspace, book))],
    };
  }
  if (thing?.kind === 'libraryItem') {
    const item = thing as Doc<'libraryItem'>;
    const missing = missingViews(item.data);
    const some = item.data.media.length > 0;
    const described = some || Boolean(item.data.promptText || item.data.description);
    return {
      eyebrow: LIBRARY_LABEL[item.data.kind],
      title: item.data.name,
      blurb: !described ? 'Drop in photos, or say what it looks like.' : missing.length ? `Still missing: ${missing.join(', ').toLowerCase()}.${canDraw ? '' : ' This agent has no image tool of its own: it uses a connected one once you OK the cost, or writes the prompts.'}` : 'Say what to change about it.',
      placeholder: 'Say what to change or what it looks like',
      actions: [
        ...(missing.length && described ? [run(makeViews(item, canDraw))] : []),
        ...(some && !item.data.promptText ? [run(describeSheet(item))] : []),
        ...(item.data.media.length > 1 ? [run(checkSheet(item))] : []),
      ],
    };
  }
  if (place === 'library') {
    const site = sheetsFromSite(workspace);
    return {
      eyebrow: 'Library',
      title: name,
      blurb: 'Sheets keep things the same from picture to picture.',
      placeholder: 'Say what to add, or how to make something',
      actions: site ? [run(site)] : [],
    };
  }
  if (thing?.kind === 'slot') {
    const slot = (thing as Doc<'slot'>).data;
    return {
      eyebrow: `${PLATFORM_LABEL[slot.platform]} · on the schedule`,
      title: slotPiece?.data.title ?? 'A removed piece',
      blurb: slot.status === 'posted' ? 'Out. Tick off what’s done, and check how it did.' : 'Copy it, post it, mark it. Or say what to change.',
      placeholder: slot.status === 'posted' ? 'Ask about how it’s doing' : 'Say what to change about this post',
      actions: [],
    };
  }
  if (place === 'schedule') {
    const first = slotPiece;
    return {
      eyebrow: 'Schedule',
      title: name,
      blurb: 'Pick a post to copy it, mark it as posted or check how it did.',
      placeholder: 'Say what to change about the schedule',
      actions: first ? [run(findTime(first))] : [],
    };
  }
  if (place === 'records') {
    return {
      eyebrow: 'Records',
      title: 'Every brand and client',
      blurb: 'Say what happened and it gets written down.',
      placeholder: 'e.g. the April carousel was approved by email',
      actions: [run({ label: 'What is waiting on someone else?', text: 'Read records_search across every client. Say, shortly, what is sent or in review and has had no answer, longest first, and what was last said about each. Change nothing.' })],
    };
  }
  if (thing?.kind === 'project') {
    const piece = (thing as Doc<'project'>).data;
    if (editing) return { eyebrow: `Edit · ${editing}`, title: piece.title, blurb: 'The shots in order, with their words and sound.', placeholder: editingShot ? `Say what should change in shot ${editingShot}` : 'Say what should change in the edit', actions: [] };
    return {
      eyebrow: `${PLATFORM_LABEL[piece.platform]} ${FORMAT_LABEL[piece.format].toLowerCase()}`,
      title: piece.title,
      blurb: piece.stage === 'todo' || piece.stage === 'board' ? 'Add stickies and lines on the board, then send them.' : 'Comment on anything, or say what to change.',
      placeholder: 'Say what to change on this piece',
      actions: [run({ label: 'Check it against the brand', text: `Read project ${thing.id}, strategy_get, the team notes and library_list. Say, shortly, anything on its board or drafts that breaks the voice, the strategy or what is on a sheet, and add one sticky on each (board_add with about). Change nothing else.` })],
    };
  }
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
          : run({ label: 'Pitch an idea in this format', text: `Read format ${thing.id}, the team notes and concepts_list, then pitch one idea for ${name} made in this format. Save it with concept_save with recipeId ${thing.id}, citing the examples you borrow from. Every idea carries a format decision: read formats_list and pass the formatKey of the format it is made in with a one-sentence formatWhy, or, when none covers this shape, note it with study_save and pass that studyId.` }),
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
        run({ label: 'Make an idea from it', text: `Study source ${source.id} (capture_get and capture_frames), then pitch one idea for ${name} that borrows what makes it work without copying it. Save it with concept_save, citing this source. Every idea carries a format decision: read formats_list and pass the formatKey of the format it is made in with a one-sentence formatWhy, or, when none covers the shape of this post, note it with study_save and pass that studyId.` }),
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
  if (thing?.kind === 'account') {
    const account = thing as Doc<'account'>;
    return {
      eyebrow: account.data.type === 'brand' ? 'Brand account' : 'Person',
      title: account.data.name,
      blurb: account.data.platforms.length ? 'Say what to change, or have the posts read.' : `Add a platform and handle, and ${account.data.type === 'person' ? 'their' : 'its'} posts can be read.`,
      placeholder: 'Say what to change about this account',
      actions: account.data.platforms.length ? [run(learnVoice(account)), run(checkNumbers(account))] : [],
    };
  }
  if (thing?.kind === 'peer') {
    const peer = thing as Doc<'peer'>;
    return {
      eyebrow: peer.data.kind === 'creator' ? 'Creator' : 'Competitor',
      title: peer.data.name,
      blurb: 'Ask what they do well, or have more of their posts read.',
      placeholder: `Ask about ${peer.data.name}`,
      actions: [run(readPeer(peer))],
    };
  }
  if (place.startsWith('brand')) {
    const { locked, draft, proposal } = strategy ?? { locked: null, draft: null, proposal: null };
    const standing = proposal ? 'A strategy change is waiting for your answer.'
      : locked ? `Strategy v${locked.data.version} is locked. Only you can change it.`
      : draft ? 'Strategy v1 is drafted. Read it, then lock it.'
      : 'No strategy yet. Everything saved here is read before anything gets written.';
    return {
      eyebrow: 'Brand',
      title: name,
      blurb: standing,
      placeholder: locked ? 'Ask for a change, or add something' : draft ? 'Say what to change in the draft' : 'Say what to add or fix',
      actions: [run({ label: 'Find what’s missing', text: `Look at what the studio knows about ${name} (workspace_overview, strategy_get, notes_list, peer_list) and tell me, shortly, the three most useful things still missing.` }), remember],
    };
  }
  // Setup, workflows, formats, runs and the like: the agent is asked about what is on screen, not for ideas.
  const page = place.split(':')[0] ?? '';
  // A workflow or format: a skill from outside can be added to its steps, or found for it.
  if ((page === 'workflow' || page === 'format') && place.includes(':')) {
    return {
      eyebrow: '', title: name, blurb: '', placeholder: 'Ask about what is on screen',
      actions: [
        { label: 'Add a skill', kind: 'fill', text: 'Add this skill to this workflow: ' },
        { label: 'Find a skill for this', kind: 'fill', text: 'Find me a skill for this workflow that would help with ' },
        remember,
      ],
    };
  }
  if (page && !['backlog', 'deck', 'campaign', 'research', 'library', 'knowledge'].includes(page)) {
    return { eyebrow: '', title: name, blurb: '', placeholder: 'Ask about what is on screen', actions: [remember] };
  }
  return {
    eyebrow: 'Backlog',
    title: name,
    blurb: 'Ideas land on the page. Open one to change it.',
    placeholder: 'Say what you want ideas about',
    actions: [{ label: 'Find ideas', kind: 'research' }, remember],
  };
}
