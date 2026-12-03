**Verdict:** Solid architecture and visual restraint, but the right pane is still a per-page chat box in disguise and four verified backend/UI bugs need fixing before building Slice 3 on top of it.

### Answers to the four questions
1. **Meets expectations?** Partially. Multi-agent orchestration (Claude, Codex, Antigravity), live streaming, spend gates, and shared team notes are strong foundations, and the black/white/gray aesthetic is crisp. However, the core "crafted workflow, not chat" shift (BRIEF B1) is only half-done.
2. **How to make it a better fit:** Give `ContextPane` real page/item inspector slots above the ask bar so future slices (Backlog items, Deck, Studio boards, Brand strategy) own the right pane instead of inheriting a chat column; keep contextual actions permanently reachable; fix the spend-gate matching bugs before media tools are wired in.
3. **Direct contradictions to the user's description?** Yes: `ContextPane` is still visually an ask-and-reply sidebar with a bottom composer (`03-backlog.png`, `06-backlog-answered.png`), one button still just prefills the input box (`Teach it your taste`), `Ask for one post idea` outputs unactionable prose in the sidebar instead of a Backlog item, and one Antigravity timeout error still says `"a new conversation"`.
4. **Polish vs. prototype:** Clean typography, quiet nav, and nice responsive collapse (`11-narrow-900.png`, `12-narrow-744.png`), though `.pick-pop`, `.nextup.lead`, and `.chip.on` use stark `#000` borders that are heavier than the prototype's quiet hairline aesthetic (P3), and the right pane has large empty white voids (`02-backlog-new.png`, `08-brand.png`).

---

### Verified Bugs (ordered by severity)

