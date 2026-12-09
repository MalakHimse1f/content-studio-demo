# Ideas, formats and workflows: how they fit together

Date: 2026-12-08. Revision 3. Design only. No app code was changed for this.

Sketches: `docs/wireframes/2026-12-08-ideas-and-workflows.html`

Revision 2 fleshed out the owner's picture and listed seven gaps. The owner answered them. This revision closes
each one, adds the shipped formats, and audits every way a piece comes into being.

## The one rule

**Nothing is made without a format, and no format exists without its workflow.**

- Every piece has a format from the moment it exists. Its workflow is that format's workflow. There is no other
  way to choose one.
- Every idea carries a format decision from the moment it is saved: a format the brand has, or "needs study".
- An idea that needs study is not a piece yet. It becomes one when the study is saved.
- There is no general workflow, no default by kind of post, and no "make it anyway".

The studio checks this itself, in one place each, so it does not depend on an agent behaving.

## The things

| Thing | In plain words |
| --- | --- |
| **Source** | A real post the studio has read. |
| **Study** | Breaking down one or more posts to learn what makes them good and why they performed. Done with a mode. |
| **Format** | A pair: *what makes it work*, and *how we make it* (its workflow). Writing has formats like everything else. |
| **Idea** | A pitch for one piece, in a format, usually inspired by a real post. |
| **Piece** | An idea being made, or something made straight from a format. |

```
post that did well --study--> FORMAT = what makes it work  +  workflow (how we make it)
                                 ^                                 |
idea ----------------------------+ in a format, or "needs study"   v
                                                            piece in Studio
```

**On screen a format is one page with two halves.** Underneath they stay two records, so the knowledge half is
Brand knowledge and the steps half is a workflow with versions. The same page opens from Brand and from Workflows.

### Where a format comes from, always shown

| Origin | What it means | Shown as |
| --- | --- | --- |
| **Shipped** | Written by the studio from common practice. No real post is behind it. | "Shipped. Not studied from real posts." |
| **Studied** | Made by a study of real posts. The breakdown is kept. | "Studied from 3 posts" |
| **Described by you** | Made with the Prompt mode from your own words, no post. | "Described by you. No post behind it." |

This is how the earlier decision "formats are never typed" (2026-12-07) is kept. What that decision protects is
that nothing invented passes as evidence. So: a person still cannot type a format into Brand, and an agent can
never save one outside a study. A shipped format makes no claim about performance. Where a studied format says
"Why we think it performed", a shipped one says "Why this usually works", marked "The studio's general advice,
not measured for you". It shows no numbers and no examples until the brand adds some.

## Shipped formats

So Generate ideas works on day one, the studio ships 24 formats, each paired with its workflow. They are specific
on purpose. A catch-all format would be the old general workflow under another name.

Each can be read in full. A brand changes one by making a copy ("Yours"), which has version history. The shipped
one is always kept and can be gone back to. A brand can switch any of them off. This is the same pattern shipped
modes already follow on `main`.

**Short video** (8)

| Format | What makes it work | Its workflow comes from |
| --- | --- | --- |
| Talking head, one point | One person, one claim said in the first three seconds, one proof, done. | New, drafted from Demo to camera |
| Show how it works | The result first, then the steps in the hand, in real time. | Demo to camera (`camera-demo`) |
| Customer style video | Looks like a person made it: a phone, a real room, an honest reaction. | `ugc` |
| Reaction | A source moment gives the host something specific to answer. | `reaction` |
| Story told over clips | A real voice carries a story while the pictures prove it. | `voice-commentary` |
| Animated explainer | One idea drawn step by step in text, charts and motion. | `motion-video` |
| The real app in someone's hand | A person uses the product on a device and the screen shows the real thing. | `screen-in-hand` |
| Scene by scene story | A small story in four to six shots, each shot one beat. | `short-video` |

**Long video** (2)

| Format | What makes it work | Its workflow comes from |
| --- | --- | --- |
| Deep dive in chapters | A promise up front, chapters that each pay something off, a recap. | New, drafted from `voice-commentary` |
| Full tutorial | One job done from start to finish, mistakes included. | New, drafted from `camera-demo` |

**Image** (3)

| Format | What makes it work | Its workflow comes from |
| --- | --- | --- |
| One bold line | A single sentence that stands alone, set large. | `carousel` (single image) |
| Real photo, caption tells the story | An unpolished photo stops the scroll and the caption gives it meaning. | `carousel` with the real photo playbook |
| Meme with our twist | A template people already know, with a punchline only this brand could write. | `carousel` (single image) |

