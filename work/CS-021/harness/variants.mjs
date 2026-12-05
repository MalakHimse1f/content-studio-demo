// The study task, as the How things get made button sends it, in each variant under test.
// "base" is today's text from the repo (web/src/lib/tasks.ts at the commit the studio runs from).
// The others change only the task text; "tool" variants need a studio that has text_shape.

/** FORMAT.md's method (measure, then read, then an ordered recipe with slots and checks), cut down for words. */
export const METHOD = [
  'If it is words (a post, a caption, a thread opener), work the way a format template is written:',
  '1. Get the exact words with their line breaks. If only part could be read, say what is missing.',
  '2. Measure before you read: total characters and lines, the blocks between blank lines and how many lines each has, in order, words per line, how long the opening line is and what shows before the fold, list markers, emoji, symbols, hashtags, links, questions, and how it ends.',
  '3. Then read it block by block and give each block its job, in order (hook, setup, turn, proof, list, lesson, ask, sign-off...).',
  '4. Write the body as a recipe another agent can follow without ever seeing the example: the format named in one line; a skeleton, block by block in order, with each block\'s job, its length in lines and words, and a [slot] saying what goes there; layout and rhythm as numbers with a small range; devices (markers, emoji, capitals, punctuation, person and tense); what must stay and what can vary; and a short list of checks to measure a draft against.',
  '5. Keep the topic out: no names, products, places, figures, quotes or phrases from the example. Say what a line does, never what it says.',
].join(' ');

const TOOL = 'Measure the words with text_shape (pass the capture id, or the text), and measure a test draft the same way.';
const SELF_TEST = 'Before saving, write one short test piece on an unrelated subject from your recipe alone, measure it with text_shape, compare it with the example\'s measures, and fix the recipe where they differ. Do not save the test piece.';
const SAMPLE_FIRST = 'The style is the writing sample for its shape: say in it which of the studio\'s general writing rules (humanizer, text-posts) this format keeps and which it breaks, such as emoji bullets, a list, dashes or a question close, and match the example\'s sentence length, punctuation and openings, not its words.';

const extra = {
  base: [],
  method: [METHOD],
  tool: [TOOL],
  'method-tool': [METHOD, TOOL],
  'method-tool-test': [METHOD, TOOL, SELF_TEST],
  'method-tool-sample': [METHOD, TOOL, SAMPLE_FIRST],
  'method-sample': [METHOD, SAMPLE_FIRST],
};
export const VARIANTS = Object.keys(extra);

/** The task for one variant, same shape as styleFromExample in web/src/lib/tasks.ts. */
export const studyTask = (variant, workspace, ask) => {
  if (!extra[variant]) throw new Error(`unknown variant ${variant}`);
  const lines = [
    `Study ${[...ask.links, ask.files ? `the ${ask.files === 1 ? 'file' : `${ask.files} files`} attached` : ''].filter(Boolean).join(' and ')} and craft a new style from it, so another agent could make something like it for ${workspace.data.name}.`,
    'Read a link with capture_url and look at it with capture_frames (movement and sound for a video). Look at an attached picture or video with media_view.',
    ...extra[variant],
    ask.type ? `It is a style of ${ask.type} (${ask.typeName}).` : 'Pick the type from playbooks_list that it fits best, or name a new one if none does.',
    'Read the styles of that type first (playbook_get), then save one with playbook_save: a new key, the type, a title that says how it differs, what it covers, and a body that covers the shape beat by beat, pacing, framing, light, sound and words.',
    ask.brandOnly ? `It is for ${workspace.data.name} only (scope "workspace").` : 'It is for every brand.',
    ask.note ? `What they want from it: ${ask.note}` : '',
    'Then say in two sentences what it captured and what you could not read.',
  ];
  return { label: `Make a style from an example${ask.type ? `: ${ask.typeName}` : ''}`, text: lines.filter(Boolean).join(' ') };
};
