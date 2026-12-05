# CS-020: Knowledge per brand, and How things get made as a library of styles

Enhancement

## Desired behavior

Lane's words: "'What agents know' should be called 'Knowledge' and it must be different per project. 'How things get made' should also be in the bottom of the sidebar. 'How things get made' should be a bit more flexible so that the user can produce different styles of content. We ship with a library of items, but the user should be able to craft their own with their agent's help. I want to keep all the entries we have, but refactor the UI into the same style as the 'knowledge' page. Instead of being a definitive 'This is how a Demo to Camera' is made, that becomes a particular entry which the agent can use. Users and their agents should be able to craft multiple styles of the same type. It's essentially a library of instructions for agents. When agents are crafting, they may want to ask the user which of the styles they should use."

Lane, later the same day: "I'd like to have an explicit way for a user to paste any link, image or video to ask the agent to study it and craft a style from it."

Lane's answers (2026-12-04):
- Notes that applied to every brand are dropped. Knowledge is only the brand's own notes.
- Styles are shared across brands, and a brand can also have styles only it uses.
- The agent picks the style that clearly fits and says which. When more than one fits, it asks the person to choose.

```gherkin
Scenario: Knowledge belongs to one brand
  Given two brands
  When the person opens Knowledge in each
  Then each shows only its own notes, and agents working on a brand read only that brand's notes
  And the sidebar item is called Knowledge

Scenario: How things get made sits in the sidebar
  Given any page
  When the person looks at the bottom of the sidebar
  Then How things get made is there beside Knowledge, with its own page

Scenario: The shipped entries are styles in a library
  Given the studio as shipped
  When the person opens How things get made
  Then every entry that exists today is there as a style of its type, with nothing lost
  And the page looks and works like Knowledge: search, filter by type, open one to read it

Scenario: More than one style of a type
  Given a type such as Demo to camera
  When the person asks their agent to craft a new style of it, or writes one with the agent's help
  Then the new style sits beside the shipped one, and either can be used
  And a style can be for every brand or for this brand only

Scenario: A style made from an example
  Given a link, a picture or a video of something the person likes
  When they paste or attach it on How things get made, and pick a type or let the agent pick
  Then the agent studies it and saves a new style of that type that lets an agent make something like it
  And it says what it captured

Scenario: The agent picks, and asks when unsure
  Given a type with several styles
  When an agent makes something of that type
  Then it uses the one that clearly fits and says which
  And when more than one fits, it asks the person which to use
```

## Desired user experience and UI

How things get made takes the Knowledge page's layout: a list with search and a type filter, a card per style, opened to read on the right. Styles can be made by asking the agent. See wireframe.html.

## Definition of done

```gherkin
Scenario: Nothing lost
  Given the sample data
  When it is opened after this change
  Then every playbook and every brand note is still there and still used by agents, and only notes that applied to every brand are gone

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
