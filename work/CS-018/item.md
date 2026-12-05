# CS-018: The brand page's AI research works on its own, every time

Enhancement
Category: Enhancements
Blocks: CS-017
Serves: Client 1
Changes: flow brand research

## Desired behavior

Lane's words: "Go through each of the AI-generated features one by one. We need to test them to ensure that the AI is consistently able to find influencers, brands, et cetera, to prove that it can do its job so that the user does not have to do this manually. This is definitely possible. I've done it before in other projects. We just need to make sure that we find the right set of skills." And: "This is not about changing UI at all. It is 100% a job whose goal is to fix up the AI research."

Slices, worked in this order. Each one is done before the next starts:

1. Find competitors
2. Find creators (influencers)
3. Read a competitor or creator's latest posts
4. Find a brand's accounts from its website, and check follower counts
5. Read the website into the facts agents know (What agents know)
6. Learn an account's voice
7. Draft the strategy

Then Generate ideas (CS-017).

```gherkin
Scenario: Each slice is tested in the app
  Given a sample brand
  When the slice's button is pressed in the app, with a real agent
  Then the result is judged against what a person doing it by hand would accept

Scenario: Skills and tools are researched, not guessed
  Given a slice
  When it is worked on
  Then candidate skills and tools have been gathered by agents from more than one provider
  And they are tried on their own and in combinations, and the results are written down

Scenario: Consistent before moving on
  Given a slice
  When it is run on every sample brand, more than once, with Claude and with Codex
  Then it does its job each time: real accounts that exist and fit, with numbers only as read, nothing invented
  And only then does the next slice start
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Every slice holds
  Given every slice above
  When each is run on every sample brand
  Then each does its job consistently, with the results in work/CS-018/results-<slice>.md

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
