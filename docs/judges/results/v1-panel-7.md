# Seventh v1 panel, 2026-12-03

On commit 8d67434, read only, same brief as the sixth.

| Judge | Verdict |
|---|---|
| Claude Opus 5.5 | Pass |
| Claude Sonnet 5.5 | Pass |
| GPT-6.2 Sol | Pass with fixes |

## To fix before v1

| Finding | Judge | Since |
|---|---|---|
| A generated picture or brand video with a presenter, with no photo swap or character sheet, could be approved without being asked about AI people | Sol | Anything an agent generated is asked about, in every format. Drawn cards and the person's own files are not. Tested |

## Can wait

- A longer video of chained generated shots has not been shown.
- The recording check reads only size.
- The real-photo clip has a jump at about 1.8 s and the loaf presses very flat.
- The old carousel sample claims a real test over drawn pictures, and one posted sample reads as unfinished in Records.
- Choosing the kinds of posts is the person's alone.
- A stored research reply is dense, and the editor's video strip is hard to read.

## Recheck on a10d3e7

A fresh GPT-6.2 Sol passed it with one fix: a finished video an agent attached whole skipped both AI
checks. It is checked like any footage now, with a test.

## Second recheck

Uploads, screen overlays and artwork drawn in code could skip the AI question. Trimming could
keep an old answer, and unused shots could affect the checks on a finished video attached whole.
The Final step now asks about every version with media. The answer follows the files and the video
edit. Known AI people still require a written line, and new versions start without a copied line.

Saved formats, rivals and suggested changes could keep downloaded inspiration on disk after all
the pieces that used it had gone out. Those downloads are now removed once backed up. A source
stays on disk if an unposted piece uses it or no piece has used it.

## Third recheck

- The AI line and "No, nobody is" are tied to the files and edit that go out. If the media changes,
  the old line is ready to keep. Edits to the words keep the answer.
- The Final step shows "No, nobody is" with a Change button. A whole video skips checks on
  storyboard shots it replaces.
- Reused files carry their sources and any known AI person through to approval.
- Backup keeps sources that an unposted piece uses directly or through a format, campaign or
  accepted suggestion. An unused format on its own leaves the source free to go after posting.

The studio records inputs when it saves each of these files.

| Where the file is made | What it records |
|---|---|
| Video join, including trims, caption burn and audio mix | The shot files, shot audio, voice and music |
| Clip splice and seam sheet | Source clips and the resulting splice, respectively |
| Slide lettering | The original picture |
| Graphic and motion rendering | The HTML file when supplied, files it embeds, and any motion soundtrack |
| Green-screen overlay and its check sheets | The green-screen clip and recording, then the finished overlay for the sheets |
| Frame extraction, contact sheets and join or render check images | The video the images come from |
| Research frames, movement trails and pictures of the sound | The source video or uploaded audio |
| Agent import of a file made elsewhere | Studio files named in the import's sourceIds |

A download or a screenshot of a source website starts with that website. The capture records its
address. A preview made just to show an agent is cached under the original file ID. The studio
rebuilds older links when saved edits identify the files. Older outputs with missing inputs may
still need the person to say who is in them.

## Fourth recheck

On d1d3cd6 a fresh GPT-6.2 Sol passed it with two fixes. While a video had changes that were not
joined yet, the Final step still showed the old cut and took an AI answer for it. A portrait from an
AI character's sheet, drawn into a graphic, did not count as that person. The question now waits for
the video to be joined, and sheet pictures count wherever they are used, with tests.

It left one thing that can wait: a joined cut that was already out of date before this upgrade does
not get its sources back.

## Fifth recheck

On 8137ce8 a fresh GPT-6.2 Sol passed it with one fix: artwork drawn from an AI character's portrait
lost the person once the portrait was replaced on the sheet. Files made from such a picture now keep
the mark, as does a version that already uses it.

## Sixth recheck: v1 passes

On 43e0abb a fresh GPT-6.2 Sol passed it with nothing left to fix before v1. Older artwork whose
source portrait was taken off a sheet before this change, with no saved record of it, may still need
the person to say it shows someone made with AI. That can wait.
