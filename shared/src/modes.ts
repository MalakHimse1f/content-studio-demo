// Modes: the ways a new workflow gets made. Each mode is a workflow of its own, on the shelf `modes`: it takes in
// what the person gives, studies it, lays what it learned out on a canvas, takes their comments, and only then
// drafts. The studio ships five, which are read and copied but never changed. The playbooks they follow say how
// each kind of content is broken down, and those can be changed for a brand like any playbook.
//
// The playbooks are written for this studio. Their methods draw on open source agent skills, all MIT licensed,
// named in docs/superpowers/specs/2026-12-08-workflow-modes-design.md. No text was copied from them.
import type { Breakdown, Step, Workflow } from './domain.ts';
import type { Builtin } from './playbooks.ts';

type ModeDraft = Pick<Workflow, 'key' | 'title' | 'purpose'> & { shelf: 'modes'; inputs: Workflow['inputs']; steps: Step[] };

// ---- Playbooks ---------------------------------------------------------------------------------------------------

export const MODE_PLAYBOOKS: Builtin[] = [
  {
    key: 'breakdown-canvas',
    title: 'Laying out a breakdown',
    purpose: 'How what was learned from a piece of content is put on the canvas a person reads before a workflow is drafted.',
    body: `The canvas is where the person checks your reading before anything is drafted. They will correct it, so make every claim easy to check against the content itself.

## What it is for
The person showed you one piece so that a workflow can make more things like it. Not copies of it. The canvas answers two questions first: what makes this good, and why do we think it performed well. Then it separates the format, which carries over to any subject, from the particulars of this one example, which do not.

## Format, or this example only
Every point, frame and sticky outside "What you asked for" carries \`use\`:
- format: part of the format or a reason it works. It would still be true if the subject were swapped for another: the structure, each beat and the job it does, the kind of hook and promise, the pacing, the framing, the style rules.
- example: a particular of this one piece. Its topic, its words, the people and objects in it, the exact shots, its numbers. It stays on the canvas as evidence for a format item, and the workflow leaves it out.
- kept: a particular the person told you to keep, in a comment or in the conversation. Only they can make something kept.
Write a format item so it could be read by someone who never saw the example: "opens on the finished result before any explanation", not "opens on the wrapped cucumber". Then point at the evidence with an example item, usually a frame or a quote. When you cannot tell which a thing is, ask.

## What goes on it
Save it with breakdown_save. It holds groups, and items inside them.
- Groups, in this order where they apply: "What you asked for" (id asked), "What makes it good" (id good), "Why we think it performed" (id why), "The format to carry over" (id format), "Writing style" (id style, for words), "This example, as evidence" (id content), "Could not read" (id gaps), "What you decided" (id decided). Leave out a group that would be empty. Add a group of your own when the content needs one.
- "What makes it good" is three to six format items, each one thing this piece does well and what it does for the person watching or reading. "The format to carry over" is the structure and the rules. "This example, as evidence" holds the frames, quotes and particulars the other groups point back to.
- An item is one thing, never a paragraph of several. Give it a short title and one to three plain sentences.
- kind "point": something you learned, in words.
- kind "frame": a real picture from the content. For a video pass \`source\` (the source id) and \`at\` (seconds) and the studio takes that exact frame itself. For a picture pass its \`media\` id. Never a picture you made, and never one from somewhere else.
- kind "sticky": a short note about another item. Set \`about\` to that item's id and an arrow is drawn to it. Use \`spot\` (x and y from 0 to 1, from the top left) to point at a place in its picture. Stickies are where you explain what a frame shows: a frame with nothing pointing at it teaches nothing.
- kind "question": a decision the person made in the conversation. Its title is what you asked, and \`answer\` is what they decided, in their own words, with basis told. It goes in "What you decided". A question with no answer never goes on the canvas: ask it in your reply (see Questions).
- kind "gap": something you could not read, see or hear, said plainly: a login wall, a video with no words, comments that did not load.

## Questions
Questions are a conversation, held in your reply, where the person answers, asks back and can be asked a follow-up. They are never cards on the canvas.
- Ask in your reply, after saying what is on the canvas. At most four at a time, numbered, each with the choices when they can be listed. Tell breakdown_save how many you are asking with \`asking\`, so the conversation is opened for them. This is the one place a reply ends on questions.
- Ask what would change the workflow, and nothing else. Use questions to settle what is format and what is incidental: where a feature could be either (a prop, a setting, a phrase, a length, a colour), ask whether it is part of what they want every time or just how this one happened to be.
- Never ask what they can film, record or shoot. What is made from this is made with AI from Brand assets. If it matters, ask which person, product or place in Brand it should use.
- When they answer, change the items the answer touches with breakdown_save, and record each decision as an item of kind "question" in "What you decided", with \`answer\`. Reply in a sentence or two with what changed. Ask a follow-up only if the answer opened one.
- When they ask you something, answer it from the content (look again if you need to) before anything else.
- They can go on to the draft without answering. Then decide nothing for them: draft from the canvas as it stands and say in the draft what you assumed.

## Say how you know
Every item has a \`basis\`: seen (it is in a frame or picture you looked at), heard (it is in the transcript), read (it is in the caption, the page or the post), measured (the studio measured it: cuts, movement, loudness), told (the person said it), given (it rests on something the person pasted or attached because you could not read it yourself), inferred (your own reading).
- Why something performs is always inferred, unless the source record shows the numbers. Say it as a reason you believe, with what you saw that makes you believe it.
- Never type a view count, a like count or "x times usual". The canvas shows the numbers the studio read, on the source card. Where none were read, say so in a gap.
- Never describe a moment you did not look at. If you describe a frame, you have taken that frame and looked at it.
- If the person tells you something is not there, look again before you answer. Then correct the item or say what you see.

## Times
For video, every content and format item carries \`at\` and, for a stretch, \`to\`, in seconds. Put frames at the moments the points describe, so the picture and the claim sit side by side.

## Size
Between 12 and 45 items. Detailed where it matters (the opening, the turns, what makes it this format and no other) and brief elsewhere. Evidence is there to support the format, so a few telling frames beat a full record of the example.`,
  },
  {
    key: 'breakdown-video',
    title: 'Breaking down a video',
    purpose: 'What to look for in a video someone wants to make more of, short or long, and how to show it with evidence.',
    body: `The person wants a workflow that makes videos like this one, on subjects of their own. Not this video again. Learn what makes it good and how it is built, well enough that the making could be repeated with entirely new content.

## Look before you describe
- Read the source in full first: transcript, caption, cut times, the movement and sound the studio measured (playbook "video-reading").
- Look at the contact sheet (capture_frames), then look closer where it matters. Sample the first 5 seconds densely: take frames at about 0, 1, 2, 3 and 5 seconds, because the opening decides whether anyone stays.
- Take frames at each turn in the structure. Where you are unsure whether there is a cut or what changed, take frames either side of it.
- Long video (over about 3 minutes): map the chapters from the transcript first, with times. Then look densely at the opening minute and at each chapter change. Do not try to look at everything.

## Structure (the beats and the job each does)
- The hook: what is said, what is shown and what is written on screen in the first seconds. These are three different things. For each, a format item names the kind of move it is and what it does to the viewer, and an example item gives the actual line or frame with its time.
- The promise: what kind of promise is made, and when.
- Each beat after that, with times: setup, each point or step, turns, proof, the payoff, the ending and any ask. Name the beat by its job ("first test starts within five seconds", "verdict shown before moving on"), and keep what happened in this video as the example beside it.
- Where the promise is paid off, and whether it is.
What the video is about, the exact words, the people and the objects are example. Do not list every shot: take the frames that prove a format item.

## How it is made (the rules to carry over)
- Who and what is on screen: one presenter to camera, hands only, screen recording, voice over footage, text on a still.
- Framing and layout: distance, angle, where the face sits, picture in picture, split screen, what fills the frame.
- Light and setting, as seen.
- How it is cut: cut times as measured, how long shots hold, jump cuts, b-roll, zooms and pushes. Count them where the count matters.
- Words on screen: captions (style, how many words at a time, where they sit), titles, labels.
- Sound: speech, music, silence, hits, as measured. Never name a song or an instrument nobody named.
- Length, pace and the shape of the whole (tutorial from high level to detail, list, story, before and after).

## What makes it good, and why you believe it performed
Lead the canvas with these. Each reason is yours: mark it inferred and tie it to something on the canvas. Say it about the format, so it would hold for another subject. If the source shows how it did against the account's usual, the source card shows that. If it does not, say so once in a gap and do not guess.

## Ask
Ask which parts are the format they want every time: the hook, the structure, the look, the pace, the presenter style. Where something could be format or just this video (the setting, a prop, a running graphic, the number of items, the length), ask. Do not ask what they can film: videos in this format are made with AI from Brand assets. Only if it matters, ask which person, product or place in Brand it should use. Ask only what changes the workflow.`,
  },
  {
    key: 'breakdown-image',
    title: 'Breaking down an image',
    purpose: 'What to look for in a single image someone wants to make more of, with every claim tied to a place in the picture.',
    body: `The person wants a workflow that makes images like this one, of subjects of their own. Not this image again. Learn what makes it good and what it is made of, and find out which parts of it they want.

## Look
- Look at the picture at full size (media_view). Then think about how it reads small, the size of a feed thumbnail: what survives.
- First glance: what the eye lands on first, second and third. That reading order is the composition.

## What to put on the canvas
Put the picture itself on the canvas as a frame, and point at it with stickies, each with a \`spot\`. Every claim names a region.
- Medium: photograph, render, illustration, collage, screenshot, graphic. Say what you see that tells you.
- Subject and what it is doing. Background and setting.
- Composition: framing, crop, balance, where the empty space is, perspective and camera height.
- Light: where it comes from, hard or soft, time of day if it shows.
- Colour: the few colours that carry it, and how much of each.
- Texture and finish: grain, gloss, wear, depth of field.
- Words in the picture: what they say, their order of importance, size against the picture, typeface as far as you can tell.
- What makes it good and what makes it stop a scroll, as your own reading: mark it inferred, and lead the canvas with it.
- The rules of composition, light, colour, finish and type are format. What the subject is, what the words say and the particular objects in it are example.
- You cannot know which camera, model or settings made it. Do not guess them.

## Ask
The first question is always what they want from it. Offer: the whole approach with their own subject each time, its style (light, colour, finish), or its layout (composition and where the words sit). Then ask what must stay the same every time and what changes from one image to the next, and where a feature could be either, ask.`,
  },
  {
    key: 'breakdown-carousel',
    title: 'Breaking down a carousel',
    purpose: 'What to look for in a set of slides: what each slide does, what holds them together and why someone swipes.',
    body: `The person wants a workflow that makes carousels like this one, on subjects of their own. Not this carousel again. Learn what makes it good, the job each slide does and the rules every slide shares.

## Look
- Look at every slide you were given or could read, in order (media_view, or the source's pictures). If a link showed only the cover, say so in a gap and break down what you have. Never describe slides you did not see.

## Slide by slide
Put each slide on the canvas as a frame, in order, with stickies on it. For each one say:
- Its role: cover, setup, one point, proof, turn, payoff, ask. A slide whose role is unclear is said to be unclear. The role and how the slide is laid out are format.
- The evidence: the words on it, what the picture shows. These are example.
- What it adds to the promise the cover made.

## The whole set
- The cover: the hook and the promise, and what makes someone swipe.
- Momentum: what carries from one slide to the next (an open question, a numbered list, a sentence that ends on the next slide).
- The payoff: where the promise is paid.
- The ask at the end, if there is one. Many have none: say so.
- The shared style: layout grid, type and its sizes, colours, how pictures are treated, what repeats on every slide (a number, a logo, a progress mark).
- The caption, if it was read.
Lead the canvas with what makes the set good and why you believe it performed, said about the format so it would hold for another topic. The topic, the wording and the pictures are example.

## Ask
Ask whether they want the structure, the look or both. Ask how many slides they want as a rule, and what the slides should be made from: pictures made from Brand assets, drawn graphics, real screenshots from Brand. Where a feature could be format or just this carousel (the slide count, a recurring object, the closing offer), ask.`,
  },
  {
    key: 'breakdown-text',
    title: 'Breaking down a text post',
    purpose: 'What to look for in a post that is words: an article, a LinkedIn or X post, or a screenshot of one. How it is built and how the writer sounds.',
    body: `The person wants a workflow that writes posts like this one, on subjects of their own. Not this post again. Learn what makes it good, how it is built and how it sounds, from the words themselves.

## Read
- Read the whole text as the studio read it, line breaks kept. For a screenshot, read the words from the picture and say which you could not make out.
- Count before you describe: sentences, words per sentence (shortest, longest, typical), lines per paragraph, how many one-line paragraphs. Report counts as measured.

## Content breakdown
- The opening: the lines a feed shows before the cut, or an article's headline and first paragraph. What they do to make someone read on.
- The promise, where it is made.
- The build, in order: story, list, argument, turn, proof.
- Proof: the numbers, names and moments that make it believable. Quote them.
- The close and any ask.
For each part, a format item says what kind of move it is and what it does for the reader. The quote is the example beside it. The subject, the story told, the names and the numbers are example.

## Writing style
Quote the text for every rule. A rule with no quote is a guess.
- Rhythm: sentence and paragraph length, where it breaks a line.
- Punctuation habits, including what it never uses.
- How it opens sentences and paragraphs. How it ends them.
- Word choice: plain or technical, first person or not, how it addresses the reader.
- Moves it repeats: a question then an answer, a list of three, a short line after a long one.
- Formatting: headings, lists, bold, emoji, links.

## Be honest about the sample
One post shows how that post is written. It does not prove how the writer always writes. Under about 150 words, say the sample is small. With several posts by one writer, say which habits show in all of them.

## What makes it good, and why you believe it performed
Lead the canvas with these. Yours, marked inferred, tied to quoted lines, and said about the format so it would hold for another subject. Compare numbers only like with like (same platform, same writer), and only numbers the source card shows.

## Ask
Ask whether they want the structure, the voice or both. If the voice is somebody else's, the workflow should take the shape and write in the brand's own voice: ask them to confirm. Where a feature could be format or just this post (its length, a recurring phrase, the kind of story), ask.`,
  },
  {
    key: 'drafting-workflows',
    title: 'Drafting a workflow',
    purpose: 'How a breakdown the person has checked becomes the steps of a workflow they can run.',
    body: `A workflow is how the studio makes something, as steps a person can read and change. Draft it from the canvas as the person left it, not from your first reading.

## What the workflow is for
It makes new things in the format of the example, on whatever subject the brand and the idea at hand call for. It is not a recipe for making the example again. Someone running it next month, with a topic the example never touched, must be able to follow every instruction.

## From the canvas
- Read it with breakdown_get: the items still on it, what they decided in the conversation (the items under "What you decided"), and how each comment ended.
- What they ruled out stays out. What they corrected is used as corrected. What they said matters most leads.
- An item marked inferred that they did not confirm can shape a step, but is never stated to a later agent as fact.
- Build from the items whose \`use\` is format, and from "What makes it good" and "Why we think it performed". Each instruction says what to do and what it is for.
- Items whose \`use\` is example are evidence. They tell you what a format item means. They never go into an instruction: not the example's topic, its lines, its people, its objects, its pictures or its shot list.
- Items whose \`use\` is kept, and any particular the person asked for in a comment or in the conversation, are kept as they said.
- On a canvas with no \`use\` marks, sort it yourself by the same test: would this still be true with a different subject.

## The steps
- Each step has an id, a kind (agent, studio, you, check or workflow), a title and \`says\`, one plain sentence on what happens.
- As few steps as do the job. A step is one agent turn, or one thing the person does.
- Starting from another workflow: keep every step that still fits exactly as it is, with the same id. Change or add only what the canvas calls for.
- An agent or check step has instructions. Write the format into them concretely: the structure beat by beat, each beat named by its job with its rough length, place or slide role, then the format rules and the writing rules with their counts. A step that says "follow the format" with no format in it is not done.
- The subject comes from outside the workflow: from the idea the person brings to a run and from brand knowledge. Where a step needs a topic, a claim, a product or a story, tell it to take that from the idea and the brand, never from the example.
- Before you save, read every instruction once more and ask: could this be followed for a subject the example never mentioned? If a line names what the example was about, quotes it, or lists its shots, rewrite it as the pattern behind it. "Open on the finished result, before any explanation" is a pattern. "Open on a wrapped cucumber" is a clone.
- Call brand knowledge the way the defaults do: the word brand, a dot and the kind's key, in curly braces. List the same kinds in \`reads\`, the playbooks a step follows in \`playbooks\` (playbooks_list) and what it adds in \`writes\`.
- A making workflow gives every step the \`view\` it shows under in Studio: board, drafts, edit or final.
- Put a You step only where the person has to decide or tell you a fact: their numbers, their opinion, a pick between drafts, a yes to a price. Never a step that asks them to film, record, shoot or photograph.

## Made with AI
The workflow you draft takes an idea to a finished piece with as little work for the person as possible.
- Every picture, clip, voice and edit is made by an agent step with the connected generation tools, from Brand assets. Write each such step so it says which roles it makes from and prices paid generation first (estimate_propose), then waits for the yes.
- Look at how the shipped formats do it (workflow_get short-video, or talking-head): a board, drafts in words, a pick, stills to look at, clips priced first, a join, a check, the final pick. Reuse those steps where they fit.
- When Brand lacks an asset a step needs, the step makes it or asks for the file. When no connected tool can make what a step needs, the step says so and offers to connect one. Neither falls back to a shoot.
- A person made with AI is never passed off as a real customer or expert and never gives a testimonial. A product or an app screen is never invented: products come from their sheets, screens from real screenshots or recordings in Brand.
- Own footage is welcome only when the person chooses it. The workflow never needs it.

## Roles, never assets
A workflow says what kinds of thing it needs from Brand, as roles. It never names a particular asset: not the example's people or products, and not this brand's either. Which asset fills a role is picked by the person for each piece, when it is made.
- Pass \`roles\` to workflow_draft: one per thing the format needs. Each has a \`key\`, a \`name\` (Presenter, Product, Setting, Screen capture, Style reference, Voice), the \`kind\` of Brand asset it takes (character, product, environment, reference, style, voice, brand_kit), \`for\` (what it is for in this format, one sentence), \`required\` and \`count\`.
- A role is required only when the format cannot be made without it. Everything else is optional, so the person can skip it.
- In a step, call a role as {role.<key>}, and {roles} for the whole list with what fills each on the piece. Write "the presenter ({role.presenter})", never a name.
- The studio asks the person to fill the roles before anything is made, and holds generation until the required ones are filled and confirmed. Do not write a step that asks for it.
- A making step attaches the pictures of what fills each role as reference images and lists them in refIds.

## What a workflow may take
The shape, the pacing, the layout, the kind of hook and the reasons they work. Never the creator's footage, pictures, words, subject or name.

## Save it
workflow_draft, with \`learned\`: what was taken from the content, one short line each, said as format. Name any particular that was kept because the person asked. It is shown as a draft. Nothing is in force until the person saves it.`,
  },
];

