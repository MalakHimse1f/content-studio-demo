# Workflows, slice 1: the model

Design: `docs/superpowers/specs/2026-12-07-workflows-design.md`. This slice is "Model" in its Building it section.

## Steps

1. **Capture the old prompts first.** A test drives the old entry points (board_build, drafts_make, media_make,
   review_start, research_start) with a pretend agent that keeps every prompt, for a text post, an article, a short
   video and a carousel, and writes them to `server/test/fixtures/prompts.json` (ids swapped for fixed names). A web
   test does the same for every research and making button in `web/src/lib/tasks.ts`. After the move, the same tests
   compare against those files.
2. **Types.** In `shared/src/domain.ts`: `step`, `studioAction`, `youAsk`, `workflowInput`, `workflow` and
   `workflowRun` schemas, both kinds in `KINDS`, and `workflowKey` and `runId` (optional) on the project.
3. **Filler.** `shared/src/fill.ts`, pure: `{name}` and `{a.b}` from a context, `[if {x}: ...]` and
   `[if not {x}: ...]` clauses, nested, leaving other brackets alone. Unit tests in `shared/test/fill.test.ts`.
4. **Built-ins.** `shared/src/workflows.ts`: every built-in workflow as data, the old prompt text moved into the
   steps word for word, `workflowsFor` (built-ins merged with the workspace's own, like `playbooksFor`), a check for
   problems (unique step ids, backTo earlier, playbooks and workflows named exist), the diff of a proposal, and
   `stepText` for filling one step. `MAKING_RULES` becomes the playbook `making-rules`.
5. **Server context.** `server/src/workflows/context.ts` builds the filler context from a piece or a workspace
   (piece name, brand, site, fold rules, the making rules in force).
6. **Callers.** board_build, drafts_make, media_make, version_patch, review_start and research_start fill the matching
   built-in step. The web buttons keep their names and labels but fill their step from the shared built-ins. The old
   prompt functions go.
7. **Ops.** `server/src/ops/workflows.ts`: workflows_list, workflow_get, workflow_save, workflow_clone,
   workflow_remove, workflow_propose, workflow_decide. Tests in `server/test/workflows.test.ts`.
8. **Checks.** `pnpm typecheck`, `pnpm test`, `node work/check.mjs`.

## Not in this slice

The runner, runs, step controls and screens (slices 2 to 5). Library sheet jobs and schedule helpers stay as they are.
