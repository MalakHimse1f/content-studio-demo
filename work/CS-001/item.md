# CS-001: Generate ideas on Backlog: a guided start, researched ideas in the Keep or Reject deck

UI refactor

## Intent

Rebuild how new ideas are made. Today Backlog offers Start today's research, and the side rail offers Find ideas and a box that says "Say what you want ideas about". The research buttons are off until an agent is connected, a marketer has to know what to type, and nothing lets them say which kinds of content the brand wants before research runs. Ideas can be asked for from several places, each its own way.

Add a prominent Generate ideas action that opens a guided, multi-step popover, and make it the one way to ask for ideas everywhere. The marketer first chooses one or several content types for the current brand: Text, Image, Carousel, Short form video, Long form video. Nothing finer. Motion graphic, UGC, viral and the like are sub-categories (formats) inside those types, not types of their own (Lane, 2026-12-04). Each type can carry a short description for when they want to be specific, and a number of ideas (one each unless changed). They can start without writing a prompt or pasting a link. To steer, they can give text, a link, an image, or any mix of the three, for example "I like this <link> <image>, make ideas like it". Steering is always optional.

The goal is to find content that is working and make the brand's own version of it, whatever it is. Agents are told to replicate the content and formats they see in research, and they keep the explicit craft guidance the studio already has for compelling animation, UGC, text posts and the rest. Brand context and the chosen types do the rest. Research finds what is popular in the brand's niche, grounds every idea in real examples, and pitches original ideas that fit the brand. Ideas arrive in the existing Keep or Reject deck, and the evidence behind each idea can be opened and inspected. Whether one agent or several does the research is left to the build. Lane's words are in docs/BRIEF.md, 1d; his answers of 2026-12-04 are applied below. See current.html and wireframe.html.

## Lane's UI direction (2026-12-04, after trying it)

Simpler, more graphical, and always clear what happens next. Buttons are audited and aligned the same way everywhere (right-aligned in cards, the affirmative one on the right).

- Title row: New campaign and Generate ideas become one prominent split button in the Backlog title row. The main part is Generate ideas; the down chevron opens a menu with New campaign.
- The research card is much simpler: a short headline, one succinct line, a small visual of what came back per type, and the next action. Longer text is cut off with Show more, which opens the details in a popover. Details are clearly formatted (headings and lists, never raw markup).
- Card formats, one per case:
  - Running: what it is doing now, progress per type asked (found of asked), the sources being read. Action: Stop.
  - All ideas found: how many new ideas, per type. Action: Review.
  - Some types came back short: how many of how many, which types are short, one line why. Actions: Review, Show more.
  - No new ideas: one line why. Actions: Change types, Try again. Show more opens: What happened; What I did find and why it was not good enough; What would help next time.
  - Stopped by the marketer: what was kept. Actions: Review, Generate again.
  - Failed: what went wrong in one plain line and what was kept. Action: Try again. Show more opens: What happened; What was saved.
  - No agent connected: one line. Action: Connect an agent.

## Definition of done

Quality bar: the flow is held to the same quality bar as the rest of the application today. Nothing here says how it should look, read, move or be built.

### Start

```gherkin
Scenario: Generate ideas is the main action on Backlog
  Given the Backlog of a brand
  When the page opens
  Then Generate ideas is the most prominent action on it

Scenario: It opens a guided flow
  Given the Backlog
  When the marketer chooses Generate ideas
  Then a popover opens that takes them through the start one step at a time

Scenario: Nothing to write
  Given content types are chosen and nothing else is entered
  When the marketer starts
  Then research starts, without a prompt, a link or an image being asked for

Scenario: Closing starts nothing
  Given the popover is open on any step
  When the marketer closes it
  Then no research starts

Scenario: One way to ask for ideas
  Given Start today's research, Ask for ideas (Backlog or deck), Find ideas (side rail or Strategy) or More like this on a card
  When the marketer uses any of them
  Then Generate ideas opens, and More like this opens it with that idea as the reference

Scenario: An agent can start it, not change the types
  Given the marketer asks an agent in words for new ideas for the brand
  When the agent acts on it
  Then research starts with the brand's saved types and numbers, and the agent cannot change which types the brand has chosen

Scenario: The first run is a full run
  Given a brand with no ideas yet
  When the marketer generates ideas for the first time
  Then it brings ideas of every chosen type in the numbers asked, the same as any later run
```

### Content types and numbers