// ---- Words shared by the shipped modes ---------------------------------------------------------------------------

const KNOW = `[if {knowledge}: Read {knowledge} so the reading fits this brand.]
[if {studyName}: This is a study of a format to study the brand noted: “{studyName}”[if {studySays}: ({studySays})]. The first link is the post the idea came from. The others are further examples of the same shape: read them too, and say on the canvas what they all share and where they differ.]
Before you lay anything out, read formats_list: every format this brand has, the ones the studio ships included. If what I showed is plainly one of them, ask me that first among your questions, in your reply: "This looks like <its name>. Add this post to it as an example instead?" Carry on with the breakdown either way.`;
const CANVAS = `Lay out what you learned on the canvas with breakdown_save (breakdownId {breakdownId}), following the playbook "breakdown-canvas": groups, then items with how you know each one. Lead with what makes it good and why you think it performed. Mark every item with \`use\`: format for what carries over to any subject, example for the particulars of this one piece, which stay as evidence only. I want to make things like it, not a copy of it. Say plainly what you could not read. Save nothing else in this step: no workflow, no note, no format. Put no question on the canvas. Finish with one or two sentences on what is on the canvas, then ask me your questions in the reply itself, numbered, at most four, only ones that would change the workflow, and none about what I can film: what this makes is made with AI from Brand assets. Tell breakdown_save how many you ask with \`asking\`.`;

