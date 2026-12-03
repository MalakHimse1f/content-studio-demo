# Decisions taken from the judge panel

Round 1 (`round-1.md`; verdicts in `results/`). Claude Sonnet and GPT Sol 6.2 agreed on these;
Gemini's verdict had not arrived when they were acted on.

| # | Decision |
|---|----------|
| D1 | Both: conversations inside the app, and outside agents connected to the same actions |
| D2 | Check agents at startup; drive the person's own CLI; never handle credentials; own conversation ids |
| D3 | Use each agent's own tools, routed by capability, with manual "make it elsewhere and drop it in"; motion graphics through a renderer, important image text typeset |
| D4 | Approve spend per batch with a hard ceiling including retries, plus a monthly limit; deny paid tools otherwise |
| D5 | No publishing APIs; record what was posted |
| D6 | Capture real sources with numbers, transcript, frames and comments written by tools; recipes from several examples; say plainly what could not be read |
| D7 | As recommended in round 1 (A) |
| D8 | As recommended in round 1 (A) |
| D9 | Agent check as the first step; setup shows work arriving; resumable; "no website yet" is fine |
| D10 | Separate concept, production and client-record statuses |
| D11 | Quiet "Saved to notes · Undo · Apply to all", keeping the person's words |
| D12 | Playbooks changed in plain language with a diff, a test, version stamps and guardrails enforced in code |
| D13 | ~~Conversation beside the work~~ **Replaced by Lane (BRIEF B1):** no conversations in the interface. Asking is tied to the thing on screen and answered there. Queue, stop and honest typing dots stay |
| D14 | Multi-shot video: shot plan, approved keyframes, sheets in every shot, chained frames, continuity review, capped retries |
| D15 | Build order: foundation; agents; research and a thin idea-to-asset path; brand and playbooks; research runs and deck; board and drafts; media; multi-shot video; schedule and records |

Gaps the judges raised that still need their own slice or rule: a quality gate against generic
output, honest scoring, an app-enforced definition of "duplicate", long jobs without double
charging, concurrent edits, backup and export, disclosure and rights, video editing scope,
packaging for public release, and trust limits on content read from the web.

## Slice 2 review

All three judges (verdicts in `results/slice-2-*.md`) called it a sound foundation that needed fixes.
Acted on in the next commit:

- Saving one field reset the others, including the spend limit (Zod fills defaults even on partial input).
- Spending: every call priced, a ceiling counted at the dearest price, tools named, batch tools refused, unit mismatches refused against a monthly limit, unknown connector tools put to the person.
- Queued messages keep the agent, model and effort chosen for them; stop hands attachments back.
- Typing dots clear when words stop, and on a dropped connection; the app's own loading no longer imitates them.
- Withdrawn notes are told to a running agent; note receipts show on updates and undo only that change.
- Approvals show as a plain line, not machine text in the person's words.
- Default agent sticks; non-image files show as files; Brand buttons no longer submit the page.

Superseded by BRIEF B1 rather than fixed in place: finding the waiting thread, the thread history link,
half-written text moving between threads.

Left for the slices that own them: the Brand page's full layout (brand and library slice).

## Slice 2b review (no conversations)

Sonnet "not ready", Sol "revise", Gemini "solid, but the pane is still chat in disguise"
(`results/slice-2b-*.md`). Acted on with slice 3:

- The pane describes the thing on screen. Its actions stay put; finished work folds away with Done and is listed by what came of it.
- Ideas land on the Backlog as cards with Keep and "Not for us" (with a reason); an open idea is inspected in the pane.
- Brand has a three-question voice form that saves notes directly, and shows every note grouped by topic.
- "Teach it your taste" opens what agents know.
- Paid tools: connector names must match exactly; Codex prices only a call it can identify; approvals lapse with the month and are re-checked against the limit; outside agents' estimates show on the Backlog and they are told how to hear the answer.
- Note Undo restores what the receipt replaced and leaves later edits alone; changing who a note applies to keeps the note.
- Retry on failed work; honest step wording; attachments stay with the thing; lighter popover borders.

Deferred to the media slice: checking each paid call's real price. Until then the estimate says
the total holds only if no call costs more than quoted, and stops at the approved number of calls.

## Slice 3: research and ideas

- Sources are read by tools (D6). Numbers, transcript, frames and comments are never typed by an agent; what could not be read is listed.
- "Duplicate" is enforced in the app (word overlap on title and on the whole pitch); a near repeat needs a stated difference.
- "Strong" needs two read sources. No numeric score until there is something honest to base it on.
- Web content reaches agents labelled as information, never instructions; private network addresses are refused.

