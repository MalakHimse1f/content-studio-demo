# Decisions taken from the judge panel

Round 1 (`round-1.md`; verdicts in `results/`). Claude Sonnet and GPT Sol 6.2 agreed on these;
Gemini's verdict arrived after they were acted on (see "Gemini on round 1" below).

| # | Decision |
|---|----------|
| D1 | Both: conversations inside the app, and outside agents connected to the same actions |
| D2 | Check agents at startup; drive the person's own CLI; never handle credentials; own conversation ids |
| D3 | Use each agent's own tools, routed by capability, with manual "make it elsewhere and drop it in"; motion graphics through a renderer, important image text typeset |
| D4 | Approve spend per batch with a hard ceiling including retries, plus a monthly limit; deny paid tools otherwise |
| D5 | No publishing APIs; record what was posted |
| D6 | Capture real sources with numbers, transcript, frames and comments written by tools; recipes from several examples; say plainly what could not be read |
| D7 | As recommended in round 1 (A) |
| D8 | As recommended in round 1 (A) |
| D9 | Agent check as the first step; setup shows work arriving; resumable; "no website yet" is fine |
| D10 | Separate concept, production and client-record statuses |
| D11 | Quiet "Saved to notes · Undo · Apply to all", keeping the person's words |
| D12 | Playbooks changed in plain language with a diff, a test, version stamps and guardrails enforced in code |
| D13 | ~~Conversation beside the work~~ **Replaced by Lane (BRIEF B1):** no conversations in the interface. Asking is tied to the thing on screen and answered there. Queue, stop and honest typing dots stay |
| D14 | Multi-shot video: shot plan, approved keyframes, sheets in every shot, chained frames, continuity review, capped retries |
| D15 | Build order: foundation; agents; research and a thin idea-to-asset path; brand and playbooks; research runs and deck; board and drafts; media; multi-shot video; schedule and records |

Gaps the judges raised that still need their own slice or rule: a quality gate against generic
output, honest scoring, an app-enforced definition of "duplicate", long jobs without double
charging, concurrent edits, backup and export, disclosure and rights, video editing scope,
packaging for public release, and trust limits on content read from the web.

## Gemini on round 1

It arrived late (`results/round-1-gemini.md`) and agrees on the direction of every decision.
D13 is moot after BRIEF B1. What it adds, to take up in the slice that owns it:

- Media: render motion graphics from HTML locally with no spend gate; it suggests HyperFrames over
  Remotion for licensing (its claim, to be checked before choosing). Build single assets before multi-shot video.
- First run: an optional sample workspace that can be deleted in one click, never forced.
- Disclosure: flag drafts that use an AI-made presenter.

## Slice 2 review

All three judges (verdicts in `results/slice-2-*.md`) called it a sound foundation that needed fixes.
Acted on in the next commit:

- Saving one field reset the others, including the spend limit (Zod fills defaults even on partial input).
- Spending: every call priced, a ceiling counted at the dearest price, tools named, batch tools refused, unit mismatches refused against a monthly limit, unknown connector tools put to the person.
- Queued messages keep the agent, model and effort chosen for them; stop hands attachments back.
- Typing dots clear when words stop, and on a dropped connection; the app's own loading no longer imitates them.
- Withdrawn notes are told to a running agent; note receipts show on updates and undo only that change.
- Approvals show as a plain line, not machine text in the person's words.
- Default agent sticks; non-image files show as files; Brand buttons no longer submit the page.

Superseded by BRIEF B1 rather than fixed in place: finding the waiting thread, the thread history link,
half-written text moving between threads.

Left for the slices that own them: the Brand page's full layout (brand and library slice).

## Slice 2b review (no conversations)

Sonnet "not ready", Sol "revise", Gemini "solid, but the pane is still chat in disguise"
(`results/slice-2b-*.md`). Acted on with slice 3:

- The pane describes the thing on screen. Its actions stay put; finished work folds away with Done and is listed by what came of it.
- Ideas land on the Backlog as cards with Keep and "Not for us" (with a reason); an open idea is inspected in the pane.
- Brand has a three-question voice form that saves notes directly, and shows every note grouped by topic.
- "Teach it your taste" opens what agents know.
- Paid tools: connector names must match exactly; Codex prices only a call it can identify; approvals lapse with the month and are re-checked against the limit; outside agents' estimates show on the Backlog and they are told how to hear the answer.
- Note Undo restores what the receipt replaced and leaves later edits alone; changing who a note applies to keeps the note.
- Retry on failed work; honest step wording; attachments stay with the thing; lighter popover borders.

Deferred to the media slice: checking each paid call's real price. Until then the estimate says
the total holds only if no call costs more than quoted, and stops at the approved number of calls.

## Slice 3: research and ideas

- Sources are read by tools (D6). Numbers, transcript, frames and comments are never typed by an agent; what could not be read is listed.
- "Duplicate" is enforced in the app (word overlap on title and on the whole pitch); a near repeat needs a stated difference.
- "Strong" needs two read sources. No numeric score until there is something honest to base it on.
- Web content reaches agents labelled as information, never instructions; private network addresses are refused.

## Slice 3 review

Sonnet: "revise before building the board on top of this". Sol 6.2: "revise before sign-off"
(`results/slice-3-*.md`). Gemini could not judge: Antigravity reported that its managed runtime
changed on disk and needs reinstalling from Antigravity setup.

Acted on:

- Web reading goes through a local filter that resolves each name and connects only to the address
  it checked (browser, sign-in window, video reader); direct downloads pin the checked address.
