# CS-021: Agents understand an example well enough to reproduce its format

Enhancement
Category: Enhancements
Serves: Client 1
Changes: flow style from an example

## Desired behavior

Lane's words: "This is about content type and format. Learning from the particular thing the user shared with the agent so it can reproduce it. Just like the 'Research' path, we should test and score different skills and tools to determine which is the best single or combination to UNDERSTAND and break down the formats of: written content (short form), written content (long form), images, videos, carousels, animations and motion graphics, voiceovers. It may also be true that the best thing is not to use additional skills or tools at all."

Kinds, worked one at a time. Each holds before the next starts:

1. Written, short form
2. Written, long form
3. Images
4. Carousels
5. Videos
6. Animations and motion graphics
7. Voiceovers

```gherkin
Scenario: A style made from an example captures its format
  Given an example of a kind above, shared as a link, image or video
  When the agent is asked to study it and make a style (CS-020)
  Then the style describes the format well enough that another agent following it makes something a person would call the same format
  And it is about the format, not the example's topic

Scenario: Skills and tools are researched, tested and scored
  Given a kind
  When it is worked on
  Then candidate skills and tools gathered by agents from more than one provider are tried on their own, in combinations, and against using none
  And the scores are written down

Scenario: Consistent before moving on
  Given a kind
  When it is run on several different examples, with Claude and with Codex
  Then the style holds up each time
```

## Desired user experience and UI

No UI change. The entry point is built in CS-020.

## Definition of done

```gherkin
Scenario: Every kind holds
  Given every kind above
  When each is tested
  Then the results are in work/CS-021/results-<kind>.md and the best approach ships

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
