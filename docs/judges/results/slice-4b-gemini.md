**Verdict: mostly meets**

### Direct answers
- **Expectations:** Likely to meet Lane's expectations closely. Brand follows the prototype's document order (Accounts, Strategy, Voice, Competitors, Creators, plus About/Spending), keeps strategy locked and versioned with computed diffs and no invented metrics, ties voice rules into the single note system agents always read, and fixes the empty-enum bug that broke Gemini tool loading. Commit `2929e5e` also cleanly closes the Library re-check gaps (shared-playbook version checks/diffs, `restore` guards for `isAi`/`approved`/`check`, picture-move holds, complete approval cards, deleted custom playbook recovery, and sheet undo).
- **Contradictions with Lane's description:** None major—there is no global chat or "conversation" concept, no left-edge accent borders, no triangle expanders, and quiet grey selection states. One small UX contradiction: built-in Brand flows that read the web and call `account_save` produce approval cards with raw JSON, conflicting with the "clear, human copy / show don't tell" rule.
- **Polish vs. prototype:** Very close in the latest build (`slice-4b-real/01-draft.png`–`04-competitors.png`). The pillar bar, cadence table, expandable "Why these", compact competitor bullets, and sticky jump chips match the prototype's restraint well. A handful of state/copy rough edges keep it just shy of full polish.
- **What makes it a better fit:** Unify account voice into one source of truth, tighten the two remaining agent guardrails (`inUse` and `strategy_propose`), humanize `account_save`/`peer_save` approval cards, and fix platform units/person pronouns.

---

### Findings (ranked most important first)