**Carousel** (3)

| Format | What makes it work | Its workflow comes from |
| --- | --- | --- |
| Step by step | One step per slide, the result on the last. | `carousel` |
| Myths and fixes | The belief on one slide, the fix on the next, strongest first. | `carousel` |
| Before and after | The problem, what changed, the result with a number. | `carousel` |

**Text post**, LinkedIn and X (4)

| Format | What makes it work | Its workflow comes from |
| --- | --- | --- |
| A story with a lesson | Opens in the middle of a moment, turns once, ends on what changed. | `text-post` |
| The contrarian take | Names what everyone believes, says why it is wrong, brings its own proof. | `text-post` |
| The practical list | A promise in the first line, three to seven short points, a one line close. | `text-post` |
| One sharp thought | A single observation with no set-up, short enough to quote. | `text-post` |

**Article** (4)

| Format | What makes it work | Its workflow comes from |
| --- | --- | --- |
| How-to guide | A problem the reader has, the steps in order, an example for each. | `article` |
| The argument | One claim, three supports, the best objection answered. | `article` |
| Case study | Who, the problem, what was done, the numbers. | `article` |
| Newsletter issue | One main piece and a few short items, in one voice. | New, drafted from `article` |

Notes, said honestly:

- Twenty of the 24 reuse the steps of a workflow that ships today, with the board and draft steps rewritten to
  name the format's shape. Four need new steps: Talking head, the two long videos and the newsletter. Real
  photo may need a "you bring the photo" step. The long videos are the biggest: today a long video quietly
  follows the short video steps (`shared/src/workflows.ts:63,124`).
- Writing 24 good ones is real work. A first dozen that covers every kind of post but long video: Talking head,
  Show how it works, Customer style video, Scene by scene story, Animated explainer, One bold line, Step by
  step, Myths and fixes, A story with a lesson, The practical list, How-to guide, The argument.
- Today's general workflows (Short video, Carousel and image post, Text post, Article) stop being things a
  piece can be put on. Their steps live on as the "how" half of the formats above.

### How a studied format relates to a shipped one

- **Grounding.** On a shipped format: "Study a post in this format". The brand's copy gains real examples and a
  "What worked for accounts like yours" part. It then reads "Yours. Grounded in 2 posts." The shipped one stays.
- **Starting point.** A study of a new format drafts its workflow from the closest format's workflow and keeps
  the step ids. The page says "Came from: Talking head, one point (shipped)".
- **Same thing.** A study first checks every format, shipped ones included: "This looks like Myths and fixes.
  Add this post to it as an example instead?"

## The journeys

### 1. Generate ideas

One button, then keep or turn down. Unchanged for the person.

1. Find who to learn from. As now.
2. Find what is working, across all the brand's sources, not limited to known formats. It reads and breaks
   down posts. **It no longer saves formats.** Where several posts share a shape no format covers, it adds a
   **format to study**: a name, one line, the posts. That is a note of what was seen, not a format.
3. Pitch ideas. The agent has just read the original, so it says which format it is in, with one sentence of
   reason. Exactly one of two results, and the idea is refused without one:
   - **In a format** the brand has, shipped or its own. Ready to make.
   - **Needs study**, under a format to study.

   When two formats are close the agent picks the closer and names the other in its reason. The person fixes
   it in one click. There is no third "undecided" state.
4. Keep ideas. Ready ones come first. The run ends with a count: "7 ready to make. 2 need 1 format studied."

Keep on a ready idea makes the piece, on its format's workflow. Keep on a needs-study idea means "I want this":
it waits under its format to study, and no piece exists yet. Turn down works the same on both.

### 2. Open or start a kept idea

The format was settled when the idea was saved, so a ready idea just starts. No agent looks again.

The owner's "the agent looks at the original, picks if obvious, otherwise asks" is kept for the ideas that have
no decision: ones saved before this existed, and ones whose format was since switched off or removed. It runs
once, as a short visible workflow, "Find its format". Obvious: it picks and writes why. Not obvious: it asks,
with the candidates and "it is a new format, study it". An idea with no original post behind it (the person's
own idea) can never be "needs study", since there is nothing to study: the agent picks from what the idea
describes, or asks.

