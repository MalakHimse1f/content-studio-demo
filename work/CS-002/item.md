# CS-002: Screen-in-hand video

Enhancement

## Desired behavior

```gherkin
Scenario: A screen recording on a device in someone's hand
  Given research calls for a screen-in-hand video
  When the person adds a screen recording of the app
  Then the studio finds a photo of someone using the target device with no face in it, has a video model turn the device's screen green, and lays the recording over it, following the camera and the hands
```

## Desired user experience and UI

Built in Edit as four steps on the shot: recording, photo, green-screen clip, overlay. The playbook and the first step ask for a recording made on a phone in a real mobile app. Lane's words are in docs/BRIEF.md, B4. Not yet proven with a paid video model: see CS-013. Evidence: docs/judges/results/r1-r3-evidence.md. See wireframe.html.

## Definition of done

```gherkin
Scenario: A clip that holds up
  Given a finished clip made this way
  When it is reviewed frame by frame
  Then the screen stays inside the device, fingers pass in front of it, there is no green fringe and the text is readable

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
