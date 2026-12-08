# Brand and Workflows: what was run for real

Runs in the app on December 8, 2026, in a copy of the sample studio. Every agent run was Claude, Sonnet 5.5, effort Low, picked in the app before it started, with one exception listed at the end. Nothing was seeded by hand: every competitor, creator, note, source, format, strategy and idea below was made by a run or typed into the app.

## Setting up a brand

| Shot | What it shows |
| --- | --- |
| 01 | The start screen: a name, a website, and the agent to use. |
| 02 | Onyx Coffee Lab, set up from the name and `onyxcoffeelab.com` with nothing added. Eleven steps, the open step, the brand so far and the tray. |
| 03 | An agent wanting to run a command asks on the setup step itself. |
| 04 | Counter Culture Coffee: a competitor added before its step ran ("Step 5 started from it") and a creator added while its step ran ("Handed to step 6 while it ran"). A video added after its step was done was read on its own. |
| 05, 06 | The one review. Changes that wait for an OK come first, then what was found, each with Keep and No. One note and one competitor were dropped. |
| 07 | The strategy draft, then locked by the person on Brand. |
| 08 | Setup done: 11 of 11 steps, with first ideas in the Backlog. |
| 09 | "Fill what is missing" on the empty sample brand. Its website is a placeholder, so each step said what it needed and saved nothing. |

Both new brands went through all eleven steps. Onyx ended with 11 notes kept (6 facts, 5 on voice), 1 account, colors and type, 3 asset sheets, 3 competitors, 5 creators, 26 sources, 1 format, a locked strategy and 1 idea. Counter Culture ended with 1 account, 3 asset sheets, 4 competitors (one more dropped), 4 creators, 42 sources, 1 format, a locked strategy and 3 ideas (2 kept, 1 turned down). Its 10 notes still wait for an OK: its review was passed before "Keep the other N and go on" was fixed to keep them, which the Onyx review then showed working.

## Research and making

| Shot | What it shows |
| --- | --- |
| 10, 11, 12 | Research runs on the sample brands: Find competitors on Harbor Rope Co and Corner Loaf, Find creators on Fernway Coffee. Find sources also ran on Onyx. |
| 13 | A step's knowledge popover: where the item came from and how the step reads it. |
| 14 | Restoring an earlier version of a step. It is written as a new version. |
| 15, 16 | Reset to default, and the history kept afterwards. |
| 17, 18, 19 | A workflow made from a prompt: the form, the draft, and the saved workflow. |
| 20, 21, 22 | The Studio on Counter Culture's first kept idea. Two comments saved and nothing ran. Act pressed. Both done, with the earliest step run once and the step after it once. |
| 23 | A step's "Model and effort", changed for one brand. |
| 24 | "Follow it as it is now": a stopped piece taking up its workflow as changed. |
| 25 | A whole making run to Final: a text post for Fernway. Board, the person's notes, drafts, pick, fresh eyes (sent back once, passed the second time), final. |
| 26 | A dropped file with the name an agent suggested from what it shows. |

## Not run

- Making a video or a picture past "Pick a draft". Those steps use image and video models and the person's own recordings, which the Sonnet-only rule for tests leaves out.
- Anything on Codex or Antigravity on purpose. See below.

## One exception

At the time of these runs the shipped "Fresh eyes" check asked a different agent from the one that made the work whenever two were connected. On the Fernway text post that sent two short looks to Codex (the first finished in about 20 seconds, the second was stopped). The step was then set to the default agent in Fernway's own version of the workflow, and the run was finished on Claude Sonnet Low.

That has since changed: which agent checks is the person's choice for the brand, and nothing goes to a second agent unless they picked it. This is covered by a test with two pretend agents (`server/test/checker.test.ts`), with no real second-agent runs.