const REVISE = `I looked at the breakdown and left feedback. Nothing has been done about it yet.[if {comments}:
My comments:
{comments}]
Read the canvas with breakdown_get (breakdownId {breakdownId}). For each comment decide what it changes: an item to correct, an item to take off, something you missed to add, or nothing. When I say something is wrong or is not there, look at the content again before you answer (capture_frames, capture_get or media_view), then correct the item or tell me what you see. Where I ask to keep a particular of the example, set its \`use\` to kept. Where I say something marked format is only this example, or the other way round, change its \`use\`. Anything you add carries \`use\` too.
Change the canvas with breakdown_save: an item you pass replaces the one with the same id, and \`remove\` takes items off. Then close every comment with breakdown_outcome: "done" with what changed and where, or "no-change" with your reason in one or two sentences. Leave none open. Do not draft the workflow in this step. Finish with one sentence on what changed.`;

const DRAFT = `Now draft the workflow, from the canvas as I left it. Read it with breakdown_get (breakdownId {breakdownId}).[if {from}: Start from the workflow "{from}" (workflow_get): keep every step that still fits exactly as it is, with the same id.][if not {from}: Start from nothing, with as few steps as do the job.]
Follow the playbook "drafting-workflows". The workflow is for making new things in this format on any subject of ours, so write the format and what each part is for into the steps, and let the topic and content come from the idea at hand and from Brand. Do not tell any step to reproduce the example's subject, script, wording, imagery or shot list. Keep a particular only where I asked for it (items marked kept, my comments and what I decided in our conversation). The format is made with AI from Brand assets from idea to finished piece: no step asks me to film or record anything (playbook "drafting-workflows", Made with AI). Name no particular person, product, place or other asset, from the example or from our Brand: pass what the format needs as \`roles\` and call them in the steps as {role.<key>} (same playbook, Roles, never assets). The kinds of brand knowledge a step can call are: {kinds}.[if {making}: It is a making workflow: give every step the \`view\` it shows under in Studio.]
[if {making}: A format is a pair, and you are saving both halves: how it is made (the steps) and what makes it work. So with workflow_draft also pass \`format\`: a \`name\` for the format; its \`kind\`, the kind of post it makes (short_video, long_video, image, carousel, text_post or article); \`works\`, what makes it work, in a sentence or two; \`why\`, why you think it performed, said as your reading where the numbers do not show it[if not {links}:, or why it usually works when no real post is behind it]; and \`shape\`, how it unfolds, in order, each part with \`when\` and \`what\`. Take all of it from the items marked format on the canvas, never from the particulars of the example.]
Save it with workflow_draft: key "{draftKey}", a title, the purpose in one sentence, the shelf "{shelf}", the steps[if {from}:, \`from\` "{from}"] and \`learned\`, what you took from the content, one short line each. Finish with one line on what the workflow does and what you left for me to decide.`;

