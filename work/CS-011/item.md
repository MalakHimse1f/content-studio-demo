# CS-011: Read X posts

Enhancement
Category: Enhancements
Serves: Client 1
Changes: flow read posts

## Desired behavior

```gherkin
Scenario: An X post page
  Given a link to an X post
  When research reads it
  Then it gets the words, author and reactions it can, and says plainly what X hid without signing in
```

## Desired user experience and UI

No UI change. X shows little without signing in. Listed under Next on the old roadmap's text-only posts item (now CS-004).

## Definition of done

```gherkin
Scenario: Verified
  Given the scenario under Desired behavior
  When it is run against the real thing
  Then it passes, or the failure is filed as a Bug
```
