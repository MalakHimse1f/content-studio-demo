**Verdict: revise.** Most of the earlier musts are fixed, but some overwrite and approval holes remain. I reviewed HEAD `e861bab`, which landed during the review and changed `Playbook.tsx` and `Sheet.tsx`. This is from reading the code and some screenshots; I ran nothing.

## 1. Earlier musts

| Must | Status |
|---|---|
| Changes default to this client, with scope shown | **Fixed** ([playbooks.ts:64](C:/Users/Lane/content-studio/server/src/ops/playbooks.ts:64), [suggest.ts](C:/Users/Lane/content-studio/server/src/ops/suggest.ts)) |
| Approvals, undo and hand edits tied to a version | **Partly.** Proposals and undo are fixed; three UI saves to "everyone" skip the check (A) |
| Sheet pictures and "made with AI" protected; before and after shown | **Partly** (B, C) |
| Playbook defaults, including model limits and your creator-video rules | **Fixed** |
| Dropped changes recoverable | **Fixed for shipped playbooks.** A deleted custom one disappears from the Library, so the UI can't restore it ([Playbook.tsx:42](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx:42)) |
| Diff bounded | **Fixed** for memory use; see C for hidden lines |
| Left border on the right pane | **Rightly rejected.** It's a pane divider |

## 2. Remaining and new holes

**A. Shared playbooks can be overwritten unseen.**
- **Use for every client** sends no version ([Playbook.tsx:85](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx:85)). Everyone's playbook gains rule X after Fernway made its own copy. One tap replaces everyone's text with Fernway's and drops X, with no diff or warning.
- The same happens with a hand edit switched to "Everyone" from a client version ([:35](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx:35)), and with "Go back to this" on an everyone version ([:103](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx:103)). Compare there diffs against Fernway's text, not everyone's.

**B. Sheet protections can be bypassed** ([library.ts](C:/Users/Lane/content-studio/server/src/ops/library.ts)).
- **Restore:** an agent that hasn't read the web can `restore` any old revision ([core.ts:204](C:/Users/Lane/content-studio/server/src/ops/core.ts:204)). Restoring one from before `isAi` was set removes the AI label. Restoring one from before you tapped "Take back" re-approves the sheet.
- **Moving a picture:** a web-tainted agent can call `library_picture` with the Front picture's id and an empty slot, or no view. Front is emptied without waiting for you ([:74-78](C:/Users/Lane/content-studio/server/src/ops/library.ts:74)).
- **Unchecked fields:** `kind` and `url` aren't in `WORDS` ([:7](C:/Users/Lane/content-studio/server/src/ops/library.ts:7)). A web-tainted agent can change them at once, with no flag, and the sheet stays approved.

**C. Approval cards don't show everything you approve.**
- A playbook proposal can change `purpose`, which the card never shows ([Suggested.tsx:40](C:/Users/Lane/content-studio/web/src/agent/Suggested.tsx:40)). After "Yes", it goes into every agent's instructions ([manager.ts:706](C:/Users/Lane/content-studio/server/src/agents/manager.ts:706)).
- Picture replacement shows only the new image, and removal shows none ([:39](C:/Users/Lane/content-studio/web/src/agent/Suggested.tsx:39)). The claimed before and after isn't there for pictures.
- Diff lines past 300 can't be viewed, but are still applied ([Changes.tsx:21](C:/Users/Lane/content-studio/web/src/ui/Changes.tsx:21)).

**D. Version stamps block a legitimate request.** On a client with its own version, you say "for all clients". `playbook_get` returns only the client's version, so passing it with `scope: "everyone"` always conflicts ([playbooks.ts:67-69](C:/Users/Lane/content-studio/server/src/ops/playbooks.ts:67)). The agent can only get through by leaving the version out, and it never read the text it's editing.

**E. Undo after a drop pins a copy.** Change, drop, then change again: the revision is now above 1, so "Undo this change" saves a client copy of the underlying text instead of dropping the change ([Playbook.tsx:44](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx:44), [:84](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx:84)). Later changes for everyone never reach that client.

## 3. Contradictions with your description

I found no direct ones: there's no chat or conversation concept, and no left-edge accent. The testimonial rule is narrower than "disclosed", since presenters may only repeat real customers' words. The decisions file records that with its legal reason, and I wouldn't change it.

## 4. Remaining changes

1. **Must:** show a diff against everyone's current text, and send its version, for all three saves in A.
2. **Must:** close B. Agent restores of sheets must never set approval or clear `isAi` without you. Hold picture moves, and cover `kind` and `url`.
3. **Must:** make cards complete: purpose changes, old and removed pictures, and every changed line.
4. **Should:** let `playbook_get` read everyone's version, so changes for all clients are checked against it.
5. **Should:** make undo after a drop turn the override off again, and let deleted custom playbooks be restored in the UI.
