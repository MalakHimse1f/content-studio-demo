# Third v1 panel, 2026-12-03

On commit 4575dda, read only, same brief, with the screens, clips and evidence of that day.

| Judge | Verdict |
|---|---|
| Claude Opus 5.5 | Pass with fixes |
| Claude Sonnet 5.5 | Pass with fixes |
| GPT-6.2 Sol | Pass with fixes |

All three passed it for the first time, each with things to fix before calling it v1.

While Sol was still reading, one small fix sat uncommitted in the main folder for a few minutes
before it was moved to a separate checkout, and the repaired clip was put into the copy of the
studio the screens came from. The screen and clip files the judges read were not changed.

## To fix before v1

| Finding | Judge | Since |
|---|---|---|
| A screen overlay could land in whichever version was showing when it finished, or after the set-up was switched off | Sol | It goes to the version it was started for. A set-up that was switched off or changed puts nothing in. Tested |
| A post with a known AI person could be approved with no disclosure line | Sol | The server refuses, and the Final screen has a place to write the line. Before this, only an agent could write one. Tested |
| The server would approve a text post with blanks in it | Sol | Refused. Pictures and videos with blanks too. Copying such text says it is a draft. Tested |
| Nothing checked that a phone shot's recording came from a phone | Opus | A warning on the shot's first step, and to agents, when the size doesn't fit the device. It can't tell whether a recording came from a real app |
| The studio screens showed the older cut of the real-photo clip | Sonnet | The studio now holds the repaired cut |
| Hands in the second shot smeared near its end | Sonnet | The shot ends before it |
| Longer videos of chained generated shots were not shown | Sonnet | Listed under "Not proven"; not tested |

## Found while fixing

A clip cut from the one already in a shot lost that shot's prompt, character sheets and real start
photo when it was swapped in. It keeps them now.

## Can wait

- Identical claims share one dismissal across pictures.
- A tool the studio doesn't know shows its id in the activity list.
- A source search that finds nothing still counts as reading the web.
- A carousel board can cut a card off at the right edge.
- Most notes sit under the topic "Other".
- No paid clip made from a greened still.
- Connecting from outside has only been shown with Claude.
