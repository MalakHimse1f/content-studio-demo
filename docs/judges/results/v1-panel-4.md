# Fourth v1 panel, 2026-12-03

On commit 6f37ef3, read only, same brief, with the screens, clips and evidence of that day.

| Judge | Verdict |
|---|---|
| Claude Opus 5.5 | Pass |
| Claude Sonnet 5.5 | Pass with fixes |
| GPT-6.2 Sol | Pass with fixes |

## To fix before v1

| Finding | Judge | Since |
|---|---|---|
| The disclosure line never went out with the post: it was missing from the preview and from copied text, and any note an agent had left counted as written | Sonnet, Sol | Two separate things now. The agent's note stays a note to the person. The line viewers read is written or confirmed by the person on the Final step, goes after the caption in the preview and in every copy, and is what approval asks for. Tested |
| A video could be approved while its joined file was missing or behind the latest changes | Sol | Refused by the server, and the button says why. Tested |
| Changing the device of a screen shot could leave the old overlay in place | Sol | The device now counts as a change. Tested |

## Fixed as well

| Finding | Judge | Since |
|---|---|---|
| A clip the person cut from AI character footage counted as their own and skipped the disclosure | Opus | A cut with any made stretch in it is not their own, and keeps everyone shown in it. Tested |
| The words of an approved text-only piece could still be edited | Sonnet | Refused until the piece is reopened. Tested |
| The note on the real-photo version, and its "Made with" line, still described an earlier patch | Sonnet | Rewritten in the copy of the studio the screens come from |

## Can wait

- An old sample carousel has a note that talks about the work and not the post. It is leftover data.
- Longer videos of chained generated shots have not been shown.
- Only a known AI person blocks approval; a phone-style clip with no sheet is flagged.
- The real-photo clip has one visible jump at about 1.8 seconds.
- A carousel board can open with a card cut off at the right edge.
- Most notes sit under the topic "Other".
- A research reply is dense.
