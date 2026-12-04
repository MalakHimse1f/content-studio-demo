# What has been tried for real, for the second v1 panel (2026-12-03)

Screens: `../screens/v1-final` (not in git), taken from a copy of the studio the live tests ran in.
Clips and numbered frame sheets: `../screens/v1-final/clips`. All studios and brands in them are
made up. Pieces used to test one thing (the app video, the real-photo video, the motion piece) were
started without a board, so their boards are empty.

| Open item from the first panel | Tried |
|---|---|
| Real video, real photo, paid repair | R1 and R2 with Artlist, 1,860 credits; see `../decisions.md`, "Paid tests and live runs" |
| Campaign workflow | Built. A live Claude agent planned `campaign-plan*.png` from the brief in about ten minutes: five pieces, a thread, sources, and questions only the owner can answer |
| An outside agent connecting | A separate `claude` session in a terminal, given only the settings the Agents page shows, listed the six workspaces and saved a team note |
| Research on Instagram and TikTok | Sources from both are in the sample (`research*.png`); LinkedIn text posts in `exec-research*.png` |
| Sample Library sheets | `library*.png` |

Asked for since the first panel:

- **Text-only posts.** `exec-*.png`, `studio-text-post-*.png`. A live agent learned a made-up
  executive's voice from four pasted posts, researched, pitched four ideas and wrote drafts, leaving
  what only the person knows as bracketed blanks.
- **Humanizer on everything written.** blader/humanizer is a built-in playbook that every agent is
  told to apply. The campaign and the fourth text draft were made under it: both agents read it, and
  the campaign's 114 written strings and the draft held none of the tells the studio refuses. Sample
  content made earlier was not rewritten, and the studio now flags long dashes in it.

Not proven: a screen-in-hand clip generated from a greened still; reading a person's own LinkedIn
post list (LinkedIn needs a sign-in); Antigravity making pictures.
