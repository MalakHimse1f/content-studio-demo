# CS-007: Final step with the timeline and comments

Enhancement

## Desired behavior

```gherkin
Scenario: Review on the timeline
  Given a video in Final
  When the person opens it
  Then a playback bar shows the video and audio channels from Edit and the "ready to look at" panel is gone

Scenario: Comment on a stretch
  Given Comment mode, turned on with the Comment button or the C key
  When the person selects a stretch of any channel and says what is wrong
  Then the agent works on it, reports in the comment as it goes, and the page updates in place without a reload
```

## Desired user experience and UI

Built 2026-12-04. Video Final shares Edit's timeline and adds review-only controls. A click marks a time, and dragging or the keyboard marks a range. The comment stays with the reviewed cut, and its thread shows the request's progress and links to the finished revision when available. Standalone and earlier renders use Video and Mixed audio when the source timing cannot be verified. Lane's words are in docs/BRIEF.md, 1c. See wireframe.html.

## Definition of done

```gherkin
Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
