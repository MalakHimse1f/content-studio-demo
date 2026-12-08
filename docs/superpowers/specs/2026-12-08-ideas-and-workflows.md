# Ideas, formats and workflows: how they fit together

Date: 2026-12-08. Revision 2. Design only. No app code was changed for this.

Sketches: `docs/wireframes/2026-12-08-ideas-and-workflows.html`

Revision 1 offered three options. The owner then described the picture they want. This revision fleshes out that
picture and drops the options. What happens today, and the four bugs, are kept at the end.

## The concept, in the owner's words

- A workflow makes a specific piece of content. It does not need an idea from Generate ideas.
- Studying content results in a **format**, and a **workflow** that can make it.
- Generate ideas looks at everything popular among the brand's sources. It is not limited to formats the brand has.
  - An idea that matches a format the brand has uses that format's workflow.
  - An idea that matches none is shown as **needs study**. Studying the original makes the format and workflow.
- The person can start from a format and ask for ideas in it.
- Making a kept idea goes through its workflow, as a backlog item does now.

## The things

| Thing | In plain words | Where it lives |
| --- | --- | --- |
| **Source** | A real post the studio has read | Brand, Sources read |
| **Study** | Breaking one post down to learn what makes it good and why it performed. Done with a mode. | Opens from an idea, a source or a format |
| **Format** | What a study leaves behind, as a pair: *what makes it work* and *how we make it* | One page (below) |
| **Workflow** | The "how we make it" half: the steps | Workflows, Making |
| **Idea** | A pitch for one piece, with the post that inspired it and the format it is in | Backlog |
| **Piece** | An idea being made, or something made straight from a format | Studio |

How they relate:

```
post that did well --study--> FORMAT = what makes it work  +  workflow (how we make it)
                                 ^                                 |
idea (inspired by a post) -------+ matches, or "needs study"       v
                                                            piece in Studio
```

One format has exactly one workflow. Many ideas share one format. A workflow can also be run with no idea at all.

### One thing or two on screen? Recommended: one page, two halves

The person sees **one thing called a format**, on one page with two halves:

- **What makes it work**: what makes it good, why we think it performed, the shape to carry over, the examples,
  and "How it was studied" (the kept breakdown canvas). This half is knowledge.
- **How we make it**: the workflow's steps, readable and editable in the usual step panel, with history.

Underneath they stay two records, so the standing rule holds: the knowledge half is Brand knowledge that steps
read, the steps half is a workflow with versions. The same page opens from Brand (Formats) and from Workflows
(Making). Nobody has to learn that a format "points at" a workflow, because they are never shown apart.

This is close to what `main` already does. A workflow saved through a mode keeps its breakdown
(`server/src/ops/modes.ts:99,134`), and that canvas already leads with "What makes it good", "Why we think it
performed" and "The format to carry over" (`shared/src/modes.ts:34`). The format half exists. It is just only
reachable as "How it was made" on a workflow page, and nothing matches ideas to it.

### Three kinds of workflow, said plainly

| Kind | Examples | Can an idea match it? |
| --- | --- | --- |
| **Studied format** | Anything saved from a study | Yes |
| **Shipped format** | Reaction video, Demo to camera, Video that looks like a person made it, Voiceover commentary, Motion graphic, the screen-in-hand one | Yes. Each ships with a short written "what it is", marked "Shipped, not studied from a post" |
| **General workflow** | Short video, Carousel and image post, Text post, Article | Never automatically. See gap 1 |

## The journeys

### 1. Generate ideas

Unchanged for the person: one button, then keep or turn down.

1. Find who to learn from. As now.
2. Find what is working. As now, across all the brand's sources, with no limit to known formats. It stops
   saving formats of its own. It only reads and breaks down.
3. Pitch ideas. For each idea the agent has just read the original, so it also says which format the original is
   in. One of three results is saved on the idea, each with one sentence of reason:
   - **Matches** a format the brand has. "Ready to make with Founder walk and talk."
   - **Could be** one of two. Settled when the idea is opened (journey 2).
   - **New format.** The agent names it in a few words and says why none of the brand's formats fit.
