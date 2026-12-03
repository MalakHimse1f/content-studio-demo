# Slice 8: multi-shot video. Review

Judge: Claude Opus, medium effort, read only. Question: "Is this slice likely to meet the user's
expectations based on their description of the product and user experience? Based on research and
critical thinking, what could we do to make it a better fit? Is anything in this slice directly
contradictory to the user's description? Is it up to the standards of polish and design compared to
the prototype?"

**Verdict: mostly meets.** The joining engine and history held up. Reviewed at commit 0e55f5f.

## What it found, and what was done

| Finding | Done |
|---|---|
| Messages typed in the edit didn't tell the agent what was on screen (against B1) | Fixed: the version, picked shot, playhead and cut state go with every message; the box names the shot. Checked live: "make this one a beat shorter" trimmed the picked shot. |
| No comments on a spot in the frame or on the sound (asked for in the prototype feedback) | Added: "Comment on a spot" (C) on the picture, voice or music, with numbered pins. |
| Earlier cuts opened a raw file in a new tab | They play in the edit and can be put back. |
| Selected things boxed in heavy black | Bin and time line selection is a fill and a thin line. |
| A finished file of the person's own locked the edit | The shots show when picked, and "Join the shots instead" replaces the file, which is kept. |
| Join stayed live while shots were being made | Off in the edit, and refused for the person. |
| An old join error stayed up | Cleared once the edit changes. |
| Time line and joined file disagreed by fractions | Both count whole frames; a start past a clip's end is refused. |
| "Longer" ran past the clip | Stops at what the clip has. |
| Putting a take back lost its trim | The trim returns with the file. |
| One comment thread per shot; pins drifted | A resolved thread stays closed; pins stay with their shot. |
| Trimming only in half-second steps | Shot edges drag. |
| Two Join buttons; "Make again" unclear in the edit | One at a time; the header says "New version" in the edit. |

## Not taken yet

- Cut markers and the ducking curve on the time line, dropping a clip between shots to insert it,
  reordering shots there, clips that play when rested on in the bin.
- A better narrow layout for the edit (no bin below 760 px).
- Showing on every changed shot what a reply changed (the reply sits on the shot it was asked on).