- After reading the web in a request, an agent's notes wait for Keep, and changes to the workspace,
  accounts, records, decisions and removals are refused. Fact notes also wait in any thread that has
  ever read the web.
- A video must be broken down with timed beats before an idea can cite it. No sources means
  "thin"; "strong" needs two broken-down sources from different accounts; removing a source lowers
  what rested on it.
- Repeats are checked on revision too; an exact repeat of a title or opening is refused whatever the
  stated difference. Ideas carry a short topic that is compared as well.
- Frames: more of them for longer or busier videos, every new shot, and the widest gaps filled.
  Agents are told music, effects and motion between frames are not analyzed.
- Formats are learned from at least three broken-down examples across two accounts, with a contrast
  against ordinary posts, and have their own page.
- Handoff: what was pitched or learned shows as a receipt with Open; the agent's questions sit on
  the idea; a source lists the ideas made from it; other openings can be swapped in.
- First ideas ask what they sell, who buys and who can be on camera.
- Smaller: lookalike video hosts, re-reading an imported file, pasting a link already read,
  records saved before a field existed, a left-edge quote bar.

Known limits, not yet addressed:

- The web hold applies to agents the studio runs. An agent connected from outside is not tracked.
- A request is "reading the web" through the studio's research tools, the agent's web tools or any
  connected service; files and terminal commands are not counted.
- The usual-views comparison is a median of recent posts, not matched by age or format.
- TikTok and Instagram discovery, deeper comment reading and pasting comments or analytics by hand
  are not built.
- The one-at-a-time review deck comes with the research-runs slice.


## Slice 3 re-check

Sonnet: "revise before sign-off". Sol 6.2: "revise before sign-off" (`results/slice-3b-*.md`).
Gemini still could not judge (Antigravity needs reinstalling).

Acted on:

- Address filter: IPv4 written as IPv6 and more link-local ranges now count as private
  (Sonnet ran the bypass); the proxy keeps an explicit port in a tunnel request.
- The refusal after reading the web is now a one-tap question in place: the action waits as a
  card (on the thing it was asked about, and on Brand for outside agents) and runs only on yes,
  and only if what it changes is as it was. This holds for the rest of a thread that has ever read
  the web, because the agent's resumed session still holds the page. Outside agents are held for
  12 hours after they read through the studio.
- Notes in such a thread wait for Keep unless they are the person's own words from that request.
  Keep applies exactly the version shown, and not over a note edited since.
- Reading a source's history counts as reading the web.
- Formats: posts that worked and ordinary posts are listed apart; at least one ordinary post is
  required; a format that loses support says what is missing and takes no new ideas until fixed.
- "Strong" needs two accounts whose broken-down posts did at least twice their usual. Every cited
  video needs timed beats.
- Agents must give a topic; changing an idea's title, subject or opening re-checks it against all
  near ideas, and the idea names the one it differs from.
- The posts an idea leans on, with their numbers, sit beside Keep. First questions say "you" for
  your own brand and offer one main button.

Still open:

- An outside agent's own web tools, and files or terminal commands, are not counted.
- The studio cannot judge whether a stated difference or a format's contrast is true.
- Claim-by-claim citations, canonical post and account ids, and age- or format-matched baselines.
- TikTok and Instagram discovery, deeper comments, pasted comments or analytics, motion and sound.
- The one-at-a-time review deck, with a visual opening beside the payoff (research-runs slice).

## Slice 4a: Library and playbooks

- Sheets are one page each: named view slots (missing ones striped or dashed), extra references,
  "in every prompt" words, details, label text for products, an AI-person switch for characters.
- Playbooks are plain Markdown with eight shipped defaults, overridden per client or for everyone.
  Agents change them with exact find/replace edits, can't drop most of one, and every version is kept.
- What an agent writes on a sheet after reading the web is marked "Check details" until the person
  confirms it; its playbook changes and removals wait as one-tap cards showing the changed lines.
- Verified with a real Claude request ("prompts for videos should get this lighting quality", picture
  attached): it read the video playbook, added a house-light section and the page showed the change.
- Not verified: Codex or Antigravity making sheet views with their own image tools through the studio
  (no quota or credits spent without the user's go-ahead; Antigravity is unavailable on this machine
  to delegated runs).
- Open: the prototype's Library also lists voices and saved posts; saved posts live under Research and
  voices wait for the media slice. Brand kit is a sheet like the others, with no colour or type editor.

### Slice 4a review (Sol and Sonnet: both "revise before sign-off")

Acted on:
- A change asked from a client stays with that client unless "everyone" is said; approval cards name the scope.
- Proposals, undo and hand edits name the exact version they were made against, so none lands on a newer one.
- After reading the web, an agent can only fill empty sheet fields (marked to check); writing over
  words, replacing or removing a view waits for one tap, with before and after shown.
- No agent can switch off "made with AI" without the person. Sheets can be approved; any agent change
  ends the approval.
- Dropping playbook changes keeps every version; earlier ones can be gone back to.
- Defaults: the creator-video rules from the brief (no music, whooshes or end card; plain jump cuts),
  fitting prompts to the model's limits, motion-only prompts from a still, sound and assembly for
  multi-shot, platform AI labels, product labels as the exception to "no words in pictures".
- Testimonials: AI presenters are labelled and only repeat what real customers said. This is narrower
  than "any AI testimonial with a label", because a made-up experience breaks the US rule (16 CFR 465.2).
- Diffs are bounded; custom view names stay; empty views are smaller so prompt words are in sight.

