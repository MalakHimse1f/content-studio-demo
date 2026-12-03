### Verdict on Slice 2

#### 1. Is this slice likely to meet the user's expectations?
**Yes, largely — it is a strong, honest foundation.** It delivers the core promise of [BRIEF.md](file:///C:/Users/Lane/content-studio/docs/BRIEF.md): a local, self-hosted app driving Lane's existing Claude, Codex, and Antigravity subscriptions with no passwords or API keys, T3 Code–style orchestration (studio threads decoupled from provider sessions with history handoff), live WebSocket updates without reloads, an agent/model/effort switcher, accurate typing dots vs. labelled work lines, queue/stop, permission prompts, spend-approval cards, quiet saved-note receipts with Undo, the "What agents know" drawer, and outside-agent MCP connection commands.

Two gaps dull the experience right now:
- **Overwriting the global Default agent on chat switch** ([manager.ts:268](file:///C:/Users/Lane/content-studio/server/src/agents/manager.ts#L268)) makes the Agents page's explicit `Make default` button feel unreliable (`01` shows Claude as Default; `08` shows Antigravity as Default merely because the user chatted with it in `04`).
- **A few rough edges in real interactions** (non-image attachments breaking in chat bubbles, monthly budget bypasses, and "Waiting for you" not selecting the waiting thread) would surprise a user testing this slice seriously.

---

#### 2. What could we do to make it a better fit? (Ranked)

1. **[Must fix now] Enforce the monthly spending limit on unit mismatches and unknown ceilings** — [agents.ts:91-94](file:///C:/Users/Lane/content-studio/server/src/ops/agents.ts#L91-L94).
   - *Change:* Normalize unit names (e.g., `credit`/`credits`, case), and when `monthlyLimit > 0`, do not silently skip enforcement if `current.data.unit !== unit` or `current.data.ceiling === null`; either block or require explicit acknowledgement that the charge cannot be checked against the monthly cap.
   - *Why:* Brand promises *"A monthly limit stops anything that would pass it"* (D4) and the brief stresses clear, trustworthy guardrails (*"The user should never have to question the UI"*).

2. **[Must fix now] Fix non-image attachments rendering as broken `<img>` tags** — [manager.ts:264](file:///C:/Users/Lane/content-studio/server/src/agents/manager.ts#L264), [Message.tsx:14-17](file:///C:/Users/Lane/content-studio/web/src/conversation/Message.tsx#L14-L17).
   - *Change:* Either distinguish `file` vs. `image` message parts (or check `media.get(m)?.mime.startsWith('image/')` in `Message.tsx`, matching `Composer.tsx:89`) so PDFs, transcripts, or videos render as clean file chips instead of broken images.
   - *Why:* Users will attach scripts, briefs, and videos (*"image and video watching skills, transcript reading"*); broken images immediately undermine *"real working software."*

3. **[Must fix now] Make "Waiting for you" select the specific waiting thread** — [Nav.tsx:81](file:///C:/Users/Lane/content-studio/web/src/shell/Nav.tsx#L81), [Conversation.tsx:20-21](file:///C:/Users/Lane/content-studio/web/src/conversation/Conversation.tsx#L20-L21).
   - *Change:* Pass `w.threadId` when clicking "Waiting for you" so `Conversation` switches to that exact thread even if the user is already on that `place` (e.g., in `New conversation` or an earlier thread) or a newer thread exists there.
   - *Why:* *"They are moved from point A to point B clearly in a workflow."* A user clicking a "Waiting for you" badge expects to land directly on the blocked permission or spend card.

4. **[Should fix] Sync `NoteRow` edit text with live updates** — [Learning.tsx:13](file:///C:/Users/Lane/content-studio/web/src/shell/Learning.tsx#L13), [Learning.tsx:36](file:///C:/Users/Lane/content-studio/web/src/shell/Learning.tsx#L36).
   - *Change:* Reset `text` to `note.data.text` when entering edit mode (`onClick={() => { setText(note.data.text); setEditing(true); }}`).
   - *Why:* *"The user should not have to reload to see what the agent changed."* Currently, if an agent updates a note while the drawer is open, clicking `Edit` loads stale text and saving overwrites the agent's edit.

5. **[Should fix] Separate per-thread agent switching from the global Default agent** — [manager.ts:268](file:///C:/Users/Lane/content-studio/server/src/agents/manager.ts#L268).
   - *Change:* Save per-provider `choice[provider]` (model/effort) on send, but only change `prefs.provider` when the user explicitly clicks `Make default` on the Agents page.
   - *Why:* Prevents silent state changes and keeps the switcher predictable.

6. **[Should fix] Align "every client" vs. "every brand" copy** — [SavedNote.tsx:10-14](file:///C:/Users/Lane/content-studio/web/src/conversation/SavedNote.tsx#L10-L14), [Learning.tsx:34](file:///C:/Users/Lane/content-studio/web/src/shell/Learning.tsx#L34).
   - *Change:* Say `"Apply to all"` / `"All workspaces"` (matching the drawer's `"Apply to all"`) instead of `"Apply to every client"` when the workspace is `"My own brand"`.
   - *Why:* Brief asks for *"clear, and concise… human-like"* copy.

7. **[Later slice] Richer Brand & Backlog surfaces** — Once research/accounts/voice boundaries land (slices 3–4), the briefed Backlog (`04`) and Brand (`09`) pages will naturally lose their current empty whitespace.

---

#### 3. Is anything directly contradictory to the user's description?
No major architectural contradictions — it faithfully follows the subscription-only, agent-agnostic, live-updating, quiet-UI design. The only direct contradiction is the **monthly spending limit bypass** in [agents.ts:91-94](file:///C:/Users/Lane/content-studio/server/src/ops/agents.ts#L91-L94), which breaks the UI's own promise on the Brand page (`09`) and D4's hard-cap rule.

---

#### 4. Is it up to the standards of polish and design compared to the prototype?
**Yes — very close to the prototype.** Monochrome tokens, Geist + Geist Mono typography, dot-grid Welcome (`01`–`02`), quiet grey active nav states (`03`, `08`, `09`), hairline borders, spring/blur motion, floating `Unsaved changes` bar (`10`), and the 56 px narrow icon rail (`12`) all match `studio.html` closely.

Minor polish tweaks:
- In the conversation header (`04`, `06`), the underlined `Earlier` link sits awkwardly next to the boxed `[+]` icon button; a quiet `.btn.sm` or matching borderless icon button would feel more cohesive.
- In `12-narrow-900.png`, the `"What agents know"` count pill (`2`) slightly clips into the lightbulb icon at 56 px width.

---

#### Real bugs confirmed in code
1. **Broken non-image attachments in chat:** [manager.ts:264](file:///C:/Users/Lane/content-studio/server/src/agents/manager.ts#L264) tags all uploaded files as `type: 'image'` and [Message.tsx:17](file:///C:/Users/Lane/content-studio/web/src/conversation/Message.tsx#L17) renders them in `<img>`, producing broken images for PDFs/docs/videos.
2. **Monthly budget limit bypass:** [agents.ts:91-94](file:///C:/Users/Lane/content-studio/server/src/ops/agents.ts#L91-L94) skips the cap if `unit` strings don't exactly match or if `ceiling` is `null`.
3. **"Waiting for you" misses non-latest threads:** [Nav.tsx:81](file:///C:/Users/Lane/content-studio/web/src/shell/Nav.tsx#L81) navigates by `place` without passing `w.threadId`, so pending permission/spend cards in another thread on the same page aren't opened.
4. **Stale note edit state:** [Learning.tsx:13](file:///C:/Users/Lane/content-studio/web/src/shell/Learning.tsx#L13) never refreshes `text` from `note.data.text` before editing, overwriting live agent edits on save.
5. **Silent default-agent override:** [manager.ts:268](file:///C:/Users/Lane/content-studio/server/src/agents/manager.ts#L268) overwrites global `prefs.provider` on every message send.