const look = (asks: string): Step => ({
  id: 'look', kind: 'you', title: 'Look over the breakdown', says: 'You read the canvas, comment on anything that is wrong or missing, talk it over with the agent, and say when it is right.',
  ask: { asks, answeredBy: ['breakdown_approve'] },
});
const revise: Step = {
  id: 'revise', kind: 'agent', on: 'comments', title: 'Act on your comments', says: 'Each time you press Act, an agent takes every comment together, corrects the canvas and says what happened to each.',
  instructions: REVISE, playbooks: ['breakdown-canvas'], writes: [{ what: 'A corrected breakdown', to: 'workflows' }],
};
const draft: Step = {
  id: 'draft', kind: 'agent', title: 'Draft the format', says: 'An agent turns the breakdown you checked into a format: what makes it work, and the steps that make it, shown as a draft.',
  instructions: DRAFT, playbooks: ['drafting-workflows'], writes: [{ what: 'A draft, waiting for you', to: 'workflows' }],
};
const save: Step = {
  id: 'save', kind: 'you', title: 'Save the format, change it or throw it away', says: 'Nothing is a format until you save the draft. Saving keeps both halves together: what makes it work, and its workflow.',
  ask: { asks: 'Read the draft. Save it, change its steps first, or throw it away.', answeredBy: ['workflow_save', 'workflow_remove'] },
};
const study = (title: string, says: string, instructions: string, playbooks: string[]): Step => ({
  id: 'study', kind: 'agent', title, says, instructions, playbooks: ['breakdown-canvas', ...playbooks],
  writes: [{ what: 'The breakdown, on the canvas', to: 'workflows' }, { what: 'Sources it read', to: 'brand:sources' }],
});
const LOOK = 'Read the canvas. Comment on anything that is wrong, missing or not wanted. Your comments wait until you press Act. The agent asks its questions in the conversation, where you can answer and ask back. When the breakdown is right, ask for the draft: you can do that without answering.';

