## Verdict: revise before sign-off

The structure fits your description. Playbooks changed by asking is the strongest part, and screenshot 05 shows it working. But a change can silently reach every client, a few safety holes exist, and the playbooks and sheets aren't yet strong enough to deliver consistency. Findings come from reading the code, the screenshots and web research; I ran nothing.

## 1. Does it meet expectations?
**Partly.**
- **Works:** there is no chat or conversation concept, requests stay with the thing on screen, missing views are obvious, and a change shows its diff.
- **Falls short:** Claude, the default agent in every screenshot, only writes prompts to "run elsewhere" ([tasks.ts](C:/Users/Lane/content-studio/web/src/lib/tasks.ts)). Its Higgsfield, Artlist and ElevenLabs connectors aren't considered, so "This agent can't make pictures" may be wrong. Codex and Antigravity making views is unverified.

## Bugs and safety holes
1. **A change can go to every client.** [playbooks.ts:63](C:/Users/Lane/content-studio/server/src/ops/playbooks.ts) inherits the existing scope. Once a playbook has an "everyone" version, asking for "warmer light" while on Fernway, with no scope given, rewrites it for all clients. The README says the opposite. Hand edit also preselects "Everyone" ([Playbook.tsx:32](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx)).
2. **The approval card hides the scope.** [suggest.ts:39](C:/Users/Lane/content-studio/server/src/ops/suggest.ts) and screenshot 07 never say "Fernway only" or "everyone".
3. **An approval can overwrite newer work.** [playbooks.ts:76](C:/Users/Lane/content-studio/server/src/ops/playbooks.ts) stores the whole body, and with no existing doc at that scope there is no target revision. An agent asks, you hand-edit, you tap Yes on the old card, and your edit is gone. Two pending first-time changes also clobber each other.
4. **A web-tainted agent can swap a sheet picture unflagged.** [library.ts:71](C:/Users/Lane/content-studio/server/src/ops/library.ts) sets "Check details" only when the slot was empty. Replacing Front or Label close-up applies at once with no flag, although removal needs approval.
5. **The AI-person disclosure can be switched off silently.** `isAi` is missing from `WORDS` ([library.ts:11](C:/Users/Lane/content-studio/server/src/ops/library.ts)), so a web-tainted agent can set it to false with no flag or approval.
6. **"Check details" doesn't show what changed.** The same agent can overwrite confirmed label text immediately. The sheet page has no diff, history or undo, so "Looks right" is a blind tap. Agents in other threads still receive the unchecked words.
7. **Reset loses history.** "Undo this change" (first change) and "Drop all changes" delete the doc in one click ([Playbook.tsx:33](C:/Users/Lane/content-studio/web/src/pages/Playbook.tsx)). `restore` refuses deleted records ([core.ts:211](C:/Users/Lane/content-studio/server/src/ops/core.ts)). That contradicts "keeps every version".
8. **Custom view names disappear.** [Sheet.tsx:101](C:/Users/Lane/content-studio/web/src/pages/Sheet.tsx) renders every extra with `label=""`, so "Smiling" shows as "Reference". The select shows the filename as its placeholder (screenshot 03).
9. **Minor:** [diff.ts:8](C:/Users/Lane/content-studio/shared/src/diff.ts) builds a lines × lines table. A 30,000-character body made mostly of newlines needs about 1.8 GB and would hang the tab showing the approval card.

## 2. Making it fit better

**Playbooks.** The base is good and short, but these gaps matter:

