# CS-016: Comment markers and arrow popovers on the canvas and the timeline

UI refactor

## Intent

Improve the comment UI and UX used across the studio (Lane, 2026-12-04). When the person comments on something on the canvas (Board, Drafts), a comment icon marker stays where they clicked. The comment box is an iOS style popover with a small arrow pointing at the thing it is attached to, with very high quality opening and closing animations. When they comment on the video editor's timeline (Edit, Final), the comment icon is pinned to the moment on the timeline they clicked. Quality bar: the same as the rest of the application; nothing else here sets the layout, look or motion. See current.html and wireframe.html.

## Definition of done

```gherkin
Scenario: A marker where they clicked
  Given Comment mode on the Board or in Drafts
  When the person clicks a spot on an item
  Then a comment icon marker appears at that spot and stays there after the comment is sent

Scenario: The popover points at its item
  Given a comment being written or read on the canvas
  When its popover is open
  Then it has a small arrow pointing at the marker and the item, and it stays attached when the canvas is panned or zoomed

Scenario: Opening and closing
  Given a comment marker
  When the person opens or closes its popover
  Then it opens from the marker and closes back into it, with animation of the app's quality, and reduced motion is respected

Scenario: Pinned to a moment
  Given Comment mode on the timeline in Edit or Final
  When the person clicks a moment or selects a stretch
  Then a comment icon is pinned at that moment on the timeline and stays there as the timeline is scrolled or zoomed

Scenario: The popover on the timeline
  Given a pinned timeline comment
  When the person opens it
  Then the same arrow popover points at that moment

Scenario: Existing comments keep working
  Given comments made before this change, and the agent's replies to them
  When the person opens the piece
  Then each shows as a marker at its place or moment, with its thread and progress as before

Scenario: Keyboard and phone
  Given a keyboard or a phone
  When the person adds, opens and closes comments
  Then it all works, and the popover fits on a phone screen