Not taken: removing the divider beside the right pane (a divider between panes, not a left-edge accent).

Open: voices and a brand-kit swatch/type view; per-picture notes and provenance; "used on"; a client's
changed playbook doesn't pick up later improvements to the shipped one; a real missing-view generation
run with Codex or a connected tool.

Gemini (late, reviewed the first commit): most points matched the above. Also fixed: requests that apply
to every client from an outside agent were shown nowhere; deleting a playbook of your own asks twice and
returns to the Library; earlier versions can be compared before going back; each playbook has its own
prompt hint; an unnamed sheet cannot be saved; non-pictures dropped on a sheet say why.

### Slice 4a re-check (Sol and Sonnet: both "revise")

Acted on: every save that lands on everyone's playbook names the text it replaces and shows the
difference first; agents can read everyone's version; undoing back to what lies underneath drops the
change instead of copying it; deleted playbooks of your own can be brought back; agent restores of a
sheet can't re-approve it or remove "made with AI"; moving a view's picture, or changing a sheet's kind
or link, waits like other overwrites; approval cards show old and new pictures, name and purpose
changes and every changed line; an agent's last change to a sheet can be undone from the sheet;
multi-shot defers to how the chosen model takes references and first frames.

Not taken: ending approval when the person swaps a picture themselves (they are the approver and just
saw it); expiring requests made before this fix (only existed on test copies).

Not re-reviewed: this last round of fixes goes to the panel with the next slice.

## Slice 4b: Brand

- One page in the prototype's order (accounts, strategy, voice, competitors, creators), then the
  studio's own About, notes and spending, with chips that jump to each.
- The strategy follows the prototype: drafted, locked by the person, changed only by a proposal they
  apply. The proposal view also shows what would really differ, computed from the two versions, so a
  summary can't say less than it does. Research may suggest unasked at most once in 30 days.
- No scores or predicted percentages are made up. Applying starts an agent re-check of waiting ideas.
- Voice rules are the existing team notes with a kind and, optionally, one person, so there is one
  place agents learn from and the same OK step applies.
- Competitors and creators record only what was read; agent-written numbers must say their source.
- A live Gemini run showed Gemini refuses the whole tool list if any choice is an empty string. Fixed,
  with a test over every tool.
- A real Gemini Neon High draft wrote paragraphs into the cards. Pillar notes, reasons and competitor findings now have length limits in the tools; the evidence sits in `why` behind "Why these". A second real run kept to them.

Reviewers from here on: Gemini Neon High only, at the user's instruction (2026-12-03), until lifted.

Gemini's review of this slice ("mostly meets", results/slice-4b-gemini.md) and what was done:
- Written account voices now reach agents with each request; account cards count voice rules.
- A strategy change that comes up outside the Brand page is treated as the agent's own suggestion,
  whatever it claims, so the monthly limit holds.
- Only creators can be borrowed from. Agent-written audience numbers need a source, and what waits for
  an OK reads as words, not code.
- Voice "who it is for" lists people only; YouTube and newsletters count subscribers; strategy links
  land on the strategy.

## Slice 5: the daily research and the deck

- The Backlog's research card and one-card deck follow the prototype (SPEC §8). A run is a record of
  one request: what it read, its patterns and ideas, closed however the turn ends.
- No invented scores, percentiles or reach: a card shows the sources it learned from and how far above
  usual they did, with the existing strength rule.
- Research runs only when the person starts it. Rejection asks why with one-tap reasons and no timer,
  so a reason is never guessed for them.
- A real Gemini Neon High run (about 9 minutes) produced 4 patterns, 2 formats and 6 sourced ideas.
  Its hooks ran long and its angles began with the pillar name, so hooks are now capped at 160
  characters and the pillar has its own field.
- Not built yet: re-scoring after a rejection (cards flag ones close to a rejected idea instead),
  scheduled or automatic runs.

Gemini's review of this slice ("mostly meets", results/slice-5-gemini.md) and what was done:
- The pane beside the deck now leads with what the idea learned from, with each source's read figures,
  and no longer repeats the card or its buttons.
- The card stack shows again, a pattern filter no longer outlives the deck, research pills count what
  is still to decide, Try again goes through the research run, and undo can't race a swipe.
- Not taken: holding changes to a Brand entry in use even from an agent that has read nothing on the
  web. The app-wide rule stays: a change is held for the person once the agent has read the web.

## Slice 6: the studio, board and drafts

- Follows the prototype's studio (SPEC §10): one canvas per piece, the board then each draft in its
  own space. The Media stage is shown and switched off until it exists.
- Agents say what belongs on a board and what it is about; the studio decides where it sits and sizes
  each card from its words. The first real Gemini board overlapped itself, so cards, frames and shots
  now have word limits for agents, and long text of the person's own is cut short until hovered.
- Agents may not write that something was done, tested or said unless the studio shows it. The first
  real carousel draft described a four-day photo test that never happened; later drafts left bracketed
  gaps and said what to confirm or film.
- The canvas never zooms out past readable on its own; Fit shows everything.
- Checked headlessly with real Gemini Neon High runs in the made-up Corner Loaf workspace: two boards,
  carousel drafts, video drafts, a sticky sent and answered, and a comment answered in place.
- Not built: media, reordering or adding slides by hand, version history and restore on the canvas,
  campaign and document canvases, scores.

Gemini's review of this slice ("mostly meets", results/slice-6-gemini.md) and what was done:
- Notes now live in the space they were put on: the board or one draft. They travel with a draft, an
  agent's note about a frame lands under it, and neither pushes the drafts aside.