1. **High — Paid-tool server matching is a loose substring check**
   - **Where:** [paid.ts:30](file:///C:/Users/Lane/content-studio/server/src/agents/paid.ts#L30)
   - **What is wrong:** `coversServer(named, server)` checks `words(server).replace(/_/g, '').includes(words(named).replace(/_/g, ''))` without stripping `claude_ai_`. An estimate with `tool: "ai"` or `"claude"` matches *every* `claude_ai_*` connector (Artlist, Higgsfield, ElevenLabs).
   - **User experience:** Approving an estimate for one service (or a vague tool name) can authorize paid calls on a different enabled connector that shares a tool name (e.g., `generate_image`).
   - **Fix:** Strip `^claude_ai_` from both strings and require exact `sameName(...)` equality; reject estimates whose `tool` doesn't match an enabled connector.

2. **High — Codex paid-tool gate can match the wrong in-flight tool call**
   - **Where:** [codex.ts:139](file:///C:/Users/Lane/content-studio/server/src/agents/codex.ts#L139), [codex.ts:143-148](file:///C:/Users/Lane/content-studio/server/src/agents/codex.ts#L143-L148), [codex.ts:171-175](file:///C:/Users/Lane/content-studio/server/src/agents/codex.ts#L171-L175)
   - **What is wrong:** `#calls` records MCP calls on `item/started`, never removes them on `item/completed`, and `mcpServer/elicitation/request` guesses the call via `[...this.#calls.values()].reverse().find(...)`.
   - **User experience:** If Codex runs a free tool on the same server after (or in parallel with) a paid tool, elicitation can resolve to the free tool and auto-approve a paid call without an estimate.
   - **Fix:** Remove completed items from `#calls` on `item/completed`; if multiple calls on `p.serverName` are active or the tool can't be uniquely identified, default to `unclearAsk` (never auto-allow).

3. **Medium — "Apply to all" destroys note history and turns "Undo" into permanent delete**
   - **Where:** [core.ts:93-96](file:///C:/Users/Lane/content-studio/server/src/ops/core.ts#L93-L96), [SavedNote.tsx:8-10](file:///C:/Users/Lane/content-studio/web/src/agent/SavedNote.tsx#L8-L10)
   - **What is wrong:** Changing a note's scope deletes the doc and creates a new one at `rev = 1`. `SavedNote` decides `changed = note.rev > 1`, so clicking **Undo** after **Apply to all** calls `note_remove` instead of reverting the scope.
   - **User experience:** User clicks "Apply to all", changes their mind, clicks "Undo", and their note vanishes completely.
   - **Fix:** Update `workspaceId` and `scope` in place (preserving `id` and `rev` history) instead of remove+recreate, or track the previous state explicitly.

4. **Medium — Contextual action buttons disappear permanently after one request**
   - **Where:** [ContextPane.tsx:38](file:///C:/Users/Lane/content-studio/web/src/agent/ContextPane.tsx#L38), [ContextPane.tsx:88-90](file:///C:/Users/Lane/content-studio/web/src/agent/ContextPane.tsx#L88-L90), `08-brand.png` vs `03-backlog.png`
   - **What is wrong:** `tries` (`Pin down the voice`, `Find what's missing`, `See who's doing it well`) only render when `!current && queued.length === 0`. Because `current` is `read.at(-1)` with no dismiss/clear state, the first request ever made on a page hides those actions forever.
   - **User experience:** On Brand, once a user asks anything once, "Pin down the voice" and "Find what's missing" are gone permanently, and last week's reply stays pinned at the top.
   - **Fix:** Keep page-level actions accessible (e.g., on the page itself or in a collapsible header strip) and allow dismissing/folding the latest completed request into `Earlier`.

5. **Low — User-visible Antigravity timeout error says `"a new conversation"`**
   - **Where:** [acp.ts:187](file:///C:/Users/Lane/content-studio/server/src/agents/acp.ts#L187), [acp.ts:261](file:///C:/Users/Lane/content-studio/server/src/agents/acp.ts#L261)
   - **What is wrong:** `withDeadline(..., 'a new conversation')` surfaces `"Antigravity did not answer a new conversation."`, violating B1.
   - **Fix:** Change the label to `'starting a session'` or `'starting up'`.

---

### Design, UX & Prototype Alignment (opinions, not code bugs)

1. **High — Right pane still reads as a per-page chat panel, and will fight future slices**
   - **Where:** [ContextPane.tsx:76-111](file:///C:/Users/Lane/content-studio/web/src/agent/ContextPane.tsx#L76-L111), `02-backlog-new.png`, `03-backlog.png`, `08-brand.png`
   - **Issue:** In `SPEC.md` (LN-4), the right pane is a context inspector (selected item details, research summary, strategy status). Here, `ContextPane` is hardwired as an ask-and-reply feed + bottom composer. Also, `Teach it your taste` ([context.ts:30](file:///C:/Users/Lane/content-studio/web/src/agent/context.ts#L30)) uses `run: false` to stuff text into the composer, contradicting B1 ("Buttons do the work; they do not just fill a message box").
   - **Fix:** Refactor `ContextPane` so each page passes its own inspector body as `children`, with active agent work and the ask bar docked quietly beneath it. Wire `Teach it your taste` directly to open the Learning drawer.

2. **Medium — `Ask for one post idea` dead-ends in sidebar prose**
   - **Where:** [Backlog.tsx:48](file:///C:/Users/Lane/content-studio/web/src/pages/Backlog.tsx#L48), [tasks.ts:14-17](file:///C:/Users/Lane/content-studio/web/src/lib/tasks.ts#L14-L17), `03-backlog.png`
   - **Issue:** Clicking the primary Backlog CTA produces a paragraph in the right pane (`03-backlog.png`) with no way to accept, reject, or open it. Users will ask "now how do I use this?"
   - **Fix:** Acceptable as a temporary Slice 2b stub only if Slice 3 immediately replaces it with real concept creation; until then, frame the card copy honestly so users know it's a quick brainstorm rather than a pipeline item.

3. **Low — Heavy `#000` borders on popovers/cards clash with quiet chrome (P3)**
   - **Where:** [app.css:72](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L72), [app.css:270](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L270), `03-backlog.png`, `04-agent-model-effort.png`
   - **Fix:** Soften `.nextup.lead` and `.pick-pop` borders to `var(--bd2)` or subtle shadow, matching the prototype's quiet monochrome styling.

---

### What I did not check
- Did not run tests, start the server, or exercise live Claude/Codex/Antigravity CLIs, MCP bridge, or WebSocket reconnects.
- Did not inspect `studio.html` in a browser (relied on `SPEC.md` and `slice-2b/*.png`) or review `server/src/store/` and `server/src/http/` beyond the commit diff.
