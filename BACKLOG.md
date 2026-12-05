# Content Studio backlog

All open work for Content Studio: the local web app that researches, plans and makes content for a brand, and its server.

## How this works

- This file is the list: one row per item, with the columns ID, Title, Category, Type and Status. Open items are grouped by Category in this order: Serious bugs, UI/UX, Moderate bugs, Enhancements, New features, Minor bugs, smallest first within each. Lane picks which to work on next. Each ID links to its folder, `work/<ID>/`, which holds everything an agent needs for that item.
- In every open item's `item.md`, the lines right after the type line are, in this order:
  - `Category: <one of the categories above>`, the same as the table.
  - `Parent: <ID>`, optional, when the item is part of a bigger one.
  - `Blocks: <ID>, <ID>`, optional, the items that can't finish before this one.
  - `Serves: Client 1`, or another goal the item moves forward.
  - `Changes: <screen>/<region>` for UI work, or `Changes: flow <name>` for work with no UI change.
- To hand an item to an agent, give it the folder path. The agent reads only that folder and docs/BRIEF.md.
- Folder contents depend on the type, and nothing else goes in (no plans, designs, task lists or implementation notes):
  - **Bug**: `item.md` with Current behavior, Desired behavior, Definition of done.
  - **Enhancement**: `item.md` with Desired behavior, Desired user experience and UI, Definition of done; plus `wireframe.html`.
  - **UI refactor**: `item.md` with Intent and Definition of done; `current.html` (today's screenshots on one page, images in the folder); `wireframe.html`.
  - An item with no UI leaves out the wireframe and says "No UI change" in `item.md`.
  - Any type: `decisions/`, one file per question for Lane (see Decisions below).
- One item per problem, not per device. When an item concerns only one device, pose or size , `item.md` says so.
- Behavior and Definition of done are Gherkin: Given, When, Then, one behavior per scenario, observable by a person or a test.
- Wireframes are low fidelity: grey boxes and labels, one labelled frame per state, each page opens on its own.
- Done is judged by a panel of judges who check the finished work against the item's folder, and nothing else.
- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed. Claude sets each one at the step it names and keeps it current:
  - **Queued**: filed and waiting. Set when the item is filed.
  - **In progress**: an agent is working on it. Set when the agent starts.
  - **Needs decision**: at least one of its decisions is Open. Set when a decision is filed; once all are Decided it goes back to Queued (or In progress).
  - **Done**: merged to main, not yet on Lane's device. Set on merge.
  - **Installed**: running in the local app Lane uses, rebuilt from main. Set after the rebuild.
  - **Deployed**: live on a hosted server. Set after the deploy. For an item that is not hosted, Installed is the final state.
- Done, Installed and Deployed are finished. A finished item never needs an Open decision and stays in the table, at the bottom of the list in the order it finished, until Lane archives it, so Lane can see where everything stands.
- Decisions are children of their item: one file per question in `work/<ID>/decisions/`, numbered within the item (`D-01.md`, `D-02.md`, ...) and never reused. `item.md` keeps only the behavior, with at most a one-line pointer to the decision. Every decision file has this shape:

  ```
  # D-01: <the question as a short title>

  Status: Open

  ## Question

  <plain sentences, enough context to decide without opening anything else; link the mock or Playout feature if there is one>

  ## Options

  - A: <label>. <what it means and costs>
  - B: <label>. <what it means and costs>

  Recommendation: <letter or none>. <one sentence why>

  ## Answer
  ```

  Answer stays empty while Open. Once Lane decides, Status becomes `Decided` and Answer holds `Choice: <letter or text>`, `Decided: <YYYY-MM-DD>` and, if needed, `Note: <text>`.
- Lane answers in the backlog viewer app, which writes the Answer into the file, or by telling Claude in chat, and Claude writes the Answer. Whoever writes it also updates the item's status. Decision files stay as the record until the item is archived.
- An agent with a question it can't resolve from the item, docs/BRIEF.md or research files a new decision under the item and sets the item to Needs decision, instead of asking in prose.
- To add an item: take the next free ID, add a row in its Category, create `work/<ID>/` with the files its type needs and the lines above, and run `node work/check.mjs`.
- Archiving an item means deleting its row and its folder. Git keeps the history. Only Lane archives.

## Items

| ID | Title | Category | Type | Status |
|---|---|---|---|---|
| [CS-017](work/CS-017/) | Research comes back with ideas, judged by what did well in the niche, in plain words | Serious bugs | Bug | Queued |
| [CS-012](work/CS-012/) | First comment field for LinkedIn posts with links | Enhancements | Enhancement | Queued |
| [CS-013](work/CS-013/) | Verify a screen-in-hand clip made from a green still with a paid video model | Enhancements | Enhancement | Queued |
| [CS-014](work/CS-014/) | Verify recorded voice and camera on Mac, Safari and real iPhone footage | Enhancements | Enhancement | Queued |
| [CS-011](work/CS-011/) | Read X posts | Enhancements | Enhancement | Queued |
| [CS-010](work/CS-010/) | Read a person's own LinkedIn posts while signed in | Enhancements | Enhancement | Queued |
| [CS-021](work/CS-021/) | Agents understand an example well enough to reproduce its format | Enhancements | Enhancement | In progress |
| [CS-018](work/CS-018/) | The brand page's AI research works on its own, every time | Enhancements | Enhancement | In progress |
| [CS-022](work/CS-022/) | Make content from a style, from the Backlog | New features | Enhancement | In progress |
| [CS-002](work/CS-002/) | Screen-in-hand video | New features | Enhancement | Done |
| [CS-003](work/CS-003/) | Real-photo start frames for organic-looking people | Enhancements | Enhancement | Done |
| [CS-004](work/CS-004/) | Text-only posts | New features | Enhancement | Done |
| [CS-005](work/CS-005/) | Recorded voice and camera, and formats as a framework | New features | Enhancement | Done |
| [CS-006](work/CS-006/) | Meme and reaction videos | New features | Enhancement | Done |
| [CS-007](work/CS-007/) | Final step with the timeline and comments | New features | Enhancement | Done |
| [CS-008](work/CS-008/) | One feedback rail | Enhancements | Enhancement | Done |
| [CS-009](work/CS-009/) | Comments on Board and Drafts | Enhancements | Enhancement | Done |
| [CS-001](work/CS-001/) | Generate ideas on Backlog: a guided start, researched ideas in the Keep or Reject deck | UI/UX | UI refactor | Done |
| [CS-015](work/CS-015/) | Agent chat in its own popover, out of the side pane | UI/UX | UI refactor | Done |
| [CS-016](work/CS-016/) | Comment markers and arrow popovers on the canvas and the timeline | UI/UX | UI refactor | Done |
| [CS-019](work/CS-019/) | Every screen cleaned up, prettier and more fun to use | UI/UX | UI refactor | Done |
| [CS-020](work/CS-020/) | Knowledge per brand, and How things get made as a library of styles | New features | Enhancement | Done |
