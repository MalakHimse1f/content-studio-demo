// How an agent studies one example to write a style another agent can follow (CS-021), per kind of
// example. Each kind's text is what scored best in work/CS-021/results-<kind>.md.

/**
 * Short written content: a post, a caption, a thread opener. The FORMAT.md method (measure, then read,
 * then an ordered recipe with slots and checks), measured with text_shape, with the style standing as
 * the writing sample for its shape.
 */
export const STUDY_WORDS = [
  'If it is words (a post, a caption, a thread opener), work the way a format template is written:',
  '1. Get the exact words with their line breaks. If only part could be read, say what is missing.',
  '2. Measure before you read, with text_shape (pass the capture id): blocks and their lines in order, words per line, the opening line and what shows before the fold, list markers, emoji, symbols, hashtags, links, questions, and how it ends.',
  '3. Then read it block by block and give each block its job, in order (hook, setup, turn, proof, list, lesson, ask, sign-off...).',
  "4. Write the body as a recipe another agent can follow without ever seeing the example: the format named in one line; a skeleton, block by block in order, with each block's job, its length in lines and words, and a [slot] saying what goes there; layout and rhythm as numbers with a small range; devices (markers, emoji, capitals, punctuation, person and tense); what must stay and what can vary; and a short list of checks to measure a draft against with text_shape.",
  "5. The style is the writing sample for its shape: say which of the studio's general writing rules (humanizer, text-posts) this format keeps and which it breaks, such as emoji bullets, a list, capitals, dashes or a question close, and match the example's sentence length, punctuation and openings, not its words.",
  '6. Keep the topic out: no names, products, places, figures, quotes or phrases from the example, not even as sample options for a slot, and no link to it. Say what a line does, never what it says. Before saving, read the body against the example and take out any word that belongs to its subject and any run of five of its words.',
].join(' ');
