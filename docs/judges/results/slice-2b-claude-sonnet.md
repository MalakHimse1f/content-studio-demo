**Verdict: Not ready to sign off. The foundation is solid and the thread model is gone from view, but the right pane still behaves like a chat sidebar and has dead ends. I judged commit 46fce6a.**

## Verified in code (by severity)

**1. The suggested actions disappear for good after the first request.**
- **Where:** `web/src/agent/ContextPane.tsx:89` renders them only when `!current && queued.length === 0`. Screenshots 03 and 08 show the two states.
- **Experience:** After one request on Backlog, "See who's doing it well" and "Teach it your taste" never return. On Brand, the same happens to "Pin down the voice" and "Find what's missing". The user wonders how to do that again.
- **Fix:** Make them permanent, crafted actions for each screen, either in the page body or fixed in the pane header.

**2. "Teach it your taste" only fills the message box.**
- **Where:** `context.ts:30` (`run: false`) and `ContextPane.tsx:57` (`plant`).
- **Experience:** The button types "Remember this for everything we make:" and waits. B1 says: "Buttons do the work; they do not just fill a message box."
- **Fix:** Open the notes drawer's add field, as Backlog step 3 already does, or show a small inline "What should every agent remember?" field with Save.

**3. Answering the agent's questions hides the questions.**
- **Where:** `ContextPane.tsx:38-41`; only the latest request stays open.
- **Experience:** "Pin down the voice" asks five questions. After the first reply, they fold under "Earlier here". Answering one at a time means reopening them repeatedly.
- **Fix:** Make this a small form with five fields and Save. More generally, keep a question open until it is answered.

**4. Voice results never show on Brand.**
- **Where:** `Brand.tsx:17` lists only `topic === 'facts'`. The voice action (`context.ts:18`) just says "save … to notes".
- **Experience:** The user pins down the voice, and the page about the brand doesn't change. Voice notes only appear in the drawer or among Backlog's last three.
- **Fix:** Show all of this brand's notes on Brand, grouped as Voice, Facts, Visual and so on.

**5. Past requests become indistinguishable.**
- **Where:** `ContextPane.tsx` `Earlier`.
- **Experience:** Pressing "Ask for one post idea" three times gives three identical rows. The ideas, the actual output, are hidden behind them.
- **Fix:** See finding 8. At minimum, title each row from the result.

**6. Smaller bugs**
- An approval is headed "You asked · You approved up to…" (`requests.ts:9`, `RequestView.tsx:36`). It also pushes the original request and its estimate card into Earlier once nothing there is waiting.
- Attachments are lost on navigation. Text is kept in `drafts`, but files are component state and `App.tsx:49` remounts the pane.
- For an updated note, "Apply to all" recreates it at rev 1 (`ops/core.ts` `note_save`). The receipt's Undo then deletes the whole note instead of reverting the change (`SavedNote.tsx`).
- A finished studio step keeps its command wording, "Save a note for future agents" (`Parts.tsx:19`). Screenshot 05-live-3 shows that line twice, as step and as live status.
- The usage-limit message says "Switch to another agent below and carry on" (`Parts.tsx:113`), but there is no retry button. The user has to ask again.

## Contradictions and fit (judgement)

**7. The pane is still a chat in disguise.** Screenshots 03, 06 and 07 show "You asked · 16 min ago", then an agent avatar and prose reply, history, and a docked composer with attach, model picker and send. Removing thread titles fixed the juggling, but not the shape. The pane header only repeats the brand name. The prototype's pane (SPEC LN-4) describes the thing and its next action.
- **Fix:** Lead the pane with state and next step. Show the active request as a compact progress card. Put results on the page, and replace "Earlier here" with "What changed" (notes saved, facts added, undo). Shrink the ask box to one line until focused, with the picker behind it.

**8. Work has nowhere to land.** The post idea in screenshot 03 exists only as pane text, while the page still says "Start with one idea". There is no keep, reject-with-reason or open action. The system prompt tells agents to "put the work into the studio", but this slice's actions cannot save an idea.
- This matters for later slices: the brief needs ideas catalogued so they aren't repeated. Building more on prose replies will make that harder.
- **Fix:** Add a minimal `concept_save` and a Backlog card with Keep and "Not for us, because…". Otherwise remove the button until concepts exist.
- Related: `place` already supports `kind:id`. Make comments anchor beside items (FB-2) next, rather than extending the page-level request list.

## Polish against the prototype

The type, monochrome chrome, quiet selection, notes receipt, honest status and agent cards are good. What falls short:
- Backlog is mostly empty space with one repeated button (03). It feels like a placeholder beside an active chat.
- "What gets read first" (`Backlog.tsx:22,54`) shows the description and last three notes, although agents are given every active note. Call it "Latest notes" or show them all.
- The picker (04) exposes "Default (recommended)", "9 more" and five effort chips. Offer Quick, Balanced and Deep first, with exact models under More.
- First run (01) is clean, but doesn't say what the dots mean.
- "Waiting for you" uses a speech-bubble icon (`Nav.tsx:82`) and only jumps to the first item. Use an alert or clock icon and list the items.
- At 744 px (12), results stack below the page and could land out of view.

## Meets expectations?

Partly. Driving three agents, switching effort, remembering notes and approving spend look credible. "The user should never have to question the UI" and "crafted UXs" are not yet met. Fix 1–4 and 8 first.

## Not checked

- I ran nothing. Motion, live updates, spend approval, errors and sign-in states were not exercised.
- I did not render the prototype; I compared against sections of SPEC.md.
- I did not audit the provider drivers, MCP server or bridge, tests, accessibility or contrast, or most of the CSS. I only partly read the paid-tool gate.
- I did no web research; question 2 rests on the brief, the prototype spec and the code.
