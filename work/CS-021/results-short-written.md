# CS-021 kind 1: short written content

Results of testing how the studio's "Make a style from an example" captures the format of a short written example (a LinkedIn or X post, a caption), so that another agent following the style makes something a person would call the same format. Runs on 2026-12-04, on this Mac, in the real app, with Claude and Codex. No keys, no sign-ups.

<!-- SUMMARY -->

## How a run works

The harness is in `work/CS-021/harness/` and is meant to be reused for the next kinds.

1. **Study.** A fresh studio starts on a read-only copy of the sample data (`studio.mjs`, as in CS-018). The same request the How things get made button sends (`styleFromExample`, or a variant of its text in `variants.mjs`) goes to an agent through `agent_ask`, with the example's link. The agent reads the link with `capture_url`, like a person's agent would. Asks are allowed and the "Add the style" suggestion is OK'd, as a person would tap them, and all of it is logged. Each example is studied in its own thread on How things get made (place `how:<example>`; the place text the agent sees is the same as for `how`). Studied in the Sample: Empty studio brand, saved for every brand.
2. **Make.** A fresh agent on the **other** provider, in another sample brand (Fernway Coffee, Harbor Rope Co or Corner Loaf), is asked to write one post on a new topic following the style by its key. It is given true facts to use, told to leave out what the facts do not give rather than write `[brackets]`, and to reply with only the post. It never sees the example.
3. **Decoy.** The same follower writes the same new topic for the same brand in the style made from the **nearest other example** (a short format against a short format, a long one-line rhythm against a long one-line rhythm). So the decoy is equally on topic, equally well written and equally made with a studied style; only the format differs.
4. **Judge.** Two blind judges, Claude (Sonnet 5.5, `claude -p` with no settings or tools) and Codex (`codex exec`, read-only, ephemeral), each see the original plus the piece and the decoy in random order as A and B (`judge.mjs`). Each says which is the same format as the original and scores both 0 to 10 on six format points.
5. **Check.** `score.mjs` checks the style for the example's topic words (a fixed list per example, subject words only, format words such as "thread" left out) and for any six-word run copied from the example. It also measures the piece and the original with the studio's own `textMeasures` and reports how many of eight shape checks are within tolerance.

`node run.mjs <label> <port> --variant <v> --maker <claude|codex|split>`, then `node judge.mjs <label>` and `node score.mjs <labels...>`. `--remake` reuses a round's styles and makes the pieces again in new threads.

### Improvement on the suggested method

- **The decoy is made from the nearest other studied style, on the same topic, by the same follower.** A decoy written "in a different short format" by hand, or with no style, would differ in quality and polish as well as format, so the judge could tell them apart without understanding the format.
- **Facts are supplied and brackets forbidden in the make step.** In the first baseline make, two decoys came back as `[bracket]` templates and one as a refusal ("this style needs archive photos"), because the shipped text-posts style says never to invent a person's experience. That made the test unfair in the style's favour. All rounds below were made, or made again with `--remake`, with the fairer request.
- **Both pieces are scored**, so the gap between the piece and the decoy shows how much of the score is format rather than topic or polish.

## Rubric

A run passes when all of these hold:

- Both judges pick the piece made with the style as the original's format.
- The judges' mean score for that piece is at least 7 of 10 (5 means "a recognisable relative").
- The style holds none of the example's topic words and no six-word run copied from the example.

Format points, 0 to 10 each: **opening** (its length and what it does), **length**, **layout** (line breaks, blank lines, line length, rhythm), **structure** (the parts in order and the job of each), **close**, **devices** (lists and markers, emoji, capitals, punctuation, hashtags, links, I/we/you).

Reported, not failed: a link to the example or its source id inside the style (it lets the next agent open the example), a judge's note that the piece borrows the original's phrasing, and the measured shape match.

## Examples

All six were read in the runs with `capture_url`. Two candidates were dropped because LinkedIn showed them only to signed-in visitors, and one because the link was dead.

| Id | Format | Source | New topic, brand | Decoy from |
|---|---|---|---|---|
| contrarian | Three-line contrarian take: label, blunt claim, a "But" that explains it | [LinkedIn](https://www.linkedin.com/posts/alexdunsdon_unpopular-opinion-most-founders-are-awful-activity-6663322772200046592-dzoc) | Rope for small boats is overbuilt, Harbor Rope Co | stats |
| stats | Stat stack, then the turn, then thanks | [LinkedIn](https://www.linkedin.com/posts/nik-mirkovic_90-of-startups-fail-only-a-small-fraction-activity-7391983075313803264-sphF) | Corner Loaf turns five | thread |
| thread | X thread opener: claim, proof line, promise with 🧵 | [X](https://twitter.com/alexgarcia_atx/status/1390118212273049606) | A year of cupping every roast batch, Fernway Coffee | contrarian |
| broetry | One-line "broetry" policy post with a one-word caps reveal and a joke tag | [LinkedIn](https://www.linkedin.com/posts/spriles_we-cover-100-of-our-teams-healthcare-premiums-activity-7391853651960504320--BKZ) | A paid tasting hour for baristas, Fernway Coffee | story |
| story | Long scene-by-scene setback story with a list and a lesson | [LinkedIn](https://www.linkedin.com/posts/linknlearn-jdg_5-years-ago-i-got-fired-after-breaking-150k-activity-7135995089008431104-qfi1) | Losing the biggest wholesale customer, Harbor Rope Co | broetry |
| caption | Instagram how-to caption with emoji-numbered steps, a warning move, a save ask and hashtags | [Instagram reel](https://www.instagram.com/reel/DfP7aLqMWnZ) (the caption; "the caption's format, not the video" was given as what to take) | Whipping a rope end, Harbor Rope Co | story |

<!-- RESULTS -->
