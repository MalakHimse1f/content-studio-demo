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

## 4. Facts about Lane's machine (checked 2026-12-03)

- Windows 11. Node 22.13, pnpm 10.33, Python 3.13, ffmpeg 8, yt-dlp.
- Agent CLIs: `claude` 2.1.334 and `codex` 0.173.0 on PATH, signed in. Antigravity's ACP runtime is installed and signed in by T3 Code (`~/.t3/tools/antigravity-acp`). No `gemini` CLI.
- Lane's claude.ai account has connectors for Artlist, Higgsfield and ElevenLabs (media generation; they charge credits; Artlist Unlimited free generations only work in Artlist's web UI).
- T3 Code source (MIT) is cloned for reference. Its agent layer is TypeScript with Effect: Claude through the Claude Agent SDK, Codex through `codex app-server` (JSON-RPC), Antigravity and others through ACP, and an MCP server that gives agents the app's own tools.
- Lane's own Playout app (`C:\Users\Lane\playout`, read-only for this work) already drives `claude`, `codex` and ACP agents on subscriptions in about 1,100 lines of plain JavaScript, one prompt per run.