```gherkin
Scenario: Types come first
  Given the popover has just opened
  When the marketer looks at it
  Then the first thing they do is choose one or several of Text, Image, Carousel, Short form video and Long form video for this brand

Scenario: A brand that never chose starts from what fits it
  Given a brand that has never chosen content types
  When the first step opens
  Then the types that fit its accounts and locked strategy are already chosen, and the marketer can change them

Scenario: The choice is remembered
  Given the marketer chose Text and Carousel for a brand and started research
  When they open Generate ideas for that brand again
  Then those two are already chosen

Scenario: At least one type
  Given no content type is chosen
  When the marketer tries to start
  Then they cannot until at least one is chosen

Scenario: A number for each type
  Given a chosen type
  When the marketer sets how many ideas they want of it
  Then research brings that many of that type, and the number starts at one

Scenario: A description for a type
  Given a chosen type
  When the marketer describes what they want from it, such as "founder talking to camera, no music"
  Then ideas of that type follow the description, and it is kept with the brand's choice

Scenario: No finer types
  Given the types step
  When the marketer looks at it
  Then there are only those five, with no separate type for motion graphic, UGC or viral content, and a description can still ask for one

Scenario: The format comes from research
  Given research finds content that is working in a chosen type, in any format such as a motion graphic, a UGC style or a viral style
  When it pitches ideas
  Then each idea is the brand's own original version of that content and format, and names the format it came from

Scenario: Craft guidance stays
  Given an idea in a format the studio has guidance for, such as animation, UGC or a text post
  When an agent pitches or makes it
  Then it follows that guidance as well as the format it saw in research

Scenario: Earlier ideas and choices keep working
  Given ideas and brand choices saved before this change under finer types such as UGC video or Motion graphic
  When the marketer opens them
  Then they still show and open, and each old choice maps onto the nearest of the five types

Scenario: Only the chosen types
  Given a brand that chose only Text and Carousel
  When research finishes
  Then every new idea is a text post or a carousel

Scenario: Several types
  Given a brand that chose all five types
  When research finishes
  Then every new idea is one of them, and any chosen type that came back short says why

Scenario: A type research cannot cover yet
  Given a type the studio cannot yet find real examples for
  When the marketer chooses it
  Then they are told, before starting, that ideas of that type may not come back

Scenario: Agents keep to the types
  Given a brand's chosen types
  When any agent saves a new idea of another type for that brand, inside or outside a research run
  Then it is refused and the agent is told which types are wanted
```

### Optional steering

```gherkin
Scenario: Steering is optional
  Given the step for text, a link or an image
  When the marketer leaves it empty
  Then they can start, and research runs from the brand and the chosen types alone

Scenario: Text, a link, an image or all three
  Given the marketer gives any one of them, or all three, such as "I like this <link> <image>, make ideas like it"
  When ideas land
  Then they follow what was given, and none copies it

Scenario: A link steers the search
  Given the marketer adds a link to a post or page
  When an idea draws on it
  Then that link is in the idea's evidence

Scenario: A link or image that cannot be read
  Given the marketer added a link or image the studio cannot read
  When research runs
  Then research carries on without it, and the marketer is told which one could not be read

Scenario: Steering is for one run
  Given a run that had steering
  When the marketer opens Generate ideas again
  Then the steering is empty and the types, descriptions and numbers are still chosen
```

### Research

```gherkin
Scenario: Research finds its own sources
  Given a brand with no competitors, creators or other sources of inspiration saved
  When research runs
  Then it finds the brand's direct competitors and the creators and influencers its audience follows, reads their recent posts, and saves them to the brand's list with why each was picked

Scenario: A short list is topped up
  Given a brand with only one or two sources saved
  When research runs
  Then it also looks beyond them, and saves any new source it learned from

Scenario: Every type looks for sources
  Given a run for text posts only
  When research runs
  Then it also finds and reads the competitors and voices posting text in the niche, not only posts in general

Scenario: The marketer sees and shapes the sources
  Given research found sources on its own
  When the marketer looks at the run or the brand
  Then they see which accounts research used and found, can add their own, and can remove one, and a removed source is not used again

Scenario: Progress is visible
  Given research is running for the brand
  When the marketer looks at Backlog
  Then they see that it is running, for which types, and how far it has got

Scenario: Ideas arrive without a reload
  Given research is running
  When an agent saves an idea
  Then the marketer can decide on it in the deck right away, without reloading

Scenario: Stopping keeps what was found
  Given research is running
  When the marketer stops it
  Then it stops, and the ideas already saved stay

Scenario: One run per brand at a time
  Given research is running for a brand
  When the marketer opens Generate ideas for that brand
  Then they are told research is already running and can watch or stop it, and no second run starts

Scenario: Grounded in what is popular
  Given research has finished
  When the marketer opens a new idea
  Then it shows at least one real post from the brand's niche and how that post did against its account's usual

Scenario: Never without a real example
  Given research cannot find a real example for a chosen type
  When the run ends
  Then no idea of that type is saved, and the run says which types came back empty and why

Scenario: Original and the brand's own
  Given research has finished
  When the marketer opens a new idea
  Then it says what it borrows from each example and why it fits the brand, and it copies none of them

Scenario: Inside the strategy
  Given a brand with a locked strategy
  When research finishes
  Then every new idea serves one of the strategy's pillars and accounts

Scenario: Reasons are read
  Given the marketer turned an idea down with a reason
  When research runs again
  Then no new idea is what that reason ruled out
```

### Ideas and evidence