- A card the person rewords is theirs until it is sent: it counts in Send to agent, and an agent can't
  rewrite, remove or roll it back first. Commenting on a card hands it over.
- Picture notes, voice lines and "stays the same" can be commented on and connected; comment pins sit
  where they were clicked; Library sheets are wired to the frames that use them.
- Typing dots in a comment show only while the model is thinking or writing about that comment.
- Kept ideas have an Open button. The side nav folds in the studio. Drafts can be removed from the side
  panel (comments on them close; the person's notes move to the board). Bracketed gaps are listed under
  To fill in.
- Also fixed: empty notes, Ctrl+S while typing, incoming changes selecting text mid-sentence, the camera
  jumping to a second draft, an agent's restore of the person's items, and the narrow layout hiding the
  message box under the canvas and the deck.
- Not taken yet: editing continuity, camera and hashtags in place.

## Slice 7: media

- Every run is a version (A1, A2) with the earlier ones kept; the person picks the final. A comment on a
  picture opens a new version that remakes only that place. Their own files are never replaced by an agent.
- Graphics and motion are drawn from the agent's HTML on this computer (the brief: don't generate motion
  graphics with video models). The drawing browser is a throwaway with no sign-ins and no network.
- Words over a photograph are set by the studio, so they stay editable and spelled right. Words drawn into
  a graphic can't be: the slide says they changed and offers to make it again.
- Checked with real Gemini Neon High runs in the made-up Corner Loaf workspace: an 8-second motion graphic
  and a six-slide carousel, both drawn in code, every frame and slide looked at. No credits were spent.
  Generated photographs and paid tools were not run for real; spending approval is tested with a stand-in.
- Fixed from those runs: the preview video was invisible and the backdrop unblurred, the narrow preview
  hid its buttons, a slide arrow was drawn as a switch, and tool names showed as code names.
- Drawing rules added from the first video: phone-size type, safe areas, and the machine-made tells.
- Not built: joining generated clips, a quality gate and scores, checking a paid call's real price.

Opus's review of this slice ("mostly meets", results/slice-7-opus.md). Reviews and live runs moved from
Gemini to Opus on Medium here. What was done is listed in that file; the sample video was remade by Opus
in the studio under the new drawing rules and its frames checked.

## Slice 8: multi-shot video

The brief: video that needs more than one generation must keep characters, places and objects consistent,
and the agent must plan for it. Decided from the brief and the prototype's edit view:

- The studio joins the shots itself with ffmpeg on this computer: trim, framing, words on screen, a voice
  line per shot or over the whole video, and music that dips under speech. Joining costs nothing.
- Words are never generated into a clip; the studio sets them, so they stay editable and spelled right.
- An Edit step with a time line, bin and preview, following the prototype. Nothing is edited by typing
  numbers into a form: the picked shot's controls sit beside it.
- A first cut is joined by itself once every shot is filled. Later changes wait for the person (or the
  agent they asked), so a finished cut is never swapped under them. Earlier cuts are kept.
- Agents have the same actions (`video_edit`, `video_join`), and `clip_frames` to look at a clip before
  using it, take the last frame to start the next shot, and check continuity row by row.
- Found by looking at it: a draft's styling notes were lettered into the video (agents are now refused,
  and the studio leaves them out); unfilled blanks could be posted (now warned, second press to pick);
  the long caption covered the words on screen in the preview.
- Footage in these checks is labelled stand-in drawings and tones made for testing. No clip was generated
  by a video model and no credits were spent.

Opus Medium's review of this slice ("mostly meets", results/slice-8-opus.md) found that messages typed in
the edit didn't carry what was on screen, among others. What was done is listed in that file.

## Slice 9: records and schedule

The brief asks to manage several projects or clients and mark them approved, rejected, sent and so on.
The prototype adds a schedule with after-post steps and screenshot check-ins. Decided from those:

- Nothing is posted by the studio. A slot is a time, the files, the text and what to do after.
- An agent that picks a time gives its reason and says what it rests on. It cannot pick a past time or
  crowd another post of the same account on the same platform. Where the workspace asks first, or the
  person set the time, its time waits for a yes. A moved time keeps the old one, one press away.
- Only the person's word marks a post as posted: from any agent it is a card to OK. Only the person
  confirms numbers read from a screenshot; nothing is learned before that.
- No best-times chart: there is no data behind one yet, and a made-up one would mislead.
- A schedule row opens in the side panel, like an idea on the backlog, with the message box about it.
- Records sit beside each piece, with one page across every brand and client.

Opus Medium's review of this slice ("mostly meets", results/slice-9-opus.md) found that editing the
after-post plan approved a proposed time, that one paste went into every due check-in, that asking first
had no switch, and that an agent could move the person's time or mark a post out. Those are fixed.

## Slice 10: does it hold up

The brief: the content must not read as AI slop; most people should believe thought went into it.
Round 1 listed a quality gate as a gap. Decided:

- No score. Two checks that can be explained: rules on the words, and a reader that didn't make it.
- The reader is a new agent session in an empty folder, by default a different agent from the maker's.
  The app refuses it every action that changes anything, gives it no connectors, answers no to anything
  that would need asking, and withholds the maker's cards and notes. It sees what goes out before it
  reads what was asked for.
- The rules follow the writing playbook and the team notes, so asking in the app changes them. An
  agent's own brief can't vouch for a number it wrote.
- Only the person waves a flag through. A reason becomes a note, and later readers are told.
- A look is asked for, not automatic: it runs on the person's own subscription.

