# Slice 10 review: does it hold up (Claude Opus, Medium)

Reviewed commit 301fcab. Verdict: **mostly meets**. Nothing directly contradicts the brief; polish is
close to the prototype.

| # | Finding | What was done |
|---|---|---|
| 1 | Waving a flag with a reason made the number "backed" across the workspace | Notes made by waving vouch for nothing and add no rules |
| 2 | Small made-up figures slipped through; "$49" was backed by any 49 and flagged against "$49.00" | Counts of people, orders and the like, "N out of M" and "N times more" are checked; money must match money; empty cents ignored |
| 3 | The panel jumped to whichever draft was being looked at | It follows the draft on screen; a look elsewhere is one line with **Show** |
| 4 | The reader could use connectors, read the maker's folder and saw the maker's board | No connectors, no paid tools, anything needing a yes is refused without asking, its own folder, read-only sandbox on Codex; the maker's cards and notes are withheld |
| 5 | The reader was the same model that made the piece | Another ready agent by default, named on the button, with the agent and effort switcher beside it |
| 6 | Waved claims came back when the sentence changed; waved dash and bullet flags covered later text | A claim is remembered by what was claimed; style flags by the text they were about |
| 7 | Findings weren't tied to the picture | Picking one fills it and turns the preview to the slide or stops the video on the shot; from the pane, **Show it** opens there |
| 8 | A wall of text | The fix shows for the picked one; three listed, then "n more" |
| 9 | A reworded playbook silently switched phrase checks off; word forms were naive | The panel says so and links the playbook; the playbook says its quotes are what is flagged; verb and plural endings handled |
| 10 | Long "never say" notes were ignored | Quoted words are taken from a note of any length |
| 11 | The dash rule was too lenient | Two or more, including spaced en dashes and "--" |
| 12 | The look button was disabled with no reason | It says no agent is ready and links Agents |

Checked live on the sample carousel with Claude Opus on Medium after the changes: the reader used only
studio tools (pictures, project, playbook, library, report), asked for nothing, and failed A1 on drawn
slides under a photo-diary claim, a test nothing records, and day and hour labels that don't fit a
Wednesday pickup. A second look on A2 was stopped from the app and reported as stopped.

Not proven live: Codex and Antigravity as the reader.

Screens: `docs/judges/screens/slice-10/13–19*.png` (not in git).
