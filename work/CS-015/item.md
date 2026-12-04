# CS-015: Agent chat in its own popover, out of the side pane

UI refactor

## Intent

The right pane sometimes holds a chat with the agent and sometimes also holds page information and actions, so it is hard to tell what is a message from the agent, what is static information and what needs the person to act (Lane, 2026-12-04). Take the agent chat out of that pane and put it in a very high quality animated popover that opens from a button with an unread count. The chat stays context aware: it knows which page the person is on and what they are looking at, as it does today. The pane keeps only information about the page and the actions on it. Quality bar: the same as the rest of the application; nothing here sets the layout, look or motion. See current.html and wireframe.html.

## Definition of done

```gherkin
Scenario: The pane has no chat
  Given any page that shows the right pane
  When the person looks at it
  Then it shows information and actions for the page, and no agent messages or chat field

Scenario: The chat opens from anywhere
  Given any page
  When the person opens the agent chat
  Then a popover opens with the conversation for what they are looking at and a field to write in, with an opening and closing animation of the app's quality

Scenario: Unread count
  Given the chat is closed
  When an agent writes a message the person has not seen
  Then the chat button shows how many are unread, and opening the chat clears it

Scenario: Context aware
  Given the person is on a page, with something selected or open
  When they write to the agent in the popover
  Then the agent knows the page and what they are looking at, as the side pane chat does today

Scenario: Work in progress stays visible
  Given an agent is working
  When the chat is closed
  Then the person can still see that it is working, without opening the chat

Scenario: Nothing lost
  Given conversations and feedback that showed in the side pane before this change
  When the person opens the chat on the same page
  Then they are all there, oldest to newest with the latest at the bottom

Scenario: Keyboard and phone
  Given a keyboard or a phone
  When the person opens, uses and closes the chat
  Then it works fully from the keyboard and fits a phone screen