4. Keep ideas. Each card shows the line. The run ends with a count: "6 ready to make. 3 need 2 formats studied."

Keep and Turn down work the same on every card. Keeping an idea that needs study is allowed: it means "I want
this". It then waits under its format until the format is studied.

### 2. Open or start a kept idea

Settled by the owner: the agent looks at the original, picks if it is obvious, otherwise asks.

- **Matched already.** It starts on that format's workflow. No agent run is needed, because the look already
  happened when it was pitched. The reason is on the piece.
- **Could be one of two, or no match recorded** (an idea typed by the person, an old idea, a campaign piece,
  an idea whose format was switched off): the agent looks at the original now. If one format clearly fits, it
  picks it and writes the reason. If not, it asks: the candidates with a reason each, plus "It is a new format,
  study it".
- **Needs study.** It does not start. The piece page says: "To make this properly the studio needs to study the
  post it came from." One button, **Study it** (journey 3). See gap 1 for whether there is a second button.

The pick is a short shipped workflow, "Choose how to make it", readable and editable like any other.

### 3. Study, starting from an idea

1. **Study it** on the idea, the piece or the group of ideas.
2. The original post goes into the mode that fits what it is: a video into Video, a set of slides into
   Carousel, a picture into Image, a post of words into Post. If the brand has its own mode for that kind, the
   brand's choice is used. The start screen shows which mode and why, with Change. The post is not read a second
   time: the study starts from the source the studio already holds.
3. Before any work, the study checks the formats the brand has: "This looks like Founder walk and talk. Use
   that instead?" Yes ends it there and matches the ideas.
4. The mode runs as it does now: breakdown canvas, comments, Act, Draft the workflow.
5. **Save** makes the format: the breakdown becomes "What makes it work", the drafted steps become "How we make
   it". The workflow is marked as fitting only that kind of post.
6. The person lands **back on the idea they came from**, now "Ready to make with <format>", with Start. Every
   other idea waiting on the same format flips too.
7. Throw away: nothing is saved and the ideas still say needs study.

### 4. Generate ideas from a format

On a format's page: **Generate ideas in this format**. It runs the same Generate ideas workflow with the format
given. The agent still reads the brand's sources and strategy for what to talk about, but every idea comes back
in that format and already matched. Example: the format "Viral cat video featuring the product" gives five ideas,
the person keeps two, and each is made with that format's workflow.

### 5. Make something with no idea

On a format's page, or on any making workflow: **Make a piece**. It asks for a title, what it is about, and the
account. The piece opens in Studio on that workflow. Its reason line reads "You picked it".

## Matching: decided, shown, corrected

**Decided** by the pitch step, in words a person can read and change. It gets the list of formats, each with its
name, kind of post and "the format to carry over" lines, and compares the original post to them. Beside that the
studio checks mechanically, with no agent: the format must be switched on, and its workflow must fit the idea's
kind of post and platform. A match that fails the check is refused.

**Shown** as one line on the idea card, the idea page and the Studio header:

- "Founder walk and talk. Matched by the agent: the original is one take, moving, one claim."
- "Needs study: Split screen blind test. None of your formats has two takes side by side."

It always says who decided: the agent, you, or the study.

**Corrected** from that line:

