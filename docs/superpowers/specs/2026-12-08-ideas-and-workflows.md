# Ideas, formats and workflows: how they should fit together

Date: 2026-12-08. Suggestions only. No app code was changed for this.

Sketches: `docs/wireframes/2026-12-08-ideas-and-workflows.html`

## The question

Generate ideas seems to have nothing to do with workflows. Opening a kept idea does not pick the right workflow.
Studying a successful post (the modes on `feat/workflow-modes`) makes a workflow. If every idea got its own
workflow there would be far too many. How should these three things relate?

## What happens today

### Generate ideas

It is a workflow of four steps (`shared/src/workflows.ts:347-359`), started by `research_start`
(`server/src/ops/runs.ts:95`).

1. **Find who to learn from** (`workflows.ts:296`). Reads Brand (basics, strategy, accounts, competitors,
   creators, never cite). Saves competitors and creators.
2. **Find what is working** (`workflows.ts:301`). Scans at least three accounts per kind of post, reads the posts
   far above each account's usual, and saves a breakdown of each to Sources read. Where several share a shape it
   may save a **format** to Brand. It also saves short "patterns" (`trend_save`, `runs.ts:114`).
3. **Find and pitch ideas** (`workflows.ts:307`). Reads strategy, notes, voice, lessons, sources, formats and the
   kinds wanted. Each idea must cite at least one real post and must name the format it borrows, either a learned
   format (`recipeId`) or just words (`seenFormat`). Both are enforced (`server/src/ops/ideas.ts:96-97`).
4. **Keep ideas**. The person keeps or turns down each one (`concept_decide`, `ideas.ts:168`).

No step reads the workflows. The pitch step is told about playbooks, never about which workflows the brand has.

### A format learned under Brand

A record called `recipe` in code (`shared/src/domain.ts:257`): a name, the order it runs in, what stays fixed and
what varies, rules for shots, captions and sound, why it works, what ordinary posts from the same accounts do
differently, and at least three example posts. It is knowledge. It has no link to a workflow. An idea can point
at one (`domain.ts:332`), and the idea page shows it (`web/src/idea/IdeaDetail.tsx:20,50`).

### Keeping an idea, and how a piece gets its workflow

Keep creates the piece and stamps its workflow in the same write (`ideas.ts:177-179`):

```
workflowKey: makingKeyFor(format)
```

`makingKeyFor` is five fixed lines (`shared/src/workflows.ts:578-583`): blog post to Article, text post to Text
post, motion graphic to Motion graphic, any other video to Short video, everything else to Carousel and image
post. "Idea to post" uses the same rule (`server/src/workflows/runner.ts:56,556-568`).

### Why a kept idea does not get the right workflow

The rule looks only at the idea's technical format. It ignores:

- the learned format the idea names, and the words in `seenFormat`;
- the platform;
- every workflow the brand made itself, including any made with a mode;
- the other shipped making workflows. A UGC idea gets Short video although a workflow for "Video that looks like
  a person made it" exists and fits (`workflows.ts:210-211`). The same goes for Reaction, Demo to camera,
  Voiceover commentary and the screen-in-hand one.

The person can change it by hand afterwards, in the Studio header menu (`web/src/studio/StudioHead.tsx:150-160`,
`piece_workflow` in `server/src/ops/workflows.ts:327`). Nothing on the idea says which workflow it will get or
why. This is a design gap, and it breaks the "nothing hardcoded" rule: the choice is fixed in code.

### Bugs, separate from the design question

Found by reading the code. None was run.

1. **Newsletter ideas get the Carousel workflow.** `makingKeyFor` sends anything that is not a blog post, text
   post or video to `carousel` (`workflows.ts:582`), and the pitch step may use the format `newsletter`
   (`shared/src/posts.ts:20,183`). Carousel does not list newsletter among what it fits (`workflows.ts:140`), so
   the piece follows a workflow that the studio itself says does not fit it.
2. **A changed workflow is ignored in three places.** The fresh look (`server/src/ops/review.ts:79`) and the
   fallback words for the board and drafts (`server/src/ops/studio.ts:611,630`) call
   `makingKeyFor(project.data.format)` rather than the workflow the piece follows (`makingKeyOf`,
   `runner.ts:56`). A piece moved to another workflow can get step words from the default one.
3. **Changing a kept idea's format leaves the old workflow.** Revising an idea updates the piece's format
   (`ideas.ts:129`) but not its `workflowKey`.
