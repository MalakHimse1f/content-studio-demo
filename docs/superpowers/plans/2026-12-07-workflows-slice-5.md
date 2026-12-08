# Workflows, slice 5: research, and stringing workflows together

Design: `docs/superpowers/specs/2026-12-07-workflows-design.md`, "Research shelf", "Stringing together" and "Proof".
Slices 1 to 4 gave the model, the runner, the workflow screens and live runs. Lane's words for this one: "The user
should be able to string together research workflow and creation workflow." Research has its own workflows, and
every research button runs its workflow.

## Steps

1. **Every research button on its workflow.** Go through Research, Brand, peers, accounts, sources, strategy and
   styles: each button starts its workflow run (run_start or research_start) and the run can be found (the
   Research page lists it, and a button's toast opens it). Grep `agents.send`, `agent_ask` and long prompt strings
   for research or making words still outside `shared/src/workflows.ts`, and move what belongs in a workflow:
   - the screen-in-hand shot asks (find the photo, make the green clip) become one-step making workflows, the way
     mend-clip did, and `screen_ask` fills their words;
   - the campaign asks (plan it, replace turned-down pieces, what we learned) become research workflows, and their
     buttons start runs.
   Comment answers, board_send, playbook_pick, the idea questions, the Library sheet jobs and the schedule helpers stay
   as they are (the design keeps conversation, sheets and scheduling out).
2. **Generate ideas anywhere.** What the Generate ideas step is filled with (the kinds wanted, who is listed, who was
   removed) is worked out by the studio for any research run, so Generate ideas runs the same from research_start,
   from a workflow page, or as a step inside a chain. The person's own choices still win.
3. **Stringing together, in the runner.**
   - The first turn of a child run carries the label it was started with.
   - A child failing shows on the parent: the Workflow step fails once its runs have stopped, saying which failed.
   - Trying that step again picks the runs back up: the ones done stay done, a failed or stopped one carries on from
     where it stopped, one still going is waited on. Running a child again by hand wakes the parent step.
   - Stop cascades from the parent to every child still going.
   - Keeping ideas waits until the run pitched at least one idea, so deciding an unrelated idea does not answer it.
   - Tests in `server/test/runner.test.ts`: Idea to post end to end (research, keep one idea, the piece gets the
     making workflow that fits its format as a child run, which reaches its first You step while the parent waits),
     a child failing shows on the parent and trying again picks it up, and stop cascades.
4. **Starting a chain.** research_start takes `chain`: it starts "Idea to post" instead of "Generate ideas". In the
   Generate ideas popover, one plain choice on the last step: make the ideas I keep. Research workflows can be
   started from the Research page and from a research workflow's own page (its inputs asked for in a small form), so
   a chain a person builds in the editor can be run.
5. **Seeing a chain.** On the run page, a Workflow step lists the runs it started, each with its piece and how it
   stands, opening that run; the node sums them up ("1 waiting for you, 1 running"). The keep ideas step can be
   finished from the run ("Go on with what I kept"), so ideas left for later do not hold up the rest. The Research
   list and the header say Waiting for you when a run it started waits on the person.
6. **Proof.** Build the web, copy the handoff studio to a temp folder, run on port 4324, and drive it as a person:
   on Fernway Coffee, Harbor Rope Co and Sample: Corner Loaf, Idea to post once with Claude and once with Codex (keep
   one idea, let its making run reach its first You step, no media), and one other research workflow per brand,
   alternating providers. Record each run in `docs/superpowers/plans/2026-12-07-workflows-proof.md`. Screenshot a
   parent run with its child, a child waiting, and a research run done. Fix what the runs expose, with tests, and run
   again what failed. Then stop the server, close the browser and delete the copy.
7. **Checks.** `pnpm typecheck`, `pnpm test`, `node work/check.mjs`.

## Not in this slice

Steps running in parallel within one run, scheduling, and the Library sheet jobs.

## Status (stopped 2026-12-08, 03:12 UTC, for an account switch)

**Done and committed.** Steps 1 to 5 are built and tested.
- The screen shot asks and the campaign asks moved into workflows.
- Generate ideas runs anywhere.
- In the runner, the parent waits on its children, a child failing shows on the parent, trying the step again picks the children back up, and stop cascades.
- research_start takes `chain`, and the Generate ideas popover has "Make the ideas I keep".
- Research and the workflow pages have Start research.
- The run page lists child runs and sums them up, and has "Go on with the ones I kept".

Fixes the proof runs turned up:
- the run page named a workflow by its key ("Runs generate-ideas");
- a node with one child repeated that child's line;
- Generate ideas offered types the locked strategy plans none of, and research then pitched nothing. It now warns about those types.

Checks: `pnpm typecheck` exit 0, and `pnpm test` gives tests 289, pass 289, fail 0. `node work/check.mjs` has not run yet.

**Proof runs so far.** The studio was a temp copy at port 4324. The Claude runs were on Opus 5.5 Medium (the default) and Codex on GPT-6.2-Sol Medium.

| Brand | Workflow | Agent | Outcome |
|---|---|---|---|
| Fernway | Idea to post | Codex | 1st try: 0 ideas, because Text was asked and the strategy plans none (the warning fixes this). 2nd try: 2 ideas, kept the carousel, and its child reached Pick a draft in about 10 min |
| Harbor | Idea to post | Claude | 1 idea (no readable carousel example), kept it, and the text-post child reached Add what only you know in 15 min |
| Corner Loaf | Idea to post | Claude | 2 ideas, kept the meme, "Go on" moved past the rest, and the child reached Pick a draft in 19 min |
| Fernway | Find creators | Claude | done in 2.2 min |
| Harbor | Find competitors | Codex | done in 9.0 min |
| Corner Loaf | Find competitors | Claude | done in 7.5 min |
| Harbor, Corner Loaf | Idea to post | Codex | stopped by hand at Generate ideas (the new rule, then the stop) |

The evidence is in `C:\Users\Lane\AppData\Local\Temp\studio-proof-s5`, so keep it. Screenshots (not committed) are in `.playwright-mcp/s5-*.png`: parent-with-child, child-waiting, research-run-done and generate-offplan-warning.

**Next steps.**
1. New rule: Claude runs use Sonnet at Low effort, and Codex is on hold. Re-run the three Idea to post runs and one research workflow per brand on Sonnet Low: copy the handoff studio again, run `pnpm build`, and start the server at 4324. Record the model and effort for each run.
2. Write `2026-12-07-workflows-proof.md` with the table. List the Codex rows as "held: Sonnet-only test rule", and commit it.
3. Run `node work/check.mjs`, then typecheck and test again.
4. Clean up: delete the temp copy(s), and delete the `.playwright-mcp/page-2026-12-08T02-45*` and later snapshot files in `C:\Users\Lane\content-studio-demo`.
5. Smaller things: the agent picker in the Generate popover opens over the popover, and a done workflow node with one child says "is done" twice.
