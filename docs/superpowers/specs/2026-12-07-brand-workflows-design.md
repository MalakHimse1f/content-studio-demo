# Brand, Workflows and Studio: one place for what we know, one place for how we make it

Status: stage 1, wireframes and questions. Nothing here is built yet.
Branch: `feat/brand-workflows`
Wireframes: `docs/wireframes/2026-12-07-brand-workflows.html` (open the file, no server needed)
Builds on: `feat/workflows` (draft PR #4) and its spec `docs/superpowers/specs/2026-12-07-workflows-design.md`

## Why

Lane's verdict on the first attempt at workflows: "we're on exactly the right path, but we can consolidate and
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
- Nothing is invisible and nothing is hardcoded. Every text an agent gets is a step instruction, a guide or a
  piece of brand knowledge, and each of those can be read, changed, rolled back and reset to the shipped default.

## Information architecture

Sidebar after: Backlog, Schedule, Research, Library, **Brand**, **Workflows**, the pieces in Studio, Waiting for
you, Records, Backup, Agents.

Removed:
- **Knowledge** page. Its notes move into Brand (Voice, General notes, Lessons).
- **How things get made** page. Production styles are already workflows on `feat/workflows`. The craft styles
  become **Guides**, a shelf inside Workflows. "Make a style from an example" becomes "New workflow from a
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

Four shelves:
- **Making**: from a kept idea to a finished piece.
- **Research**: jobs that find things out and add to Brand.
- **Upkeep**: small jobs that are hidden prompts behind buttons today (sheet views, describe a sheet, check a
  sheet, sheets from the website, name the notes, check a piece against the brand).
- **Guides**: shared how-to that many steps read, written once. These are today's craft playbooks (photographs,
  video clips, multi-shot, UGC, real photo, motion, carousels, writing, text posts, humanizer, fresh eyes,
  sheets), plus texts that are hidden in code today: "What every agent is told" and "How each place gets made".

Every card says **Default** (ships with the studio) or **Yours** (this brand's version, with its number and what
it came from), lists the brand knowledge it reads, and flags **Default updated** when the studio ships a newer
default than the one a version was made from.

A workflow opens on the canvas from `feat/workflows`. Each node now shows the knowledge it reads and what it adds
back. The step panel holds, in this order:
1. **Reads from Brand**: knowledge chips. Click one for the popover: the content as it stands, where it came
   from, how the step reads it, Open in Brand, History.
2. **Follows these guides**: guide chips, same popover.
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

One strip of steps. The Board, Drafts, Edit and Final tabs go away, and so do the separate Make drafts, Send to
agent and Start buttons.

- The strip lists the workflow's steps grouped under their stage names (Board, Drafts, Media, Final). The stage
  names are labels, not tabs.
- Clicking a step shows that step's part of the canvas (a board step shows the board, a drafts step the drafts)
  and its panel on the right.
- A done step's panel: when it ran, which model, **what it read** (knowledge chips, as read at that time, marked
  if the knowledge changed since), the guides it followed, what it made, the exact instructions it got, Run
  again and Run from here.
- A waiting step's panel is the ask. The one button at the top right is always the current step.
- The pill at the left of the strip names the workflow and version the piece runs on, and opens it.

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
| Brand kit, guidelines, saved style, voice sample | `libraryItem` | Yes, in Library | Stay in Library. Brand, Styles and colors links to them |
| Sources read | `capture` | Yes, in Research | Stay in Research. Callable from steps as "Sources read" |
| Spending limit, who schedules | `workspace.budget`, `scheduling` | Yes | Brand, Preferences |
| Text limits per platform (fold, length) | `TEXT_RULES` in `shared/src/posts.ts` | No | A guide, "Text limits by platform", read by text steps |

### Styles, prompts and rules

| Today | Where | Seen today? | Goes to |
| --- | --- | --- | --- |
| Production styles (voiceover, demo, reaction, UGC, screen in hand) | `shared/src/playbooks.ts`, How things get made | Yes | Making workflows (done on `feat/workflows`) |
| Craft styles (images, video, multi-shot, motion, carousels, writing, text posts, humanizer, fresh eyes, sheets, real photo) | `shared/src/playbooks.ts`, How things get made | Yes | Workflows, Guides |
| Make a style from an example | Button on How things get made | Yes | New workflow from a prompt |
| What every agent is told | `server/src/mcp/instructions.ts` | No | Guide "What every agent is told", read by every step |
| Board, draft and media prompts | `server/src/ops/studio.ts`, `versions.ts` | No | Step instructions (done on `feat/workflows`) |
| Making rules | `MAKING_RULES` in `server/src/ops/versions.ts` | No | Guide "How each place gets made" |
| Fresh eyes prompt | `lookTask` in `server/src/ops/review.ts` | No | Check step instructions |
| Screen shot prompts, patch prompts | `server/src/ops/screen.ts`, `versions.ts` | No | Making workflows (done on `feat/workflows`) |
| Research prompts | `web/src/lib/tasks.ts`, `server/src/ops/runs.ts` | No | Research workflows (done on `feat/workflows`) |
| Sheet jobs | `makeViews`, `describeSheet`, `checkSheet`, `sheetsFromSite` in `web/src/lib/tasks.ts` | No | Upkeep workflows |
| Note titles prompt | `server/src/agents/titles.ts` | No | Upkeep workflow "Name the notes" |
| Video reading limits, web safety line, page drawing rules | `VIDEO_LIMITS`, `FROM_THE_WEB` in `research.ts`, `CONTRACT` in `versions.ts` | No | Guides. The safety lines are shown and locked (question 2) |
| Flagged phrases | Parsed from the writing playbook by `shared/src/tells.ts` | Partly | Stays driven by the Writing guide. The guide says so |

