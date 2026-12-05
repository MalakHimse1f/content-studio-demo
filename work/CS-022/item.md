# CS-022: Make content from a style, from the Backlog

Enhancement
Category: New features
Serves: Client 1
Changes: Backlog/make from a style

## Desired behavior

Lane's words: "The 'Backlog' should also have an explicit way to craft content from a Library style. So the user could choose a style, then give instructions on what the video should be about. There are two paths there. 1. a user tells the agent exactly what they want from the output and 2. the user just knows what style they want. The agent should do research in either case, but more extensive research if the user didn't provide much information. Example: User might attach a style for 'Educational blog post' and just say 'I need a blog post for tomorrow'. Clearly it will have to do more extensive research in that case than if the user give an outline."

```gherkin
Scenario: Start from a style
  Given the Backlog
  When the person chooses to make something from a style
  Then they pick a style from the library and say what they want, as much or as little as they like

Scenario: The person says exactly what they want
  Given a style and a detailed brief, such as an outline
  When the agent makes it
  Then it follows the brief and the style, and researches only what the brief leaves open

Scenario: The person only knows the style
  Given a style and a short ask, such as "I need a blog post for tomorrow"
  When the agent makes it
  Then it researches more: what this brand should say now and what is working in that format
  And the result follows the style

Scenario: It lands where ideas land
  Given the agent has made it
  When the person looks at the Backlog
  Then it is there like any other piece, ready to open and continue
```

## Desired user experience and UI

An explicit entry on the Backlog beside Generate ideas, for example in its split button menu: pick a style, then a field for what it should be about. See wireframe.html.

## Definition of done

```gherkin
Scenario: Both paths work
  Given a detailed brief and a short ask, for at least three styles of different kinds
  When each is run with a real agent
  Then the detailed one follows the brief, the short one shows more research, and both follow the style

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