| Issue | Fix |
|---|---|
| Images says "no words inside the picture", while sheets and products need exact labels | Make the product's own label an exception: attach the close-up and quote the text, or composite the real label |
| "Attach their pictures" ignores limits and roles. [Veo and Runway cap references at 3; Kling elements take 2–4](https://vinc.ai/blog/consistent-characters-in-ai-video) | Choose views per shot, say which image is which, and check the model's current limits |
| Video repeats the appearance text even with a start frame. The same source cites Google advising motion-only prompts for image-to-video | Separate start-frame prompting from reference-mode prompting |
| Multi-shot chains final frames with no caveat. [Drift compounds](https://prompt-architects.com/blog/227-keeping-a-character-consistent-across-video-clips) | Chain only continuous action, pick a sharp frame, and attach the sheet again every hop |
| Multi-shot says nothing on voice, room sound, one model per sequence, aspect ratio, colour matching or assembly | Add them |
| UGC drops your rules. "No music swell" still allows music | State no music, no whooshes, no end card, plain jump cuts, and frame review |
| Nothing tells agents to turn on platform AI labels. [Meta requires it for photorealistic organic posts](https://transparency.meta.com/enforcement/taking-action/transparency-for-ai-generated-media) | Add a publishing check to images and video |
| UGC implies a label makes an invented testimonial acceptable. [16 CFR 465.2](https://www.ecfr.gov/current/title-16/section-465.2) bans testimonials that misrepresent that the person exists or used the product | AI presenters can be labelled. Invented customer experiences shouldn't be made, because they mislead buyers and expose users of a released product to penalties |

**Changing the system.** Someone who finds the list can work it out: "open it and say what you want" is clear. Finding it is the weak part.
- Playbooks sit below five sheet sections (screenshot 02).
- The prominent pane button, "Teach it your taste", leads to notes, a competing concept.
- After a change, nothing offers "Apply to everyone", and the pane never says the change is for this client only.

**Sheets for agents.** File paths, missing views, prompt words and the AI flag are a good start. Still missing:
- an approved state, although the sheets playbook says "Approve before use" and nothing records it;
- per-picture notes and a recommended reference order;
- "must never change" and wardrobe fields;
- structured brand colours and type, and voices;
- `labelText`, `specs` and `isAi` in `library_list`, or an instruction that `library_get` is required before prompting.

## 3. Contradictions with your description
No conversation concept and no left-edge borders in anything the slice shows. The contradictions are:
- the softened UGC rules;
- "keeps every version" being untrue after reset;
- a change reaching all clients without being chosen.

Voices missing from the Library is a deferral, not a contradiction.

## 4. Polish against the prototype
Clean and consistent, but thinner.
- **Brand kit:** no swatches, type specimen or image-style board. Guidelines and "Used on" are absent.
- **Sheets:** huge empty 3:4 slots push "In every prompt", the most important field, below the fold (screenshots 03 and 04). The title wraps to "340 / g" when narrow.
- **Playbook change (05):** the same summary appears three times. The diff is clipped in an inner scroll box. The receipt offers "Open" for the page you're on.
- **Colour and hover:** green diff fills and the amber tag break the prototype's black, white and gray rule. Black hover outlines on cards and add tiles are heavier than your quiet-state preference.

## Prioritized changes
1. **Must:** default playbook changes to this client. Show the scope in the pane and approval card, with a one-tap "Apply to everyone".
2. **Must:** make approvals revision-safe, including first-time changes. Store edits or a base version, and refuse if it moved.
3. **Must:** flag or hold picture replacement and `isAi` changes from web-tainted agents. Show before and after on the sheet, with undo.
4. **Must:** fix the playbooks per the table: label exception, reference roles and limits, start-frame prompting, chaining and audio, your UGC rules, testimonials and platform labels.
5. **Must:** make reset recoverable, so history survives and can be restored in the UI.
6. **Should:** add sheet approval and make agents respect it. Add per-view notes and reference order.
7. **Should:** verify one real missing-view run end to end, using Codex or an approved connector estimate. Let Claude use connected image tools through an estimate.
8. **Should:** surface "How things get made" at the top of the Library and in the pane, and explain notes versus playbooks.
9. **Should:** tighten sheet layout (smaller empty slots, prompt words visible, custom view names kept) and cut the duplication on the playbook page.
10. **Could:** add the brand kit colour and type view, "Used on", neutral diff and tag styling, and a size limit on the diff.
