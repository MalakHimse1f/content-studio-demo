# CS-008: One feedback rail

Enhancement

## Desired behavior

```gherkin
Scenario: Everything in one list
  Given feedback given anywhere in the studio
  When the person opens the side rail
  Then it reads oldest to newest with the latest at the bottom and gathers Board sends, reviews, comments and general requests

Scenario: Reading back
  Given the person scrolled back to read
  When new replies arrive
  Then the view stays where it is and Latest feedback returns to the newest entry, and while at the bottom new replies are followed
```

## Desired user experience and UI

Built 2026-12-04. The project Feedback rail links a comment to the original card, draft or cut when it is available, and a saved comment keeps its original label even if its target was removed. Lane's words are in docs/BRIEF.md, 1c. See wireframe.html.

## Definition of done

```gherkin
Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
