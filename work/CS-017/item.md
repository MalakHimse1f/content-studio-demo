# CS-017: Research comes back with ideas, judged by what did well in the niche, in plain words

Bug
Category: Serious bugs
Serves: Client 1
Changes: flow generate ideas

## Current behavior

Lane asked for an image idea and a short form video idea for Fernway Coffee. One came back. The report read: "concept_save accepted 0 image ideas, because I found no image post that did far better than usual to learn from. I didn't pitch from weaker examples. I made no calls to concept_save and saved no new trend, format or peer. Instagram can't be scanned in this studio, and my last Instagram search returned only profile pages."

- The report names the studio's own tool (`concept_save`) to the person.
- The guidance asks for posts that did "far better than usual" (runs.ts asks for "posts far above their usual"; TEXT_STUDY in shared/src/posts.ts asks for "far better than usual"), and the agent treats that as a hard bar. When nothing clears it, it returns no ideas.
- Lane's words: "There are millions of well performing posts per industry. Returning NO ideas is completely unacceptable."

## Desired behavior

```gherkin
Scenario: Reports in plain words
  Given research has finished, stopped or failed
  When the person reads the card, Show more, or the chat
  Then no studio tool name, field name or id appears, only what happened in plain words

Scenario: Well performing, judged with freedom
  Given research looks for examples in a niche
  When it judges how a post did
  Then it prefers recent posts that clearly did well for their niche and account, using whatever signals show that (views, likes, comments, shares, saves, against the account's usual or against similar accounts)
  And it leaves out only posts that clearly did badly
  And there is no fixed multiple a post has to beat, since some niches simply get fewer views and less engagement than others

Scenario: Ideas every time
  Given the person asks for a number of ideas of a type
  When research finishes without being stopped and without an error
  Then it saves that many ideas of that type, each citing a real post it read
  And where one source can't be read (Instagram, for example), it finds the type elsewhere instead of giving up

Scenario: Consistent across industries
  Given the guidance is run for several unrelated brands
  When each run finishes
  Then every type asked for comes back with its number of ideas, and each idea cites a recent post that did well for its niche
```

## Definition of done

```gherkin
Scenario: Tested, not assumed
  Given at least two versions of the guidance
  When each is run with real agents for at least four brands in different industries, asking for text, image, carousel and short form video
  Then the results (ideas per type, which posts they cite, how those posts did, time taken) are written to work/CS-017/results.md
  And the version that gave the most consistent ideas ships

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
