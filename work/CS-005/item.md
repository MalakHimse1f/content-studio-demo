# CS-005: Recorded voice and camera, and formats as a framework

Enhancement

## Desired behavior

```gherkin
Scenario: A format that needs the person's own recording
  Given research says a format needs the person's voice or camera footage
  When the studio reaches that part
  Then it asks for the recording, takes the file with a picker that works on Mac and Windows, and lets the person choose between takes

Scenario: Building blocks
  Given sound effects, transition sounds, music and animated captions
  When an agent or the person assembles a video
  Then they can be combined, each sound keeps its source and licence, and unreviewed ones are marked where they are chosen

Scenario: Formats as presets
  Given a format the owner already makes
  When the person starts content
  Then it is offered as a preset, and any other kind of content can still be made
```

## Desired user experience and UI

Built 2026-12-04. The Windows walkthrough went from a researched idea to an approved 7.2 second video using two test camera takes, a voice recording, timed captions, a whoosh and music. Lane's words are in docs/BRIEF.md, 1c. Remaining platform and recording checks: CS-014. Evidence: docs/judges/results/r4-evidence.md. See wireframe.html.

## Definition of done

```gherkin
Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
