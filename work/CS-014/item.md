# CS-014: Verify recorded voice and camera on Mac, Safari and real iPhone footage

Enhancement
Category: Enhancements
Serves: Client 1
Changes: flow recorded voice and camera

## Desired behavior

```gherkin
Scenario: Pickers and footage on other platforms
  Given the Mac and Safari file pickers, real iPhone footage and the native folder dialog
  When a person attaches takes and a voice recording
  Then each works as it did in the Windows Chrome walkthrough

Scenario: Colour, sound and a live agent
  Given HDR iPhone footage, a finished mix and a comment sent to a live agent
  When they are checked
  Then colour is accurate, a listening check passes and the agent answers the comment
```

## Desired user experience and UI

No UI change. These are the checks docs/judges/results/r4-evidence.md lists as unverified.

## Definition of done

```gherkin
Scenario: Verified
  Given the scenario under Desired behavior
  When it is run against the real thing
  Then it passes, or the failure is filed as a Bug
```
