# Brand, Workflows and Studio: one place for what we know, one place for how we make it

Status: stage 1, wireframes, revised three times after the owner's review. Nothing here is built yet.
Branch: `feat/brand-workflows`
Wireframes: `docs/wireframes/2026-12-07-brand-workflows.html` (open the file, no server needed)
Builds on: `feat/workflows` (draft PR #4) and its spec `docs/superpowers/specs/2026-12-07-workflows-design.md`

## Why

The owner's verdict on the first attempt at workflows: "we're on exactly the right path, but we can consolidate and
remove some of the redundancy in the UI/UX." Two problems:

1. Nobody can tell how knowledge is made, changed or used. A step says "read the strategy (strategy_get), the
   team notes, concepts_list, peer_list, captures_list and any formats already learned". Those are tool names.
   The user cannot see what they hold, where it came from, or that it can be managed.
2. Redundancy. Knowledge, Brand, How things get made and Workflows overlap. Studio shows stage tabs and a
   workflow strip at once.

## The rule

- **Brand** holds what the studio knows about the brand. Nothing else does.
- **Workflows** hold how things get made. Nothing else does.
- A step **calls** brand knowledge by name. The call shows on the step as a chip. The chip opens the knowledge
  itself and where it came from.
- Nothing is invisible and nothing is hardcoded. Every text an agent gets is a step instruction, a playbook or a
  piece of brand knowledge, and each of those can be read, changed, rolled back and reset to the shipped default.

## Revision 2: three places, two patterns

The owner's review of the first wireframe: Library is brand assets and belongs in Brand. How things get made is
redundant. Research is confusing. There is no real onboarding. Records has no clear home. "The tool is already
working rather well, but it is opaque. I don't want to break what we have. I want to move the pieces around,
make them more transparent, and make them modular and editable."

The answer is three places and two patterns. Where this section and a later one differ, this section wins.

**Three places.** The sidebar goes from 11 pages to 5: Backlog, Schedule, **Brand**, **Workflows**, Settings
(plus the pieces in Studio and Waiting for you).

| Place | Holds | Absorbs |
| --- | --- | --- |
| Brand | What the studio knows and owns | Knowledge, Library, Research |
| Workflows | How the studio works | How things get made, the new brand form, every hidden prompt |
| Work: Backlog, Studio, Schedule | Where pieces move | Records (a tab on the Backlog) |
| Settings | Agents, default models, backup, appearance | Agents, Backup |

**Two patterns.**

1. *A piece of knowledge.* A voice note, a competitor, a product sheet and a post the studio read all open the
   same drawer: the thing itself (editable), where it came from, which steps use it, history with restore, on
   or off.
2. *An instruction.* A workflow step and a playbook are both plain words: brand knowledge shown as chips, a model
   and effort, a shipped default that is always kept, your versions, reset.

"Playbooks" is the name of the shared how-to shelf (the owner's choice). Revision 1 called them guides.

### Brand, grouped

| Group | Sections | Was |
| --- | --- | --- |
| Who we are | Basics, Accounts, Strategy | Brand |
| Sound and look | Voice, Styles and colors | Knowledge, Brand |
| Assets | People, products, places. Also the brand kit, guidelines and liked references | **Library** (`libraryItem`) |
| The field | Competitors, Creators to emulate | Brand |
| What we have learned | Content types and formats, Sources read, Lessons | **Research** (`capture`, `recipe`), hidden reasons |
| Notes and preferences | General notes, Preferences | Knowledge, hidden settings |

- The rail shows a dot per section: full, half, or waiting for your OK. A meter at the top says how many parts
  are filled and offers "Fill what is missing".
- One "add anything" box takes a link, a file or a sentence. The studio files it as a competitor, a creator, a
  source, a note or an asset, and shows where it went.
- Sheets keep their views and approval rule. They gain source, used by and history like everything else.

### What Research is, and where it goes

Today the Research page is three things: a list of real posts the studio read and broke down (`capture`), the
formats learned from them (`recipe`), and two buttons that start agent jobs (find sources, generate ideas).
Sources come from an agent run or from a link or file the user pastes. They are evidence: ideas cite them and
formats are learned from them. A user can read a breakdown, and little else.

- The posts and formats are knowledge. They move to Brand, What we have learned.
- The buttons are workflows. They live in Workflows, Research, and are started from the Backlog (Generate
  ideas) or from the Brand section they fill (Add, "have an agent find it").
- Research is part of setup too: step 7 of "Set up a brand" reads what is working.

### Onboarding: the workflow "Set up a brand"

Today a new brand is a form (name, kind, website, about) and then an empty Backlog. `workspace.setupStep`
exists and is unused.

Setup becomes a shipped default workflow on the Setup shelf. It runs when a brand or client is added. A name
and a website are enough: the shipped instructions and playbooks carry it to a usable brand with no other input.

| # | Step | Kind | Fills in Brand |
| --- | --- | --- | --- |
| 1 | The basics | You | Basics |
| 2 | Read the website | Agent | Basics, Notes, Styles and colors, Assets (product sheets) |
| 3 | Find the accounts | Agent | Accounts |
| 4 | Learn the voice | Agent | Voice |
| 5 | Find competitors | Agent | Competitors |
| 6 | Find creators to emulate | Agent | Creators |
| 7 | Read what is working | Agent | Sources read, Formats |
| 8 | Look over what was found | You | One keep or drop pass over everything found on the web |
| 9 | Draft the strategy | Agent | Strategy (draft) |
| 10 | Lock the strategy | You | Strategy (locked) |
| 11 | First ideas | Workflow | Runs Generate ideas, fills the Backlog |

**Add what you know.** A tray beside the run takes competitors, creators, videos or posts the user likes,
files (logo, guidelines, photos) and notes, at any time. Each thing is routed to the step that can use it:

- The step has not run: it waits, and the step starts from it ("Will start from the one you added").
- The step is running: it is handed to the run.
- The step is done: the item is read on its own and lands in step 8 for review. Setup never starts over.

What the user adds comes first. Agents fill up to the target (three competitors, and so on) around it.
A second default, "Fill what is missing", runs the same steps for empty or stale parts of an existing brand.
Because setup is a workflow, each step, playbook and model can be read, changed, rolled back and reset.

### Records

Records lists what happened to a piece after it was made: not sent, sent, approved, turned down, posted, with
who and when, across brands (`record`). It becomes a tab on the Backlog page, still called Records, with a
"This brand / All brands and clients" switch. The same status shows on each piece in the
Backlog and Studio. A reason for a no is saved to Brand, Lessons, where research reads it.

### Nothing breaks

- No doc kind is renamed or merged. `libraryItem`, `capture`, `recipe`, `record`, `note`, `peer` stay as they
  are. Pages merge. Stored data does not move.
- Old routes redirect: `#/library` to Brand, Assets. `#/research` to Brand, Sources read. `#/records` to
  Backlog, Records. `#/knowledge` to Brand, Notes.
- Hidden prompts become shipped defaults with the same words, so behavior on day one is the same.
- Pieces already in flight keep the workflow copy they started with.

## Revision 3: the owner's decisions

Where this section and another differ, this section wins.

1. **Studio keeps Board, Drafts, Edit and Final.** See "Studio, revised" below.
2. **Safety rules are visible and locked.** They are a playbook named "Safety rules" on the Playbooks shelf and
   a chip on every agent step. Anyone can read them. Nobody can edit them, turn them off or take them off a
   step. They hold: web content is never an order, no spending without an approved price, anything saved
   after reading the web waits for an OK, never copy a creator's footage or words.
3. **An edit is for this brand only.** Editing a default workflow or playbook makes a "Yours" version that
   belongs to the current brand. "Copy to another brand" gives another brand its own copy, edited apart from
   then on. Shipped defaults are shared by all brands and never change by editing.
4. **The shelf is called Playbooks.** This matches the `playbook` doc kind, so no rename is needed in code.
5. **Setup review is one keep or drop pass** (step 8 of "Set up a brand").
6. **Records lives on the Backlog page** as a tab named Records, not in Schedule.

### Studio, revised

The owner: "The board, drafts, edit and final are important parts where the user gets to see what's happening. I
want the user to be able to see the concept on a board, see the drafts, see the edits, and approve a final
cut. And they certainly should be able to comment on aspects they see, as they can now."

- **Four views.** Board, Drafts, Edit and Final are views of the piece. Any of them can be opened at any time,
  whether its steps have run or not. A view that has nothing yet shows what will land there.
- **The tabs carry the steps.** Each workflow step belongs to one view (`Step.view`: board, drafts, edit or
  final). The tab shows its steps as numbered dots: done, your turn, not yet. This replaces the separate
  workflow strip, so there is one bar, not two.
- **Looking and inspecting.** Clicking a tab name shows the view. Clicking a dot also opens that step in the
  right panel: what it read from Brand, the playbooks it followed, its model, what it made, the exact
  instructions it got.
- **Comments and feedback.** See Revision 4. A comment is saved and waits. One button acts on all of them.
- **One place starts work: the action slot at the top right.** It holds the next step and, when comments
  wait, "Act on N comments". "Send to agent", "Make drafts", "Start" and a per-step "Run again" are removed.
- **Approving the final cut** is the last step, a You step on the Final view.
- A workflow made from a prompt gets a view for each step when it is drafted. A step with no view shows under
  Edit.

## Revision 4: feedback, new brands, naming assets

Where this section and another differ, this section wins.

### Feedback in Studio

The owner: "The user writes a comment, saves it. Nothing should happen immediately, but the agent should
acknowledge it as saved. The user may have multiple comments so the agent shouldn't start working until all
feedback is in. Then the user should have a button to have the agent act on the feedback."

The right panel has two tabs: **Feedback** and **Step**. Feedback lists every comment on the piece, across
all four views.

| State | What the person sees |
| --- | --- |
| Just saved | The comment, tagged Saved, with a line from the agent: "Saved. I have 1 comment from you now. I will not start until you ask." The button "Act on 1 comment" appears at the top right. |
| Several pending | Each comment tagged "Saved, waiting", with Edit and Delete. The count shows on the Feedback tab, on each view tab and on the button: "Act on 3 comments". A pin sits on the thing each comment is about. |
| Being acted on | The button reads "Acting on 3 comments", with Stop beside it. Each comment is tagged "Being acted on". The step that is running again pulses on its tab. A comment saved now waits for the next round. |
| Done | Each comment says what happened: **Done** with what changed and where to see it, or **No change** with the agent's reason. A summary line counts them. Finished rounds move under "Earlier rounds". |

Rules:

- **Saving never starts work and never spends an agent turn.** The acknowledgement is written by the studio
  at once, in the agent's voice, with the running count. A real agent turn here would cost money and time for
  a fixed sentence, and could tempt the agent to start.
- **One button acts on everything pending**, whatever views the comments are on. It sits in the action slot,
  beside the next step. While comments wait it is the primary button.
- **Acting is one agent turn that plans, then the step runs it picks.** The agent gets all pending comments
  together, each with what it is pinned to. It decides which steps to run again and runs each once, with every
  comment that concerns it. Paid steps still wait for an approved price.
- **Every comment gets an outcome.** The agent must close each one as done or no change, with a reason.
  Nothing is silently skipped.
- **"Ask for this step again"** on a done step adds a pending comment. There is no second way to start a rerun.
- Stop ends the round, changes nothing, and leaves the comments saved.
- **A comment that costs money (decided by the owner).** On Act, the agent does all the free work, then stops at the
  price and waits for a yes, as paid steps do today. The comment stays "Being acted on" with the price shown
  until the person approves or declines. A decline closes it as No change, with "you declined the price".
- **The current step can still be answered while comments wait (decided by the owner).** Both buttons show in the
  action slot and Act is the main one. Answering the step does not act on, change or delete the waiting
  comments. They stay saved for a later round.

Data: a comment is a `comment` doc on the piece with `view`, `target` (the card, draft or frame),
`text`, `state` (pending, acting, done), `round`, `outcome` (done or none) and `outcomeNote`.
Acting creates a `feedbackRound` on the run: the comments taken, the steps it ran again, when it finished.

### New brands

A new brand always starts from the shipped defaults, never from another brand's edits. "Copy to another
brand" on a workflow or playbook is the only way an edit moves between brands.

### Assets: one group, named by the user

The owner agreed to one Assets group "provided the user can name them". Read here as: the person names and renames
each asset. The kinds (product, place, person, brand kit, file, reference) stay fixed and work as filter chips,
not as separate rail sections.

- Every asset has a name the person owns. A pencil on the card renames it in place. The drawer title renames
  it too.
- A new file arrives with a name the studio suggests from what it shows ("Gooseneck kettle", not
  "IMG_4412.jpg"). The person accepts or changes it. Until then it is marked "needs a name" and steps cannot
  call it.
- Steps and prompts call an asset by its name. A rename is a new version. Old names stay in history, and
  links by id do not break.

## Information architecture

Sidebar after: Backlog, Schedule, **Brand**, **Workflows**, the pieces in Studio, Waiting for you, Settings.

Removed:
- **Library**, **Research** and **Records** pages. See Revisions 2 and 3.
- **Knowledge** page. Its notes move into Brand (Voice, General notes, Lessons).
- **How things get made** page. Production styles are already workflows on `feat/workflows`. The craft styles
  become **Playbooks**, a shelf inside Workflows. "Make a style from an example" becomes "New workflow from a
  prompt".

### Brand

One page, a section rail on the left, a drawer on the right for the open item.

| Section | Holds | Stored as today |
| --- | --- | --- |
| Basics | Name, website, address (optional), phone (optional), what it sells | `workspace` (address and phone are new fields) |
| Accounts | Who posts, where, follower counts, each account's voice | `account` |
| Strategy | Goal, pillars, cadence, roles. Versioned and locked | `strategy`, `proposal` |
| Voice | Rules, words to use, words to avoid, lines that sound right or wrong | `note` with `voiceKind` |
| Styles and colors | Palette, type, look notes, liked examples, links to the brand kit in Library | new `look` fields on `workspace`, `note` topics `visual` and `video`, `libraryItem` kinds `brand_kit`, `guidelines`, `style` |
| Competitors | Businesses that sell the same thing to the same buyers | `peer` kind `competitor` |
| Creators to emulate | Influencers whose structure is worth borrowing | `peer` kind `creator`, `inUse` |
| Content types and formats | Post types wanted and how many, plus formats learned from real posts | `workspace.postTypes`, `typeAsks`, `recipe` |
| General notes | Facts, taste, process, anything else the AI should know | `note` topics `facts`, `taste`, `process`, `other` |
| Lessons | Why ideas were turned down, what campaigns taught | `concept` decline reasons, `note` with `conceptId`, process notes from campaigns |
| Preferences | Spending limit, who schedules, removed competitors and creators | `workspace.budget`, `scheduling`, `droppedPeers` |

Every item shows, on its row: what it says, its **source**, its version. The drawer adds: edit, **where it came
from** (who or which workflow run, when, from which link), **used by** (the workflow steps that call its kind),
and **history** with Restore on each past version.

Adding an item, on every section: type it, paste a link or drop a file, or "Have an agent find it", which names
the research workflow it will run (Find competitors, Learn the voice, Read the website). Anything an agent saves
after reading the web waits for the user's OK, in place, as today.

### Workflows

Five shelves:
- **Setup**: "Set up a brand" and "Fill what is missing". See Revision 2.
- **Making**: from a kept idea to a finished piece.
- **Research**: jobs that find things out and add to Brand.
- **Upkeep**: small jobs that are hidden prompts behind buttons today (sheet views, describe a sheet, check a
  sheet, sheets from the website, name the notes, check a piece against the brand).
- **Playbooks**: shared how-to that many steps read, written once. These are today's craft playbooks (photographs,
  video clips, multi-shot, UGC, real photo, motion, carousels, writing, text posts, humanizer, fresh eyes,
  sheets), plus texts that are hidden in code today: "What every agent is told" and "How each place gets made".

Every card says **Default** (ships with the studio) or **Yours** (this brand's version, with its number and what
it came from), lists the brand knowledge it reads, and flags **Default updated** when the studio ships a newer
default than the one a version was made from.

A workflow opens on the canvas from `feat/workflows`. Each node now shows the knowledge it reads and what it adds
back. The step panel holds, in this order:
1. **Reads from Brand**: knowledge chips. Click one for the popover: the content as it stands, where it came
   from, how the step reads it, Open in Brand, History.
2. **Follows these playbooks**: playbook chips, same popover.
3. **Instructions**: plain words with the same chips inline in place of tool names. "See exactly what the agent
   gets" shows the filled text, tool names included.
4. **Model and effort**: "Your default" or a model set for this step.
5. **Adds to**: what the step writes, and where it lands (Brand, Research, Backlog, Studio).
6. Step history, and Reset this step to default.

The top bar holds the workflow's own History, Reset to default and Run.

**New workflow from a prompt**: a prompt, attached videos, pictures and links, suggested brand knowledge to call,
a default to start from, and who drafts it. The agent studies the examples the way research reads a post, then
shows a draft: what it took from the examples, and each step marked same, changed or new. Nothing is saved until
the user says so. It can save the learned format to Brand in the same go.

### Studio

See "Studio, revised" in Revision 3. The four views stay and each tab carries its workflow steps.

## Inventory: where everything lives today, and where it goes

Nothing in the right column is hidden.

### Knowledge and preferences

| Today | Where | Seen by the user today? | Goes to |
| --- | --- | --- | --- |
| Name, website, about | `workspace`, Brand page | Yes | Brand, Basics |
| Address, phone | Nowhere | No | Brand, Basics (new, optional) |
| Accounts and their voice | `account`, Brand page | Yes | Brand, Accounts |
| Strategy and proposals | `strategy`, `proposal`, Brand page | Yes | Brand, Strategy |
| Voice notes | `note.voiceKind`, Brand page and Knowledge page | Yes, in two places | Brand, Voice |
| Other notes (facts, taste, look, video, process) | `note.topic`, Knowledge page | Yes, with no link to what reads them | Brand, General notes and Styles and colors |
| Notes waiting for OK | `note.proposed`, `suggestion` | Yes | Brand, in place and in the bar at the top |
| Competitors and creators | `peer`, Brand page | Yes | Brand, Competitors and Creators to emulate |
| Removed competitors and creators | `workspace.droppedPeers` | No | Brand, Preferences, Never cite |
| Post types wanted, counts and asks | `workspace.postTypes`, `typeAsks` | Only inside the Generate ideas form | Brand, Content types and formats |
| Learned formats | `recipe` | Only on Research and idea cards | Brand, Content types and formats |
| Why ideas were turned down | `concept` reasons, `note.conceptId` | Only on each old idea | Brand, Lessons |
| Campaign lessons | `note` topic `process` | Mixed into Knowledge | Brand, Lessons |
| Brand kit, guidelines, saved style, voice sample | `libraryItem` | Yes, in Library | Brand, Assets. Styles and colors links to them |
| Character, product and place sheets, references | `libraryItem` | Yes, in Library | Brand, Assets |
| Sources read | `capture` | Yes, in Research | Brand, Sources read. Callable from steps as "Sources read" |
| What was sent, approved, turned down, posted | `record` | Yes, in Records | Backlog, Records tab. Also on each piece |
| Spending limit, who schedules | `workspace.budget`, `scheduling` | Yes | Brand, Preferences |
| Text limits per platform (fold, length) | `TEXT_RULES` in `shared/src/posts.ts` | No | A playbook, "Text limits by platform", read by text steps |

### Styles, prompts and rules

| Today | Where | Seen today? | Goes to |
| --- | --- | --- | --- |
| Production styles (voiceover, demo, reaction, UGC, screen in hand) | `shared/src/playbooks.ts`, How things get made | Yes | Making workflows (done on `feat/workflows`) |
| Craft styles (images, video, multi-shot, motion, carousels, writing, text posts, humanizer, fresh eyes, sheets, real photo) | `shared/src/playbooks.ts`, How things get made | Yes | Workflows, Playbooks |
| Make a style from an example | Button on How things get made | Yes | New workflow from a prompt |
| What every agent is told | `server/src/mcp/instructions.ts` | No | Playbook "What every agent is told", read by every step |
| Board, draft and media prompts | `server/src/ops/studio.ts`, `versions.ts` | No | Step instructions (done on `feat/workflows`) |
| Making rules | `MAKING_RULES` in `server/src/ops/versions.ts` | No | Playbook "How each place gets made" |
| Fresh eyes prompt | `lookTask` in `server/src/ops/review.ts` | No | Check step instructions |
| Screen shot prompts, patch prompts | `server/src/ops/screen.ts`, `versions.ts` | No | Making workflows (done on `feat/workflows`) |
| Research prompts | `web/src/lib/tasks.ts`, `server/src/ops/runs.ts` | No | Research workflows (done on `feat/workflows`) |
| Sheet jobs | `makeViews`, `describeSheet`, `checkSheet`, `sheetsFromSite` in `web/src/lib/tasks.ts` | No | Upkeep workflows |
| Note titles prompt | `server/src/agents/titles.ts` | No | Upkeep workflow "Name the notes" |
| Video reading limits, web safety line, page drawing rules | `VIDEO_LIMITS`, `FROM_THE_WEB` in `research.ts`, `CONTRACT` in `versions.ts` | No | Playbooks. The safety lines are the locked playbook "Safety rules" |
| Flagged phrases | Parsed from the writing playbook by `shared/src/tells.ts` | Partly | Stays driven by the Writing playbook. The playbook says so |

### Model choices

| Today | Where | Seen today? | Goes to |
| --- | --- | --- | --- |
| Model and effort per chat | Picker in each agent pane, saved per thread | Yes, per chat | Stays for chat. Steps get their own setting |
| Default model per agent | `prefs.choice` | On Agents, partly | Agents page: "Your default" for steps, stated plainly |
| Who does the fresh-eyes check | `useReader` in `web/src/lib/ask.ts` | No | Check step: Model set to "Your choice for checks", which follows the brand's choice under Brand, Preferences. See "Slice 9: who checks" |
| Note titles pick their own model | `TitleWriter` in `titles.ts` | No | The "Name the notes" step's Model |
| What a run used | `message.use` | In chat only | On every done step in Studio and on the run canvas |

## Data model

### Knowledge stays in its own doc kinds

No single "knowledge" table. The kinds above already exist, are validated, and the store already keeps up to 100
past versions of every doc (`history` table in `server/src/store/store.ts`). What is missing is a common way to
name, show and trace them. Add `shared/src/knowledge.ts`:

```
KnowledgeKind = {
  key: string          // 'strategy', 'voice', 'competitors', 'creators', 'formats', 'types', 'notes',
                       // 'lessons', 'never-cite', 'basics', 'accounts', 'look', 'sources', 'sheets'
  name: string         // "Creators to emulate"
  section: string      // where it lives: 'brand:creators', 'research:sources', 'library'
  read(store, workspaceId): { items: Array<{ id, rev, title, text }>, summary: string }
  tools: string[]      // what the agent calls to read it: ['peer_list']
}
```

- A step's instructions call a kind as `{brand.creators}`. The runner fills it with the words the agent needs
  (the tool to call, or the content itself for short kinds) using `fill.ts` from `feat/workflows`.
- The same registry renders the chip, the popover and the Brand section, and answers "used by" by scanning the
  workflows in force for the key.

### Where it came from

Add one optional field to every knowledge doc kind (`note`, `peer`, `recipe`, `account`, `strategy`,
`libraryItem`) and per field on `workspace`:

```
origin: {
  by: 'you' | 'agent' | 'studio'
  how: 'typed' | 'link' | 'file' | 'website' | 'workflow' | 'declined-idea' | 'feedback'
  runId?: string, stepId?: string      // the workflow run and step that saved it
  url?: string                         // the page or post it was read from
  model?: string
}
```

Ops that save knowledge fill it from their context. Today's `note.source` text, `threadId` and `fromWeb` map onto
it, so old docs still show a source.

### History and restore

- Read: `doc_history` (new op, read only) returns the store's past versions of one doc with who and when.
- Restore: `doc_restore` (person only) writes a past version back as a new version. Nothing is deleted.
- The strategy keeps its own version numbers and lock on top of this.
- Turning an item off keeps it and its history (`note.active` exists; add the same to `peer` and `recipe`).

### Workflows and playbooks

From `feat/workflows`, with these changes to `Step`:

```
reads: string[]        // knowledge keys the step calls. Replaces tool names in the words.
playbooks: string[]       // was `uses`: playbook keys
writes: Array<{ what: string; to: string }>   // shown as "Adds to"
model: { provider: string; model: string; effort: string } | 'other-agent' | null   // null: your default
```

- `playbook` stays the playbook: same doc kind, ops and name. The locked safety rules are a default playbook
  with `locked: true`, which the store refuses to overwrite and a step cannot drop. Production presets that became
  workflows stop being playbooks.
- A run records what each step really read: `states[stepId].read = [{ key, ids: [{ id, rev }] }]` and
  `used = { provider, model, effort }`. Studio shows this, and compares revs to flag "changed since".

### Versioning and defaults

- **Defaults ship as data in code** (`shared/src/workflows.ts`, `shared/src/playbooks.ts`), each with a rev from
  a fingerprint of its content. They are never written to and never removed.
- **Editing a default makes your version**: a doc scoped to the brand with `from: { key, rev }`. There is no
  separate clone step. The doc's store history is its version list.
- **Reset to default** writes a new version equal to the current default. The old versions stay in history.
  Reset works on a whole workflow, on one step and on a playbook.
- **Use the default again** is always on the history list.
- **Default updated**: shown when the default's rev differs from `from.rev`. The user can see what changed and
  take it or keep theirs.
- **Scope**: a change is for this brand only. "Copy to another brand" writes a new doc in the other brand
  with the same content and `from`, and its own history.
- Agent edits stay proposals the user accepts or turns down, as on `feat/workflows`.

## Reused from `feat/workflows`

Keep as is: the runner (`server/src/workflows/runner.ts`), the five step kinds, runs and their copy of the steps,
`fill.ts` placeholders, the built-in workflows data, proposals and their diff, the canvas (`Flow.tsx`,
`layout.ts`, `camera.ts`), the run page, `StartRun`, live step state, and the tests.

Change:
- `Step.uses` splits into `reads` and `playbooks`. Instructions swap tool names for `{brand.*}` calls.
- `StepPanel.tsx` gets the six blocks above.
- `Workflows.tsx` goes from two shelves to four, with Default and Yours in place of "Built in" and "Make a
  version".
- `RunStrip.tsx` folds into the stage tabs in `StudioHead.tsx`: each tab shows its steps as dots. The four
  views and comments stay as they are. The two start buttons go.
- Long one-step research workflows that read as several steps are split (Generate ideas becomes Find who to
  learn from, Find what is working, Find and pitch ideas, Keep ideas). One step is one agent turn, so the
  knowledge each turn reads is clear. This costs a few more turns per run.

Drop: the How things get made page, the Knowledge page, "Make a version".

## Build slices

Each slice ends with tests, typecheck and `node work/check.mjs` passing. Any in-app AI test uses Sonnet on Low.

1. **Knowledge registry and source**: `shared/src/knowledge.ts`, the `origin` field and its backfill,
   `doc_history`, `doc_restore`, address and phone and look fields on `workspace`. No UI change yet.
2. **Brand page**: the grouped rail, all thirteen sections, the item drawer (edit, source, used by, history,
   restore), the three ways to add, the add anything box, the meter, waiting for OK in place. Assets and
   Sources read reuse the Library and Research views inside Brand. Remove the Knowledge, Library and Research
   pages and redirect their routes. Records becomes a tab on the Backlog. Backup and Agents become Settings.
3. **Steps call knowledge**: `reads`, `playbooks`, `writes`, `model` on `Step`. Rewrite the default instructions to
   use `{brand.*}`. Chips and the popover in the step panel and on canvas nodes. Runs record what was read and
   which model ran.
4. **Workflows page**: five shelves, Default and Yours, edit in place, history, reset (workflow, step, playbook),
   Default updated. Playbooks shelf. Hidden texts become playbooks and upkeep workflows. Remove How things get made.
5. **New workflow from a prompt**: the form, attachments, the drafting workflow, the draft view, save.
6. **Studio**: step dots on the four view tabs, the step panel with what it read, one current-step button.
   The stage tabs stay and carry the step dots (`Step.view`). Remove the start buttons. Feedback: comments
   save and wait, the Feedback tab, "Act on N comments", the round, and an outcome on every comment.
   Assets get the rename control and the suggested name on new files (with slice 2 if it lands first).
7. **Setup**: the default workflows "Set up a brand" and "Fill what is missing", the setup screen (steps,
   step detail, the brand so far), the "Add what you know" tray and its routing, the single review step.
   Replaces the Welcome form and the New brand modal. Uses `workspace.setupStep`.
8. **Proof**: a new brand set up from a name and a website on Sonnet Low, once with nothing added and once
   with a competitor, a creator and a video added mid-run. Then a research run and a making run, with
   screenshots of a step's knowledge popover, a restore, a reset to default, and a workflow made from a prompt.

Slices 1 and 2 do not depend on `feat/workflows`. Slices 3 to 7 need it merged into this branch first.

## Not in this

- Scheduling and posting.
- Running steps in parallel.
- Sharing a workflow between studios (export and import).
- Changing how sheets, sources or records are stored. Only their pages move.

## Questions for the owner

Answered so far: Playbooks is the shelf name. Safety rules are visible and locked. An edit is for this brand
only, with Copy to another brand. Studio keeps its four views. Setup review is one pass. Records is a tab on
the Backlog. Open questions are in the report that came with this revision.


## Build notes: details decided while building

Where the design left a detail open, this is what was built. Each line is a choice, not a change to a decision above.

### Slice 1 and 2: knowledge, sources, history, the Brand page

- **One registry.** `shared/src/knowledge.ts` names every kind of brand knowledge, the section of Brand it lives in, how a step calls it and how it is read. The Brand page, the chips on a step and "used by" all read it. Nothing is stored twice: knowledge stays in the records that already held it.
- **Sources on old records.** A record saved before sources were kept gets its source worked out from what it already holds (who created it, the thread it was saved from, whether an agent had read the web). Nothing is rewritten.
- **Versions.** The number on a row and in the drawer is the record's own revision. History lists only the versions that read differently, so a save that changed nothing a person can see does not show. Restore writes the old version back as a new one.
- **Parts of the workspace record.** Basics, colors and type, content types wanted, never cite and preferences are fields of the brand's own record. Each has its own history and its own restore, which puts back only those fields.
- **Turn off.** Competitors, creators and formats gained an on or off switch, like notes. Off means kept, with history, and read by no step.
- **Routes.** `#/brand/<section>` stands at a section and `#/brand/<id>` opens that item's drawer. Old links land where the thing lives now: `#/library` at Assets, `#/research` at Sources read, `#/knowledge` at General notes (a link to one note opens that note), `#/records` at the Records tab of the Backlog, `#/agents` and `#/backup` at Settings. A sheet, a source and a format keep their own full pages, opened from the drawer.
- **Add anything.** Until the setup slice gives it an agent, the box files by what it is given: a link is read as a source, a picture is kept as an unnamed asset, any other file is read as a source, and words become a general note. Each says where it went, and a note can be moved from its drawer.
- **Formats are never typed.** A format still needs three real posts, so the Add button on Content types and formats offers the types wanted and the workflow Learn a format, not a blank form.
- **Lessons typed by hand** are notes marked as a lesson by their source, so no stored note had to change.
- **Waiting for your OK.** Notes wait in their own section as rows. Changes an agent asks for to the brand show under the bar at the top. Changes to playbooks and workflows are decided on the Workflows page.
- **Research runs and the research starter** moved to the Research shelf of the Workflows page.
- **Class names.** The wireframe's styles are ported as `web/src/styles/bw.css`, scoped under `.bw`. A wireframe class that an older screen also used is prefixed `w-`.

### Slice 3

- A step has four new fields: `reads` (kinds of brand knowledge), `playbooks`, `writes` (what it adds and where) and `model`. The old `uses` list is still read, so a workflow saved before this keeps its playbooks.
- A call to brand knowledge is written `{brand.voice}` in a step's words. When the step runs, the call becomes the plain words that tell the agent which tool reads it. A kind listed on the step but never called in its words is added as one line, "Also read from Brand before you start", so a chip is never a claim the agent was not given.
- Generate ideas is now four steps: find who to learn from, find what is working, pitch ideas, keep ideas. The three agent steps run one after the other on the same thread. The research record on the Backlog follows the run from turn to turn and ends with the last one.
- One function, `stepMessage`, builds the whole message a step sends. The runner sends it and the step panel shows it under "See exactly what the agent gets", so the two cannot drift apart. In the panel, words in braces stand for what is filled in when it runs.
- A run keeps, on each step, the id and version of every record the step read, the version of each playbook it followed, and the agent, model and effort that ran it. A chip turns amber when what it read has changed since.
- Model and effort on a step: "Your default", "Your choice for checks" (the agent the person chose for this brand's checks, used by the fresh look; see "Slice 9: who checks"), or a set agent, model and effort. A model set on a step never becomes the person's default.
- Instructions are edited as plain text with the calls written out, then shown again with chips. This is simpler and safer than chips inside an editable box. "Put one in where the cursor is" adds a call.
- The canvas stays the app's own pan and zoom canvas. Each node gained its "Reads" chips (three, then a count) and its "Adds to" lines.

### Slice 4: the Workflows page

- Workflows has five shelves as tabs: Setup, Making, Research, Upkeep and Playbooks. The address keeps the shelf (`#/workflows/upkeep`). Each card says Default or Yours, how many steps, the brand knowledge it reads and where its version came from.
- There is no copy step. A workflow is changed in place: saving a default writes this brand's own version under the same key, with the default it was made from. The top bar shows Default or "Yours vN, this brand only", Copy to another brand, History, Reset to default and Run.
- Reset to default writes a new version equal to the default, so earlier versions stay in History and can be restored. History always lists the default with "Use again". A version that ends up the same as the default reads as Default again.
- A step that differs from the default is tagged "Changed from default". Its panel has Step history (each save that changed that step, shown as words, with "Put back") and "Reset this step to default". Putting a step back changes it on the page; Save keeps it.
- When the studio ships a newer default than the one a version was made from, the card and the page say "Default updated". The person sees what changed and takes the new default or keeps theirs.
- An agent can propose a change to a default. It waits on the canvas; accepting it makes the brand's version.
- Hidden texts are now playbooks: "What every agent is told", "Safety rules" (locked), "Text limits by platform", "Reading a video" and "Drawing a page" (locked, because the studio's renderer depends on it). The two that go with every agent step show as chips on every agent step and cannot be taken off.
- Text limits are read from their playbook. A line that no longer reads as a limit falls back to the studio's number, so a typo cannot remove a limit.
- Sheet jobs, naming notes and checking a piece against the brand are upkeep workflows. The buttons that used to send fixed words now start these workflows, so their words can be read and changed.
- A playbook has its own page (`#/playbook/<key>`): Default, Yours or Locked, the steps that follow it, Edit, Reset to default, Copy to another brand, and every earlier version. An edit is for this brand only. Playbooks saved for every brand before this keep working.
- How things get made is removed. Its old addresses (`#/how`, `#/how/<key>`, `#/style/<key>`, `#/library/how-<key>`) redirect to the Playbooks shelf or the playbook. A playbook's agent thread keeps its old place name (`style:<key>`), so earlier threads stay with it.
- "Make a style from an example" is replaced by New workflow (slice 5). An agent asked on a playbook's page can still write a new playbook.
- Making workflows have no Run button on their page: they run on a piece, in Studio.

### Slice 5: new workflow from a prompt

- New workflow (`#/workflows/new`) has the form on the left and the draft on the right: what it should make, files and links to show, the brand knowledge to use (suggested from the words and from the workflow it starts from, and changeable), a workflow to start from or a blank one, and who drafts it.
- Drafting is itself a default workflow on the Upkeep shelf, "Draft a workflow from a prompt", with two steps: Study what was shown, then Draft the steps. Its words, playbooks and model can be read and changed like any other.
- The agent saves the draft with `workflow_draft`. A draft is a workflow doc with `draft: true`. It is on no shelf, cannot be run, and holds `learned`: what the agent took from what was shown.
- The draft view shows what the agent took, then every step marked Changed or New against the workflow it started from, with the steps taken out named. Save workflow puts it in force as this brand's own. Edit steps first opens it on the canvas, still a draft. Throw away removes it.
- "Also save what it learned" saves those lines as one note in Brand, General notes. A Format in Brand needs three real posts from two accounts, read and compared, so what is learned from a prompt is kept as a note, not as a format.
- A making workflow made this way is chosen for a piece from the piece's workflow menu in Studio.


### Slice 6: Studio steps and feedback

- **One bar.** The workflow strip is gone. The four view tabs carry the steps as numbered dots: done, your turn, working, not yet. The Edit tab shows only when the workflow has a step on it or a draft has an edit, so a text post has three tabs.
- **A view can always be opened.** A view with nothing on it yet says what will land there and lists the steps that fill it. It gives way to the real view as soon as something lands.
- **A piece made before runs** has no step states. What is already on a view says its steps are done, so the next step is the first one whose view is still empty. Nothing stored was changed.
- **The right pane** has three tabs: Feedback, Step and Piece. Piece is the detail the pane showed before, kept as it was.
- **The action slot** holds "Act on N comments" while comments or board changes wait, and the step that comes next. An agent step reads "Next: title" and runs it. A step that waits for the person reads "Your turn: title" and opens its view and the Step tab. A pick step is answered from the slot for the draft on screen ("Pick draft A"). Send to agent, Make drafts, New draft, Make again and Start are removed. Recordings and "Write it myself" for an article stay, because no agent runs for them.
- **A run still moves on by itself after a step**, as runs did before: it stops at the next step that waits for the person. That is how the default workflows are written, and each can be changed.
- **Saving a comment** is `comment_save`. It spends no agent turn. The studio writes the line back in the agent's voice with the running count. A pending comment can be edited or deleted. A closed one can be added to, and then it waits again.
- **Board changes count as feedback.** A sticky added or a card reworded is kept at once and goes to the agent with the comments when Act is pressed. With no comments the button reads "Act on N board changes". Ctrl+S no longer sends anything.
- **Act is one planning turn, then the steps.** `feedback_act` hands the agent every pending comment and board change. The agent answers with `feedback_plan`: the steps to do again, each with the comments that concern it. The studio then does each step once, in a turn of its own, with the step's own instructions and its comments after them. The agent closes every comment with `comment_outcome`, done or no change, with a reason. A comment left open when the round ends is closed for it as no change, saying so, unless a price is waiting on it.
- **A step done again for feedback does not start the steps after it.** The run goes back to where it was.
- **Rounds are kept on the piece, not the run** (`project.rounds`), because a piece can be told to follow another workflow and start a new run, and its feedback history must stay.
- **Stop** (`feedback_stop`) stops the turn, marks the round stopped and puts its open comments back to waiting.
- **"Ask for this step again"** on a done agent step saves a comment tied to that step. Nothing runs until Act.
- **Comments made before this** have no state. They show under "Before comments waited" with the agent's last reply, and keep working as they did.
- **Asset names.** The rename control was built in slice 1. New here: the default workflow "Name a new file" (Upkeep shelf). When a picture is added without a name, it runs once and suggests a name from what the picture shows. The suggestion waits on the asset as "suggested from what it shows", the asset stays "needs a name", and the person accepts it or types another. With no agent connected the file name is offered instead, as before.
- **Open detail.** A "notes" step on a text post asks the person to answer on the board and send it. It is answered in the Step tab in a few words. Board changes made for it still show as waiting until Act is pressed.

### Slice 7: setup

- **Two defaults on the Setup shelf.** "Set up a brand" has the eleven steps of the table above. "Fill what is missing" runs the same six research steps and the review, each told to change nothing where Brand is already filled and fresh. Both are ordinary workflows: every step, playbook and model can be read, changed, rolled back and reset.
- **Steps 2 to 7 and 9 are agent steps with their own words**, not calls to the research workflows, because each has to start from what the person added ("They come first") and fill up to a target around it. Step 7 also saves a format when three posts share a shape. Step 11 runs the workflow Generate ideas.
- **Step 1 is the form.** `setup_start` makes the brand from a name and a website, starts the run and answers step 1 with them. A brand that is already here can be set up the same way from the Setup page. With no agent connected the brand is still made, and Setup waits to be started.
- **No website.** The site step then finds the business by name and uses only pages that are clearly its own, or says what it needs.
- **The setup screen** is `#/setup`: the steps, the open step (what it found, what it said, what it fills in Brand, how it does it, the brand so far) and the tray. `#/setup/new` is the same screen with step 1 open, and replaces the Welcome form and the New brand modal. A Setup row shows in the rail while a brand is being set up.
- **The tray saves first, then routes.** Each thing is saved to Brand at once with the person as its source (a competitor or creator, a post read as a source, a file as an asset or a source, a note). Then `setup_add` hands it to its step. Not run yet: the step's words name it and it comes first. Running: the run is told in its own thread. Done: it is read on its own (Read a peer's posts, or Break down a source) and what that finds joins the review. A note needs no step: every later step reads Brand.
- **What was added shows where it went**: "Waiting for step 6", "Step 5 started from it", "Handed to step 5 while it ran", "Read on its own".
- **One review.** Step 8 lists what the setup steps made, and what the things added late turned up. Things the person added are not listed: they are theirs. Keep leaves it in Brand. No turns a competitor, creator or format off, discards a suggested note, and removes a sheet, source or account. All of it stays in history. "Keep the other N and go on" ends the pass (`setup_reviewed`).
- **Before the review**, the only steps left are the strategy, the lock and first ideas, so nothing found on the web is used until the person has looked.
- **One review, and account voices come later.** Setup has a single review at the end. The voice step runs before the accounts are approved, so each account's own voice is written afterwards by "Fill what is missing".
- **`workspace.setupStep`** is written only when setup starts (researching) and when it is done (ready). Where setup stands in between is read from the run. Topping up with "Fill what is missing" does not change it. The brand is left alone mid-run on purpose: see the next point.
- **Brands made before this** keep working. Their setup step stays as stored, and Setup can be run for them from `#/setup` at any time.

### Slice 8: what the proof runs changed

Found by setting up two real brands on Sonnet, effort Low, and fixed in the same branch.

- **Changes that wait for an OK are part of the review.** An agent that has read the web cannot change the basics or an account by itself: it asks, as everywhere else in the studio. Setup does not get around that. The review step lists those asks first, each with Yes and No, above what was found.
- **Two asks about the same brand both hold.** A change to a brand's details names the fields it sets. Saying yes to it still works when the brand changed elsewhere since it was asked, so long as those fields are as they were. Before, the second of two asks always failed and had to be asked again.
- **The voice step runs before the accounts are approved**, so it saves the voice rules but cannot write an account's own voice yet. "Fill what is missing" picks that up afterwards. Moving the review earlier would mean two review passes, so it stays as one. This is settled: setup keeps one review, and account voices come later through "Fill what is missing".
- **"Keep the other N and go on" keeps the notes.** A note read on the web counts only once it is kept, so going on keeps each one still waiting. A dropped thing keeps its name in the review.
- **The review puts what matters first**: notes, assets, competitors, creators and formats, then the posts and pages that were read, folded away, since there are many.
- **A command an agent wants to run asks on the setup step**, not only in the chat, so setup never waits where nobody is looking. The site step is told to read the stylesheet with the web reader and to run a command only if nothing else can.
- **Run on a setup workflow opens the setup screen**, from the workflow page and from "Fill what is missing" on Brand, so the tray is there while it runs.
- **Colors and type both read is a filled look** on the Brand meter.
- **A piece can follow its workflow as it is now.** A run follows its steps as they were when it started, so changing a workflow does not change a run already going. Once that run has stopped, the workflow menu in the Studio offers "Follow it as it is now" when the workflow has changed since: the next step starts a new run, and the old run and what it made are kept (`piece_restart`).
- **A draft that asks for recordings takes those first.** The one action is then "Next: Recordings". "Pick draft" shows once they are in, because picking starts the making.
- **The default "Fresh eyes" check asked a different agent** from the one that made the work whenever two were connected. That sent work to an agent the person had not picked, so it was replaced: see "Slice 9: who checks".
- **For anyone working on the studio:** `pnpm dev` restarts the server when a file under `server/src` or `shared/src` is read on Windows, which stops running agent turns. Run `pnpm start` for a long run.

### Slice 9: who checks

The owner's words: "some users will have more than one harness, others won't. Just let them choose".

- **Which agent does a check is the person's choice, kept on the brand** as `workspace.checkBy`: empty (not chosen yet), `same` (the agent that made the work), or the id of a connected agent. Nothing goes to a second agent unless the person picked that agent.
- **One agent connected: nothing to choose.** The same agent checks, in a fresh thread that has seen none of the making. The choice is not shown.
- **Two or more connected: the choice is offered plainly.** It is asked the first time it matters (before the first check from the Studio's action button, before a fresh look from the checks panel, and in the Run popover of a workflow that has such a step), it is under Brand, Preferences, and it is on the step's "Model and effort". Until the person chooses, the default agent checks.
- **The step setting is now "Your choice for checks".** It is stored as before (`other-agent`), so the shipped "Fresh eyes" step, every brand's own copy of a workflow and every run already started follow the brand's choice with no change to their data. A run reads the choice when its check starts, so taking a choice back also holds for runs that are part way through.
- **Strict by design.** A check goes to the chosen agent only while it is connected and did not make the work itself. Otherwise the maker's agent checks. The studio never picks some other agent in its place.
- **Only the person can change it.** An agent that tries to set `checkBy` is refused.
- **A step can still name one agent** under "Or set one". That is also the person's own pick, for that step.