```gherkin
Scenario: In the existing deck
  Given research found new ideas
  When the marketer opens them
  Then they are in the existing Keep or Reject deck

Scenario: The new ideas come first
  Given older undecided ideas and a run that just brought new ones
  When the marketer opens the deck from that run
  Then it starts with that run's new ideas, and the older ones come after them

Scenario: A refused idea is replaced
  Given an agent pitches an idea that repeats one already on the backlog
  When it is refused
  Then the agent pitches a different idea in the same run, and the run only says nothing new was found when that is true

Scenario: An idea opens where it can be decided
  Given an undecided idea in the Backlog table
  When the marketer clicks it
  Then it opens in the Keep or Reject deck on that idea, with its evidence

Scenario: A decided idea opens on what comes next
  Given an idea already kept or turned down in the Backlog table
  When the marketer clicks it
  Then it opens on the same card, showing the decision, the way to undo it, and the next step such as opening it in the studio

Scenario: Evidence opens in place
  Given an idea in the deck
  When the marketer opens one of its examples
  Then they can watch or read it, with its numbers and what the idea borrows, without leaving the deck

Scenario: The original post
  Given an example that came from a public post
  When the marketer opens it
  Then they can go to the original post

Scenario: Turning down takes a reason
  Given an idea in the deck
  When the marketer turns it down
  Then they can give a reason or skip it, and agents read the reason before pitching again

Scenario: No repeats on a second run
  Given ideas on the backlog that are undecided, kept, turned down or posted
  When the marketer generates ideas again
  Then no new idea repeats any of them, and a second run on the same day is possible

Scenario: Earlier undecided ideas stay
  Given undecided ideas in the deck
  When the marketer generates ideas again
  Then those ideas are still there to decide, with the new ones
```

### Failure and empty states

```gherkin
Scenario: No agent connected
  Given no agent is connected
  When the marketer opens Generate ideas
  Then it says an agent is needed and how to connect one

Scenario: Choices survive connecting an agent
  Given the marketer chose types and steering, then went to connect an agent
  When they come back with an agent connected
  Then what they chose is still there and they can start

Scenario: Research fails
  Given research stops on an error
  When the marketer looks at Backlog
  Then it says plainly that research stopped and why, keeps what was saved, and lets them try again with the same types and steering

Scenario: Research finds nothing
  Given research finishes with no new ideas
  When the marketer looks at Backlog
  Then it says so, says what was looked at, and lets them try again or change the types

Scenario: Thin brand context
  Given a brand with little or nothing saved about it
  When the marketer opens Generate ideas
  Then they are offered the few questions only they can answer, and can skip them and still start

Scenario: A video that will not play
  Given an example whose video cannot be played
  When the marketer opens it
  Then it says the video could not be played, and still shows what was read from it and a link to the original

Scenario: An example that is gone
  Given an idea whose example has since been removed
  When the marketer looks at its evidence
  Then it says that example is gone, and keeps what the idea borrowed from it
```

### Brand scope

```gherkin
Scenario: Each brand has its own types
  Given brand A chose only Text and Carousel, and brand B chose Short form video
  When the marketer opens Generate ideas in each
  Then each shows its own choice, descriptions and numbers

Scenario: Changing one brand leaves the others alone
  Given two brands with chosen types
  When the marketer changes the types for one
  Then the other's types are unchanged

Scenario: Ideas land in the brand they were for
  Given research started for brand A
  When the marketer switches to brand B
  Then A's ideas land only in A's deck, and B's Backlog shows no research running for B
```

## Keep from today (already in the code)

These work now. The new flow must not break them or build a second copy.

- `server/src/ops/runs.ts` research_start: one run per brand at a time; types are remembered for the brand; the prompt has agents read strategy, notes, turned-down reasons and earlier sources first. `post_types_set` saves the brand's types.
- `server/src/ops/ideas.ts` saveIdea: refuses an idea outside the running run's types and repeats of anything pitched, kept, turned down or being made; cites only sources that were read; caps how strong an idea may be called by its evidence. `concept_decide`: keep, turn down with a reason, reopen.
- `shared/src/posts.ts` and `shared/src/playbooks.ts`: today's finer type list (UGC video, Motion graphic and more) and the editable craft guidance for each kind of content; the guidance stays, the list is cut to five. The type list, the default from accounts and locked strategy, and what agents are told about types.
- `web/src/backlog/TypePick.tsx`: the type picker, remembered per brand. `web/src/lib/research.ts` useResearch: the one way every button starts or stops research.
- `web/src/backlog/ResearchCard.tsx`: live progress, Stop, Review so far, and the stopped, failed and no-ideas states.
- `web/src/pages/Deck.tsx`, `idea/WhyNot.tsx`, `idea/Reason.tsx`, `idea/Reel.tsx`, `research/Watch.tsx`, `idea/IdeaDetail.tsx`: the deck, the reason after a turn-down and the evidence opening in place.
- `web/src/idea/FirstAsk.tsx`: the three questions only the person can answer. `server/test/ideas.test.ts` must keep passing.
