# CS-006: Meme and reaction videos

Enhancement

## Desired behavior

```gherkin
Scenario: A reaction to a clip, case or post
  Given research supports a meme or reaction video for the brand
  When the studio makes it
  Then the person reacts to the source, and the source and the reaction are laid out together with the source credited
```

## Desired user experience and UI

Built 2026-12-04. A shot can use one credited source excerpt full-frame or stacked above a recorded take, with independent timing and a choice of which clip is heard. The local export tests checked both pictures, timing, audio and approval of a silent meme with captions. Chrome verified the preselected research clip, camera upload, visible stacked portrait preview before joining, and the source credit in Final. Lane's words are in docs/BRIEF.md, 1c. See wireframe.html.

## Definition of done

```gherkin
Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
