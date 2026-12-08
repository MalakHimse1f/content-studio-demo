# Workflows, slice 4: live runs

Design: `docs/superpowers/specs/2026-12-07-workflows-design.md`, "Screens": "A run", "In a piece", "In Research".
Slices 1 to 3 gave the model, the runner and its ops, and the workflow canvas. This slice lets the person see a run
as it happens: which step is done, running, waiting on them, or failed and why, and what each step made.

The owner's rule for it: the same styles, layout and animations as the studio has now. The run page is the workflow
canvas (`Flow.tsx`) with state on each node; nothing gets a new visual language.

## Steps

1. **Pure logic, with tests.** `web/src/workflows/live.ts`:
   - what each node shows for its state: done, running (the agent's live activity line, found by the step's
     message), waiting on you (and how it is answered: a plain answer, or the screen that answers it), failed with
     the reason, skipped, to do;
   - a check's loop label during a run ("try 2 of 3", counted the way the runner counts);
   - the run's status in words for the header ("Running: Write drafts", "Waiting for you: Pick a draft");
   - the strip in a piece: one item per step with its state, and the line that sums it up; a piece with no run
     shows its workflow's steps as to do;
   - where each thing a step made opens (cards, drafts, versions, ideas, peers, notes, sources, runs);
   - which making workflows fit a piece (in `shared/src/workflows.ts`, so the server agrees).
   Tests in `web/test/runs.test.ts`.
2. **The canvas learns live state.** `Flow.tsx` takes an optional `live` map. A node shows its state in its top
   row, the live activity line (the agent panel's `LiveStatus`) while running, the reason when failed, and the
   action right on the node when it waits on you. A loop box reads "try 2 of 3" once its loop has started. Steps
   keep the same card, wires and motion; a state change animates the way cards already do.
3. **A run page.** `#/run/<id>`: the canvas with live state, and the side panel. With no step open, the run as a
   whole: its status, the piece or brand it is over, when it started, and Stop. With a step open: its result text,
   what it made as links that open the right screen, its error, a check's verdict and reason, and the controls
   (run this step, run from here, try again, skip, keep this result). A You step a plain answer satisfies is
   answered there (step_answer); one an existing screen answers links to it. The header crumb goes back to the
   piece or to Research, with the run's status beside it. It updates live from the store, as everything does.
4. **In a piece.** A strip along the top of the studio canvas: the run's steps with their state, opening the run
   page on click; with no run, the workflow's steps as to do and Start (run_start). The workflow it follows can be
   changed from the strip, among those that fit the piece: a new op `piece_workflow` (person only, refused while
   a run is going). Build the board, Make drafts and Make media say which step they run, and read as running it
   while it runs. A piece whose workflow changed starts a new run instead of carrying on the old one.
5. **In Research.** The Research page lists research runs, newest first, with their status, opening the run page.
   Waiting for you lists a run waiting on a You step, and opens its run page.
6. **Fixes from slice 3.** The canvas leaves room at the top for its banner (a proposal's note now sits on the
   canvas above the first step, not over it). The zoom control moves to the canvas's bottom left, clear of the
   column of steps. The floating Agent button moves to the canvas side on workflow and run pages, clear of the
   panel's footer.
7. **Server hardening.** `step_verdict` is taken only from the agent turn that belongs to the running check step:
   the caller must be an agent in that step's thread, on that very turn, and the step a running check of a run
   still going. Anything else is refused. A fresh look's report goes through the same gate. Test in
   `server/test/runner.test.ts`.
8. **Look at it for real.** Build, copy the handoff studio to a temp folder, run the server on it (port 4323), and
   drive a making run on a sample piece with Claude through the board and drafts steps (no media). Screenshot the
   canvas at running, done and waiting on you, light and dark, and fix what looks off. Then stop the server, close
   the browser and delete the copy.
9. **Checks.** `pnpm typecheck`, `pnpm test`, `node work/check.mjs`.

## Not in this slice

Every research button on its workflow, Workflow steps in use, "Idea to post", and proof by runs on every sample
brand with Claude and Codex (slice 5).
