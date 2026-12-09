# Skills in workflows

Date: 2026-12-09. Design only. No app code was changed for this.

Sketches: `docs/wireframes/2026-12-09-skills-in-workflows.html`

Read on `feat/ux-clean` at `11e2fc7` (PR #10, which includes PR #9).

## What was asked

The person asks the agent, in the Agent popover, to find and use a skill as part of a format's workflow:

> Add this <github link> skill to the LinkedIn discovery and writing workflow.
> Add this <github link> skill to the motion graphics creation workflow.

The studio has no skill today. This document says what a skill is here, how one gets in, how it reaches an agent,
and what the person can see and undo.

## What a skill is, in this studio

A skill is **how-to that someone outside the studio wrote**, usually a folder with a `SKILL.md` and a few more
files. Here it is:

- **Kept as it was read.** The studio holds its own copy of every file, with the address it came from and the
  exact commit. It never changes under the person.
- **Attached to steps.** A skill is followed by the steps it is put on, and by no others. A workflow with no
  step that names it does not use it.
- **Only words.** The agent of that step reads it. It gives the agent no new tool, no new permission and nothing
  to run.
- **Added by the person's yes.** An agent can read one and suggest where it goes. Only the person adds it.

### A skill beside a playbook

The studio already has something close: a **playbook** is how-to a step reads, per step (`step.playbooks`,
`shared/src/domain.ts:1227`), versioned, with the run recording which revision it used (`domain.ts:753`).

| | Playbook | Skill |
| --- | --- | --- |
| Written by | the studio, or you with your agent | someone outside |
| Changed | in place, every save a version | never in place. A newer one is read again and OKed, or you make a copy |
| Made of | one text | a main text and further files |
| Says where it came from | "Studio" or "Changed here" | address, commit, author, licence, when read |
| Trusted | yes | only after you have seen it and said yes |

So a skill is not a second system. It rides the rails playbooks already have: named on the step, read by the
agent through the studio, shown in the step panel, recorded on the run.

## The choices

### 1. What is a skill underneath?

| Option | What it means | For | Against |
| --- | --- | --- | --- |
| **A. Its own record, on the playbook rails** (recommended) | A `skill` record with files, source and pin. Steps name it in `step.skills`, the way they name playbooks. | Keeps where it came from, the pin, the licence and the further files. The person can tell at a glance what was written here and what came from outside. Reuses the step panel, the run record and versions. | One new record kind and one new shelf. |
| B. Turn it into a playbook | The agent rewrites the skill as a playbook and saves that. | Nothing new to build. | The source, the commit and the licence are lost. What is saved is the agent's rewrite, not what the author wrote, and it cannot be checked against a newer one. Further files have nowhere to go. |
| C. Install it into each agent's own skills folder | The studio copies the folder to where Claude, Codex or Antigravity look for skills. | The skill works "as designed", scripts included. | The agent decides by itself when to use it, so it is not tied to a step and the person cannot see whether it was used. It differs per agent. It applies to every step of every workflow. It breaks "what a person reads is what the agent gets" (`shared/src/workflows.ts:804-808`). |

**Recommendation: A.**

### 2. How the words reach the agent

| Option | What it means | For | Against |
| --- | --- | --- | --- |
| **A. The agent asks the studio for it** (recommended) | The step's message says "Read the skill X with skill_get before you start", as it does for playbooks. | Same for all three agents, since all three already talk to the studio's own tools. The studio sees the call, so a run can say truthfully whether the skill was read. A long skill does not swell every message. Further files are read only when needed. | The agent could skip the call. The run then says "Not read" and the step's check can send it back. |
| B. Put the whole text in the step's message | The studio pastes it in. | The agent cannot skip it. | Long skills make every turn costly. Further files do not fit. "Used" would only mean "was sent". |
| C. The agent's own skill loading | As option C above. | | As above. |

**Recommendation: A.** One line in the message, and `skill_get` refuses a skill the running step does not name.

### 3. Scripts and files that are not text

Many skills carry scripts. A script from the internet that runs on the person's computer is the largest risk here.

| Option | What it means |
| --- | --- |
| **A. Words only, for now** (recommended) | Text files are kept and read. Scripts and other files are listed by name and size on the skill's page, marked "Not used. The studio does not run a skill's scripts." The confirm card says so before the yes, and says which steps of the skill lean on them. |
| B. Scripts with a yes per script | Each script is shown in full and the person allows it, per skill version. The agent may then run it for that step. Needs a design of its own: where it runs, what it can reach, what a newer version does to the yes. |
| C. Run whatever the skill brings | Not offered. |

**Recommendation: A now, B as its own design later** if skills the person wants turn out to need it.

### 4. One step, some steps, or the whole workflow

**Recommendation: steps.** The agent proposes the steps with one sentence of reason each, and the person ticks
or unticks them on the confirm card. "Every agent step" is a choice the person can make there. It is never the
default: a skill about kinetic type has no business in the fresh-eyes check, which is meant to come to the piece
knowing nothing about how it was made.

Only agent and check steps can carry a skill. A You step and a studio step have no agent to read one.

### 5. Whose library

| Option | What it means |
| --- | --- |
| **A. Brought in once, attached per workflow** (recommended) | The skill sits on one Skills shelf for the studio. Any brand's workflow can attach it. Each attachment is that brand's own, in that workflow's versions. |
| B. Per brand | Each brand brings it in again. Cleaner separation, more repetition. |

## How it works for the person

### Adding one

1. In the Agent popover the person writes: "Add this skill to Animated explainer" with a link. Or they open a
   workflow and use "Add a skill" above the composer, which fills in the workflow for them.
2. **The studio reads it, not the agent.** The agent calls `skill_read` with the link. The studio fetches the
   folder, works out the commit, keeps a copy marked *Read, not added*, and gives the agent the text. The page
   shows a status only ("Reading the skill").
3. The agent replies with **what it read**: the name, what the author says it is for, how many files, the
   licence, the commit and its date, and anything it could not read. Then it reads the workflow and proposes
   steps.
4. A **confirm card** opens in the popover. The Agent button turns yellow, "Needs you". The card shows:
   - where it came from: address, author, commit, date, licence;
   - what it is, in the author's words and marked as such;
   - **Read all of it**: every file, in full, as kept;
   - what the studio noticed (see "What the studio notices");
   - what will not happen: scripts not run (named), tools it asks for not granted (named);
   - the workflow, and if it is shipped: "This makes your own copy. The shipped one stays.";
   - the steps, each with the agent's reason and a tick.
5. **Add to 2 steps** adds it. **Not now** leaves the read copy on the Skills shelf, unattached. Nothing else
   adds a skill. The agent cannot press either.
6. The agent says what was done, in the popover, with a link to the workflow.

### When the name of the workflow is not clear

The owner's first example is exactly this. "The LinkedIn discovery and writing workflow" is not one workflow:
discovery is Generate ideas (research), and writing on LinkedIn is four text formats. The agent does not guess.
It asks in the popover, with the candidates: "Which did you mean? Generate ideas · A story with a lesson · The
contrarian take · The practical list · One sharp thought · All four text formats". A skill can be added to
several workflows in one go. Each gets its own steps on the card.

"The motion graphics creation workflow" has one match, Animated explainer (`motion-video`), so the agent says
which it took it to be and goes on.

### Finding one

"Find me a skill for kinetic type" works too. The agent searches with its own web tools and comes back with up
to three, each with its address, author, licence, when it last changed and one line on what it would add. It
reads none of them into the studio. The person picks one, and from there it is "Adding one". There is no
catalogue inside the studio.

### When the link cannot be read

Not found, private, signed-in only, too large, no `SKILL.md`, or a link that is not a folder of files. The agent
says which, in plain words. A yellow card in the popover offers **Give it**, the same as a study's "could not
read": paste the text, attach the files or a zip, or give another link. A skill given this way says "Given by
you", has no commit, is pinned by its own fingerprint, and cannot be checked for a newer one.

A repository with several skills: the agent lists them and asks which.

Only some files were read: the card says how many of how many, names the rest, and the skill's page keeps
saying it. The studio counts, not the agent, as it does for slides (`workflow-modes-design.md`, "When not all of
it could be read").

### Shipped and own workflows

| The workflow is | What adding a skill does |
| --- | --- |
| A shipped format (Animated explainer) | Makes your copy of the format, both halves, keyed `<key>-mine`, with the skill on the chosen steps. If you already have a copy, it is a new version of that. |
| A shipped mode | Makes your own mode, as "Make a copy to change" does. |
| Another built-in (Generate ideas, upkeep, setup) | Your version under the same key. The default is kept and "Reset to the default" takes the skill off with everything else. |
| Yours | A new version. |

In every case the change is one new version of the workflow, so History shows it and Restore undoes it.

**A copy of a shipped format is a different format.** Ideas already matched to the shipped one stay on it, and
so would not get the skill. The card says so and offers "Move the 3 ideas waiting in Animated explainer to your
copy". Pieces already being made keep the steps they started with (a run keeps its steps, `domain.ts:741`).
"Follow the workflow as it is now" (`piece_restart`) already exists for a piece the person wants on the new steps.

### Seeing, opening, replacing, removing

- **On the workflow page**: a "Skills" line under the title says which skills it uses and on how many steps.
  Each step that follows one shows a chip. Selecting the step shows, in Details, "Follows": its playbooks, then
  its skills with source and pin, and "What the agent is sent" includes the skill line word for word.
- **On the format page**: the same, in the "How we make it" half.
- **The skill's page** (Workflows, shelf "Skills"): what it is, source, pin, licence, every file in full,
  what is not used, **Used in** (each workflow and step, per brand), **Runs** (each run that read it, with the
  version), and History.
- **Replace**: "Check for a newer one" asks the source once, when pressed. Never in the background. A newer
  commit is read again and shown as a change, old beside new, with the same notices. The person's OK makes it
  the version in force. Runs keep saying which version they read. "Replace with another" swaps it for a
  different skill on the same steps, through the same card.
- **Change it**: "Make a copy to change" gives the person their own copy with versions. It says "Yours, copied
  from <source> at <commit>" and no longer follows the source.
- **Remove**: from a step (a new workflow version), or from the shelf. A skill still on a step cannot be removed
  from the shelf. The page lists where it is. Runs that used it keep their record.
- **Switch off**: a skill can be switched off without removing it. Steps then run without it and say so.

### In a run

The run page's Details for a step shows "Followed": each playbook with its version, and each skill with its
version, commit and one of three states the studio itself recorded:

- **Read** at 14:02, with the files it opened;
- **Not read**: the step named it and the agent never asked for it;
- **Off**: it was switched off when the step ran.

The Studio's piece Details shows the same under "Made with". The skill's page lists the runs.

## Formats

A format is a pair: what makes it work (Brand knowledge) and how we make it (its workflow). **A skill belongs to
the how half only.**

- It never changes "what makes it work", the shape, the examples or the origin. A format with a skill still says
  "Shipped", "Studied from 3 posts" or "Described by you".
- What a skill claims ("hooks under 8 words get more reach") is the author's advice, not evidence. It never
  shows as a finding and never fills "Why we think it performed". That part comes only from a study.
- A study that drafts a new format from the closest one carries that workflow's skills along with its steps, and
  the draft says so, so the person can take them off before saving.
- Copying a format, or copying a workflow to another brand, carries the attachments. The skill itself is shared.
- Changing a piece's format changes its workflow, so its skills change with it. Nothing extra to decide.
- Roles stay as they are. A skill cannot name a Brand asset for a step. Assets come from the piece's picks.

## How it reaches each agent

All three agents already talk to the studio through its own tools, so all three get a skill the same way:
the step's message names it, and the agent reads it with `skill_get`. Nothing is copied into any agent's folders.

| Agent | How the studio starts it today | Its own skills |
| --- | --- | --- |
| Claude | With no settings read from the computer (`settingSources: []`, `server/src/agents/claude.ts:257`). | Claude's own skills live in folders it picks from by description. None load today, and none need to. |
| Codex | With apps and plugins off (`docs/FORMAT-SKILLS.md`). | Has its own skills folders. Not used. |
| Antigravity | Through ACP, with the studio's words added to its system prompt (`server/src/agents/acp.ts:180`). | Has its own skills folders. Not used. |

What this gives up: a skill's scripts, and anything the skill expects its home agent to do for it by itself.
What it gains: one behaviour, tied to a step, that the person can read and the run can prove.

Where each agent keeps its own skills and how it picks them was written from memory and not checked.

## Safety

A skill is a stranger's words that an agent is then told to follow. The rules:

1. **Shown before use.** Nothing reaches a making step until the person has had the full text in front of them
   and said yes. `skill_get` refuses a skill that is not added, and one the running step does not name.
2. **Pinned.** The copy is the studio's, at one commit, with a fingerprint. A change at the source changes
   nothing here until the person reads the difference and says yes.
3. **Only the person adds.** Reading and proposing are for agents. Adding, replacing, switching on and removing
   are the person's (`personOnly`), and the agent that read the link has read the web, so its other guarded
   changes wait as they already do (`server/src/ops/suggest.ts`).
4. **No new powers.** The tools a skill asks for (`allowed-tools` and the like) are shown and ignored. A skill
   cannot connect a service, approve a price, change a workflow or reach files. Scripts are not run.
5. **The studio's rules win.** Order, written into the playbook "every-agent" in words the person can read and
   change: the studio's rules and guards, then the step's own words, then its playbooks, then its skills. Where a
   skill asks for something the studio does not do (film it, invent a customer, skip a check, send something
   somewhere), the agent says so and does not do it. The guards in code stay where they are: paid work still
   stops at the price, `media_make` still waits for the picks, a writing action still needs its step.
6. **Only for its steps.** The step guard that already ties writing to a running step ties skill reading too.
7. **Licence shown, not judged.** The card shows the licence found, or "No licence found". The person decides.
   The skill's text stays in the person's studio data and is never part of this repository.

### What the studio notices

A simple scan by the studio, shown on the card and the skill's page, labelled "A scan for words, not a
judgement": it asks to run commands, it links to other sites, it names keys, tokens or passwords, it tells the
agent to ignore or override instructions, it asks for tools, it has scripts, it has files that were not read.
Each notice quotes the line. An empty list says "Nothing noticed. Read it anyway."

### What this does not protect against

A skill that reads as harmless and steers the content badly. The person's reading is the check, with the notices
as a help. That is said on the card.

## Data model sketch

Not built. Field names are proposals.

```ts
// A skill the studio has read and kept. Studio-wide, like a playbook for everyone.
skill = {
  key,                       // 'kinetic-type'
  title, purpose,            // from its front matter, in the author's words
  origin: 'link' | 'given' | 'copy',
  source: { url, host, owner, repo, path, ref, commit, committedAt, author, licence } | null,
  files: [{ path, kind: 'text' | 'script' | 'other', bytes, text?, used: boolean }],
  fingerprint,               // of the kept files
  parts: { read, total },    // the studio's own count
  asksFor: string[],         // tools it names. Shown, never granted
  notices: [{ what, file, line, quote }],
  state: 'read' | 'added' | 'off',
  decidedBy, decidedAt,      // who said yes
  from: { key, rev } | null, // for a copy the person changed
  changeNote,
}
// Versions come from the store, as for every record: a newer commit OKed is a new revision.

// On a step, beside playbooks. Agent and check steps only.
step.skills?: string[]                     // skill keys

// On a run, beside playbooks: [{ key, rev }]
workflowRun.skills: [{ key, rev, commit, stepId, state: 'read' | 'unread' | 'off', readAt, files: string[] }]
```

Actions:

| Action | Who | What |
| --- | --- | --- |
| `skill_read` | agents and the person. Marks the thread as having read the web | Fetches a link, pins it, keeps it as *read*. Refuses to overwrite an added skill. |
| `skill_give` | the person | Pasted text or attached files become a skill, *read*. |
| `skill_propose` | agents | The skill, the workflows, the steps with reasons. Makes the confirm card. |
| `skill_decide` | the person only | Adds it to the ticked steps, or not now. Makes the copy of a shipped workflow when needed. |
| `skill_get` | agents | The main text, or one file. Refused unless the skill is added and the running step names it, or the thread is the one adding it. Records the read on the run. |
| `skills_list` | anyone | The shelf, with where each is used. |
| `skill_check` | the person only | Asks the source for a newer commit and shows the change. |
| `skill_switch`, `skill_remove`, `skill_copy` | the person only | Off and on, remove, make a copy to change. |

Taking a skill off a step or moving it is an ordinary change to the workflow's steps, through `workflow_save`,
or `workflow_propose` and `workflow_decide` when an agent suggests it (`server/src/ops/workflows.ts:312,336`).

Touch points, for the build that follows:

- `shared/src/domain.ts`: the `skill` kind, `step.skills`, `workflowRun.skills`. Foundation files, so one owner.
- `shared/src/workflows.ts`: `stepMessage` adds the skill line after the playbooks line (`:813-814`).
  `workflowProblems` reports a step that names a skill that is missing or off (`:871`).
- `server/src/ops/skills.ts` (new), the runner to record reads, `server/src/agents/manager.ts` for what the
  agent is told when a workflow is open (`:953`).
- `shared/src/playbooks.ts`, "every-agent": a section "Skills from outside" with the order above.
- Web: the step panel and workflow header (`web/src/pages/Workflow.tsx`), the run's Details, the Skills shelf and
  page, the confirm card through `agent/InChat.tsx`, "Add a skill" above the composer (`agent/placeContext.ts`).

## How it fits the UX rules

- **The popover.** Everything the agent says, the question about which workflow, the confirm card, "could not
  read" and the result are in the Agent popover (rule 5). The card uses `InChat` with `waiting` and `open`.
- **Yellow.** The confirm card, the which-workflow question, "Give it" and "a newer one to read" are needs-you:
  yellow, the hand, words. They show under "Waiting for you". A notice from the scan is not yellow. It is a fact.
- **Details.** The workflow page's side panel stays Details of the selected step, with the skills it follows
  (rule 1). No conversation and no approval there.
- **One way forward.** The workflow page keeps its own next step. The card's buttons act on the card (rule 2).
- **Status on the page.** "Reading the skill" and a "Skill added" notice are status. The words are in the popover.

## Build slices, in order

1. The skill record, `skill_read` from a GitHub folder link, the Skills shelf and the skill's page. Read only.
2. `skill_propose`, the confirm card, `skill_decide`, `step.skills`, the copy of a shipped workflow.
3. The step message and `skill_get` with its guard, the read recorded on the run, shown on the run and the piece.
4. Could not read and "Give it". Several skills in one repository. The count of files read.
5. Check for a newer one with the change shown. Replace, switch off, remove, make a copy to change.
6. Finding one by search. Moving waiting ideas to the copy.

## Questions for the owner

1. **Words only?** A skill's scripts are listed and never run. Some skills will be weaker for it. Accept that
   for now, with "scripts with a yes each" as a later design?
2. **Its own thing, or a playbook?** Recommended: its own record, on the same rails as playbooks, on a "Skills"
   shelf beside Playbooks. Or should bringing one in simply make a playbook?
3. **One library or per brand?** Recommended: brought in once for the studio, attached per workflow.
4. **Must it be opened before the yes?** The card always shows where it came from, the notices and the first
   lines. Should "Add" stay disabled until "Read all of it" has been opened once?
5. **Ideas on the shipped format.** After a copy is made, should ideas waiting in the shipped format be offered
   a move to the copy (recommended), moved without asking, or left alone?
6. **Newer versions.** Recommended: asked for only when the person presses "Check for a newer one". Or should
   the studio look when the skill's page is opened, or on a schedule?
7. **Private repositories.** Recommended: not read. The person gives the files. Or should the studio use a
   GitHub sign-in the computer already has?
8. **Finding skills.** The agent's own web search, up to three, nothing kept until one is picked. Is a
   catalogue inside the studio wanted later?
9. **Every agent step.** Offered on the card as a choice, never the default. Should the fresh-eyes check be
   barred from carrying a skill at all, since it is meant to know nothing of how the piece was made?
10. **Licences.** Shown, not enforced. Should a skill with no licence, or one that forbids commercial use, need
    a second yes?

## Not checked

- Nothing was run: no app, no agent, no tests. Everything is from reading code and the three design documents.
- How Claude, Codex and Antigravity each load their own skills today. Written from memory.
- Whether GitHub's public addresses give the commit and the files of a folder without signing in, at what rate.
- How large real skills are, and so what the caps on files and size should be.
- Whether an agent reliably calls `skill_get` when told to. Playbooks rest on the same assumption.
- How the copy of a shipped format treats ideas already matched to the shipped one. Read from the design, not
  traced in `server/src/ops/contentFormats.ts`.
- The sketches were written by hand and are static. They show layout and words, not behaviour. They were not
  opened in a browser.