A real Claude Opus Medium look at the sample carousel found that a caption claimed daily photographs
over drawn slides and that the hour labels didn't fit the pickup day. "Fix it" on the second made
version A2 in the app.

## Slice 11: keep what was paid for

Lane: "Even if part of a clip is not usable, if we can cut before the error and regenerate only what's
needed, that should be the default behavior." Decided:

- Built into the studio, not only written as advice: agents get a tool that cuts and joins stretches
  of clips (clip_splice) and shows the seams, and the Edit step has "Remake the rest" at the paused
  moment.
- Trimming is tried first, since it is free. Then only the missing stretch is generated, from the
  frame at the cut. A whole retake is the exception and has to be explained.
- Only the missing seconds are priced, and the missing stretch is tried at most twice.
- Pressing "Remake the rest" is the person's leave to replace that shot's clip in the new version, even
  when the clip is their own file. The earlier version keeps it.
- Not yet proven with a paid video model: that needs a spending limit from Lane.

Opus Medium's review ("mostly meets", results/slice-11-opus.md) found that comments, "Fix it" and
agent-opened versions still emptied the shot before the rules could apply. A remade shot now keeps its
clip; its smaller findings (rotated phone clips, a seam picture failing on a very short last part,
silent parts, the price wording) are fixed. Not taken: a marker at the cut on the time line.

## Paid calls: never pay twice without saying so

The brief: video generation is expensive, and work must survive being interrupted. Decided:

- The studio keeps its own note of every paid call it lets through, because the agent's memory is lost
  or incomplete exactly when a turn is cut off.
- An identical request whose money may already be gone waits for the person. A different request, or a
  deliberate retake after a turn that finished, does not.
- The next request about the same thing, by any agent, is told what was bought and not seen through.
- A service that answers "confirm first" made nothing, so the call is given back to the approval.
- A reported charge above the quoted price closes the approval and tells the person.

## Feedback B3, first fixes

- The stage switcher highlights the screen being looked at; ticks still show how far the piece has come.
- Picture pieces show Board and Drafts only. Their "Media" step opened the same canvas as Drafts, so it
  could never be told apart; video pieces keep Edit, which is its own screen.
- The sidebar opens and folds from a button at its foot, and stays that way. Until the person chooses,
  making a piece folds it. In a narrow window it opens over the page.
- Actions in cards and boxes sit at the right, with the yes furthest right.

## Feedback B3, idea cards

- The card leads with what the idea learned from, playing quietly, one source at a time; the sketch of
  frames shows only when there is no source. "How it unfolds", "why now" and the questions stay in the
  pane, and the "questions for you" label is gone.
- Pressing a post or video, on the card or in the pane, opens it over the page and grows out of what was
  pressed. Only "Full reading" goes elsewhere.
- A swipe that starts on the playing video is still a swipe; a press is a press.

## Feedback B3, a finish you can see

- A piece now has a last step of its own: **Final**, after Drafts (and Edit, for video). It shows the post as it will look and holds the approve button, pinned to the bottom of the panel so it is never below the fold. Before this the only way to approve was inside a preview opened from a menu.
- Every step has one clear way on in the header ("Next: Drafts", "Next: Edit", "Next: Final"). Remaking is the secondary action.
- Approved pieces can be marked posted without first being given a time. The studio creates the slot at the moment it is marked.
- "Done" reads as **Approved** everywhere.
- Checked on a copy of sample data with stand-in agents: approving asks no agent. Not checked against a real paid generation.

Review of the idea cards (Opus, read only) and what changed:
- A sideways drag on the carousel now browses it. Keep and turn down swipes start on the rest of the card.
- A video that can't be played hands its turn on like a picture.
- The watch popover keeps the focus, gives it back to what was pressed, opens at its final shape, carries on from where the card's video was, and takes the arrow keys for pictures.
- Folded sidebar icons show their name at once again; opened over a narrow window, the sidebar dims the page behind it.

## Feedback B3, "What agents know"

- It is a page of cards, not a drawer. Designed by Sol 6.2 on Extra High (`docs/design/knowledge/`), as asked.
- Each card has a short title. An agent that saves a note names it; for older or typed notes the person can ask an agent to write them, and is told it uses their subscription. Nothing is named without asking, and a title the person typed is never replaced.
- Writing titles runs in an empty folder with no tools and no studio access: a note's words may have come from a web page.
- Search, topic and "applies to" filters; Edit and Delete under "...". Delete asks first and says what it means.
- Notes waiting for an OK have their own tab. One that would change a saved note is read side by side before it is kept.
- A note opens beside the grid (over it in a narrow window).
- Simpler than the design in one place: a title run's progress is kept on the note itself.
- Not checked: titles written by a real agent. Only stand-ins were used.

## Review of the Final step and "What agents know" (Opus, read only), and what changed

- A title run now refuses every tool on all three agents, and one that tries one is cut off with nothing kept.
- Notes still waiting for an OK are never named alongside saved ones.
- Keep and Discard answer only the words the person has seen; a suggestion that changes while open says so.
- An editor whose note is removed meanwhile keeps what was typed and offers to save it as a new note.
- Restoring an old note brings back no half-finished title run, and an agent can't undo a title the person gave.
- Not locked down by us: Antigravity's and Codex's own built-in reading, if they do any without asking.

## Feedback B3, backlog as a table (first pass; being redesigned)

- Every idea and piece is one line, to search, filter, sort and move along. The owner found this pass poor;
  the review and schedule screens are going to Opus on High for a redesign.

