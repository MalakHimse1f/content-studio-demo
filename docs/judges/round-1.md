# Judge panel, round 1: product and architecture decisions

You are one of three independent judges (Claude Sonnet, GPT Sol, Gemini). Lane, the user, is not present and has asked not to be questioned. Your job is to decide as Lane would, from the description of the product, the preferences and the goals in `C:\Users\Lane\content-studio\docs\BRIEF.md`. Read that file in full first. Skim the prototype spec it points to; open the prototype source if you need it.

Rules:
- Read only. Do not create, edit or delete any file. Do not run generation tools or anything that spends credits. Do not start other agents.
- For each decision: (1) which choice fits Lane's description of the product and user experience best, and why, quoting Lane's words where they bear on it; (2) which choices can be eliminated because they contradict the required user experience, and why; (3) anything that should be added or changed in the chosen option.
- If none of the listed choices is right, say so and write the better one.
- Use research and critical thinking: where a choice depends on a fact about a tool or platform, check it if you can, and say whether you checked or are assuming.
- Then answer: what important decisions are missing from this list? What are the three biggest risks that the finished product would feel like "AI slop", confuse the user, or fail to research and reproduce formats properly?
- Be concrete and short. End with a compact table: decision ID → your pick → eliminated.

## Decisions

**D1. How agents connect to the app.**
- A) The app steers agents only: it starts the CLIs and you talk to them in the app. Outside agents can't connect.
- B) The app only exposes tools (MCP). You drive agents in their own terminals or apps; the web app shows their work.
- C) Both: in-app conversations steer Claude, Codex and Antigravity (T3 Code style), and the same app tools are open over MCP to any outside agent on this machine, with live updates either way.

**D2. The in-app agent layer.** ("Copy T3 Code directly wherever possible.")
- A) Copy T3 Code's protocol packages (Codex app-server client, ACP client) and model catalog into the app, use the Claude Agent SDK as T3 does, and write thin session adapters modelled on T3's. TypeScript; Effect used inside the agent layer.
- B) Fork the whole of T3 Code and add the content marketing screens inside it.
- C) Extend Lane's Playout runner (plain JavaScript, one prompt per run) into sessions, and copy only T3's patterns.

**D3. Where images, voice and video come from.**
- A) Agents use whatever generation tools they already have (built-in image generation, or connectors such as Artlist, Higgsfield, ElevenLabs that Lane enables for the app's agents) and register results in the app. The app holds no API keys.
- B) The app calls generation APIs itself with keys Lane pastes in.
- C) A by default, plus optional key-based generators as plug-ins.
Also say: should motion graphics and brand animation be rendered by the app itself from code the agent writes (HTML/CSS/JS composition → headless browser → ffmpeg), or with Remotion, or HyperFrames, or something else?

**D4. Spending.**
- A) Every paid generation shows an estimate and waits for a click.
- B) A monthly or per-project budget; anything under it runs without asking.
- C) Estimate and click for video and anything over a small threshold; small images run automatically under a budget.

**D5. Publishing.**
- A) Auto-publish to Instagram, TikTok, LinkedIn through platform APIs in the first version.
- B) No platform APIs: schedule, copy text, download media, reminders, mark as posted, paste analytics screenshots (as in the prototype), plus records of approved / sent / rejected.
- C) B now, with publishing as a later plug-in.

**D6. How research is done** (web use, watching images and video, transcripts, comments).
- A) Rely on each agent's built-in web search.
- B) The app gives every agent its own research tools: a real headless browser, video download with metadata, transcript and comment reading (yt-dlp), frame sampling so the agent can look at the video, and a saved, citable swipe file; plus the agent's own web search.
- C) Paid third-party research APIs.
Also say: what must research record so that concepts are compelling and formats reproducible, and what should the app do when a source blocks the browser or needs a login?

**D7. Front end.**
- A) React + TypeScript, porting the prototype's design tokens, motion and canvas engine.
- B) Keep vanilla JavaScript and evolve the prototype's code.

**D8. Users and access.**
- A) One local user, no login; server listens on 127.0.0.1 only; a token protects the agent tools. Optional remote access later.
- B) User accounts and login now.

**D9. First run.**
- A) Empty, with a guided setup: make a brand or client; paste a website and accounts; the agent builds brand, voice, competitors and a strategy you review and lock; then research.
- B) Ships filled with the prototype's sample brand.
- C) A, plus an optional sample workspace you can load and delete.

**D10. Clients and projects.**
- A) A workspace per client or brand, each with its own accounts, strategy, backlog, library, schedule and taste memory; global generation playbooks; a records view across all clients with statuses (draft, in review, approved, rejected, sent, posted).
- B) One workspace; clients as tags.
Also say which statuses and records Lane needs.

**D11. Learning from feedback.**
- A) Two levels: global notes and per-client notes. The agent writes them from general feedback and rejection reasons; they are visible and editable in the app and given to every agent session.
- B) One global notes file.
- C) The agent keeps its own memory, not shown to the user.

**D12. The generation system (prompting structures).**
- A) Playbooks per format (UGC video, brand motion, product still, carousel, character sheet, product sheet, multi-shot video …): readable documents in the app, versioned with diff and restore, changed by asking the agent or by hand, optionally overridden per client.
- B) Prompts fixed in code, with a few settings.
- C) Something else: say what.

**D13. Where the user talks to the agent.**
- A) A conversation panel beside whatever you're looking at (a project, the backlog, the library), one thread per thing, plus pins and stickies on the canvas; the agent and effort switcher sits in the message box, remembered per place.
- B) One global chat page; agent chosen in settings.
- C) Only comments and stickies on the canvas, no conversation panel.
Also say: should agents' permission requests (running commands, spending) appear in the conversation, and what may in-app agents do on the computer outside the app's own tools?

**D14. Multi-clip video consistency.** How should the app make the agent plan a video that needs several generations so characters, places and objects stay consistent? Choose or improve:
- A) A required shot plan before generation: continuity sheet (characters, product, environment, light, wardrobe), per-shot start and end frames, chaining the last frame into the next shot, a frame review of every clip, and automatic regeneration of failures within the approved budget.
- B) Leave it to the agent's judgement with the playbook as guidance.

**D15. Order of building** (each slice is committed and reviewed by this panel). Proposed:
1. Foundation: server, database, live updates, the app shell ported from the prototype, workspaces/clients.
2. Agents: connect Claude, Codex and Antigravity, conversation panel with accurate typing indicator, switcher, app tools over MCP.
3. Brand setup, Library with sheets, feedback notes, playbooks.
4. Research tools and research runs, concept deck, rejection learning, content catalog and duplicate prevention.
5. Studio board, drafts.
6. Media: estimates, generation, versions, comments on spots and timeline, motion graphics renderer, multi-shot video.
7. Schedule, records and statuses, check-ins.
Is this the right order? What would you move?
