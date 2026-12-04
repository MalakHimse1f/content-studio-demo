# CS-004: Text-only posts

Enhancement

## Desired behavior

```gherkin
Scenario: Choose the kinds of posts
  Given a workspace
  When ideas are asked for anywhere
  Then the person can choose which kinds of posts to generate, the choice is kept for the workspace and agents follow it

Scenario: A text post from research to draft
  Given a LinkedIn executive with pasted posts for the voice
  When research and writing run
  Then ideas come from real LinkedIn text posts and their reactions, and three distinct drafts come out in that voice with unknown facts left as blanks
```

## Desired user experience and UI

Built 2026-12-03: LinkedIn post pages read through their structured data, text breakdowns and text formats, own posts pasted on the account for the voice, and a Writing view in place of the canvas with three drafts in a feed frame showing the fold and the limit, editing in place, asking about selected words, gaps answered inline, copy and final. Limits: LinkedIn shows single posts without signing in, not a person's post list or views; company pages come through unreliably. The next steps are CS-010 to CS-012. Evidence: docs/judges/results/r1-r3-evidence.md. See wireframe.html.

## Definition of done

```gherkin
Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