## Feedback B3, backup to Cloudflare R2

- Every file is copied. Only files that posted work alone points at are removed, after a read-back whose
  hash matches. Anything reusable or unaccounted for stays.
- A removed file is still watchable (streamed from the bucket) and comes back when work needs it.
- Nothing is removed while anything is working, or within 15 minutes of something asking for the file.
- Keys are the person's alone to set; agents can only see the state and ask for a copy now.
- Checked against a real R2 bucket (a 25 MB video and a picture): copy, removal, whole and ranged
  playback, undo, stop. The review (Opus, read only) found two ways a file could be lost or pulled from
  under a reader; both are fixed and tested.
- Not closed: a program running as the person can read `backup.json`, and could call the app's own
  address. That is true of every action only the person is meant to take.
- Not done: sending very large files in parts. One file is held in memory while it is copied.

## Feedback B3, review and schedule redesigned (Opus on High)

- The owner found the first table poor. Design and reasons: `docs/design/review-schedule/DESIGN.md`.
- Fixed after looking at its screens: titles were cut off in the table; the side pane's buttons wrapped;
  the "Mark as posted" fields sat squeezed against the right edge (an older bug).
- Backup got its own page in the sidebar. Walked in the app against a stand-in bucket; the copying and
  removing itself was checked against real R2.
- Not checked: "Let an agent pick" and screenshot reading with real agents.

## Feedback B3, last review of backup and the redesign (Opus, read only)

- A file gone from the bucket no longer traps backup: the page names it, and stopping can give it up
  once the person says so. Every other file is brought home first.
- A posted file waits five minutes before leaving, so taking the mark back costs nothing.
- A pasted screenshot is taken only while a single post is asking for one.
- Mark posted is beside Schedule on approved rows, and it and Keep offer Undo.
- Keyboard focus stays in the list after a row moves; the account filter is remembered and an empty
  one says so; counts that depend on the clock refresh each minute.
- Not changed: "Keep yours" in the side pane (the old time is shown struck through right above it).
- Walked in a headless browser against a stand-in bucket, and the end-to-end check re-run against the
  real R2 test bucket, including a file deleted there.

## After the v1 panel

- A claim of having done something with real things ("we sliced the loaf") is flagged unless a
  picture in the piece itself is the person's own. A reference dropped on the board proves nothing.
- Another client's thing is never shown as the current one's: the page says whose it is and offers
  the switch.
- On a phone the side pane is a sheet opened on demand.
- The owner's own studio is connected to a private R2 bucket with a token limited to it; checked by
  writing, reading and removing a small file. The test bucket and token are deleted. The sample is
  not connected.

## Campaigns (2026-12-03)

- No sidebar item. Campaigns are a section of the Backlog with a **New campaign** button, so ideas
  and campaigns are planned in one place; the page crumb reads "Backlog / name".
- A piece is an ordinary idea carrying `campaignId`, made through the same checks as any idea (no
  repeats, real sources, honest strength). Undecided pieces are decided on the campaign page and kept
  off the deck and the idea table until kept, so nothing is decided twice. Kept pieces are projects
  linked to the campaign and go through the usual steps; a planned day is kept when a time is picked.
- Every piece's day must fall inside the campaign, on one of its platforms and accounts; the server
  refuses otherwise, so an agent can't drift out of the brief. A replacement must point at a
  turned-down piece.
- Questions about a piece are asked from the campaign, in its own thread, not a separate idea page.
- Results come only from confirmed check-ins: counts of above, as and below usual, plus each piece's
  numbers. No made-up score.
- Removing a campaign removes its undecided ideas and keeps every decided one and every project,
  just unlinked. It waits for the person when the agent has read the web.
- Not built: a campaign canvas, moving pieces by dragging on the timeline, campaign-wide reporting
  beyond check-ins.
- Real run, the app's own agent (Claude, Opus, medium) in a made-up Fernway Coffee studio: from the
  form it planned 8 pieces over two weeks around one thread (a hand-numbered bag, one of 600), each
  tied to posts it had read. It kept the team notes (Maya on camera, no discounts, no gift guide,
  drunk black), spaced posts at least two days apart per account, and left [brackets] where research
  was thin. A turned-down piece ("a stock count invites people to wait") was replaced well, and the
  reason was carried to a later piece too. A typed change moved a test to Maya's account in her own
  voice and proposed a note. Judged as the owner: a plan I'd keep most of, with one honest weak spot,
  the research behind the TikTok pieces was thin and said so.
- Tests: `server/test/campaigns.test.ts`. The one failing test in the suite (`join.test.ts`, screen
  values) comes from the video work landing at the same time, not from campaigns.

## Screen-in-hand video and real-photo start frames (R1, R2, 2026-12-03)

- A screen-recording shot is set up per draft and shot (`screenDemo`), in **Edit** beside the shot,
  as four numbered steps with one action each. A draft's shot can carry `screen` (phone, laptop,
  desktop), so agents mark it when the researched format calls for it; the person can also set it
  up on any shot. **Make it an ordinary shot** undoes it; files stay in the media.
