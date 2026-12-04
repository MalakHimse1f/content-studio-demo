# CS-003: Real-photo start frames for organic-looking people

Enhancement

## Desired behavior

```gherkin
Scenario: A person who should look real
  Given research says a photo or video with a person should look organic, UGC or like an influencer rather than cinematic
  When the studio makes it
  Then it starts from a real photo of a similar scene and swaps the person in using the character sheet
```

## Desired user experience and UI

Built: the real-photo playbook is the default, each place keeps the start photo with its source and licence and shows it beside the result, and checks cover licence and disclosure. Lane's words are in docs/BRIEF.md, B4. Evidence: docs/judges/results/r1-r3-evidence.md. See wireframe.html.

## Definition of done

```gherkin
Scenario: A result that reads as a phone photo
  Given images and clips made this way next to ones generated from nothing
  When they are compared
  Then they look like a phone photo of our character, with no trace of the original person and a character that matches the sheet

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
