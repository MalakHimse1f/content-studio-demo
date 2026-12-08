# Modes for New workflow

Date: 2026-12-08

## The problem

New workflow took a prompt and came back with a draft. How the agent got from one to the other was a single
hidden workflow, and the person had no say in it until the draft was already written.

The owner asked for two things. The person should see how a workflow is crafted, and they should be able to make
their own way of crafting one, change it, and go back through its versions. The studio ships its own ways, which
never change, and a person can copy one of them and change the copy.

## What it is called

A **mode**. New workflow opens with "Pick a mode", the five the studio ships are "Shipped", and a person's own are
"Yours". A mode is never called a workflow that makes workflows anywhere in the app.

## How it works for the person

1. **New workflow** shows the modes: Prompt, Image, Carousel, Video, Post, then any of their own, then "New mode".
2. Picking one shows two things side by side. On the left, the few things that mode asks for (words, links,
   pictures, a video). On the right, "How this mode works": every step in order, what the agent is told word for
   word, the playbooks each step follows and the model it runs on. Nothing about it is out of sight.
3. **Study it** opens the **breakdown**: a canvas the mode's agent fills with what it learned. Groups are dashed
   sections (what you asked for, content, format, writing style, why it performs, could not read, questions for
   you). Real frames and pictures sit with stickies that point at them with hand-drawn arrows. Each source the
   studio read has a card with the numbers the studio itself read from it.
4. Every item says how the agent knows it: Seen, Heard, Read, Measured, You said, or Agent's reading. A thing that
   could not be read is a card that says so.