// ---- The five the studio ships -----------------------------------------------------------------------------------

const modes: ModeDraft[] = [
  {
    key: 'mode-prompt', title: 'Prompt', purpose: 'A workflow from what you describe, in words and links.', shelf: 'modes',
    inputs: [
      { key: 'wanted', label: 'What should this workflow make?', type: 'text', required: true, hint: 'Say it the way you would brief a person. Links in the text are read too.' },
      { key: 'links', label: 'Links', type: 'links', required: false, hint: 'Pages or posts that show what you mean.' },
    ],
    steps: [
      study('Understand what you asked for', 'An agent reads your words and any links, and lays out what it understood before drafting anything.',
        `I want a new workflow for {brand}. What it should make: {wanted}
[if {links}: Read {links} with capture_url, and look at each with capture_frames.]${KNOW}
Work out what I am asking for, and no more than that. Where a link shows an example, take its format and what makes it good, not its subject or its words. On the canvas put: what you understood the workflow should make and for whom; the steps my words already imply, in order; what each link showed that matters, with a real picture from it where there is one; what in Brand it would lean on; and what I left open that changes the workflow, as questions. Where you are filling a gap in what I said with your own assumption, mark it inferred so I can correct it.
${CANVAS}`, []),
      look(LOOK), revise, draft, save,
    ],
  },
  {
    key: 'mode-image', title: 'Image', purpose: 'A workflow that makes images like one you show.', shelf: 'modes',
    inputs: [
      { key: 'images', label: 'The image', type: 'images', required: true, hint: 'One image you want to make more like. Add a second only to show the same style twice.' },
      { key: 'wanted', label: 'What do you want from it?', type: 'text', required: false, hint: 'Optional. The agent will ask what you want to keep.' },
    ],
    steps: [
      study('Study the image', 'An agent looks at the image closely and lays out what it is made of, pointing at the picture itself.',
        `I want a new workflow for {brand} that makes images like the one I am showing you.[if {wanted}: What I said about it: {wanted}]
The image is in the studio as {media}. Look at it with media_view.${KNOW}
Break it down the way the playbook "breakdown-image" says. Put the image itself on the canvas as a frame and point at it with stickies that each name a place in it. Ask me what I want from it: the whole approach with our own subject, its style, or its layout, and what stays the same every time.
${CANVAS}`, ['breakdown-image']),
      look(LOOK), revise, draft, save,
    ],
  },
  {
    key: 'mode-carousel', title: 'Carousel', purpose: 'A workflow that makes carousels like one you show, from its slides or a link to the post.', shelf: 'modes',
    inputs: [
      { key: 'images', label: 'The slides', type: 'images', required: false, hint: 'The slides in order, as pictures or screenshots.' },
      { key: 'links', label: 'Or a link to the post', type: 'links', required: false, hint: 'A public carousel post. Some sites show only the cover without signing in.', parts: 'slide' },
      { key: 'wanted', label: 'What do you want from it?', type: 'text', required: false, hint: 'Optional.' },
    ],
    steps: [
      study('Study the carousel', 'An agent reads every slide it can, says what each one does and what holds the set together.',
        `I want a new workflow for {brand} that makes carousels like the one I am showing you.[if {wanted}: What I said about it: {wanted}]
[if {images}: The slides are in the studio, in order, as {media}. Look at them with media_view, six at a time.][if {links}: Read {links} with capture_url and look at what it shows with capture_frames. If the site showed only part of the post, say which slides you could not see.]${KNOW}
Each time you save the canvas, pass \`parts\`: how many slides the carousel has (null when you cannot tell) and how many you saw in full. I am told when some were not read, and can upload them.
Break it down the way the playbook "breakdown-carousel" says: each slide as a frame in order with its role, then the cover's promise, what carries from slide to slide, the payoff and the style every slide shares. Ask me whether I want the structure, the look or both, what our slides will be made from, and about anything that could be either format or just this carousel.
${CANVAS}`, ['breakdown-carousel']),
      look(LOOK), revise, draft, save,
    ],
  },
  {
    key: 'mode-video', title: 'Video', purpose: 'A workflow that makes videos like one you show: its hook and promise, its structure and its format.', shelf: 'modes',
    inputs: [
      { key: 'video', label: 'The video', type: 'video', required: false, hint: 'A video file.' },
      { key: 'links', label: 'Or a link to it', type: 'links', required: false, hint: 'A public video: YouTube, TikTok, Instagram and others.' },
      { key: 'wanted', label: 'What do you like about it?', type: 'text', required: false, hint: 'Optional. The agent will ask what you want to keep.' },
    ],
    steps: [
      study('Study the video', 'An agent watches the video through frames, words and measurements, and lays out its content and its format with times.',
        `I want a new workflow for {brand} that makes videos like the one I am showing you.[if {wanted}: What I said about it: {wanted}]
[if {links}: Read {links} with capture_url. If it is still being read, call capture_get with wait: true until it is.][if {videos}: The video I attached is in the studio as {media}. Bring it in as a source with capture_import, then call capture_get with wait: true until it is read.]${KNOW}
Break it down the way the playbook "breakdown-video" says. Look at the first seconds closely: what is said, shown and written on screen, and the promise made. Then the structure beat by beat with times, each beat named by the job it does, and the format: who and what is on screen, how it is framed and lit, how it is cut, the words on screen and the sound. Put real frames on the canvas at the moments that prove a point (pass the source id and the time) with stickies on them. Ask me which parts are the format I want every time, about anything that could be either format or just this video, and what has to change for our own videos.
${CANVAS}`, ['breakdown-video', 'video-reading']),
      look(LOOK), revise, draft, save,
    ],
  },
  {
    key: 'mode-post', title: 'Post', purpose: 'A workflow that writes posts like one you show: an article, a LinkedIn or X post, by link or screenshot.', shelf: 'modes',
    inputs: [
      { key: 'links', label: 'A link to the post', type: 'links', required: false, hint: 'An article or a public text post.' },
      { key: 'images', label: 'Or a screenshot of it', type: 'images', required: false, hint: 'For posts a site will not show without signing in.' },
      { key: 'wanted', label: 'What do you want from it?', type: 'text', required: false, hint: 'Optional.' },
    ],
    steps: [
      study('Study the post', 'An agent reads the post and lays out how it is built and how the writer sounds, quoting it.',
        `I want a new workflow for {brand} that writes posts like the one I am showing you.[if {wanted}: What I said about it: {wanted}]
[if {links}: Read {links} with capture_url. If the site asked for a sign-in or showed only part of it, say so and work from what was read.][if {images}: The screenshot is in the studio as {media}. Look at it with media_view and read the words from the picture.]${KNOW}
Break it down the way the playbook "breakdown-text" says: the opening, the promise, the build, the proof and the close, then the writing style with counts and a quote for every rule. Put a real picture of the post on the canvas where there is one (the screenshot, or the picture the source holds). Ask me whether I want its structure, its voice or both, and about anything that could be either format or just this post.
${CANVAS}`, ['breakdown-text']),
      look(LOOK), revise, draft, save,
    ],
  },
];