- **Not right**: pick another format, or "It is a new format".
- On a needs-study idea: **It is one I have**, then pick it.
- A correction can be kept as a line on the format, under "What counts as this format" ("Counts even when
  filmed sitting down"). The next match reads it. That line is visible and editable.

## Studying once: how ideas that need the same new format are grouped

- A new format named by the agent becomes a **format to study**: a name, one line, the kind of post, the posts
  it was seen in, and the ideas waiting on it. It is listed under Formats, in a section "To study".
- Before naming a new one, the pitch step reads that list and reuses a name that fits. The same discipline
  already stops an idea being pitched twice.
- The Backlog groups kept ideas that need study under their format: "Split screen blind test, 3 ideas waiting,
  Study it". One study covers the group. The strongest example is studied, the rest are attached as examples.
- Two groups that turn out to be the same: **Same as...** folds one into the other, or into a format the brand has.
- The check in journey 3, step 3, catches a study that would repeat a format the brand has.

So the count of workflows grows with the number of formats the brand has chosen to study, never with ideas.

## What happens to what exists

| Exists today | What happens |
| --- | --- |
| Pieces in progress | Nothing changes. They keep the workflow they are on. The reason line reads "Chosen before formats". |
| Kept ideas not started | Go through journey 2 when opened. |
| Undecided ideas | Shown without a match until opened or until "Match these" is pressed on the Backlog. Their loose format words (`seenFormat`) become formats to study where two or more share them. |
| Learned formats in Brand (`recipe`), no workflow | Shown as "Format with no way to make it yet". One button, **Finish it**, opens a study with its example posts already in. Until then ideas in it count as needs study. |
| Workflows saved through a mode | Already a pair. They become formats as they are. Each needs its kind of post set once (bug 4). |
| Workflows written by hand or from a prompt, no example | Stay workflows with no format. Usable in journey 5 and pickable by the person. Not matched automatically unless the person describes what it makes, which is marked "Described by you". |
| Shipped specific workflows | Get a shipped written description and are matchable. |
| Shipped general workflows | Stay. Used for pieces made before, for journey 5, and as an explicit choice if gap 1 allows. |
| "Learn a format" (the research workflow that needs three posts) | Becomes a way into Study with several examples. It no longer saves a format with no workflow. |
| "Patterns" (`trend`) | Unchanged. Out of scope here. |

## What changes on screen

- **Idea card and idea page**: one line for the format with its reason, and "Not right".
- **Backlog**: a count after a run, and kept ideas that need study grouped under their format with one Study it.
- **Studio header**: the workflow menu gains the reason line and who chose. A piece that needs study shows the
  study prompt instead of Next.
- **Formats** (Brand): three sections. Ready, To study, No way to make it yet.
- **Format page**: one page, two halves, with Generate ideas in this format and Make a piece.
- **Workflows, Making**: studied and shipped formats, then general workflows, then parts of the making.
- **New workflow** (modes): can be entered with a post already in it, says which mode and why, checks for a
  format the brand has, and returns to where the person came from.

## Build slices, in order

1. **Fix and show.** No new concept.
   - Bug 2: every place uses the workflow the piece follows, not the default for its format.
   - Bug 3: changing a kept idea's format settles its workflow again.
   - Bug 1: newsletters stop landing on Carousel.
   - The piece records who chose its workflow and why, shown in the Studio header with Change.
   - The five fixed lines of `makingKeyFor` become a visible, editable list of general workflows per kind of post.
2. **The format page.** A mode-made workflow and its breakdown shown as one format, two halves. Shipped specific
   workflows get their written descriptions. Bug 4: a workflow saved from a study is marked with the kind of
   post it fits, and existing ones are asked for it once. Make a piece (journey 5).
3. **Pick or ask on open** (journey 2). The workflow "Choose how to make it". Works for every existing idea, so
   it is useful before Generate ideas changes.
4. **Matching in Generate ideas** (journey 1). The pitch step matches, with reason and the mechanical check.
   Generate ideas stops saving formats of its own. The line on the card, and corrections.
5. **Needs study** (journey 3). Formats to study, grouping, Study it carrying the post into the right mode, the
   check for a format the brand has, the return to the idea, and the block on starting.
6. **Ideas from a format** (journey 4).
7. **Tidy.** Finish it for old learned formats. "Learn a format" folded into Study. Same as. Wording.

## Gaps and conflicts in the picture, with a suggested answer

1. **Day one.** A new brand has studied nothing. If only studied formats count, every first idea says needs
   study and setup ends on a backlog where nothing can be made. *Suggested:* the shipped specific workflows count
   as formats from the start, so much matches on day one. For the rest, allow one explicit, visible way out on
   the piece: "Make it anyway with the general Short video workflow", never chosen quietly, and recorded as "You
   chose the general workflow, format not studied". The owner may prefer no way out at all.
2. **Plain posts.** A plain text post or article has no viral shape to study. Calling it needs study would be
   wrong. *Suggested:* Text post and Article are matchable as they are, when the original is plain writing.
   Short video and Carousel are not.
3. **Two moments for one decision.** The agent can look at the original when it pitches the idea, and again when
   the idea is opened. Doing both costs twice. *Suggested:* decide at pitch, since the agent has just read the
   post. Look again on open only when there is no confident match.
4. **Formats that Generate ideas saves itself.** Today its second step can save a format from three posts, with
   no workflow. That contradicts "a study results in a format and a workflow". *Suggested:* it stops. It only
   names formats to study.
5. **One post or several.** A mode studies one post. A format rests more safely on several, and "why it
   performed" is a guess from one. *Suggested:* study the strongest example, attach the others, and let "Add an
   example" strengthen the format later. The page says how many examples it rests on.
6. **"Formats are never typed"** was decided on 2026-12-07. Shipped descriptions and "Described by you" bend it.
   *Suggested:* allow both, each clearly marked as not studied from a post.
7. **Workflows still multiply, by format.** One workflow per format is the picture. Most will share most steps.
   *Suggested:* a study drafts from the closest workflow the brand has and keeps its step ids (modes already
   can), so a later fix to shared steps can be offered to the others. Not needed for the first slices.

## Questions for the owner

1. Gap 1: is there a "make it anyway with the general workflow" button, or must every unmatched idea be studied?
2. Gap 2: do plain text posts and articles count as matched without a study?
3. Can an idea that needs study be kept before the study (suggested: yes), or only after?
4. When the agent matches without asking, is the line with its reason enough, or should the first few matches
   for a brand be confirmed?
5. Is "format" the word on screen for the pair, with "workflow" used for its steps half and for general ones?
6. After a study started from an idea, return to that idea (suggested) or stay on the new format's page?
7. Old learned formats with no workflow: keep them listed until finished, or hide them?

## What happens today

Read from code at `main` before the modes merge, and checked again on `origin/main` at `fb81808`.

- **Generate ideas** is four steps (`shared/src/workflows.ts:347-359`): find who to learn from, find what is
  working (may save a format and "patterns"), pitch ideas (each cites a real post and names a format as a
  learned format or loose words, `server/src/ops/ideas.ts:96-97`), keep ideas. No step reads the workflows.
- **A learned format** is a `recipe` (`shared/src/domain.ts:257`): knowledge, with no link to a workflow.
- **Keep** creates the piece with `workflowKey: makingKeyFor(format)` (`ideas.ts:179`). That is five fixed
  lines (`workflows.ts:578`, now `:579`) that look only at the technical format. They ignore the idea's
  format, the platform, the brand's own workflows and the other shipped ones. This is why a kept idea does not
  get the right workflow. The person can change it by hand in the Studio header
  (`web/src/studio/StudioHead.tsx:150-160`), and nothing says why it was chosen.
- **A mode** studies one example and saves a workflow with its breakdown kept (`server/src/ops/modes.ts`).
  No idea is ever matched to that workflow.

### Bugs

1. Newsletter ideas get the Carousel workflow, which does not list newsletter among what it fits
   (`workflows.ts:582`, `:140`; `shared/src/posts.ts:20,183`). Slice 1.
2. A changed workflow is ignored in three places: `server/src/ops/review.ts:79` and
   `server/src/ops/studio.ts:611,630` use the default for the format. Still so on `origin/main`. Slice 1.
3. Revising a kept idea's format updates the piece's format but not its workflow (`ideas.ts:129`). Slice 1.
4. A workflow saved with no "fits" fits everything (`server/src/ops/workflows.ts:222`, `workflows.ts:590-591`),
   so one studied from a carousel is offered for videos. Slice 2.

## Not checked

- Nothing was run: no app, no agent, no tests. Everything is from reading code.
- `origin/main` was read at `fb81808`, mostly the modes files and the lines cited. The rest was read before the merge.
- Whether a piece can be started today with no idea. No action for it was found, and the search was short.
- Whether a mode can start from a source the studio already holds, or reads the link again.
- How well an agent matches a post to a format, and what a match or a pick costs per idea.
- How long a study takes a person, which decides how heavy "needs study" feels.
- Bug 2 was not traced through every caller. Campaign pieces were not traced.
- The sketch was not opened in a browser.