5. The person clicks any item to comment on it, or comments on the whole. They answer the agent's questions on
   the canvas. All of it is **saved and waits**. The agent acknowledges each comment ("Saved. I have 2 comments
   from you now. I will not start until you ask.") and nothing runs.
6. **Act on N comments** hands everything waiting to the mode's step for comments in one go. The agent looks
   again where it was told it was wrong, corrects the canvas, and closes every comment as done or no change, with
   what happened. They can go round as often as they like.
7. **Draft the workflow** is the person saying the breakdown is right. The mode drafts from the canvas as they
   left it. The draft shows beside the breakdown, each step readable.
8. **Save workflow**, **Edit steps first** or **Throw away**. Nothing is a workflow before Save.

## The five shipped modes

| Mode | Takes | What it studies |
| --- | --- | --- |
| Prompt | words, links | what was asked for, in the person's own terms, and anything linked |
| Image | one image, words | the picture region by region, and asks what to keep: the whole, the style or the layout |
| Carousel | slides, or a link to the post, words | each slide's job, the momentum between slides, the shared look |
| Video | a video file or a link, words | hook and promise in the first seconds, beats with times, how it is made |
| Post | a link or a screenshot, words | how the text is built and how the writer sounds, with counts and quotes |

Each is five steps: study, look over the breakdown (you), act on your comments (off the line, runs on Act), draft
the workflow, and save (you).

## Design

### A mode is a workflow

A mode is a workflow on a new shelf, `modes`. That one decision gives modes everything workflows already have and
adds no second system: steps a person reads and edits in the same step panel, per-brand versions, history and
restore, "Copy to another brand", playbooks, a model per step, and runs that show live.

- `shared/src/modes.ts` holds the five shipped modes and their playbooks as data, like every other default.
- The shelf `modes` has no tab on the Workflows page. Modes show only under New workflow (`onShelves`,
  `modesFor` in `shared/src/workflows.ts`).
- **Shipped modes never change.** `workflowsFor` ignores any stored version under a shipped mode's key, and
  `workflow_save`, `workflow_propose` and `workflow_copy` refuse one. The page for a shipped mode is read-only
  with "Make a copy to change".
- **A person's own mode** is made by `mode_new`: a copy of any mode, or a blank one. It is an ordinary workflow
  document for that brand, so every save is a version and any version can be restored.
- A mode says what it asks for in its `inputs` (text, links, images, video, each with a label, a hint and whether
  it is needed). The New workflow form is drawn from them, and a person's own mode can change them.

### Nothing in the process is fixed in code

What is asked, what is studied and how it is broken down are all words in the mode's steps and playbooks. The
studio's part is mechanical: it hands the step what the person gave, keeps the canvas, takes real frames, and
runs the step for comments when Act is pressed.

- Step instructions get what was given through the same placeholders every workflow uses: `{wanted}`, `{links}`,
  `{media}`, `{images}`, `{videos}`, `{knowledge}`, `{breakdownId}`, and, in the step for comments, `{comments}`
  and `{answers}`.
- A step with `on: 'comments'` is off the line. The runner skips it in order and runs it each time the person
  presses Act (`Runner.side`). A mode with no such step still works: comments go along when the draft is asked
  for.
- The step a person approves is any "you" step answered by `breakdown_approve`. The step that waits for the save
  is any "you" step answered by `workflow_save` or `workflow_remove`.
- The groups on the canvas are whatever the agent saves. The names above are what the shipped playbook asks for.

### The breakdown

One `breakdown` record per go (`shared/src/domain.ts`): what was given, the groups, the items, the comments with
their state and outcome, and the rounds. Its thread lives at the place `breakdown:<id>`, so the chat on that page
talks to the same agent.

An item is a point, a frame, a sticky, a question or a gap. It carries a `basis` (seen, heard, read, measured,
told, inferred), a time span for video, the item it is `about` and the `spot` on that item's picture where its
arrow lands.

Guards that keep it honest:

- **Frames are real.** For a video the agent passes a source and a time, and the studio takes that frame from the
  video it holds. For a picture it passes media the studio holds. A frame with no real picture is refused.
- **Numbers are never typed by the agent.** The source card reads views, likes and "times usual" from the
  studio's own reading of the page. Where nothing was read the card says so.
- **Sources are real.** `breakdown_save` only accepts sources that `capture_url` or `capture_import` made in this
  brand. Research results are never seeded by hand.
- The agent's own judgement is marked as such on every item, in a dashed tag.

Breakdown text is not put through the house style check that drafts get. It quotes other people's words, and a
quote has to stay as it was written.

### Comments

Comments follow the rule the rest of the studio already has (`server/src/ops/feedback.ts`): saved and waiting,
editable and deletable while they wait, one press hands all of them over, and each ends as done or no change with
a note. A round that is stopped or fails puts its comments back to wait. An agent that finishes without closing a
comment has it closed as no change with a note saying so, so none is left hanging.

### Where the old one went

`draft-workflow` is retired from the Upkeep shelf. It stays a default so old runs, links and stored versions keep
working, and a brand that had its own version of it sees that version among its modes.

### Actions

`mode_start`, `mode_new`, `breakdown_save`, `breakdown_get`, `breakdown_comment`, `breakdown_comment_remove`,
`breakdown_answer`, `breakdown_act`, `breakdown_outcome`, `breakdown_stop`, `breakdown_approve`,
`breakdown_remove`, `breakdowns_list` (`server/src/ops/modes.ts`).

### Screens

- `web/src/pages/NewWorkflow.tsx`: mode picker, the form drawn from the mode, how the mode works, past goes.
- `web/src/pages/Breakdown.tsx` and `web/src/modes/BreakdownCanvas.tsx`: the canvas, the Feedback and How it
  works panel, Act, Draft, and the draft with Save.
- `web/src/pages/Workflow.tsx`: a mode's own page. Read-only for shipped modes; for a person's own, the steps,
  what it asks for, "When it runs" on a step, History, Copy to another brand and Remove.

### Running with only some agents

`STUDIO_AGENTS` names the agents a studio may use (for example `STUDIO_AGENTS=codex`). Unset, all of them. It
exists so a machine can be held to one agent, background helpers included.

## Skills considered

The breakdown guidance is six playbooks written for this app, in its own words: laying out a breakdown, breaking
down a video, an image, a carousel and a text post, and drafting a workflow. They are readable under Playbooks
and a brand can change its own copy.

Three scouts surveyed public agent skills for the same jobs. Nothing was copied in, so nothing needed vendoring,
and no dependency, paid service or sign-in was added. These MIT-licensed projects were read for ideas, and each
idea was restated to fit what this app can actually measure:

| Project | Idea taken |
| --- | --- |
| lisn0/reverse-engineer-any-video, novoads/agent-skills (analyze-video), jo32/video-sherlock | sample the opening densely, then each turn; separate what is said, shown and written on screen; tie every claim to a time |
| conorbronsdon/write-like-me, Trierner/social-content-analysis-skill, coreyhaines31/marketingskills | count before describing a writing style; quote the text for every rule; say when a sample is too small |
| fluentlc/shiny-skills (image-to-prompt), ArnavPuri/designskills (design-critique) | read an image by region, in the order the eye takes it; never guess the camera or model |
| social-media-skills/skills (carousel-writer) | give every slide a role, and name what carries the reader to the next one |

Rejected:

- Skills with no licence, a copyleft licence (GPL, AGPL) or a non-commercial one. Only the general idea of asking
  whether to recreate the whole image, borrow its style or borrow its layout was kept, in our own words.
- Anything that scores a post or predicts reach. Those scores are opinion. Here, why something performs is
  always marked as the agent's reading unless the source's own numbers show it.
- Python pipelines, OCR engines and scraping services. The studio already reads sources, measures cuts, movement
  and sound, and takes frames, with what it ships.
- Publishing and account tools. Out of scope for making a workflow.

## Tests

- `server/test/modes.test.ts`: the shipped modes are under New workflow and off the shelves and cannot be
  changed; a copy can be changed, keeps versions and restores; a mode runs end to end with a stand-in agent
  (breakdown, a refused frame with no picture, comments that wait, Act, outcomes, another look, the draft, the
  save); stopping a round puts its comments back.
- Each shipped mode was also run for real on public content. Those outputs are kept outside the repository.

## Limits

- A link the site will not show without signing in gives the agent less to read. The source card and a gap card
  say what was missing. Uploading the slides, the video or a screenshot is the way round it.
- The agent sees frames, a transcript and measurements. It does not watch playback or hear the sound itself.
- Why a piece of content performed is a reading, not a finding. The canvas marks it so.
- Arrows are placed from where items sit, and the layout is automatic. Items cannot be dragged yet.