A needs-study idea shows one thing: what is missing and **Study it**.

### 3. Study, starting from an idea

1. **Study it** on the idea or on the group.
2. The original goes into the mode that fits what it is (video, carousel, image, post of words). The start
   screen says which mode and why, with Change. The other posts in the group go in as further examples.
3. It checks every format first, shipped included (see "Same thing" above).
4. The mode runs as now: canvas, comments, Act, draft the workflow.
5. **Save format** saves the pair together. Neither half can be saved without the other. The workflow is
   marked with the kind of post it fits.
6. Every kept idea waiting on it becomes a piece. The person lands back on the idea they came from, with Start.
7. Throw away: nothing is saved, the ideas still need study.

### 4. Generate ideas from a format

On a format's page. The same Generate ideas workflow with the format given. Every idea comes back in it.

### 5. Make a piece with no idea

On a format's page: **Make a piece**. Title, what it is about, the account. The piece is created through the
same door as a kept idea, so it carries the format and its workflow.

## Matching: decided, shown, corrected

- **Decided** when an idea is saved, by whoever saves it, using words in the pitch step that anyone can read
  and change. The studio checks mechanically that the format is on and that its workflow fits the idea's kind of
  post and platform.
- **Shown** as one line on the card, the idea page and the Studio header: the format, its origin, the reason,
  and who decided (the agent, you, a study).
- **Corrected** from that line: "Not right" (pick another, or "it is a new format") and "It is one I have".
  A correction can be kept as a line under "What counts as this format", which the next match reads.
- On a piece, **changing the format changes the workflow.** They are never changed apart.

## One post or several

A study takes one or more posts of the same format. One is enough to save. The page says how many it rests on.
"Why we think it performed" is marked as the agent's reading until the format rests on three posts from two
accounts and one ordinary post to compare. That is the bar learned formats already had
(`shared/src/domain.ts:257`). It becomes a mark of strength on the page instead of a gate. "Add an example"
strengthens a format later.

## Many formats, without a mess

One workflow per format is the picture, so the number of workflows is the number of formats. Three things keep
that tidy:

- **Studied once.** Ideas needing the same new format are grouped under one format to study. The pitch step
  reads that list and reuses a name before adding one. "Same as..." folds two together.
- **Checked first.** Every study checks for a format that already covers it.
- **Kept in step.** Each format's workflow records which workflow it came from and keeps the step ids. When the
  one it came from changes, the format's page says so and offers the change step by step. This reuses the
  "Default updated" notice brand versions already have (`shared/src/workflows.ts:608-612`).

The Making shelf lists formats grouped by kind of post, not a flat list of workflows.

## Audit: every way a piece comes into being or gets made

Read on `origin/main` at `fb81808`. "Covered by" says how the one rule reaches it.

