**Verdict: revise before building the board on top of this.** The foundation is honest and calm, but it researches single posts rather than formats, and the idea you get is competent but generic.

## Your four questions
1. **Meets expectations?** Partly. Reading real numbers, transcripts and comments, listing what's missing, and Keep / Not for us all fit. "Truly understanding and reproducing formats" and "captivating concepts" aren't met yet.
2. **Better fit?** See the fixes below.
3. **Contradictions?** No chat panel and no "conversations" label. The pane's long prose reply ending in a question (screens 06 and 18) drifts toward chat, against B1 and "show, don't tell".
4. **Polish?** The chrome and spacing are close to the prototype. Research and decisions are well short of it. I compared against the prototype's SPEC text, not a rendering. The spec has a one-at-a-time swipe deck with a visible Inspired-by list, stats, a score and a format sketch. This slice has a text card with truncated text boxes and "Learned from 1 source" beside a tiny thumbnail.

## Findings, most severe first
"Read" means I verified it in the code.

**1. High: frame sampling can miss most of a video (read, and reproduced by re-running the logic).** In [video.ts:45](C:/Users/Lane/content-studio/server/src/research/video.ts), spare slots fill upward from the start at `duration/24` steps. A 37 s video with no cuts gives frames at 0, 1, 1.5, 2.5, 3.1, 4.6, 6.2, 7.7, 9.3, 10.8, 12.3 and 36.6, so nothing between 12 and 36 s. The real run's strip also jumps from 0:06 to 0:21.
*Fix:* repeatedly fill the largest gap, scale the frame count with duration, take at least one frame per shot, and add a dense sheet of the first 3 s. Test the no-cut case.

**2. High: there is no format-level research (read).** A `recipe` schema exists, but I found no operation or UI that creates one. D6 promised recipes from several examples. "Make an idea from it" cites one post, and `findIdeas` in `web/src/lib/tasks.ts` never asks for two or more.
*Fix:* add `recipe_save`, requiring at least 3 read examples including an ordinary post from the same account. It should hold fixed and variable parts, a script skeleton with timings, shot, caption and sound rules, and how to reproduce it. Show it as a Format view that ideas cite. Also require a saved analysis before a video can be cited.

**3. High: ideas aren't compelling or specific enough (opinion, from screens 07–09 and 18).** "Two reasons your pour-over tastes watery" is the source's structure with two other common tips. The agent says it knows nothing about Fernway's beans, gear or presenter, and only asks afterwards.
*Fix:*
- Before the first idea, collect product, audience and presenter as a short in-page step. Show the agent's open question as answer fields on the idea.
- Have the agent draft several hooks, critique them and save the best, with alternates.
- Require research across several accounts, including competitors.
- Show the source's opening frame and its multiple of usual views on the card.

**4. High: the person is left asking what to do next (screens 06, 17 and 18).**
- After "Make an idea from it", the source page shows no idea card or link. `RequestView` renders only replies and notes, so the new idea is a bold title and a nav badge.
- The source also doesn't list the ideas made from it.
- After Keep, the card collapses to "To develop" with no next action or explanation.
- During an idea request, the page says "Being broken down" (05-live-3), because [Source.tsx:52](C:/Users/Lane/content-studio/web/src/pages/Source.tsx) treats any busy task as a breakdown.

*Fix:* return an idea card with "Open it" in the pane and on the source. Label the loading state by the task that was asked. Until the Board exists, say plainly what happens to a kept idea.

**5. Medium: the duplicate check is easy to get past (read; the paraphrase was run).**
- "Two reasons your pour-over tastes watery" against "Why your drip coffee is weak (2 fixes)" scores 0 on title and 0.12 on the whole pitch, so it passes.
- Revising by `id` skips the check entirely ([ideas.ts:51–60](C:/Users/Lane/content-studio/server/src/ops/ideas.ts)).
- Any non-empty `distinctFrom` bypasses it.

*Fix:* have the agent store a normalized topic, claim and format on each idea. Compare those, return the nearest few for an explicit judgment, check on revise, and show `distinctFrom` to the person.

**6. Medium: removing a cited source blocks revising its idea (read).** `checkSources` calls `store.get` on every citation ([ideas.ts:20](C:/Users/Lane/content-studio/server/src/ops/ideas.ts)), including on revise, and `capture_remove` leaves citations in place. "Sharpen the hook" would then fail on save.
*Fix:* validate only newly added citations, and recompute strength when one goes.

**7. Medium: ideas with no sources are labelled "Promising" (read).** `strength` defaults to `promising`, and only `strong` is checked.
*Fix:* force `thin` when there are no citations.

**8. Medium, security: a lookalike host reaches yt-dlp (read).** [ytdlp.ts:34](C:/Users/Lane/content-studio/server/src/research/ytdlp.ts) uses `endsWith('vimeo.com')`, so `evilvimeo.com/123` qualifies. yt-dlp follows redirects without the browser's private-address guard.
*Fix:* match `(^|\.)vimeo\.com$`.

**9. Medium: research reach is thin (read).** Search is YouTube only, account scans cover YouTube and TikTok, and the dedicated comment reader is YouTube only (others depend on the page). Sound is transcript only. The TikTok run read 20 of 66 comments.
*Fix:* add TikTok and Instagram discovery through the signed-in browser, scroll for more comments, and note music, effects and silence as not analyzed. Let the person paste comments or analytics by hand.

**10. Low (read).**
- Pasting an already-read link just clears the box ([Research.tsx:63](C:/Users/Lane/content-studio/web/src/pages/Research.tsx)). Open the existing source instead.
- `capture_retry` on an imported audio, PDF or text file falls through to `new URL('')` ([capture.ts:102–103](C:/Users/Lane/content-studio/server/src/research/capture.ts)). Keep the original media ID.
- The baseline likely fails to exclude the post itself on YouTube Shorts, since `watch?v=` is compared with `/shorts/` ([capture.ts:291](C:/Users/Lane/content-studio/server/src/research/capture.ts)). This is inferred, not run. Compare video IDs.
- Markdown blockquotes use a left border (`app.css:183`), which you've ruled out elsewhere.

**11. Polish (opinion).**
- "Find ideas" and "Find more ideas" both appear on the same screen.
- Opening an idea repeats its hook and Keep buttons beside the card.
- The breakdown and agent reply are walls of text. Pair each beat with its frame.
- Broken "Page Not Found" and login captures sit in the library as equal tiles. Group them under "Couldn't read".
- Turning an idea down with a reason is good. Show where that reason went ("agents will read this").

## Not checked
I didn't run the app or its tests, make live reads or any external web research, or render the prototype. I didn't review the slice 2b fixes (spending, Codex matching, note undo), transcription installation, or ACP and Codex image delivery. I viewed most but not all screenshots, and the memory-file preferences only informed finding 10's last point.
