# CS-013: Verify a screen-in-hand clip made from a green still with a paid video model

Enhancement
Category: Enhancements
Serves: Client 1
Changes: flow screen-in-hand video

## Desired behavior

```gherkin
Scenario: A paid model keeps the screen green
  Given a start photo whose screen the studio first turned green as a still
  When a paid video model animates it
  Then the screen stays green for the whole clip and the finished overlay passes the frame by frame review in CS-002
```

## Desired user experience and UI

No UI change. The old roadmap's "Not yet proven" line for screen-in-hand video: the studio carries the screen through a model that keeps the photo's own screen for a stretch, but a clip from a paid model made with the green still has not been tried. Also needs a recording made on a phone in a real mobile app.

## Definition of done

```gherkin
Scenario: Verified
  Given the scenario under Desired behavior
  When it is run against the real thing
  Then it passes, or the failure is filed as a Bug
```
