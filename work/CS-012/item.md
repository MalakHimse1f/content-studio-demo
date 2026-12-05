# CS-012: First comment field for LinkedIn posts with links

Enhancement
Category: Enhancements
Serves: Client 1
Changes: Drafts/LinkedIn text post

## Desired behavior

```gherkin
Scenario: A link goes in the first comment
  Given a LinkedIn text post that needs a link
  When the person writes the draft
  Then a separate first comment field holds the link, is copied with the post, and the post itself carries no link
```

## Desired user experience and UI

LinkedIn shows posts with links to fewer people, so the link belongs in the first comment. Listed under Next on the old roadmap's text-only posts item (now CS-004). See wireframe.html.

## Definition of done

```gherkin
Scenario: Copy and final
  Given a draft with a first comment
  When the person copies it or picks it as final
  Then the post and the first comment are kept together
```
