# CS-009: Comments on Board and Drafts

Enhancement

## Desired behavior

```gherkin
Scenario: Comment on a specific thing
  Given the Board or Drafts step
  When the person turns on Comment mode and comments on a spot
  Then the comment is attached to that exact content and reaches the agent like a comment on Edit or Final
```

## Desired user experience and UI

Built 2026-12-04. The same comment mode as Edit and Final, anchored to the exact text or artwork shown. Lane's words are in docs/BRIEF.md, 1c. See wireframe.html.

## Definition of done

```gherkin
Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
