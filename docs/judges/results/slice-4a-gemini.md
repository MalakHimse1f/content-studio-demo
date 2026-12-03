### 1. Is this slice likely to meet the user's expectations?

**Mostly yes — the core mental model is strong and fits Lane's brief well.**
- **Sheets with named view gaps** ([Sheet.tsx](file:///C:/Users/Lane/content-studio/web/src/pages/Sheet.tsx), [sheets.ts](file:///C:/Users/Lane/content-studio/shared/src/sheets.ts)) directly deliver on "show don't tell" and consistency: you can see at a glance which views a character, product, or place still lacks, drop photos straight onto a slot, keep exact `labelText` for products, lock repeating `promptText`, and mark AI-made people (`isAi`) for disclosure.
- **Playbooks changed by asking** ([Playbook.tsx](file:///C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx), [playbooks.ts](file:///C:/Users/Lane/content-studio/server/src/ops/playbooks.ts)) hit Lane's "above all, make the generation systems flexible, so that they can be changed simply by the user asking in the app" requirement directly. The real Claude run in `05-playbook-changed-by-claude.png` ("Can we make sure our prompts for videos help us get this lighting quality?" + attached photo → updated playbook with diff and undo) proves the workflow works end to end.
- **Craft defaults** in [playbooks.ts](file:///C:/Users/Lane/content-studio/shared/src/playbooks.ts) faithfully encode Lane's stated preferences (motion graphics in code rather than video gen, unpolished UGC with honesty/disclosure, multi-shot keyframe + last-frame chaining, no AI-slop buzzwords).
- **No-conversations / contextual UX (B1)** is respected: no thread lists or global chat, contextual actions sit at the top of the right pane, and outside-agent / web-tainted changes wait for one-tap approval with the actual diff shown inline.

---

### 2. What would make it a better fit?

- **Make the Brand kit look and act like a real brand kit**, not a generic 2-slot sheet with key-value text inputs. SPEC 14A (`LB-1`) calls for logo, colour swatches + hex, type pairing, and image style with good/bad examples.
- **Let users inspect earlier playbook versions before restoring them.** Right now [Playbook.tsx:80-85](file:///C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx#L80-L85) only lists each version's `changeNote` and a **Go back to this** button with no way to preview what that version says or diff it against the current one.
- **Reduce vertical scrolling on the Library home page.** Five stacked sheet sections (each with a tall dashed `Add a ...` card even when empty) push **How things get made** several screens down. A quiet section-jump chip strip (or compact empty-group rows) would make both sheets and playbooks immediately reachable.
- **Match the right-pane prompt placeholder to the playbook on screen.** Currently [context.ts:427](file:///C:/Users/Lane/content-studio/web/src/agent/context.ts#L427) hardcodes `e.g. make our videos get this kind of light` on *every* playbook — including writing, carousels, and sheets.

---

### 3. Is anything directly contradictory to their description?

No major architectural contradictions, and B1 ("no conversations", quiet contextual pane, no left-edge borders) is followed. Two smaller tensions:
- **"The user should never have to question the UI"**: In `03-product-sheet.png`, the view-assignment dropdown under an extra reference photo displays the raw filename (`gift-bag.jpg`), which looks like a file switcher rather than a "Use as a view…" control ([Sheet.tsx:106](file:///C:/Users/Lane/content-studio/web/src/pages/Sheet.tsx#L106)).
- **Monochrome chrome (DS-1 / P3)**: Added diff lines use a light green background (`#e9f5e9`, [app.css:638](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L638)) and `Check details` badges use warm amber (`#fffaf0` / `#e3c27a`, [app.css:590](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L590)). Both are quiet and functional, so this is mild, not garish — just worth keeping disciplined.

---

### 4. Is it up to the polish of the prototype?

**Close on Sheets, slightly below on Playbooks and Brand kit.**
- The sheet cards (`01-library.png`) and sheet view grids (`03-product-sheet.png`, `04-character-sheet.png`, `08-narrow-sheet.png`) look crisp, calm, and like real software.
- Three visible polish slips hold it back from prototype quality:
  1. **Clipped diff text (`05-playbook-changed-by-claude.png`)**: The `Last change` box slices the bottom green line in half horizontally with no scroll cue or expand toggle ([app.css:632](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L632)).
  2. **Redundant receipt card (`05-playbook-changed-by-claude.png`)**: While viewing `Video clips`, the right pane renders a `Playbook changed · Video clips · Open` card that links to the page already open ([ContextPane.tsx:49](file:///C:/Users/Lane/content-studio/web/src/agent/ContextPane.tsx#L49)).
  3. **Truncated card titles (`01-library.png`)**: `Sample: House blend 3...` and `Sample: Pour-over ser...` clip on one line ([app.css:587](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L587)) where a 2-line clamp would keep them legible. Also every playbook row in `02-library-playbooks.png` repeats the same lightbulb icon ([Library.tsx:118](file:///C:/Users/Lane/content-studio/web/src/pages/Library.tsx#L118)).

---

### 5. Real bugs

1. **Outside agent's `scope: 'everyone'` playbook proposals are completely invisible in the UI** — [waiting.ts:19](file:///C:/Users/Lane/content-studio/web/src/lib/waiting.ts#L19), [Brand.tsx:27](file:///C:/Users/Lane/content-studio/web/src/pages/Brand.tsx#L27), [suggest.ts:50-51](file:///C:/Users/Lane/content-studio/server/src/ops/suggest.ts#L50-L51), [playbooks.ts:76](file:///C:/Users/Lane/content-studio/server/src/ops/playbooks.ts#L76).
   When an outside MCP agent (`threadId: null`, `workspaceId: null`) proposes a `playbook_save` with `scope: 'everyone'` (or `playbook_reset` on an `'everyone'` playbook) after reading the web, the created `suggestion` has `workspaceId: null` and `threadId: null`. Both `waiting.ts:19` (`!o.data.threadId && o.workspaceId`) and `Brand.tsx:27` (`s.workspaceId === workspace.id`) filter out `workspaceId === null`, so the user can never see, approve, or reject it.
2. **Omitting `scope` on `playbook_save` silently overwrites an `'everyone'` playbook for all clients** — [playbooks.ts:63](file:///C:/Users/Lane/content-studio/server/src/ops/playbooks.ts#L63).
   `const where = input.scope ?? (base?.doc?.data.scope ?? (workspaceId ? 'workspace' : 'everyone'))` inherits `'everyone'` whenever a global override exists, even if the user is inside one client workspace and asks for a client-specific change (and the tool description at [playbooks.ts:53](file:///C:/Users/Lane/content-studio/server/src/ops/playbooks.ts#L53) implies omitting `scope` is workspace-local).
3. **Web-tainted agent replacing an existing sheet view skips the `check: true` guard** — [library.ts:71](file:///C:/Users/Lane/content-studio/server/src/ops/library.ts#L71).
   `readWeb(ctx) && !input.remove && !pictureFor(current.data, slot)` evaluates to `false` when `slot` already has a picture. An agent that has read the web can overwrite an approved `Front` or `Label close-up` image without triggering the `Check details` banner or warning.
4. **First-time playbook suggestions have no conflict check and can silently overwrite newer edits** — [playbooks.ts:76](file:///C:/Users/Lane/content-studio/server/src/ops/playbooks.ts#L76).
   When a web-tainted agent suggests the first change to a shipped playbook (`doc === null`), `suggest()` gets neither `id` nor `rev` (`targets: []`). If the user or another agent edits the playbook before **Yes, do it** is clicked, `suggestion_decide` does not detect the conflict and overwrites the newer version.
5. **Deleting a custom playbook has no confirmation and leaves the right pane showing Backlog** — [Playbook.tsx:33](file:///C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx#L33), [Playbook.tsx:70](file:///C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx#L70), [App.tsx:240-246](file:///C:/Users/Lane/content-studio/web/src/App.tsx#L240-L246), [context.ts:122](file:///C:/Users/Lane/content-studio/web/src/agent/context.ts#L122).
   `reset()` calls `playbook_reset` in one click (unlike `Sheet.tsx:135-137` which confirms removal) and never calls `go('library')`. For a non-builtin playbook, `book` becomes `undefined`, the center falls back to `<Library />` at stale hash `#/library/how-<deleted>`, and `ContextPane` falls through to the **Backlog** fallback.
6. **Redundant "Open" receipt card for the currently open playbook** — [ContextPane.tsx:49](file:///C:/Users/Lane/content-studio/web/src/agent/ContextPane.tsx#L49).
   `d.id !== thing?.id` fails to suppress the receipt for the active playbook because playbook routes use `how-<key>` rather than `doc.id` (`thing` is `null`), so `book?.doc?.id` is never excluded.
7. **Diff box clips the bottom line mid-text** — [app.css:632](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L632).
   `.changed .changes { max-height: 300px; overflow: auto }` cuts off lines mid-height on the Playbook page (`05-playbook-changed-by-claude.png`) with no visual scroll affordance or expand control.
8. **Silent no-op when saving a sheet with a cleared name** — [Sheet.tsx:76](file:///C:/Users/Lane/content-studio/web/src/pages/Sheet.tsx#L76), [Sheet.tsx:142](file:///C:/Users/Lane/content-studio/web/src/pages/Sheet.tsx#L142).
   Because the floating Save button is outside the `<form>`, clicking Save after clearing the `Name` field hits `if (!now.name.trim()) return` silently without disabling the button or triggering validation feedback.

---

### Verdict

**Revise before sign-off.** The core Library + Playbooks design is a great fit for Lane's brief and the real Claude playbook edit works convincingly, but the invisible global suggestions bug, the silent `'everyone'` scope overwrite, the missed web-taint check on replaced sheet views, and the visible UI slips in `03`/`05` should be fixed first.

### Prioritized changes

1. **[must]** Surface `workspaceId: null` suggestions (outside-agent `'everyone'` playbook changes/resets) in `useWaiting` ([waiting.ts:19](file:///C:/Users/Lane/content-studio/web/src/lib/waiting.ts#L19)) and on Brand ([Brand.tsx:27](file:///C:/Users/Lane/content-studio/web/src/pages/Brand.tsx#L27)), and pass `rev: standing?.doc?.rev ?? 0` in suggested `playbook_save` inputs ([playbooks.ts:76](file:///C:/Users/Lane/content-studio/server/src/ops/playbooks.ts#L76)) so stale suggestions can't overwrite newer edits.
2. **[must]** Default `playbook_save` scope to `'workspace'` whenever `workspaceId` is present and `input.scope` is omitted ([playbooks.ts:63](file:///C:/Users/Lane/content-studio/server/src/ops/playbooks.ts#L63)), rather than silently inheriting `'everyone'` and mutating other clients.
3. **[must]** Set `check: true` in `library_picture` whenever `readWeb(ctx) && !input.remove` — including when *replacing* an existing view ([library.ts:71](file:///C:/Users/Lane/content-studio/server/src/ops/library.ts#L71)).
4. **[must]** Require confirmation before `playbook_reset` (matching `Sheet.tsx`'s two-step removal), and navigate with `go('library')` when deleting a custom playbook ([Playbook.tsx:33](file:///C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx#L33), [Playbook.tsx:70](file:///C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx#L70)).
5. **[should]** Exclude `book?.doc?.id` in [ContextPane.tsx:49](file:///C:/Users/Lane/content-studio/web/src/agent/ContextPane.tsx#L49) so editing the open playbook doesn't render a redundant **Open** receipt card beside it.
6. **[should]** Fix the clipped `Last change` diff box ([app.css:632](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L632)) — either let it expand naturally on the Playbook page or show a clean "Show all N lines" toggle instead of slicing text at 300 px.
7. **[should]** Change the unassigned reference dropdown's default option in [Sheet.tsx:106](file:///C:/Users/Lane/content-studio/web/src/pages/Sheet.tsx#L106) from the raw filename (`gift-bag.jpg`) to `"Use as a view…"` (and disable Save in [Sheet.tsx:142](file:///C:/Users/Lane/content-studio/web/src/pages/Sheet.tsx#L142) when `!now.name.trim()`).
8. **[should]** Let users preview/diff an earlier playbook version before clicking **Go back to this** ([Playbook.tsx:80-85](file:///C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx#L80-L85)), and tailor the right-pane placeholder in [context.ts:427](file:///C:/Users/Lane/content-studio/web/src/agent/context.ts#L427) per playbook key.
9. **[could]** Allow 2-line titles on `.sheet-card b` ([app.css:587](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L587)), use distinct icons per playbook category in [Library.tsx:118](file:///C:/Users/Lane/content-studio/web/src/pages/Library.tsx#L118), and add a quiet section-jump bar at the top of Library.
10. **[could]** Give the **Brand kit** sheet dedicated colour swatch + hex and typography controls to match SPEC 14A (`LB-1`), and toast a clear message when a non-image file is dropped onto a sheet slot.