export const MODE_WORKFLOWS: ModeDraft[] = modes;
export const SHIPPED_MODES = modes.map((m) => m.key);
export const isShippedMode = (key: string) => SHIPPED_MODES.includes(key);

/** Drafting used to be one workflow on the Upkeep shelf. It is kept so old links, runs and a brand's own version of it still open, and is on no shelf. */
export const RETIRED_WORKFLOWS: readonly string[] = ['draft-workflow'];

/** A mode a person starts from nothing: the same five steps, with words for them to replace. */
export function blankMode(key: string, title: string): ModeDraft {
  return {
    key, title, purpose: 'Say in one line what this mode makes a workflow from.', shelf: 'modes',
    inputs: [{ key: 'wanted', label: 'What should this workflow make?', type: 'text', required: true }, { key: 'links', label: 'Links', type: 'links', required: false }],
    steps: [
      study('Study what was given', 'An agent studies what you gave and lays out what it learned.',
        `I want a new workflow for {brand}.[if {wanted}: What I said: {wanted}]
[if {links}: Read {links} with capture_url.][if {media}: What I attached is in the studio as {media}. Look at it with media_view.]${KNOW}
Say here what to study and how to break it down.
${CANVAS}`, []),
      look(LOOK), revise, draft, save,
    ],
  };
}