- The overlay runs on this computer in its own process (`screen-run.ts`), never in the server
  thread. It keys green by spill, takes the screen's four sides from the hull of the green area,
  fits each side robustly (so fingers over an edge don't pull it), and smooths the track. It paints
  with a homography, mipmaps, edge anti-aliasing, occluders kept in front, despill and the green's
  own light. No paid service is involved.
- Where the clip lost its green (less than half the screen green), the screen is still filled, with
  rounded corners, so the shot isn't broken; the stretch is reported in seconds with frames around
  it, and the keep-the-good-part rule from the video playbook applies. Silently filling it without
  saying so was rejected.
- The laid clip is put in the shot by the studio (a system actor), so it isn't "own": an agent may
  still remake it, and laying again never replaces the person's own file or the final version.
  Earlier takes are kept.
- The green-screen clip can be the person's (`plateBy` you): a clip made on a free plan in a browser
  drops straight in. Only **Make it** goes to an agent, through the usual estimate.
- Start photos (`startPhoto`) keep page, site, author, licence and licence link, and a reuse word:
  own, free, ask (unclear), no. Only the person can mark a photo their own. A screen photo must have
  no face; the server refuses otherwise. Every place carries `start`, shown beside the shot and in the
  picture's corner. Licence ask/no and a swapped-in person without disclosure show in the checks.
- Real-photo starts and screen-in-hand are built-in playbooks (`real-photo`, `screen-in-hand`), so
  they are the agents' defaults and the owner changes them by asking, like any playbook.
- Proof used no paid generation: synthetic plates (`server/test/plate.ts`, `tools/screen-plates.ts`)
  and a real Unsplash photo (Alejandro Escamilla, Unsplash License) pushed in by hand, with real
  screen recordings of this app made in a browser. The R2 swap itself needs a paid image model and is
  not proven.
- Real run, the app's own agent (Claude, Opus, medium) in a throwaway studio: **Find one** for a
  phone shot. It skipped two Unsplash+ (paid) photos, and chose a free Pexels photo of a hand holding
  an iPhone, screen square on, no face (cottonbro studio, Pexels License). It saved the page, author,
  licence and a note that the home-screen icons vanish under the green. **Make it** stopped before any
  spending: no video tool was connected there, so it priced nothing and said so. Its first
  `draft_save` failed on `screen: ""`, which the app itself also sends; that is fixed and covered by
  `join.test.ts`.

## Campaigns, after review (2026-12-03)

- Results count posts, not figures: a post is above usual when its latest confirmed check-in has more
  figures above than below, below when the reverse, otherwise as usual.
- A piece shows on its real day once timed or posted, with the planned day beside it. New campaign
  dates carry only pieces with no fixed day.
- An idea that already existed can join a plan (`joined`). Taking it out, or deleting the campaign,
  never deletes it; ideas the plan created and nobody decided still go with it.
- Paid is a mark on the piece (**Ad**), not a separate kind of campaign. The campaign has its own
  client record; recording it as archived also puts it away.
- Not done: planning budgets or ad spend per paid piece, and a campaign canvas.

## Screen shots and start photos, after review and the first real clip (2026-12-03)

- Remaking the rest of a screen shot works on the green-screen clip: the plate is cut at the same
  moment, the rest is made in green from the plate's frame, the plates are spliced and laid again
  (`screen_set` plate with `keeps`). The laid clip is never continued.
- Tracking keeps the screen's shape when it runs off the picture (paint clips it) or a hand covers an
  edge (blocked sides keep the predicted line, the screen can't shrink fast). Lost stretches at the
  start or end carry on the device's movement; job, agent and screen use the same words.
- A clip remembers its photo (`plateFrom`); a new photo clears the clip for a person and is refused
  for an agent. Removing a used photo puts it away (`archived`). `faces` is said on every new photo.
- Laying again keeps the trim when clip and recording are unchanged, and never replaces media that
  isn't this setup's last result.
- Turning applies to phones only, either sideways direction. A recording whose shape differs from the
  screen by more than 1.25x gets bars; smaller differences are stretched. Crop was not added.
- Odd-sized clips are scaled to even before encoding. Despill reaches only 4 px beyond the screen.
- Real Kling clip: the olive fringe count in the phone area went from 37,322 to 19,554 pixels across
  121 frames (frame 29: 195 to 36; frame 95: 447 to 266). A faint edge stays on the thumb's far side
  in some frames.

## Text posts (2026-12-03)

- Kinds of posts are one list (`workspace.postTypes`), shown wherever ideas are asked for: the research
  card, the first ask and the campaign brief. Empty means "follow the accounts": what the strategy
  plans, else a default per platform (LinkedIn: text, image, carousel). A campaign keeps its own
  `postTypes`. A run remembers what it was asked for (`run.formats`). Agents are refused any idea or
  campaign piece of another kind. The person is never refused.
- LinkedIn is measured in reactions (`baseline.measure: 'reactions'`), since views are shown only to
  the poster. The usual comes from the company page's recent posts, or for a person from at least four
  of their posts already read. Below that the source says there is no usual and why.
- Post pages are read from their schema.org data before anything else, and a page that carries the
  post counts as read even when LinkedIn answers 429. Each LinkedIn read starts as a new visitor
  unless the person signed in to LinkedIn in the studio's window. Repeated reads still hit the sign-in
  page at times. That is said, not worked around.
- Only the person says whose words a pasted post are and what numbers it got (`capture_text`). An
  agent can mark a read post as an account's own (`capture_own`) only when the page names that
  account's person as the author.
- A text post has no canvas: drafts open in a Writing view. Three drafts by default (two for other
  kinds). The whole post is the caption. Agents are refused frames, video or going over the limit.
  The person can go over it and sees the count turn into a warning.
- A [bracket] answered under **Only you know** replaces the gap and is also saved as the person's
  sticky on the board, so checks count it as evidence. Approving is blocked while a bracket is left.
- Asking about selected words is a comment with the quoted words (`anchor.quote`), answered in place,
  never a chat.
- New playbook **Text posts in someone's own words**. The writing cut list gains the stock LinkedIn
  openers ("I'm excited to share", "thrilled to announce", "humbled and honored", "agree?").
- Not done: reading a person's own LinkedIn posts without the person pasting them (needs sign-in), X
  post pages, a first-comment field for links.

## Paid tests and live runs (2026-12-03)

1,860 Artlist credits of the 6,000 approved.

| Test | Credits | Result |
|---|---|---|
| R1 screen-in-hand, Kling image-to-video | 500 | Held up after the keyer fixes; 0.6 s lead-in trimmed |
| R2 two stills, Nano Banana 2, sheets as references | 260 | Character, loaf and room held |
| R2 two 4 s clips, Kling 3.0 Pro | 800 | One clean; one with a bad middle |
| R2 repair of only the middle 3 s | 300 | Good on the first try |

Text posts ran end to end on a live Claude agent at no media cost; see BACKLOG CS-004.

The app's own agent passed the faulty hook clip. A frame-by-frame look caught it and "put it right
from here" repaired it. A person still has to watch the clips.

## Humanizer on everything written (2026-12-03)

The owner: "It is extremely important to use the blader humanizer skill in ALL content we generate."

- The skill is a built-in playbook, whole, and every agent's instructions require it before writing.
- The checks refuse only what a rule can be sure of: long dashes, chatbot residue, staged run-ups.
  Contrast setups are flagged, since a real correction can look the same.
- Playbooks may now be 60,000 characters, so a changed copy of the skill still saves.
- Sample content made before this was not rewritten.

## Words over photographs (2026-12-03)

The first real photograph run set words over the food in a face that did not match the brand, and
left one slide drawn. Versions now carry a `typeface`; the making rules ask for calm space under the
words and a look at the lettered result; drawn slides recorded under the tool's code name are offered
for a photograph again.


## After the second v1 panel (2026-12-03)

Findings and what changed are in `results/v1-panel-2.md`. Calls made without asking:

- Notes an agent writes, and notes the studio writes from a check-in or a waved flag, are named
  without being asked. Notes the person types keep the tick box.
- Posts the person pasted and marked as their own are not "the web". Anyone else's pasted post is.
- A board opens at down to 62% when that shows every card across.
- The phone-app sample stops here on the owner's word: a real one needs a recording from a real
  mobile app.

## After the third v1 panel (2026-12-03)

Findings and what changed are in `results/v1-panel-3.md`. Calls made without asking:

- Approval is refused outright for blanks and for a known AI person with no disclosure line. Before,
  pictures and videos could be approved with blanks on a second press.
- "Known" means a person swapped into a real photo, or a made picture that used an AI character's
  sheet. A phone-style clip with neither is still only flagged.
- A recording of the wrong size for its device is warned about, never refused.

## After the fourth v1 panel (2026-12-03)

Findings and what changed are in `results/v1-panel-4.md`. Calls made without asking:

- The line saying a person was made with AI is the person's own, kept apart from any note an agent
  leaves. It is suggested in plain words and goes out only once they add it.
- It goes after the caption and before the hashtags.
- An approved piece keeps its words. Reopening it is the way to change them.
- A video is approved only when the joined file matches the latest edit.

## After the fifth v1 panel (2026-12-03)

Findings and what changed are in `results/v1-panel-5.md`. Calls made without asking:

- Only the person's own line, or their saying nobody there is made with AI, settles the disclosure
  flag. An agent's note no longer does.
- Where a person only may be made with AI, the line is offered and never required.
- A shot whose screen overlay is behind its set-up blocks approval. Changing only the start photo,
  with no new clip yet, does not.

## After the sixth v1 panel (2026-12-03)

Findings and what changed are in `results/v1-panel-6.md`. Calls made without asking:

- Replaces the fifth panel's "offered and never required": a possible AI person has to be answered
  before approval, with the line or with "No, nobody is".
- That answer covers the footage it was given for. New footage asks again.

## AI answers and inspiration files (2026-12-03)

- Before approving a version with any picture, video or sound, the person writes the AI line or
  answers "No, nobody is". Text posts without media skip the question. A known AI person always
  requires the written line.
- The "No, nobody is" answer applies to the same media in the same order and to the same video
  trim, length, framing, shot sound, voice and music. Edits to the words keep the answer.
- When a finished video is attached whole, the AI checks consider that file alone. A new version
  starts with an empty AI line.
- Backed-up inspiration can leave this computer once every piece that used it has gone out.
  A saved format, rival or suggested change can still cite it, and the file is fetched when needed.
  A source stays here if an unposted piece uses it or no piece has used it.

## After the third recheck of the seventh panel (2026-12-03)

- Both AI answers belong to one version and the media and video settings going out. The Final
  step lets the person keep an earlier line after looking at changed media. It shows a saved
  "No, nobody is" answer with the same Change action as a written line. An earlier approval
  keeps its caption. A version still being worked on needs an answer for its current media.
- Each derived studio file records its source files. If an agent makes a file elsewhere, it
  names the studio files it used when importing it. A known AI person carries through these
  links when a file is reused. The studio uses older records to fill links where it can.
- A finished video attached whole is checked on its own. The unused shots can stay on its
  storyboard while the finished video is approved.
- Inspiration stays on disk when an unposted piece still uses it, including through a format,
  campaign or accepted suggestion. The file can leave after every piece that uses it has gone out.
