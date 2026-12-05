# CS-010: Read a person's own LinkedIn posts while signed in

Enhancement
Category: Enhancements
Serves: Client 1
Changes: flow read posts

## Desired behavior

```gherkin
Scenario: A person's own post list
  Given a signed-in LinkedIn session the person allows
  When research reads the account's own posts
  Then it gets the post list and the views LinkedIn shows only when signed in, and uses them for the voice and for what worked
```

## Desired user experience and UI

No UI change. Today LinkedIn shows single posts without signing in, not a person's post list or views; company pages come through unreliably. Listed under Next on the old roadmap's text-only posts item (now CS-004).

## Definition of done

```gherkin
Scenario: Verified
  Given the scenario under Desired behavior
  When it is run against the real thing
  Then it passes, or the failure is filed as a Bug
```