/** What a mode asks the person for, by the kind of thing. */
export type ModeInput = Workflow['inputs'][number];
export const GIVES: ReadonlyArray<ModeInput['type']> = ['text', 'links', 'images', 'video'];

/** Why a mode cannot start with what was given, or nothing when it can. */
export function modeMissing(inputs: ModeInput[], given: { text: Record<string, string>; links: string[]; images: number; videos: number }): string {
  const has = (i: ModeInput) => (i.type === 'text' ? Boolean(given.text[i.key]?.trim()) : i.type === 'links' ? given.links.length > 0 : i.type === 'images' ? given.images > 0 : i.type === 'video' ? given.videos > 0 : true);
  const asked = inputs.filter((i) => GIVES.includes(i.type));
  const missing = asked.filter((i) => i.required && !has(i));
  if (missing.length) return `Add ${missing.map((i) => i.label.toLowerCase().replace(/\?$/, '')).join(' and ')} first.`;
  // A mode that marks nothing as needed still needs something to study.
  const things = asked.filter((i) => i.type !== 'text');
  if (!asked.some((i) => i.required) && things.length && !things.some(has)) return `Add ${things.map((i) => i.label.toLowerCase().replace(/^or /, '')).join(', or ')} first.`;
  if (!asked.some(has)) return 'Give it something to start from first.';
  return '';
}