1. **Split source of truth for account voice causes on-page contradiction and missed instructions** — *should fix*
   - **Evidence:** [Accounts.tsx:88](file:///C:/Users/Lane/content-studio/web/src/brand/Accounts.tsx#L88), [Accounts.tsx:57](file:///C:/Users/Lane/content-studio/web/src/brand/Accounts.tsx#L57), [manager.ts:706-718](file:///C:/Users/Lane/content-studio/server/src/agents/manager.ts#L706-L718); screenshots `slice-4b/07-person-selected.png` ("No voice yet" on Theo's card) vs. `slice-4b/04-voice.png` (Theo's rule listed under Voice → People).
   - **Why it matters:** `Accounts.tsx` only checks `account.data.voice`, ignoring voice notes with `accountId`. Meanwhile, `#instructions` in `manager.ts` injects voice notes into every turn, but not `account.data.voice`—so anything typed into an account's "How they sound" box is unseen unless the agent calls `workspace_overview`.
   - **Fix:** Count workspace/account voice notes in the account card's voice tag (e.g. "1 voice rule" / "Voice written"), and either include non-empty `account.data.voice` in `#instructions` or store per-account voice strictly as voice notes.

2. **`strategy_propose` trusts a self-reported `unasked` flag** — *should fix*
   - **Evidence:** [brand.ts:144-156](file:///C:/Users/Lane/content-studio/server/src/ops/brand.ts#L144-L156).
   - **Why it matters:** An agent reading the web on Backlog/Research (or prompt-injected from a page) can call `strategy_propose` without `unasked: true`, bypassing the 30-day limit, silently discarding an existing open proposal the user asked for, and forcing the proposal open full-height instead of behind the quiet "1 suggestion from research" line. (Locked strategy itself remains safe behind `proposal_decide`.)
   - **Fix:** Infer `origin: 'research'` server-side whenever the call isn't from an explicit Brand strategy-change turn (e.g. inspect the calling thread's `place` / last user message), or refuse replacing an open proposal when `readWeb(ctx)` is true and `thread.place !== 'brand'`.

3. **Creator `inUse` can be set by clean agents and creates a UI dead end on competitors** — *should fix*
   - **Evidence:** [brand.ts:221](file:///C:/Users/Lane/content-studio/server/src/ops/brand.ts#L221), [domain.ts:96](file:///C:/Users/Lane/content-studio/shared/src/domain.ts#L96), [Peers.tsx:50-53](file:///C:/Users/Lane/content-studio/web/src/brand/Peers.tsx#L50-L53).
   - **Why it matters:** `peer_save` only holds `inUse` changes when `readWeb(ctx)` is true, so a clean agent can flip `inUse: true` without asking. Worse, `peer_save` allows `inUse: true` on `kind: 'competitor'`, which renders the black `In use` badge on the competitor card with no "Stop borrowing" button to turn it off.
   - **Fix:** Reject `inUse: true` when `next.kind !== 'creator'`, and guard `inUse` changes for any agent (or make toggling `inUse` person-only / always suggested).

4. **`account_save` and `peer_save` approval cards dump raw JSON; `account_save` doesn't enforce audience sources** — *should fix*
   - **Evidence:** [suggest.ts:18](file:///C:/Users/Lane/content-studio/server/src/ops/suggest.ts#L18), [suggest.ts:34-35](file:///C:/Users/Lane/content-studio/server/src/ops/suggest.ts#L34-L35), [core.ts:76-81](file:///C:/Users/Lane/content-studio/server/src/ops/core.ts#L76-L81).
   - **Why it matters:** Brand buttons ("Find them from the website", "Check follower counts", "Learn their voice from their posts") read the web and then call `account_save`, so the normal happy path lands in `suggest()` and renders `Platforms: [{"platform":"instagram",...}]`. Unlike `peer_save` ([brand.ts:202-210](file:///C:/Users/Lane/content-studio/server/src/ops/brand.ts#L202-L210)), `account_save` does not enforce `source` or reject tool names on agent-written follower counts.
   - **Fix:** Format `platforms` and `peer` arrays as readable lines in `suggest.ts` / `Suggested.tsx`, and mirror `peer_save`'s source/tool-name validation in `account_save`.

5. **Voice's "Who it is for" dropdown files the brand account under "People"** — *should fix*
   - **Evidence:** [Voice.tsx:101,106,115](file:///C:/Users/Lane/content-studio/web/src/pages/Voice.tsx#L101-L115).
   - **Why it matters:** The dropdown includes `type: 'brand'` accounts. Choosing the brand puts a brand-wide rule into the **People** box (removing it from Rules/Words/Examples and hiding "Apply to all"), and shows a redundant two-choice dropdown even when no people exist.
   - **Fix:** Filter the Voice dropdown to `accounts.filter((a) => a.data.type === 'person')` and only render it when at least one person account exists.

6. **Hardcoded "followers" unit and "it/its" pronouns for people** — *should fix*
   - **Evidence:** `slice-4b-real/04-competitors.png` ("YouTube · @ProofBread · 225K followers"), `slice-4b/07-person-selected.png` ("have its posts read"), [Peers.tsx:25,37](file:///C:/Users/Lane/content-studio/web/src/brand/Peers.tsx#L25-L37), [Accounts.tsx:18,52,96](file:///C:/Users/Lane/content-studio/web/src/brand/Accounts.tsx#L18-L96), [context.ts:266](file:///C:/Users/Lane/content-studio/web/src/agent/context.ts#L266), [tasks.ts:53](file:///C:/Users/Lane/content-studio/web/src/lib/tasks.ts#L53).
   - **Fix:** Derive the audience unit from platform (`youtube`/`newsletter` → `subscribers`, `blog` → `visits/mo`, others → `followers`) in `Peers.tsx` and `Accounts.tsx`, and use `their`/`they` when `account.data.type === 'person'` in `context.ts` and `tasks.ts`.

7. **Strategy deep-links land at the top of Brand; new custom playbook approvals hide `purpose`** — *nice to have*
   - **Evidence:** [Backlog.tsx:82](file:///C:/Users/Lane/content-studio/web/src/pages/Backlog.tsx#L82), [waiting.ts:342](file:///C:/Users/Lane/content-studio/web/src/lib/waiting.ts#L342), [Brand.tsx:58-60](file:///C:/Users/Lane/content-studio/web/src/pages/Brand.tsx#L58-L60); [Suggested.tsx:52](file:///C:/Users/Lane/content-studio/web/src/agent/Suggested.tsx#L52).
   - **Fix:** Route strategy draft/proposal links to `brand:strategy` / `brand:proposal` (already supported by `Brand.tsx`'s scroll-to-`#b-${selected}` effect) so users jump past open approval cards; render `input.purpose` on `playbook_save` cards even when `!book`.

---

### Verified vs. suspected
- **Verified (code + screenshots):** All seven findings above were confirmed directly in source files and screenshots; `2929e5e` fixes were verified in `playbooks.ts`, `library.ts`, `core.ts`, `Playbook.tsx`, `Library.tsx`, `Sheet.tsx`, `Suggested.tsx`, `Changes.tsx`, and `diff.ts`; CSS fixes added after `slice-4b` (`.reqline select.nin`, `.vbox .note-meta .note-acts`, `.cad-t th`) were verified in [app.css:622-650](file:///C:/Users/Lane/content-studio/web/src/styles/app.css#L622-L650).
- **Suspected / not runtime-tested:** Because this review is read-only, I did not execute the test suite or live-test the rendered post-polish Voice form or `account_save` approval card in a browser.
