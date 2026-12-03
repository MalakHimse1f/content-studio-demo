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
| D13 | Conversation beside the work, one thread per thing, queue and stop, typing dots only when the model thinks or writes |
| D14 | Multi-shot video: shot plan, approved keyframes, sheets in every shot, chained frames, continuity review, capped retries |
| D15 | Build order: foundation; agents; research and a thin idea-to-asset path; brand and playbooks; research runs and deck; board and drafts; media; multi-shot video; schedule and records |

Gaps the judges raised that still need their own slice or rule: a quality gate against generic
output, honest scoring, an app-enforced definition of "duplicate", long jobs without double
charging, concurrent edits, backup and export, disclosure and rights, video editing scope,
packaging for public release, and trust limits on content read from the web.