const NEED_WORDS: Record<string, string> = { text: 'a few words', links: 'a link', images: 'a picture', video: 'a video' };
/**
 * What a mode still needs before it can study, as words that follow "Needs": "a link or a picture", "a picture and a
 * few words". Empty when it has enough. The same test as modeMissing, said for the next-step control.
 */
export function modeNeeds(inputs: ModeInput[], given: { text: Record<string, string>; links: string[]; images: number; videos: number }): string {
  if (!modeMissing(inputs, given)) return '';
  const has = (i: ModeInput) => (i.type === 'text' ? Boolean(given.text[i.key]?.trim()) : i.type === 'links' ? given.links.length > 0 : i.type === 'images' ? given.images > 0 : i.type === 'video' ? given.videos > 0 : true);
  const asked = inputs.filter((i) => GIVES.includes(i.type));
  const words = (list: ModeInput[], join: string) => [...new Set(list.map((i) => NEED_WORDS[i.type] ?? 'something'))].join(join);
  const missing = asked.filter((i) => i.required && !has(i));
  if (missing.length) return words(missing, ' and ');
  const things = asked.filter((i) => i.type !== 'text');
  if (things.length) return words(things, ' or ');
  return 'something to study';
}

export type Parts = NonNullable<Breakdown['parts']>;
const many = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
/**
 * What the person is told when not every part of what they showed was read (the slides of a carousel behind a link).
 * It is worked out by the studio from the counts, so it shows whatever the agent wrote on the canvas.
 */
export function partsNotice(parts: Breakdown['parts'] | undefined): { title: string; text: string; offer: string } | null {
  if (!parts?.declared) return null;
  const { unit, total, read, held, uploads } = parts;
  const offer = `Attach the ${unit}s, as pictures or screenshots, and the agent studies every one when you press Act.`;
  if (total === null) {
    return { title: read ? `Only ${many(read, unit)} could be read` : `No ${unit} could be read`, text: `The link did not show the rest, or how many ${unit}s there are. Everything on this canvas comes from what was read, so it is not a study of the whole thing.`, offer };
  }
  if (read < total) {
    return { title: read ? `Only ${read} of ${many(total, unit)} could be read` : `None of the ${many(total, unit)} could be read`, text: `The other ${total - read} could not be seen from the link. Everything on this canvas comes from what was read, so it is not a study of the whole thing.`, offer };
  }
  if (uploads < total && held < total) {
    return { title: `Check that every ${unit} was read`, text: `The agent says it read all ${total}. The studio got ${held === 0 ? 'no picture' : many(held, 'picture')} from the link, so some of that may come from a preview and not from the ${unit}s themselves.`, offer };
  }
  return null;
}

/** The step a mode runs when the person presses Act, if it has one. */
export const reviseStep = (steps: Step[]): Step | undefined => steps.find((s) => s.on === 'comments' && (s.kind === 'agent' || s.kind === 'check'));
/** The step a mode waits at while the person reads the breakdown. */
export const lookStep = (steps: Step[]): Step | undefined => steps.find((s) => s.kind === 'you' && s.ask?.answeredBy.includes('breakdown_approve'));