4. **A workflow saved with no "fits" shows for every piece.** A draft is saved with `fits: {}` when none is given
   (`server/src/ops/workflows.ts:222` on the modes branch), and an empty "fits" means it fits everything
   (`workflows.ts:590-591`). So a workflow studied from one carousel is offered for videos too. Not chosen
   automatically, but confusing.

## The core problem

Generate ideas and studying a post are the same act done twice, and they do not know about each other.

- Generate ideas already studies posts. Its second step breaks down each strong post and may save a format.
- A mode also studies a post, more deeply, on a canvas the person checks.
- The first saves **knowledge** (a format in Brand) that no workflow is tied to. The second saves a **workflow**
  that no idea is ever matched to. Ideas sit between the two and touch neither when they are made.

So the fix is not only a better pick at the hand-off. It is one study, at two depths, that fills one list.

## The idea in one line

**A format is the bridge.** Many ideas share one format. Many formats share one workflow. An idea never needs a
workflow of its own.

```
a post that did well  ->  Format (Brand: what it is, why it works)  ->  Workflow (how we make it)
                              ^
       idea ------------------+   "our own version of this format"
```

- **Generate ideas is a quick study of many posts.** It leaves formats it has *spotted* and pitches each idea
  in one of them, reusing a format the brand has when one fits.
- **A mode is a careful study of one post.** It turns a spotted format into a *learned* one, or starts one.
- **The workflow hangs on the format,** and is decided once per format, not once per idea.

This matches the standing rule. The format is knowledge and lives in Brand. The workflow is how-to. Most formats
need no workflow of their own: the general workflow for that kind of post reads the format and follows it. A
format gets its own workflow only when the making steps really differ (a real person on camera, a screen
recording, a voiceover).

## Settled by the owner: opening or starting a kept idea

When a kept idea is opened or started, **an agent looks at the original post that inspired it. If the workflow
is obvious it picks it. Otherwise it asks the person.** This is how it fits the picture above.

- **Keep stays instant.** Nothing is chosen or asked at Keep. The card shows the idea's format, and the
  workflow if the format already names one.
- **The pick is a visible step,** not code: a short shipped workflow, "Choose how to make it", whose words can
  be read, changed and rolled back like any other. It reads the original post's breakdown, the idea, the
  format and the brand's making workflows with what each is for.
- **Obvious** means one of: the idea's format already names a workflow; or exactly one workflow clearly matches
  what the original does. Then the piece starts on it with no question.
- **The reason is written on the piece** in one sentence, next to the workflow's name in the Studio header and
  on the idea: "Demo to camera, because the original is one person showing the product while talking."
  It also says who chose: the format, the agent or you.
- **Change** is one click from that line, to any workflow that fits the kind of post. Changing it never needs
  the agent.
- **Not obvious:** the piece waits with one question, also listed under Waiting for you. It shows two or three
  candidates, each with the agent's reason, and what it saw in the original.
- **Nothing fits:** the same question, with two ways out. "Study the original" opens a mode with that post
  already in it and ends with a format, and a workflow if one is needed. "Use the general workflow" starts
  the default for that kind of post straight away.
- **The answer can be remembered** with one tick: "Use this for every idea in this format". That writes the
  workflow onto the format, so the agent thinks once per format and the person is asked once per format.
- **No agent connected:** the default for the kind of post is used, and the line says so.

## Options

### Option A: the pick and a visible table, nothing else

Add the pick above. Replace the five fixed lines with a table on the Workflows page, "What makes what": each
kind of post and its general workflow, editable, with history. Formats, modes and Generate ideas stay as they are.

- Good: small. Fixes "hardcoded" and "invisible". Fixes the newsletter bug along the way.
- Bad: it patches the hand-off only. The agent looks again for every idea, and the answer is forgotten each
  time. A study still makes a workflow that no idea is matched to. Formats and workflows stay strangers.

### Option B: the format is the bridge (recommended)

Everything in A, plus the picture above.

- An idea's workflow is settled in this order, and the reason is shown in words:
  1. the person picked one;
  2. the idea's format names one;
  3. the agent looked at the original and it was obvious;
  4. the person was asked.
- Generate ideas stays as it is for the person: one button, then keep or turn down. The pitch step already
  has to name a format for every idea. It now names one from the brand's list, or adds a spotted one.
- A study ends with a format saved to Brand. By default the format uses the general workflow. The person can
  ask for its own workflow on the same screen. Either way the next idea in that format is covered.
- Before saving, the study checks the formats the brand has: "This looks like Founder walk and talk. Add this
  post as another example instead?" That is what stops formats and workflows multiplying.
