# Workflows: how every piece and every piece of research gets made, on the canvas

Status: approved by the owner on 2026-12-07 ("I do believe I agree with your concept. Create a git branch, and build it.")
Branch: `feat/workflows`

## Why

How the studio makes things is invisible today. The recipe for a piece lives in prose prompts spread over the
server and the web app, and the person only sees an agent working. the owner's words: "If it's not visible in the UI
as a workflow that a user can see with their eyes in detail AS a workflow (we do this, then we do this, etc.) it
becomes a bit too opaque."

## What the owner decided

1. Every way of making content, and every research job, is a **workflow**: an ordered set of steps the person
   can see on a canvas, in the same visual style as the studio canvas today.
2. The workflows we have now are visible as built-ins. A person or an agent can **clone** one to make a version,
   and a person can create as many new ones as they want.
3. Agents can edit workflows. An agent's edit is a **proposal** the person accepts or turns down, shown as
   steps added, changed and removed.
4. A run is **live on the canvas**: each step shows done, running, waiting on you, or failed with the reason,
   and each step keeps its result.
5. A making workflow covers a kept idea through to the finished piece (board, drafts, media, edit, final checks).
   Scheduling stays separate.
6. There are **research workflows** too, and a person can **string a research workflow and a making workflow
   together**.
7. **The studio runs the workflow** (approach B). The studio holds the run and moves it one step at a time. Each
   agent step is its own focused agent turn. The canvas can never drift from what is really happening.
8. **No hard-coding.** Every recipe prompt in the code today moves into a workflow. The same styles, layout and
   animations as the studio has now.

## Words

- **Workflow**: a named, ordered list of steps, on one of two shelves: Research or Making.
- **Step**: one thing that happens. Five kinds:
  - **Agent**: an agent turn with this step's plain-word instructions, the styles (playbooks) and knowledge it
    names, and the results of the steps before it.
  - **Studio**: something the studio does itself without an agent, such as joining the shots into one video,
    laying a screen recording, or moving the piece to a stage.
  - **You**: the run pauses until the person does something: answer, approve, pick a take, keep ideas, add a
    recording, pick the final version.
  - **Check**: an agent turn that must end with a verdict, pass or send back. Send back returns the run to a named
    earlier step, up to a set number of tries ("try 2 of 3").
  - **Workflow**: runs another workflow. This is how research and making are strung together, and how a research
    workflow can hand each kept idea to the right making workflow.
- **Run**: one pass of a workflow over a target (a piece, or the brand for research). It keeps a copy of the steps
  as they were when it started, so later edits to the workflow change future runs only.
- **Result**: what a step produced. Its summary text, the things it wrote (cards, drafts, versions, ideas, peers,
  notes) as links, and for a check its verdict and reason.

## Data

Two new doc kinds, registered in `KINDS` (`shared/src/domain.ts`).

### `workflow`

```
{
  key: string            // stable id; built-ins use the same key as today's recipe ("short-video", "text-post", ...)
  title: string
  purpose: string        // one line the person reads on the card
  shelf: 'research' | 'making'
  fits: { formats?: Format[]; platforms?: Platform[] }   // which pieces a making workflow can run on
  inputs: Input[]        // what a run asks for when started: count, instruction, links, a peer, an account...
  steps: Step[]
  from?: { key: string; rev: number }    // a clone remembers what it came from
  shipped?: boolean      // a built-in: read-only, cloneable
}

Step = {
  id: string             // stable within the workflow
  kind: 'agent' | 'studio' | 'you' | 'check' | 'workflow'
  title: string          // "Put the board together"
  says: string           // what the step does, in one line, shown on its node
  instructions?: string  // agent and check: the words the agent gets, with {placeholders}
  uses?: string[]        // playbook keys and knowledge the step reads ("humanizer", "text-posts")
  action?: StudioAction  // studio: which studio action, with its settings
  ask?: YouAsk           // you: what the person is asked to do, and what answers it
  backTo?: string        // check: the step a "send back" returns to
  tries?: number         // check: how many times it may send back
  workflow?: string      // workflow: the key of the workflow to run, or 'by-format' to pick per piece
  stage?: Stage          // the piece moves to this stage when the step starts (replaces today's stage writes)
  keep?: boolean         // the result is kept, so running the workflow again skips this step
}
```

Built-ins live in code as data in `shared/src/workflows.ts`, the way playbooks live in `shared/src/playbooks.ts`,
and are shown scoped to everyone. A clone or a new workflow is a doc scoped to the workspace. The workflow list a
person sees merges both, the same way `playbooksFor` does.

### `workflowRun`

