# Workflows, slice 2: the runner

Design: `docs/superpowers/specs/2026-12-07-workflows-design.md`, "The runner" and "Ops". Slice 1 gave the types, the
built-ins and the filler. This slice makes a run real: the studio holds it and moves it one step at a time.

## Steps

1. **Run fields.** On `workflowRun`: `place` (where its agent turns happen, for research runs started from a page) and,
   on each step state, `jobId` (the studio job a studio step waits on). Both optional, so older runs still read.
2. **Seams.** The agent manager tells listeners when a turn ends (`onTurnEnd`, called beside `endRun`, and for
   queued requests taken back by a stop). The registry tells listeners when an op has run (`onCall`). The runner is
   one of the studio's services, so ops reach it as `ctx.runner`.
3. **The runner.** `server/src/workflows/runner.ts`, made with the studio:
   - `start(key, target, inputs, choice)` copies the steps and advances. A piece's run becomes its `runId`.
   - Advance takes the first step still to do. A step's stage moves the piece. Agent and check steps send one turn
     in the target's place: the filled words, the playbooks to read with playbook_get, what earlier steps did, and
     the closing line. Studio steps call their op as the system actor, with the piece, draft and version filled in;
     one that starts a job (join, lay) ends when the job ends. You steps wait. Workflow steps start child runs
     (`by-format`: the making workflow of each kept idea's piece, or of the piece itself) and wait for them.
   - When a turn ends, the step with that message settles: done with the last words, failed with the error, or
     stopped. A check needs a verdict (`step_verdict`, or `review_report` for a fresh look); back reopens `backTo`
     and every step after it, until its tries run out.
   - Running a later step by hand moves the run past the earlier ones: those the calling op answers are answered,
     the rest skipped.
4. **What a step made.** Every record an agent creates during a turn (cards, drafts, versions, ideas, peers, notes,
   patterns, sources, sheets) is added to the running step of that turn, from the store's commit. A You step
   answered by an op keeps the draft, version, shot, take or idea it named.
5. **You steps.** `step_answer`, and the person ops each step's `ask` names (keep ideas, pick a draft, pick the final,
   choose a take, add a recording, send the board). Keeping ideas answers once none of the run's ideas wait.
6. **Stage.** The progress writes (board_add, draft_save, draft_remove, board_build, a new version, version_remove)
   only move the piece when no run is driving it. Picking and reopening the final stay the person's decisions.
7. **Restart.** Before the agent manager tidies up, each running step is settled: a turn that ended from its
   reply, a lost one failed with "The studio restarted during this step". Runs left with nothing running go on
   once the studio is listening.
8. **Ops.** In `server/src/ops/workflows.ts`: run_start, run_get, runs_list, run_stop, step_run, step_run_from,
   step_skip, step_keep, step_answer (person), step_verdict (agent, check steps only, open to a fresh look).
9. **Old entry points.** board_build, drafts_make, media_make, review_start and research_start run a step of the
   piece's run (starting one when there is none); research_start starts Generate ideas and keeps its research
   record. A piece gets `workflowKey` from its format when made; older pieces fall back by format. The research and
   making buttons in `web/src/lib/tasks.ts` carry their workflow key and inputs, and the web sends them with
   run_start.
10. **Tests.** `server/test/runner.test.ts` with a pretend agent: a making run through to done, a check sending back
    once then passing, tries running out, a You step answered by an old op, a studio step, a workflow step starting a
    child run, run from here and skip, restart, and what a step made. The prompt records are written again
    (`CAPTURE=1`) and the change read line by line: only the runner's added lines differ.
11. **Checks.** `pnpm typecheck`, `pnpm test`, `node work/check.mjs`.

## Not in this slice

The screens (slices 3 and 4), proof by real runs (slice 5).