| Path today | Where | Covered by |
| --- | --- | --- |
| Generate ideas pitches an idea | `concept_save`, `server/src/ops/ideas.ts:162`, through `saveIdea` `:111` | The format decision is required in `saveIdea`, as a cited post already is (`:96-97`) |
| An agent in chat or the side pane pitches or revises an idea | Same `concept_save`. Pane buttons at `web/src/agent/context.ts:160,175,189` | Same check. Outside a run an agent need not even cite a post today (`ideas.ts:85-89`) |
| The person changes an idea | `web/src/idea/IdeaDetail.tsx:23`. A person's saves skip the agent checks (`ideas.ts:112-125`) | The format rule applies to everyone. A person picks from the list |
| A campaign plans a piece | `campaign_piece_save`, `server/src/ops/campaigns.ts:159,195,200`, through `saveIdea` | Same check |
| Brand setup's first ideas | The last setup step runs Generate ideas, `shared/src/workflows.ts:498` | Same as Generate ideas. Shipped formats make them ready on day one |
| Setup and research save a format with no workflow | `recipe_save` asked for at `workflows.ts:304,385,471` | Removed from all three. They add a format to study. A format is saved only by a study, with its workflow |
| **Keeping an idea creates the piece** | `concept_decide`, `ideas.ts:179`. The only place a piece is created | The one door. A piece is created only from a ready idea, with the format's workflow. `makingKeyFor` goes |
| Idea to post starts making each kept idea | `server/src/workflows/runner.ts:556-568` | Starts ready ones only and says which wait on a study |
| Starting a workflow directly | `run_start`, `server/src/ops/workflows.ts:316`. It cannot create a piece today | "Make a piece" uses the one door. Parts such as Mend a clip run on a piece, which has a format |
| Changing how a piece is made by hand | `piece_workflow`, `ops/workflows.ts:339`, Studio header | Becomes "change the format". The workflow follows |
| Buttons in Studio when a step cannot run | Fallbacks at `server/src/ops/studio.ts:611,630` ask the agent with the default workflow's words | Removed. If the step is not in the piece's workflow, the button is not offered |
| The fresh look | `server/src/ops/review.ts:79` uses the default workflow's words | Uses the piece's workflow (bug 2) |
| **Asking an agent about a piece in chat** | `studio.ts:559,654`. The agent can then call `board_add` (`:335`), `draft_save` (`:439`), `version_start` (`server/src/ops/versions.ts:562`). None checks that a step is running | Every agent turn on a piece runs as a named step of its workflow: the step asked for, or the step that owns what is being changed, "again, with what you said". The writing actions refuse otherwise. **This is the one path today where content is made outside any workflow** |
| Acting on comments | `server/src/ops/feedback.ts:29` | Already runs as the piece's step. Stays |
| Making pictures or video | `media_make`, `versions.ts:500`, step at `:193` | Same rule as the Studio buttons. Not traced in full |
| Repurposing or duplicating a piece | None found. No action creates a piece from another | If added, it goes through the one door |
| Old pieces with no recorded workflow | `runner.ts:56` falls back to `makingKeyFor` | A one-time, visible pass gives each old piece the shipped format whose steps it is already on, marked "Set when formats arrived". Nothing in progress changes |
| Old pieces with no idea | Allowed for (`ideas.ts:22`) | Same pass |
| Old learned formats with no workflow | `recipe` | Become formats to study, with their posts already attached. "Finish it" runs the study |
| Old workflows made from a prompt, with no breakdown | `draft-workflow` | Become formats marked "Described by you" |
| Backup and restore | `server/src/backup`. Not read | Must run the same pass after a restore |

## How each gap from revision 2 is closed

1. **Day one.** 24 shipped formats, each with its workflow. No escape button.
2. **Writing.** Text posts and articles have formats like everything else: eight are shipped, and the Post mode
   studies more. Revision 2 was wrong to treat them as formatless.
3. **Pitch or open.** The format is decided once, when the idea is saved. "Pick or ask" on open remains only for
   ideas that have no decision.
4. **Generate ideas saving formats.** It stops. Only a study saves a format, with its workflow, in one save.
5. **One post or several.** One or more. One is enough. The page says how many and marks the "why" accordingly.
6. **Formats are never typed.** Kept, as: nothing invented passes as evidence. Three origins, always shown.
7. **Workflows multiplying.** Grouped by format, studied once, checked first, kept in step with where they came from.

## What changes on screen

- **Idea card and page**: one line for the format, its origin and the reason. "Not right".
- **Backlog**: ready ideas first, a count after a run, needs-study ideas grouped under their format to study.
- **Studio header**: the format and its reason where the workflow menu is today. Change format.
- **Formats**: grouped by kind of post, with a To study section. Origin on every row.
- **Format page**: two halves, origin, how many posts it rests on, "Came from", Generate ideas in this format,
  Make a piece, Study a post in this format, Make a copy to change (shipped).
- **Workflows, Making**: formats by kind of post, then parts of the making. No general workflows.
- **New workflow** becomes **Study**: can open with posts already in it, says which mode and why, checks for a
  format that covers it, saves a format, returns to where the person came from.

## Build slices, in order

