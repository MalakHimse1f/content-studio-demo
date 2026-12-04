# What has been tried for real, for the v1 panels (2026-12-03)

Screens: `../screens/v1-final` (not in git), taken from a copy of the studio the live tests ran in.
Clips and numbered frame sheets: `../screens/v1-final/clips`. All studios and brands in them are
made up. Pieces used to test one thing (the app video, the real-photo video, the motion piece) were
started without a board, so their boards are empty. What each later panel found, and what happened
to each finding, is in `v1-panel-2.md` to `v1-panel-7.md`.

## Paid video

2,390 of the 6,000 credits the owner allowed have been spent.

| Test | Credits | Where to look |
|---|---|---|
| R1, a screen recording laid over a green phone screen | 500 | `screen-in-hand.mp4`, and `screen-in-hand-joined.mp4` with its words |
| R2, two stills from real photos with the character and loaf sheets | 260 | the real-photo piece |
| R2, two 4 s clips | 800 | `real-photo.mp4` |
| R2, repair of the middle 3 s only | 300 | the same clip; a later drift was then cut out at no cost, and the second shot ended before a hand smear |
| R2, the same scene generated from nothing: one still, one take | 530 | `real-vs-nothing-stills.png`, `from-nothing-take.mp4` |

`real-photo.mp4` runs 6.0 s over two shots, and all 181 frames were looked at after the last join.
Where the drift was cut out, at about 1.8 s, the head shows a small jump. `studio-real-photo-video-final-no-line-yet.png`
shows the Final step of that piece before the line saying its person was made with AI was written.
`studio-real-photo-video-final.png` shows it with the line added, not yet approved, and
`studio-real-photo-video-final-caption-open.png` shows the caption opened in the preview with the
"Made with" list beside it. `studio-app-screen-video-final.png` shows the question asked of a clip
where a person only may be made with AI, with approval waiting for the answer.

The side by side is one take each, which is too small a sample to rank the two. Both stills pass as
phone photos. The one from a real photo looks more accidental; the one from nothing is more centred
and posed, and its take turned the loaf right round with a wide grin.

**The screen-in-hand sample is a test of the overlay and nothing more.** The owner: "in a real
scenario we would need to capture screen recording of a real mobile app. The UI doesn't fit here. So
lets please stop that generation." It shows the studio's web interface at phone width. No more is
being generated for it. A real piece needs a recording made on a phone in a real mobile app, which
the owner has not supplied; the playbook and the shot's first step now ask for one.

## Live runs

| What | Evidence |
|---|---|
| Campaign planned by a live Claude agent from a brief | `campaign-plan*.png` |
| A separate `claude` session in a terminal, given only the Agents page settings, listed the workspaces and saved a team note | reported by the builder |
| Research on Instagram, TikTok and LinkedIn text posts | `research*.png`, `exec-research*.png` |
| Text-only posts: a made-up executive's voice learned from four pasted posts, ideas and drafts with blanks for what only the person knows | `exec-*.png`, `studio-text-post-*.png` |
| Sample writing rewritten by a live agent under the writing check, which refused several saves until they were fixed | board, brand and backlog screens |
| 13 old notes named by a live Claude run after two Windows faults were fixed | `knowledge.png` |

## Checked by tests

171 tests pass. The tests cover blanks, unanswered AI questions, changed media, changed words,
and a video or screen overlay that is behind. They also cover reuse of studio files, a whole video
with unused storyboard shots, and inspiration shared by posted and unposted work. Earlier checks
cover approved words staying put and a recording whose size does not fit its device.

## Not proven

- A screen-in-hand clip made from a greened still, with a recording from a real mobile app.
- A longer video of several generated shots, each started from the one before, keeping the same
  person and product throughout. The real-photo piece is two shots, each from its own still.
- Reading a person's own LinkedIn post list (LinkedIn needs a sign-in).
- Antigravity making pictures.

## Backup

The owner's own copy of the studio is connected to a Cloudflare R2 bucket. The copy the screens come
from is deliberately not connected, so `backup.png` shows the form.