```
{
  workflowKey: string
  title: string
  steps: Step[]          // copy at start
  target: { workspaceId: string; projectId?: string; conceptId?: string; peerId?: string; accountId?: string }
  inputs: Record<string, unknown>
  status: 'running' | 'waiting' | 'done' | 'failed' | 'stopped'
  at: string | null      // the step running or waiting
  states: Record<stepId, {
    status: 'todo' | 'running' | 'waiting' | 'done' | 'failed' | 'skipped'
    tries: number
    startedAt?: number; endedAt?: number
    messageId?: string   // the agent turn, so the step can show the agent's live activity
    result?: { text: string; made: Array<{ kind: string; id: string }>; verdict?: 'pass' | 'back'; reason?: string }
    error?: string
    kept?: boolean
  }>
  parent?: { runId: string; stepId: string }   // a run started by a workflow step
  provider?, model?, effort?                    // the person's choice when they started it
}
```

The piece gets `workflowKey` (which making workflow it follows; set from its format when made, changeable) and
`runId` (its current run).

## Placeholders

Today's prompts are functions of the piece. In a workflow the text is data, so it uses placeholders the runner
fills in: `{piece}` (the long name today's `projectName` builds), `{brand}`, `{site}`, `{count}`, `{instruction}`,
`{fold.chars}`, `{fold.lines}`, `{more}`, `{limit}`, `{peer}`, `{account}`, `{source}`, `{links}`, and
`{results}` (the results of earlier steps, which the runner always appends anyway). A placeholder with no value is
removed with the clause around it marked `[if {instruction}: ...]`. Branches on format become separate built-in
workflows: today's three board prompts become the board steps of the text post, article and video workflows.

## Built-in workflows (first set)

Every prompt that says how something is made moves here, word for word where it can, split into steps where the
prompt already reads as steps. The agent's tools stay the same.

Making shelf:
- **Text post**: Put the board together (from `textBoardTask`, stage board) > You: add what only you know >
  Write drafts (from `textDraftTask`, stage draft) > You: pick a draft > Fresh eyes check (from `lookTask`, back to
  Write drafts, 2 tries) > You: pick the final.
- **Article**: the same shape from `articleBoardTask` and `articleDraftTask`.
- **Short video**: Board (from `boardTask`) > Drafts (from `draftTask`, video branch) > You: pick a draft >
  Make the pictures and clips (from `mediaTask` and `MAKING_RULES`, stage media) > Join the video (studio) >
  Fresh eyes check > You: pick the final.
- **Carousel and image post**: the same with the image branch and no join.
- **Screen in hand**: the numbered steps in its playbook body become steps: You: add the recording > real photo >
  green clip > price > Lay the recording (studio) > frame check.
- Others, where today's playbooks describe a distinct production (voice commentary, camera demo, reaction, UGC):
  one workflow each, built from the playbook's own "how it is made" steps.

Research shelf (each from today's prompt in `web/src/lib/tasks.ts` or `server/src/ops/runs.ts`):
- **Generate ideas** (from `research_start`), with a You: keep ideas step at the end.
- **Find competitors** (its numbered steps 1 to 5 become steps), **Find creators**, **Read a peer's posts**,
  **Learn the voice**, **Check the numbers**, **Learn a format**, **Find sources**, **Break down a source**,
  **Read the website**, **Find accounts**, **Draft the strategy**, **Style from an example**.
- **Idea to post** (a strung-together example): Generate ideas > You: keep ideas > Workflow: by-format, which
  starts the making workflow that fits each kept idea.

Library sheet jobs (`makeViews`, `describeSheet`, `checkSheet`, `sheetsFromSite`) and scheduling helpers stay
buttons for now: they are not research or making. Conversation replies (answering a comment, sending board
changes) stay conversational, but the rules text they share (`MAKING_RULES`) moves into a playbook so it is
editable too.

## The runner

`server/src/workflows/runner.ts`, one per studio, started with the server.

- `start(workflowKey, target, inputs, choice)` copies the steps into a new run and advances.
- **Advance**: take the next `todo` step. Set the piece stage if the step has one. Then by kind:
  - Agent: send one agent turn in the target's place (`project:<id>` for a piece, the research place otherwise)
    with the step's filled instructions, the `uses` list, the results of earlier steps, and one closing line:
    "This is step N of M in the workflow <title>: <step title>. Do only this step." Mark it running with the
    message id.
  - Check: the same, plus a required `step_verdict` call (new agent-only op) with pass or back and a reason.
  - Studio: run the action directly through the op registry as the system actor. Long actions (join, lay) report
    through the existing job progress and finish the step when the job ends.
  - You: mark waiting. The run's status is waiting. It shows in Waiting for you.
  - Workflow: start the child run(s) with `parent` set and wait for them.
- **When a turn ends** (the hook beside `endRun` in `server/src/agents/manager.ts`), find the step with that
  message id. Done with the last text as the result, failed with the error, stopped if stopped. A check that ended
  without a verdict fails with "The check gave no verdict". A check that sent back reopens its `backTo` step and
  every step after it, adding a try, until `tries` runs out, then fails with the last reason.
- **Answering a You step**: `step_answer` for plain questions. Existing person ops (keep idea, pick final, choose a
  recording, pick a draft) also answer a waiting step whose `ask` names them, so the old buttons keep working.
- **What a step made**: ops that create things (board_add, draft_save, version_finish, concept_save, peer_save,
  note saves) record the doc id on the running step of the run their turn belongs to.
- **Restart**: on start, a running agent step whose turn already ended is settled from the message; one whose turn
  is lost is marked failed with "The studio restarted during this step".
- **Person controls**: run this step, run from here, stop, skip, keep this result, try again. Each is an op.

The old entry points become thin: `board_build`, `drafts_make`, `media_make`, `research_start` and every button in
`web/src/lib/tasks.ts` that is research or making start a run, or run one step of the piece's run. The 9 stage
writes are replaced by step stages.

## Ops

`server/src/ops/workflows.ts`:
- `workflows_list`, `workflow_get` (read, agents and people)
- `workflow_save` (person: create or change a workspace workflow), `workflow_clone`, `workflow_remove` (guarded)
- `workflow_propose` (agent: a full new step list with a reason; becomes a proposal the person sees as a diff),
  `workflow_decide` (person: accept or turn down)
- `run_start`, `run_get`, `runs_list`, `run_stop`, `step_run`, `step_run_from`, `step_skip`, `step_keep`,
  `step_answer` (person), `step_verdict` (agent, check steps only)

## Screens

Same design system, tokens, components and motion as today (no new visual language). Reuse the canvas pieces in
`web/src/studio/` (pan and zoom, wires from `hand.ts`, node styles) rather than a new canvas library.

- **Workflows** in the sidebar, with two shelves, Research and Making. Each workflow is a card: title, purpose,
  step count, "Built in" or "From: Screen in hand", and "Updates available" when its source changed.
- **A workflow** opens on its canvas: steps top to bottom joined by wires, each node showing its kind, title and
  one line. A check draws a loop box around the steps it can send back to, labelled with its tries. Built-ins are
  read-only with "Make a version". On their own workflows a person can add, remove, reorder and edit steps in a
  side panel. An agent's proposal shows on the canvas with added, changed and removed steps marked, and Accept and
  Turn down.
- **A run** uses the same canvas with live state on each node: done, running (the agent's live activity line, the
  same one the agent panel shows), waiting on you (the action right on the node), failed with the reason. Opening
  a step shows its result and what it made, with run this step, run from here, try again and keep this result.
- **In a piece**, the studio shows the piece's run as a strip of steps along the top of the canvas, opening the
  full run canvas on click. Today's Build the board and Make drafts buttons become the steps themselves.
- **In Research**, every research button starts its workflow, and the research page lists the runs.
- **Stringing together**: a person builds it like any workflow, with a Workflow step. "Idea to post" ships as the
  example.

## Building it

Five slices, in order, each with tests, typecheck and `node work/check.mjs` passing before the next:

1. **Model**: types, doc kinds, built-in workflow data (every prompt moved), placeholder filling, list, get, save,
   clone, propose and decide ops. The old prompt functions are deleted and their callers read the workflow text.
2. **Runner**: run doc, the five step kinds, the turn-end hook, You answers through old and new ops, what a step
   made, restart, person controls. The old entry points start runs. Stage writes move to steps.
3. **Workflow screens**: sidebar entry, shelves, the canvas, editing, cloning, proposals.
4. **Live runs**: run canvas, step results, controls, the strip in the piece, research runs list.
5. **Research and stringing together**: every research button on its workflow, Workflow steps, "Idea to post",
   and proof by real runs.

## Proof

The owner's standing rule for AI research features: proven by runs in the app, on every sample brand, with both Claude
and Codex. Never seed competitors, creators or notes by hand. For this feature that means, on each sample brand:
a research workflow run and a making workflow run, one with Claude and one with Codex, with screenshots of the
live canvas at running, waiting and done, plus a check that sent back once.

## Not in this

- Scheduling, posting and the schedule's helpers.
- Running steps of one workflow in parallel. Steps run one after another.
- Several agent steps sharing one turn. A step may later be marked to share its turn with the one before, once we
  see where turns are wasted.
