# Review and schedule: redesign

Asked by the owner: "This looks awful. Use Opus on High to redesign the review and schedule UIs."
Designed and built by Opus 5.5 on High. Screens: `docs/judges/screens/redesign/` (gitignored).

## What was wrong

**Backlog**
- Too much stacked above the ideas: a full card for the drafted strategy, a research card with wrapped
  trend pills and an underlined link, a search bar with selects, then tabs with circled counts. You
  had to read all of that before reaching the table.
- Every row had a filled black button, and the Stage column used black tags for "To decide", "Did it go
  out?" and "Needs your yes". With everything loud, nothing showed what actually needed you.
- A row didn't say how to decide an idea. Keep and turn down only existed in the deck, behind "Review".
- Inline panels (schedule, client record, turn down) opened as full-width gray slabs under a row. They
  broke up the table, didn't line up with the rows, and pushed everything below them down.
- The Format column repeated the icon, which squeezed titles onto two lines.
- Sorting started from "Latest change", so the order mixed every stage.

**Schedule**
- A setting (who confirms an agent's time) took the top of the page.
- What needed you was spread over four places: a check-in card that showed only the first check-in,
  "Finished, no time yet", "Still to mark", and tags on calendar rows.
- Each post was a heavy bordered card with a mono time pill and up to two tags. Six posts took a
  screen and a half, and "what goes out when" was hard to scan.
- Plan counts, account chips and the mode chips all used the same chip style, so nothing looked more
  important than anything else.

## What I chose

**One status language, used on both pages.** A dot and a word. A filled black dot means it waits on
you. A ring means it's being made. A gray dot means it's settled (scheduled or posted). A dashed dot
means it's put away. Only rows that wait on you get a filled button. Everything else is outlined.

**Backlog**
- The page now reads top to bottom: a one-line strategy note (a gray fill, no card), then a compact
  research card whose buttons sit on the right ("Ask for ideas", then "Review all 3"), then the table.
- The table sorts **Needs you first** by default, under a small "Waiting on you" heading, then
  "Everything else". Column headers and a sort menu still change the order.
- An idea to decide shows **Not for us** and **Keep** on its row, affirmative on the right. Clicking
  the title still opens the deck to review it with its sources. Each later stage has one clear next
  button: Pick the final, Schedule, Review the time, Mark posted, Add a screenshot, Check the numbers,
  Results, Bring back. An approved piece also has **Mark posted** beside Schedule. Marking posted and
  keeping or turning down an idea all offer Undo.
- The panels became **popovers anchored to the button** that opened them (on a phone, a sheet from the
  bottom): "Why not this one?", "When should it go out?" (set a time, or "Let an agent pick"), and
  "Client record". They close on Escape or a click outside, and give focus back to the button.
- Format moved under the title ("Instagram · Short video · Corner Loaf"), so titles get the width (they wrap to a second line before they are cut).
  An approved piece shows "No time yet" in the Goes out column.
- Tabs use plain counts. A small dot on a tab means something in it waits on you. Turned down and
  Archived sit at the far right in gray.
- Turning down shows a toast with Undo. The reason chips and field are one component (`Reason`),
  shared by the row popover, the side pane and the deck's "Why not this one?".

**Schedule**
- **Needs you** comes first: one bordered list, one line per thing, each saying in plain words what
  happened and holding the buttons that settle it.
  - A time that passed: "Was due Wed 8:00 AM. Did it go out?" with **Move it** and **Mark posted**
    (the toast offers Undo).
  - A time an agent suggested: "An agent suggests Sat 6:00 PM instead of 12:00 PM", with its reason,
    and **Keep 12:00 PM** (or **Change**) and **Approve**.
  - A check-in that's due: **Add a screenshot**. A picture dropped on the button goes to it; one
    pasted anywhere on the page does too, while only one post is asking. If it's waiting for the numbers to be checked: **Check the numbers**.
  - Approved with no time: **Schedule**, the same popover as on the backlog.
  When nothing is waiting, one quiet line says what goes out next.
- **The weeks** follow as a day-by-day agenda: day on the left, then one light row per post (time,
  format, title, account, status). This week includes what already went out this week, so the week
  reads as a whole. Each week header shows dots for posts against the plan ("3 of 5").
- **Went out earlier** shows the last four, with a button to show the rest.
- **Posting plan** is a settings button in the header, beside the account picker. It opens the shared
  popover (on a phone, a sheet from the bottom): the per-account steppers, then "Times an agent picks:
  Count at once / Ask me first" as a segmented control, then "Have an agent plan it" on the right. With one
  account picked, it shows only that account. It is no longer at the bottom of the page.
- The Schedule count in the sidebar now uses the same list as "Needs you", so the number and the page
  agree. It now also counts approved pieces with no time and posts whose time passed.
- In the side pane, the proposed-time buttons are shorter ("Keep yours", "Approve") so they fit
  on one row. The check-in drop box puts its button on the right.

## Kept on purpose
- The deck (one at a time, with sources playing) stays the main review path. Only its "Why not"
  form changed, to the shared `Reason` component.
- Every operation is still reachable: concept_decide (keep, reject with reason, reopen, with undo),
  concept_remove, slot_save (new, move, approve, revert), slot_posted (mark, undo), slot_remove and
  after-post steps in the pane, record_set (client record, archive, restore), plan_save,
  workspace_update (who confirms times), checkin_screenshot and confirm.
- No server changes.

## Weak or not verified
- The 390 px layout splits the screen between the page and the right pane. That is the shell's
  layout, not part of this redesign, so each page gets about 350 px of height on a phone.
- The deck itself wasn't redesigned beyond the reason form.
- "Let an agent pick" and the screenshot reading were only run against stand-in agents.
