# Contributing

Content Studio is open source under the [MIT License](LICENSE). You can use, change and share it, including
commercially, as long as the copyright and license notice stay with it.

## How changes reach main

`main` is protected. Every change, from people and agents alike, goes through a pull request:

1. Branch from the latest `main`. Name it after the work, for example `cs-018/find-creators` for a backlog
   item or `fix/short-description` otherwise.
2. Commit in small steps. Each commit message says what changed and why.
3. Push the branch and open a pull request into `main`. Fill in the template: what changed, the backlog item
   it closes, and how it was checked.
4. CI must pass: install, typecheck, tests and the backlog check (`node work/check.mjs`).
5. Merge with a merge commit (`Merge CS-###: <title>`), which keeps each item's commits together in history.
   The branch is deleted on merge.
6. After the merge, remove the task's worktree and scratch files (`git worktree remove <path>`, then
   `git worktree prune`). Never delete a worktree that has unmerged or uncommitted work.

Nobody pushes straight to `main`, and nobody force-pushes it.

## Backlog work

Open work lives in [BACKLOG.md](BACKLOG.md) and `work/CS-###/`. A pull request for a backlog item names the
item, meets its Definition of done, and updates the item's status in the same pull request.

## Before you open a pull request

```
pnpm install
pnpm typecheck
pnpm test
node work/check.mjs
```

AI research features are proven by runs in the app, on every sample brand, with both Claude and Codex. Add
the evidence to the item's folder or `docs/judges/results/`.

Any test of the app that uses AI models, inside the app (research, workflow runs, making), runs on Sonnet
with effort Low and nothing else. Pick them in the app's model and effort choice before starting the run.

No em dashes in UI copy, docs or prompts.
