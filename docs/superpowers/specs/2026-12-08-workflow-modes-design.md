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

### The format, not a copy

A mode studies one piece so a workflow can make more things like it, on other subjects. It is not there to
make that piece again. So the canvas leads with what makes the piece good and why we think it performed, and
every item says what a workflow may take from it (`use`): **format** for what carries over to any subject
(structure, beats and their job, the kind of hook and promise, pacing, framing, style rules), **example** for
the particulars of this one piece (its topic, words, people, objects, exact shots, numbers), which stay on
the canvas as evidence only, and **kept** for a particular the person asked to keep. The canvas shows the mark
on each item and explains the three in the feedback panel. The questions the agent asks are there to settle
what is format and what is incidental.

The draft step builds from the format items and their reasons. Its instructions are written for any new
subject, with the topic and content coming from the idea at hand and from Brand. It does not tell a step to
reproduce the example's subject, script, wording, imagery or shot list, except where the person chose to keep
something. All of this lives in the shipped modes' steps and playbooks, so a person can read it and change it
in a copy.

### When not all of it could be read

An input can say it is made of parts (`parts`, for example `slide` on the carousel's link). For such an input
the studio, not the agent, keeps count: `breakdown_save` is refused until the agent says how many parts there
are and how many it could read, and the studio works out the notice from that. When fewer were read than
there are, or the total is unknown, the person is told in the run's messages, at the top of the canvas, in the
feedback panel and on the run page: how many were read, how many were not, and that the canvas is a study of
only what was read. Nothing depends on the agent choosing to write it.

### Giving what could not be read

Anything the agent could not read can be given by the person, in any mode, their own included. The notice,
every "Could not read" card and every source card that came back short has a button that opens one form:
paste the words (a transcript, a caption, the comments), attach screenshots or files in order, add a link,
and a note. It works like a comment: each thing given is saved and waits, several can be saved, and one Act
sends them all with the comments and answers. The step that acts on comments is told what was given and
restudies that part. What rests on it is marked with its own basis, "You gave", so it is never passed off as
something the agent read. It is optional: the draft can be asked for without it, though not while something
given is still waiting unstudied. What was given stays on the comment, with its outcome, and so stays in the
kept record.

### The record a workflow keeps

A workflow saved through a mode keeps the breakdown it came from: the canvas with its frames, stickies and
arrows, the comments and answers with what happened to each, what the person gave, the inputs, and the mode
with its version and its steps as they were. The breakdown holds the workflow's id, a snapshot of each source
as it was read, and a copy of the mode's steps, so it does not depend on the run, the draft, the live source
or the mode still being there. It opens from the workflow's page under "How it was made", read only. It
survives edits, versions and restore of the workflow, and removing or editing the mode or the run. Cloning a
workflow or copying it to another brand carries a copy of the record; media is shared across brands, so the
pictures stay. A record cannot be removed while its workflow exists.

Earlier rounds are kept too: each round stores the canvas as it stood before the agent acted, so the page can
show "As first laid out", "Before round N" and how it ended. For workflows saved before this existed, the
record is filled in at startup from the breakdown and its history where that data is still there.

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
- The same file covers the kept record (through an edit, a restore, removal of the run, a clone and a copy to
  another brand, and the refusal to remove it), the count of parts read with its notice, and giving what was
  missing (slides and pasted words, the refusal to draft while they wait, and the "You gave" basis).
- Each shipped mode was also run for real on public content. Those outputs are kept outside the repository.

## Limits

- A link the site will not show without signing in gives the agent less to read. The source card and a gap card
  say what was missing, and each offers a way to give it: paste it, attach it or link it.
- The agent sees frames, a transcript and measurements. It does not watch playback or hear the sound itself.
- Why a piece of content performed is a reading, not a finding. The canvas marks it so.
- Counting what was read applies to inputs marked as made of parts. For anything else, what was missed is
  whatever the source reading and the agent's "Could not read" cards say.
- Whether a draft stays clear of copying rests on the instructions in the mode. The studio shows the marks
  and passes them on. It does not judge the draft's wording itself.
- Arrows are placed from where items sit, and the layout is automatic. Items cannot be dragged yet.