- Good: answers the question at the core. One format per shape, a handful of workflows, any number of ideas.
  Studying a post visibly changes what later ideas use. The pick gets cheaper over time.
- Bad: a field on the format, a change to how a mode ends, and the pitch step has to match formats well. A
  wrong match is visible and one click to change, but it will happen.

### Option C: the workflow is the format

Drop the format as a separate thing. A study makes a workflow, and that workflow carries its own "what makes
this good and why" at the top. Generate ideas reads the workflows and pitches each idea for one of them, or
marks it "no workflow yet".

- Good: one word to learn. It is how the goal was first said: "use this workflow to create stuff like this".
- Bad: every studied shape becomes a full copy of the making steps, so a fix to the general steps has to be made
  in each copy. Why a format works lives inside a workflow, which breaks "Brand holds knowledge". The number of
  workflows grows with every shape studied, which is close to the pile-up to be avoided.
- A softer form: keep B underneath, but let the person see mostly formats, with the making steps shown on the
  format's page. That is a naming choice inside B, listed in the questions below.

## Recommendation

**Option B.** Build A first as its own slice (the pick, the table, the reason line, the bug fixes), since B
needs all of it. Then tie the format to the workflow and change how a study ends.

## Words to use

| Word | Meaning | Today |
| --- | --- | --- |
| **Kind of post** | Text, Image, Carousel, Short video, Long video | "Content type". Keep. |
| **Format** | A named, repeatable shape, with why it works and real examples. Lives in Brand. | `recipe`, "format learned" |
| **Spotted / Learned** | A format seen in posts but not studied, or studied from real examples | `seenFormat` words and "patterns" are the spotted ones |
| **Study** | Breaking down one post to learn its format | "mode" plus "breakdown" |
| **Workflow** | The steps that make a piece | Same |
| **Default workflow** | The one a kind of post uses when its format names none | `makingKeyFor` |

Merge or drop:

- `seenFormat` (loose words on an idea) and "patterns" (`trend`) become **spotted formats**: visible in Brand,
  one per shape, reused by later ideas. Today they are text on single ideas and nobody can see the list.
- The breakdown's groups "format" and "why it performs" and the learned format are the same knowledge. A study
  should save a **format** and keep the canvas as "How it was studied" on it.
- The 15 technical formats (`image_post`, `ugc_video`, ...) stay inside. A person sees a kind of post and a
  format. Several of them (UGC, motion graphic, meme) are really formats.
- "Learn a format" (the research workflow that needs three posts) and a study of one post are two ways to reach
  the same thing. Keep both, name the result the same, and show how many examples a format rests on.

## What changes, roughly

- A shipped workflow, "Choose how to make it", run when a kept idea is first opened or started.
- Format gets "made with" (a workflow key, optional) and a state, spotted or learned.
- A per-brand table, kind of post to default workflow, shipped with today's values and editable with history.
- The piece keeps who chose its workflow (you, the format, the agent, the default) and the reason in one sentence.
- Idea card and Studio header show one line: format, workflow, reason, Change.
- The making steps call the idea's format by name, so the general workflow follows it. Today the board and draft
  steps only mention it loosely (`workflows.ts:20,30,93`).
- A mode's last step offers "Save as a format" first and "Give it its own workflow" second, and sets "fits" on
  any workflow it makes. This touches `feat/workflow-modes`, which is still moving.

## Questions for the owner

1. After a study, is the default result "a format that uses the general workflow", with its own workflow only on
   request? Or always a workflow?
2. May Generate ideas add spotted formats to Brand by itself (visible, switch off any time), or should each wait
   for an OK?
3. Should Generate ideas lean toward formats the brand has already learned, or pitch whatever is working? A
   simple dial is possible: mostly what we know, a mix, anything.
4. When the agent picks without asking, is a line on the piece enough, or should the first few picks for a brand
   always be confirmed?
5. Should "Use this for every idea in this format" be ticked by default when the person answers?
6. Where does "What makes what" live: the Workflows page (recommended, it is how-to) or Brand, beside the kinds
   of post wanted?
7. Does the person see two words (format and workflow) or mostly one, with the steps shown on the format's page?

## Not checked

- Nothing was run: no app, no agent, no tests. Everything above is from reading code.
- `feat/workflow-modes` was read at commit `eda2b05` and is still changing.
- The fresh-look bug (2) was not traced through every caller.
- How well an agent matches an idea to a format, or picks a workflow from the original post, was not tried.
- What the pick costs in time and money per idea was not measured.
- Campaign pieces (`campaign_piece_save`) were not traced. They likely take the same path through Keep.
