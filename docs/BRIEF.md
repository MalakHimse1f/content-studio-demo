# Content Marketing Studio: the production brief (source of truth)

## 1. Lane's words, verbatim (2026-12-03, B0)

> Ok. I'd like you to actually build this now as a real, functioning web application. Local, self hosted. Any of my agents should be able to connect with it to work (Antgravity/Gemini, Codex/ChatGPT, and Claude).
>
> I should be able to interact with them, as in the demo, in the web application. We may need some kind of switcher to choose which agent and effort level. Take a look at t3 code source code for inspiration on an agent agnostic steering/orchestration layer. Copy it directly wherever possible.
>
> Some things needed for a production application are not shown in the prototype, but the prototype shows us obvious patterns and qualities. Use them as inspiration.
>
> I do not wish you to ask me any questions. Instead, read the below message, and utilize a panel of judges from amount Sonnet, Sol 6.2 and Gemini all on medium difficulty. They are to judge your question based on the description of the project, my preferences, and my goals below in quotes:
>
> "This product aims to help users (starting with me, but eventually releasing as a free product) to utilize their existing AI agent subscription and harness to help them build well research content marketing campaigns, and content. The content must not appear to be 'AI slop' to an onlooker. Most people would read the content, look at the image, and believe real creativity and thought went into it. Where images and video are involved, unless the Concept is explicitly meant to appear to be AI (as in viral AI content), it should look real. Characters and products should be consistent.
>
> Researching content and formats, and TRULY understanding them and being able to reproduce them is a core part of the product. the prototype mocks this, but in order to truly do this, a combination of web use, image and video watching skills, transcript reading, comment reading, etc. will be required.
>
> Researching and delivering captivating concepts is a core part of the product. They must be compelling. Produced content must be properly catalog and visible to agents so they don't suggest the same thing multiple times. Rejected concepts should allow the user to provide a reason so that the model can learn what the user likes and doesn't like.
>
> The user should never have to question the UI. 'How do I do the thing I want to do'. They are moved from point A to point B clearly in a workflow. A the same time, the UI is not overly childish or patronizing. Just clear, and concise. Always favor 'show don't tell' philosophy. Keep copy human-like.
>
> When the LLM is working, it should be clear to the user with indicators, loading states for AI generated media. When the model is thinking or writing, an iMessage style typing indicator should be shown, and it should be accurate.
>
> There should be a way for the user to send general feedback during creation of a concept that the model can save in a shared location that will help future agents to meet expectations.
>
> Favor having models craft graphics instead of generating a video (all the providers make excellent motion graphics now. DOn't generate video with these). Favor highly polished animations in brand videos. UGC style videos should mimick the 'unpolished' qualities of their real life inspirations.
>
> Creating and storing character and product sheets is critically important. ABility to manage multiple projects or clients, and mark them as approved, rejected, sent. etc. for my own records is important.
>
> Above all, make the generation systems (the prompting structures for AI generated media) flexible, so that they can be changed simply by the user asking in the app ('Can we ensure our prompts for videos help us get this lighting quality?)
>
> Ultimately the ask is this: The system should be Flexible, Easy to Use, Great at Researching and generating Compelling concepts, great at building AI generated media. Video generation is particularly tricky, especially if the video will require more than 1 continuous generation so that characters, locations, objects stay consistent. So the agent must be able to plan for this. The agent should be able to do everything the user can do. The user should not have to reload to see what the agent changed."
>
> Your judges panel should review that. If I didn't talk about the issue or decision explicitly, the judges panel should read it, and try to determine the best decision based on my description of the product and user experience.
>
> Here are the questions you should ask them, and instruction you should give them APPROXIMATELY (you may add and improve)
> "The user is not present to make this decision (include decision and choices).
> Which decision based fits their description of the product and user experience?
> Which choices can we easily eliminate because they are contradictory to the required user experience?"
>
> Whenever completing a major milestone (a feature slice), commit and ask the panel of judges
> "Is this slice likely to meet the user's expectations based on their description of the product and user experience? Based on research and critical thinking, what could we do to make it a better fit? Is anything in this slice directly contradictory to the user's description? Is it up to the standards of polish and design compared to the prototype?
>
> Begin!

## 1b. Lane's later feedback on the build, verbatim (newer wins)

**B1 (2026-12-03, on the first slice of the real app):**

> Note: We should not have a concept of 'conversations'. The user should not be juggling conversations. This is a crafted UX, designed to take the user through specific workflows. While the user may send a 'message' to the agent and the agent should be able to respond, it should always be in the context of the thing they're viewing at that moment.
>
> Does that make sense? Crafted UXs, not a global 'chat' panel.

What it means for the build:

- No threads, thread titles, "new" or "earlier" conversations, or chat panel that exists for its own sake. The word "conversation" does not appear in the interface.
- Every screen is a crafted step in a workflow with its own information and next action. Buttons do the work; they do not just fill a message box.
- A person can still tell the agent something. It is always about the thing on screen, and the progress, reply, questions and changes show with that thing. The agent's session per thing is kept out of sight.
- This replaces judge decision D13. The prototype's pattern is the model: a right pane that describes the current thing and its next step, comments answered in place beside the item they are about.

**B2 (2026-12-03):**

> Some more feedback:
>
> Regarding video generation specifically, we need some agent guidance. Since it's very expensive, we should be sure to use what we can. Even if part of a clip is not usable, if we can cut before the error and regenerate only what's needed, that should be the default behavior.

**B3 (2026-12-03, after using the running build).** The screenshots are in `docs/judges/screens/feedback-b3/` (not in git).

> '2 questions for you' label is weird. I think these cards should be reworked a little bit to do better focusing on what can be shown in the card. Perhaps show the inspiration videos and images in the card as an auto-play carousel. On the right pane, the inspiration posts and videos should not navigate the user away. clicking them should have a smooth popover animation that keeps the user in context and allows them to watch in line.
>
> ANOTHER ASK:
> Downloaded media, whether from inspiration, generated images, etc. should be backed up to cloudflare r2 and removed from the user's machine once they flag it as posted in the backlog.
>
> ANOTHER ASK:
> Backlog and schedule are both strange to me. The backlog should be a table of ideas. Easy to sort, filter, open, and manage (maybe a button to schedule it that's only available on ideas with a approved media. I also don't see a way to mark it as done or approved. (I guess I have to open the preview? Maybe some kind of finalize step would be good. I think whether on board, drafts, edit, etc. there should be CLEAR buttons to move on.
>
> This segmented control is broken. It shows the user is on the latest completed step instead of the step they're actually viewing. [screenshots 2 and 3]
>
> ANOTHER ASK:
> Sidebar needs to be expandable manually
>
> ANOTHER:
> [screenshot 4: the "In studio" list in the expanded sidebar] missing padding around these icons when expanded.
>
> ANOTHER:
> What agents know should be a page with different knowledge entries as a grid of cards. AI generated titles. Not a sheet. Searchable, edit/delete buttons under a ... Use Sol 6.2 on Extra High to design
>
> Another:
> [screenshot 5: "Waiting for your OK" cards] All buttons should be right aligned in cards/boxes not left, and affirmative should be on right.

What it replaces: the Learning drawer (“What agents know” is a page), the Backlog as a swipe-first home (it is a table of ideas; deciding new ideas stays reachable from it), and any card with its buttons on the left.

**B4 (2026-12-03, new backlog items CS-002 and CS-003; see `BACKLOG.md`):**

> The next thing I want to add is very specific workflow for AI generated video.
>
> We can make very convincing videos of people using apps on laptops, computers, and even smartphones. What we do is create a screen recording. We grab an image from the internet of someone using the target device. We don't use the person's video, but use it as a starting frame. Nobody's face should be in it. We then pass it into an Ai video generator model and ask it to make the screen in the image a greenscreen. Then we overlay the screen capture into it.
>
> This is a great way to make certain types of videos (a lot of viral SaaS videos are like 'why did nobody tell me about this???'. Of course, this doesn't bypass research, but we should have workflows for specific types of videos.
>
> As a matter of fact, any video with a person in it that's made to look 'real' and not cinematic or highly professional (when we are trying to make organic looking content, UGC, influencer, etc. based on research if that's the right type of content) we want to start not by generating an image from scratch, but start with a REAL image in a similar scenario. We can swap the character using a character sheet. This gives focal qualities that make the video or image look much more organic and natural.
>
> But the above as separate roadmap items. Test both once we've built them.

## 1c. The next five features, verbatim (2026-12-03, newer wins)

> More stuff I need, to be built in sequence, not parallel. use judge panel after each is done, apply fixes before moving on.
>
> Spend a maximum of 4% Weekly Claude usage, as much as needed can be spent on ChatGPT, just use Sol only. Sol should be Extra High for any UI design. Much of what I describe below can be ripped mostly from Playout (this thread is working on Playout 2603c7f1-a458-4381-bc0c-9f011d3e0f18)
>
> - Support for videos that require human recorded audio (voice) or video (such as recording oneself) if the format requires it based on research
> - Support for 'meme and reaction' type videos if the research supports it. Example is Mike Rafi, lawyer who reacts to interesting legal cases and videos. This is just one example, but clients could be of any type
> - Update the 'final' review step to have a playback bar and the audio channels and video bar from 'edit' visible. Remove the right panel of 'ready to look at' or refactor. It's really bad. User comments on issues should be via a 'comment' annotation type feature where the user goes into 'comment' mode (see playout app worked on in this thread) which has a C comment button. User then  selects a portion on the timeline for any of the audio or video channels, and makes a comment. The agent, like in Playout, works, fixes (this may take some time) updates the user on what they're doing directly in the comment UI. once the fix is in, the page is updated without having to reload and the agent in the comment lets the user know.
> - We still have a side rail where the user' chats' with the agent. It is confusing. Most recent messages should be in the bottom. It should consolidate all user feedback put anywhere else
> - Board, drafts mode also need the same 'comment' interface described for the edit and final screens. This is the UX users use to send feedback about specific things.

Added the same day, part of the first of the five:

> To add to my requirements about the content with the users own recorded voice and or video take a look at the YouTube-experiment and concept-studio codebases and projects. Note the format of those videos. We use a lot of popular meme sound effects, transition sound effects, on screen animated captions, etc. To be clear this app should be flexible, allowing the user to craft any type of social media content. But providing explicit support for content formats I know about is nice. A file attachment file picker (make sure it’s universal so this can be used on Mac) will help the user attach.
>
> One way this can be modular and flexible is through LLMs/agents and not requiring that they stick with built in formats. Instead, we build a framework. The main thing is to go through research, concept and storyboard, refinement with user comments.

The two reference projects are `C:/Users/Lane/youtube-experiment` and its `concept-studio` folder, read only. What was found there is in `docs/design/formats/STUDY.md`. The spending limit in the first quote is about the agents doing the building.

## 1d. Backlog: the new-idea experience (2026-12-04, handed over from the Mac thread; item CS-001)

> Lane's next product discussion is the new-idea experience on Backlog. The current UI and flow fall short. Add a prominent Generate ideas action that opens a guided, multi-step popover. Give the marketer a way to choose one or several content types for the current brand, prior to research. Some brands may only want LinkedIn text and carousels. Others may want text, carousels, images, video, viral short video, or UGC. Use brand context and format choices to let the research agents do the heavy lifting: find what is popular in the brand's niche, ground recommendations in actual examples, and pitch original, brand-relevant ideas. The marketer should be able to start without writing a prompt or pasting a link. A reference link or notes are optional if they want to steer the search. Deliver the ideas in the existing Tinder-style Keep or Reject deck, with the evidence available to inspect. One or multiple agents is an implementation choice.

## 2. The prototype this grows from (read-only)

- Spec (every earlier comment from Lane, verbatim, and the requirement IDs): `C:\Users\Lane\.t3\scratch\2026-12-03-lane-wants-a-prototype-html-6aff1457\SPEC.md`
- Built prototype: `C:\Users\Lane\.t3\scratch\2026-12-03-lane-wants-a-prototype-html-6aff1457\studio.html`
- Prototype source: the same folder, `src/`

The prototype is a mock: sample research, preset agent replies, sample media. Its flow is: Backlog (home, with **Start today's research**) → swipe deck of concepts (accept / reject with a reason, Inspired-by posts with stats) → Studio **Board** (agent assembles it, text only; the user adds stickies, connectors, sheets, references; **Send to agent**) → **Drafts** in platform frames, no media → **Generate media** with an estimate → iterate with comments on spots and timeline moments, **Regenerate**, versions dock, platform lightbox, **Pick as final** → agent schedules → schedule with copy/download, after-post plan, analytics screenshot check-ins. Also Library (brand kit, guidelines, character/product/environment sheets, voices, saved posts), Brand (accounts, locked strategy, voice boundaries, competitors, creators), Learning drawer. Look: black, white and gray app chrome, Geist; board content uses Comic Sans and hand-drawn curves; blur-in media arrival; spring motion.

## 3. Other standing preferences Lane has given before (not in B0)

- App chrome looks like real working software; selected and hover states stay quiet (no coloured fills or heavy outlines). Clean and minimal.
- Prototype copy comes from the real thing; no fake claims. AI-generated testimonials or presenters must be disclosed.
- AI ad craft Lane has confirmed: character sheet (plain light-grey background, front/three-quarter/profile/full body) and product sheet with real dimensions and in-hand scale are passed as references to every generation; label close-up plus exact label text for products with words; review every generated clip frame by frame; prefer shots where the product is already in its final state; research competitors' running ads and top organic transcripts before writing; UGC must look like a real creator's phone video (no music, no whooshes, no end card, plain jump cuts); chain multi-clip video with last-frame → start-frame.
- Lane's own coding tools run on subscriptions (logged-in CLIs), not API keys.
- Keep where each start photo came from, and its licence, with the file. Prefer photos that are free to reuse (the person's own, or a licence that allows changing them); a photo taken from elsewhere without that can get the published post taken down or claimed by whoever owns it. AI-made presenters and testimonials stay disclosed.
- The old `docs/ROADMAP.md` is replaced by `BACKLOG.md` and `work/CS-###/` (Lane, 2026-12-04, same format as ShapeShiftr 2). Open work is filed there; evidence for finished items stays in `docs/judges/results/`.

## 4. Facts about Lane's machine (checked 2026-12-03)

- Windows 11. Node 22.13, pnpm 10.33, Python 3.13, ffmpeg 8, yt-dlp.
- Agent CLIs: `claude` 2.1.334 and `codex` 0.173.0 on PATH, signed in. Antigravity's ACP runtime is installed and signed in by T3 Code (`~/.t3/tools/antigravity-acp`). No `gemini` CLI.
- Lane's claude.ai account has connectors for Artlist, Higgsfield and ElevenLabs (media generation; they charge credits; Artlist Unlimited free generations only work in Artlist's web UI).
- T3 Code source (MIT) is cloned for reference. Its agent layer is TypeScript with Effect: Claude through the Claude Agent SDK, Codex through `codex app-server` (JSON-RPC), Antigravity and others through ACP, and an MCP server that gives agents the app's own tools.
- Lane's own Playout app (`C:\Users\Lane\playout`, read-only for this work) already drives `claude`, `codex` and ACP agents on subscriptions in about 1,100 lines of plain JavaScript, one prompt per run.