1. **Shipped formats and the one door.** The first dozen formats as pairs. A piece is created only with a
   format. The one-time pass for old pieces. `makingKeyFor` removed, which takes three bugs with it:
   bug 1 (newsletters get a real format), bug 2 (the three places use the piece's workflow), bug 3 (changing an
   idea's format settles the piece again). The reason line in the Studio header.
2. **The format page and origins.** Mode-made workflows shown as studied formats. Copy to change. Bug 4: a
   studied workflow is marked with the kind of post it fits, and existing ones are asked for it once.
3. **The format decision on every idea.** The check in `saveIdea`. Matching in the pitch step with its reason.
   Generate ideas, setup and Learn a format stop saving formats. "Find its format" for ideas with no decision.
4. **Needs study.** Formats to study, grouping, Study it into the right mode, the check first, pieces created
   on save, back to the idea.
5. **Every agent turn on a piece is a step.** The chat path and the Studio fallbacks closed.
6. **Ideas from a format. Make a piece.**
7. **The other dozen shipped formats.** Grounding a shipped format. Kept in step. Same as.

## Questions for the owner

1. The shipped list: are these the right 24, and is a first dozen then the rest acceptable?
2. Long video has no making steps of its own today. Build the two long formats early, or hold long video ideas
   back until they exist?
3. Closing the chat path means an agent asked about a piece always works as one of its steps. Freehand "just
   write me a draft" outside the steps goes away. That follows from the principle. Confirm it is wanted.
4. "Described by you" (the Prompt mode, no post behind it): allowed as a third origin, or must every format that
   is not shipped rest on a real post?
5. May an idea that needs study be kept before the study (assumed yes), or only after?

## What happens today

Read from code before the modes merge, and checked again on `origin/main` at `fb81808`.

- **Generate ideas** is four steps (`shared/src/workflows.ts:347-359`): find who to learn from, find what is
  working (may save a format and "patterns"), pitch ideas (each cites a real post and names a format as a
  learned format or loose words, `server/src/ops/ideas.ts:96-97`), keep ideas. No step reads the workflows.
- **A learned format** is a `recipe` (`shared/src/domain.ts:257`): knowledge, with no link to a workflow.
- **Keep** creates the piece with `workflowKey: makingKeyFor(format)` (`ideas.ts:179`). That is five fixed
  lines (`workflows.ts:579` on `origin/main`) that look only at the technical format. They ignore the idea's
  format, the platform, the brand's own workflows and the other shipped ones. This is why a kept idea does not
  get the right workflow. The person can change it by hand in the Studio header
  (`web/src/studio/StudioHead.tsx:150-160`), and nothing says why it was chosen.
- **A mode** studies one example and saves a workflow with its breakdown kept (`server/src/ops/modes.ts:99,134`).
  The canvas already leads with what makes it good, why it performed and the format to carry over
  (`shared/src/modes.ts:34`). No idea is ever matched to that workflow.

### Bugs

1. Newsletter ideas get the Carousel workflow, which does not list newsletter among what it fits
   (`workflows.ts:582`, `:140`; `shared/src/posts.ts:20,183`). Slice 1.
2. A changed workflow is ignored in three places: `server/src/ops/review.ts:79` and
   `server/src/ops/studio.ts:611,630` use the default for the format. Slice 1.
3. Revising a kept idea's format updates the piece's format but not its workflow (`ideas.ts:129`). Slice 1.
4. A workflow saved with no "fits" fits everything (`server/src/ops/workflows.ts:222`, `workflows.ts:590-591`),
   so one studied from a carousel is offered for videos. Slice 2.

## Not checked

- Nothing was run: no app, no agent, no tests. Everything is from reading code.
- The audit searched for where pieces and ideas are created and for the actions that write boards, drafts and
  versions. It did not read every action an agent can call, nor backup and restore, nor `media_make` in full.
- Whether the writing actions really accept a call when no step is running was read from their first lines, not
  traced to the end.
- Whether the shipped formats' shapes are good enough to make strong content. They are proposals in one line each.
- Whether a mode can start from a source the studio already holds, and take several posts at once.
- How well an agent matches a post to one of 24 or more formats, and what that costs per idea.
- How long a study takes a person, which decides how heavy "needs study" feels.
- The sketch was not opened in a browser.

## As built

All slices are built on `feat/formats`. Where the doc left a detail open, this is what was chosen.

### Choices made while building

- **Keys.** A format and its workflow share one key, and a piece's workflow key is its format's key. The three old
  general workflows (carousel, text post, article) are kept as built-ins so old runs still read, but they are off
  every shelf and cannot be changed or started.
- **Shipped formats are read only.** Changing one makes a copy of both halves, keyed `<key>-mine`, shown as
  "Yours, copied from a shipped format", with its own version history.
- **The one-time pass.** Old pieces get a format by their kind of post. A brand's own changed copy of a general
  workflow is re-keyed `-mine` and paired with a format. An old recipe becomes a format to study, never a format.
  Every change is written on the brand and listed on the Making shelf with an undo. A second run changes nothing.
- **Keeping an idea that still needs its format settled** keeps it waiting, with no piece, the same as one that
  needs study.
- **Ideas saved by a person** need a format decision too. There is no hand-typed "add idea" form in this build.
- **Recipes.** No new recipes are saved. Old ones can still be revised and read.
- **A workflow saved from a draft outside a study** gets a format "Described by you".
- **A studied format's key** comes from the name the study was noted under. Any other draft from a mode is keyed by the
  name it was drafted under ("One tip, shown and explained" is `one-tip-shown-and-explained`), not by the words it was
  asked for with. Formats saved before keep their keys.
- **Formats made from recorded footage** refuse "Make a piece" with no idea and say what to do instead.
- **The chat guard** applies to agents working in a thread. When the step that owns a comment is already running,
  a new comment is queued on that thread instead of being refused.
- **The real app in someone's hand** is a whole-piece format now, with board, drafts and pick before filming.
- **Backup restore** brings back media files only, so the pass does not need to run after it.

### Not built

- A format picker on the campaign "add an idea" form. Campaign pieces planned by an agent carry a format decision.

### Proven by real runs (Claude Sonnet, effort Low)

On a brand that had studied nothing:

- Generate ideas returned ideas matched to shipped formats, each with its reason and the format it nearly was.
- A steered run returned two ideas that need study, waiting under one format to study built from four real posts.
  One was kept and no piece was made.
- The study ran from those posts to a breakdown and a drafted format. Saving it turned the kept idea into a piece
  and made the other one ready to decide.
- A matched idea was kept and its piece taken through board, notes and three drafts by its format's steps.
- Asked in chat to skip the steps and write the post, the agent declined, said why and said what to do instead.
  Nothing was saved.
- Ideas from a chosen format: two came back in "Show how it works". The same ask for "Myths and fixes" returned
  none, because the agent found no real carousel it could open and measure, and it said so.

### Not checked

- The fresh-eyes check, final pick, scheduling and posting of a piece in the new formats.
- Most of the 24 shipped workflows were not run. Two were: "A story with a lesson" and the studied video format.
- Copying a shipped format, switching a format off, "Make a piece" and "Study a post in this format" were covered
  by tests and not clicked through in the app.
- The undo of the pass was tried on a copy of older data and in tests, not from the screen.
- Narrow screens and dark mode for the new screens.

## Round 2: made with AI by default, questions in the conversation, roles

### Made with AI by default

Nothing in the studio asks the person to film, record or shoot. The rule lives in words the person can read and change, not in code: the playbook "every-agent" (section "Made with AI by default"), the playbooks "breakdown-canvas", "breakdown-video", "breakdown-carousel" and "drafting-workflows" (section "Made with AI"), the steps of the three modes, and the steps of every shipped format.

- Talking head, product demo, reaction, voice commentary, deep dive and full tutorial no longer start with a take from the person. They run board, drafts, pick, stills, a look, clips, voice, join, checks, fresh eyes, final pick, the same as the other video formats.
- When an asset is missing, the agent makes it (a character, a setting, a voice) or asks for the asset (a logo, a product photo, a screen capture). It never asks for a shoot.
- The person's own footage is used only when they attach it or say they want to film a part. Then it is used gladly.
- When no generation tool is connected, the agent says so and offers to connect one. It does not fall back to filming.
- Paid generation still stops at the price for a yes.

Where the safety rules limit a format, and what was done:

- A person made with AI is never passed off as a real customer and never gives a real testimonial. Customer style (ugc) is made as a labelled AI creator showing the product. It carries no claim of being a customer, and the honesty steps of that format stay.
- A talking head made with AI is a presenter character, labelled as made with AI, and never called a customer, an employee or an expert. Nothing is said to have been tried, bought or measured unless the studio shows it was. A real person in Brand says only the words the person approved in the draft. The format has a check step for this.
- Product and app screens are never invented. App in hand and the screen parts of a full tutorial need a real screen capture or screenshots in Brand. That step asks for the asset and waits. This is the one place a format cannot finish from nothing, and it asks for a file, not a shoot.
- A product is shown from its real pictures in Brand. With no product picture the agent asks for one.
- A reaction uses a real source excerpt only when the person says it may be used.

### Questions in the conversation

A study asks its questions in the agent conversation, not on the canvas. The agent asks in its reply (at most four), the popover opens once for each new round of questions, and the person answers, asks back, or goes on to the draft without answering. What they decide is saved on the breakdown under "What you decided", and the conversation is kept with the saved record of how the format was made (a "Conversation" tab on the breakdown). Pinned comments work as before: they collect, then Act.

`breakdown_save` refuses a question with no answer, so a question cannot land on the canvas. The old answer form and its action are gone.

Other places an agent's questions sit outside the conversation, left as they are and listed here: the questions on an idea (the idea page and Generate, with a "Send answers" form), the same on a campaign, and a step panel's ask on a You step of a workflow. Board notes are notes, not questions.

### Roles

A format names roles, never particular Brand assets. A role is an object on the workflow: a key, a name, the Brand asset kind it takes (character, product, environment, brand kit, guidelines, voice, saved post, style, reference), what it is for, required or optional, and how many. Steps refer to a role as `{role.<key>}` and to all of them as `{roles}`. Roles are shown and edited on the workflow page (add, remove, rename) and are versioned with the workflow. Each shipped format has its roles.

The picks belong to the piece. Before anything is made, the studio itself asks which Brand asset fills each role: assets of the matching kind, "make a new one", or skip when the role is optional. An agent may suggest a pick with a reason. It cannot confirm, and it cannot replace the person's pick. `media_make` refuses until every required role is filled and the person has confirmed, so the hold does not depend on an agent remembering to ask. A change to the picks asks for the yes again. The picks show on the piece.

At the making step the agent is told each role with the library item ids that fill it and is told to attach those pictures as reference images and list them in `refIds`.

A draft from a study is refused when a step names a Brand asset by id or by name, so a study cannot bake the studied brand's assets into a format.

### Saved workflows from testing

Shipped workflows name no Brand asset and ask for no filming. Saved copies a person made are not rewritten. In the test data, one saved workflow from round 1 still asks for filming (a studied format with a "Film the brew" step). It was left as it is and the study was run again under the new words.

### Proven by a real run (Claude Sonnet, effort Low)

A video study of three posts, on the test brand. The agent laid out the breakdown with no question on the canvas and asked four questions in the conversation, none about filming. Three answers and one question back were sent in the conversation. The agent recorded the three decisions on the canvas, answered the question, and asked the remaining one again. After the last answer the draft was asked for. The drafted format has nine steps (plan the shots, check, stills, look, clips, join, sound, fresh eyes, final), four roles (brew gear required, coffee, hands, setting) that its making steps call by key, no step that asks for filming, and no named Brand asset. It was saved, and the conversation is kept with its record. Every thread in the run was Sonnet on Low.

### Not checked in round 2

- Making a finished video. No paid generation was run, so the path from confirmed roles to a generated clip is proven only up to the words and ids the agent is given.
- Whether a connected generation tool accepts the picked assets as reference images. No generation tool was connected for the test.
- The roles dialog and the roles editor by hand beyond a look at each screen.
- The questions on ideas and campaigns, which still use their form.

## Format clarity (2026-12-09)

A walk through the built app found that New workflow never said what its saved format is for, and that some names
and lists disagreed. Fixed:

- **One name per screen.** On the Making shelf the screen, its crumb, its next step and the Workflows button all say
  **Study a format**. On Research and Upkeep, where no format is made, they say **New workflow** and the next step says
  **Start the new workflow** (`web/src/modes/naming.ts`).
- **What saving makes is said before saving.** The screen's intro and the Save step say "Saved, it becomes a format
  Generate ideas can pitch ideas in" only when it will. When it will not (another shelf, or an input it must be given
  before it starts), the Save step says "This workflow is saved without a format because ..." and what to do
  (`whyNoFormat` in `shared/src/formats.ts`, which the server's pairing uses too).
- **Brand and Workflows list the same formats.** Brand's "Content types and formats" lists the brand's own formats,
  the ones to study and the shipped ones, as the Making shelf does, with the same count. Old learned formats (recipes)
  show as "To study", as on Workflows, and "To study" is said in plain words on both.
- **A shipped format that fits is offered first.** When the breakdown names a shipped format as the closest fit, the
  Agent popover offers to use it as it is, copy it (with the posts read as its examples), or draft a new one. Doing
  nothing goes on as before (`web/src/modes/fits.ts`).

### Not checked

- The Save step's "without a format" words were checked in tests and by reading, not on a screen (no draft on another
  shelf in the test data).
- "Use it as it is" and "Copy it" from the offer were not pressed; "Draft a new one" was.
- No AI runs, so the re-key of a new draft by its name was proven by the server test, not by a real agent.