### Model choices

| Today | Where | Seen today? | Goes to |
| --- | --- | --- | --- |
| Model and effort per chat | Picker in each agent pane, saved per thread | Yes, per chat | Stays for chat. Steps get their own setting |
| Default model per agent | `prefs.choice` | On Agents, partly | Agents page: "Your default" for steps, stated plainly |
| Fresh eyes picks a different agent than the maker | `useReader` in `web/src/lib/ask.ts` | No | Check step: Model set to "A different agent than the step before" |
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

### Workflows and guides

From `feat/workflows`, with these changes to `Step`:

```
reads: string[]        // knowledge keys the step calls. Replaces tool names in the words.
guides: string[]       // was `uses`: guide keys
writes: Array<{ what: string; to: string }>   // shown as "Adds to"
model: { provider: string; model: string; effort: string } | 'other-agent' | null   // null: your default
```

- `playbook` becomes the guide. Same doc kind and ops, new name in the UI. Production presets that became
  workflows stop being guides.
- A run records what each step really read: `states[stepId].read = [{ key, ids: [{ id, rev }] }]` and
  `used = { provider, model, effort }`. Studio shows this, and compares revs to flag "changed since".

### Versioning and defaults

- **Defaults ship as data in code** (`shared/src/workflows.ts`, `shared/src/playbooks.ts`), each with a rev from
  a fingerprint of its content. They are never written to and never removed.
- **Editing a default makes your version**: a doc scoped to the brand with `from: { key, rev }`. There is no
  separate clone step. The doc's store history is its version list.
- **Reset to default** writes a new version equal to the current default. The old versions stay in history.
  Reset works on a whole workflow, on one step and on a guide.
- **Use the default again** is always on the history list.
- **Default updated**: shown when the default's rev differs from `from.rev`. The user can see what changed and
  take it or keep theirs.
- **Scope**: a change is for this brand (question 3).
- Agent edits stay proposals the user accepts or turns down, as on `feat/workflows`.

## Reused from `feat/workflows`

Keep as is: the runner (`server/src/workflows/runner.ts`), the five step kinds, runs and their copy of the steps,
`fill.ts` placeholders, the built-in workflows data, proposals and their diff, the canvas (`Flow.tsx`,
`layout.ts`, `camera.ts`), the run page, `StartRun`, live step state, and the tests.

Change:
- `Step.uses` splits into `reads` and `guides`. Instructions swap tool names for `{brand.*}` calls.
- `StepPanel.tsx` gets the six blocks above.
- `Workflows.tsx` goes from two shelves to four, with Default and Yours in place of "Built in" and "Make a
  version".
- `RunStrip.tsx` becomes the only navigation in Studio. `StudioHead.tsx` loses the stage tabs and the two start
  buttons.
- Long one-step research workflows that read as several steps are split (Generate ideas becomes Find who to
  learn from, Find what is working, Find and pitch ideas, Keep ideas). One step is one agent turn, so the
  knowledge each turn reads is clear. This costs a few more turns per run.

Drop: the How things get made page, the Knowledge page, "Make a version".

## Build slices

Each slice ends with tests, typecheck and `node work/check.mjs` passing. Any in-app AI test uses Sonnet on Low.

1. **Knowledge registry and source**: `shared/src/knowledge.ts`, the `origin` field and its backfill,
   `doc_history`, `doc_restore`, address and phone and look fields on `workspace`. No UI change yet.
2. **Brand page**: the section rail, all eleven sections, the item drawer (edit, source, used by, history,
   restore), the three ways to add, waiting for OK in place. Remove the Knowledge page and move its routes.
3. **Steps call knowledge**: `reads`, `guides`, `writes`, `model` on `Step`. Rewrite the default instructions to
   use `{brand.*}`. Chips and the popover in the step panel and on canvas nodes. Runs record what was read and
   which model ran.
4. **Workflows page**: four shelves, Default and Yours, edit in place, history, reset (workflow, step, guide),
   Default updated. Guides shelf. Hidden texts become guides and upkeep workflows. Remove How things get made.
5. **New workflow from a prompt**: the form, attachments, the drafting workflow, the draft view, save.
6. **Studio**: the strip as the only navigation, the step panel with what it read, one current-step button.
   Remove the stage tabs and start buttons.
7. **Proof**: on each sample brand, a research run and a making run on Sonnet Low, with screenshots of a step's
   knowledge popover, a restore, a reset to default, and a workflow made from a prompt with a video attached.

Slices 1 and 2 do not depend on `feat/workflows`. Slices 3 to 6 need it merged into this branch first.

## Not in this

- Scheduling and posting.
- Running steps in parallel.
- Sharing a workflow between studios (export and import).
- Moving Library sheets or Research sources. They stay where they are and are callable from steps.

## Questions for Lane

See the report that came with this document. In short: where the old styles go (Guides shelf), whether safety
rules are locked, whether an edit is for one brand or all, and whether the Studio stage tabs go away entirely.
