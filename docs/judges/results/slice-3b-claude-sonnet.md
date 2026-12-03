I confirmed one security hole by running it, and I'm writing up the verdict now.

## Verdict: revise before sign-off

This is a large improvement and close to a base the board can be built on. The new network filter has a real bypass, and formats can claim more evidence than they hold.

## Your four questions

1. **Meets expectations?** Mostly. Format pages, receipts with Open, questions on the idea, the first-ask form and honest "Promising" labels fit the brief. "Captivating concepts" is only partly shown: the brown sugar syrup idea is filmable and honest, but familiar, as its own risks say.
2. **Better fit?** Fix the findings below. Then separate winning examples from the contrast post, put the source posts and their numbers beside Keep, and build the review deck.
3. **Contradictions?** No chat panel or "conversations". The web hold conflicts in part with "the agent should be able to do everything the user can do" (finding 3).
4. **Polish?** The chrome is consistent, narrow layouts hold up, and the format page is clear. Idea review is still below the prototype: no one-at-a-time deck (SPEC F2.4), text-box sketches with truncation, and "Learned from" below the questions in the pane.

## Findings

**1. High, verified by running it: IPv4-mapped IPv6 addresses get past the private-address filter** ([fetch.ts:11](C:/Users/Lane/content-studio/server/src/util/fetch.ts)).
- `new URL('http://[::ffff:127.0.0.1]/')` gives `::ffff:7f00:1`. The check passes `7f00:1` back as if it were IPv6 and returns "public".
- Using a copy of the function, a connection to that address reached a throwaway server on 127.0.0.1. The LAN and 169.254 forms also pass.
- `assertPublic`, the egress proxy and direct downloads all use this function, so a hostile link or redirect can reach local services. I did not run it end to end through Chrome or yt-dlp.
- `fe90::`–`febf::` link-local addresses also pass.
- **Fix:** use `net.BlockList` with the IPv4 and IPv6 ranges (it matches mapped addresses against IPv4 rules). Add hex-form tests through `Egress`.

**2. Medium, read: format evidence can be weaker than stated.**
- The ordinary post sits in `captureIds`, so two winners plus one flop meet "at least three from two accounts" ([formats.ts:25](C:/Users/Lane/content-studio/server/src/ops/formats.ts)). Screen 26 lists the 0.5× post under "Learned from" as one of "4 examples".
- `contrast` only needs 20 characters.
- Removing a source weakens ideas but not formats ([evidence.ts:187](C:/Users/Lane/content-studio/server/src/ops/evidence.ts)).
- **Fix:** add `contrastIds`, require three winners from two accounts plus one read ordinary post, label it, and flag a format that drops below that.

**3. Medium, read: the web hold is both too blunt and leaky.**
- Once a request lists or reads sources, "turn that idea down", "mark it sent" or "remove this" is refused, and the person must do it by hand ([registry.ts:87](C:/Users/Lane/content-studio/server/src/ops/registry.ts)). **Fix:** raise an in-place Allow/Deny question using the existing `ask`.
- The flag resets on the next request ([manager.ts:459](C:/Users/Lane/content-studio/server/src/agents/manager.ts)) although the resumed session still holds the page text. Guarded actions and non-"facts" notes then go through. **Fix:** keep notes and destructive actions on ask for any thread with `readWeb`.
- `history` on a source returns web text without setting the flag ([core.ts:187](C:/Users/Lane/content-studio/server/src/ops/core.ts)).
- In a thread that has read the web, answers you typed yourself can come back as "Written after reading the web, so check it".

**4. Medium, read: duplicates still depend on wording.** `topic` is optional in code ([ideas.ts:66-100](C:/Users/Lane/content-studio/server/src/ops/ideas.ts)), and a paraphrased topic still passes word overlap. **Fix:** require `topic` for agents, and have them judge the nearest few ideas explicitly.

**5. Low, read:** a video whose download failed can be cited with a breakdown that has no beats, because the beats rule needs `source.data.video` ([evidence.ts:180](C:/Users/Lane/content-studio/server/src/ops/evidence.ts)). "Strong" still ignores whether the two sources performed well.

**6. Low, screens:** the first-ask screen offers four competing actions, and asks "What do they sell?" of your own brand. Screen 28's reply ends "now I'm wrapping up". Card sketches cut off mid-sentence.

## Earlier findings

| Status | Findings |
|---|---|
| **Fixed** | Frame gaps; revising after a source is removed; no-source "promising"; lookalike Vimeo host; pasting a read link and re-reading imports; Shorts baseline; quote left border; next step after making an idea; loading labels; "Couldn't read" grouping; questions on the idea |
| **Partly** | Format research (finding 2); compelling concepts; duplicates (revisions and exact repeats are now checked); evidence gate; untrusted-web isolation (findings 1 and 3); long replies; idea review layout |
| **Not fixed (acknowledged)** | TikTok/Instagram discovery, deeper comments, manual paste of comments or analytics, matched baselines, review deck |

## What I checked
I ran only the address-filter check. I read the diff and relevant committed code, and viewed most of the `slice-3b` screens. I did not run the app or tests, make live web reads, do outside research, render the prototype, or test Codex or Antigravity. I changed no files.
