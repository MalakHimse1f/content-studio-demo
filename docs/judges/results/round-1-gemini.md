# Judge Panel — Round 1 Verdict (Gemini)

*Facts checked against [BRIEF.md](file:///C:/Users/Lane/content-studio/docs/BRIEF.md), [SPEC.md](file:///C:/Users/Lane/.t3/scratch/2026-12-03-lane-wants-a-prototype-html-6aff1457/SPEC.md), and web search (HyperFrames & Remotion licensing/architecture). Unverified platform policies are explicitly marked as assumed.*

---

## Decisions

### D1. How agents connect to the app
- **Pick: C** (In-app conversations + same tools exposed over MCP, live updates either way).
- **Why:** Lane explicitly requires both: *"Any of my agents should be able to connect with it to work (Antgravity/Gemini, Codex/ChatGPT, and Claude). I should be able to interact with them, as in the demo, in the web application."* And *"The agent should be able to do everything the user can do. The user should not have to reload to see what the agent changed."*
- **Eliminated:** **A** (locks out external agents on the machine); **B** (removes in-app interaction).
- **Add/Change:** Route UI actions, in-app agents, and external MCP calls through one backend command/event bus so live updates (SSE/WebSocket) and version history behave identically regardless of caller.

### D2. The in-app agent layer
- **Pick: A** (Copy T3 Code's protocol packages & model catalog, Claude Agent SDK, thin session adapters; TypeScript + Effect inside the agent layer).
- **Why:** Lane explicitly instructed: *"Copy [T3 Code] directly wherever possible."* Accurate iMessage-style thinking/writing indicators and effort switching require persistent session protocols (Claude Agent SDK, `codex app-server`, ACP), which T3 Code already implements (checked in `BRIEF.md` §4).
- **Eliminated:** **B** (forking all of T3 Code bloats the app with IDE/git UX, contradicting *"clean and minimal"* and `SPEC.md` F3.9); **C** (Playout's one-shot JS runner lacks streaming session state and contradicts *"Copy it directly wherever possible"*).
- **Add/Change:** Encapsulate Effect strictly inside the `agent-runtime` package behind a plain TypeScript Promise/AsyncIterable API so the rest of the app stays simple.

### D3. Where images, voice and video come from (+ motion graphics)
- **Pick: C** (A by default: agents use their own connectors/tools and register outputs; plus optional key-based plug-ins).
- **Why:** Matches *"utilize their existing AI agent subscription and harness"* (`BRIEF.md` §1, §4), while supporting Lane's goal of *"eventually releasing as a free product"* and agents without Claude.ai connectors (Codex/Antigravity lack Lane's Artlist/Higgsfield/ElevenLabs connectors—checked in `BRIEF.md` §4).
- **Eliminated:** **B** (forcing pasted API keys contradicts subscription-first usage); **A** alone leaves non-Claude agents and future public users stranded.
- **Add/Change:** Add a frictionless **manual import / drop-in** path (useful for Artlist Unlimited web-UI free generations noted in `BRIEF.md` §4) alongside `media_register` and plug-in adapters.
- **Motion graphics renderer:** Use **HyperFrames (or a HyperFrames-compatible HTML/CSS/GSAP → headless Chromium → ffmpeg pipeline)** built into the app. *(Checked via web search: HyperFrames is Apache-2.0 open source, needs no React build step, and renders deterministic seekable frames from plain web code that coding agents excel at; Remotion has a source-available commercial license restriction for teams >3, which complicates a free product.)* Bonus: HTML compositions can be scrubbed live in the Studio editor before MP4 export, directly fulfilling *"Favor having models craft graphics instead of generating a video... Favor highly polished animations in brand videos."*

### D4. Spending
- **Pick: A** (Estimate and click before every paid generation) — **modified with a job-level cap & opt-in threshold**.
- **Why:** `SPEC.md` F3.5/F4.1/F4.13 are explicit: *"Generating images costs money, so don't make any before a concept is accepted"* and *"Still no media unless the user OKs it... Then the user clicks a 'generate media' button."* Connectors charge credits (`BRIEF.md` §4).
- **Eliminated:** **B** (silent budget spend risks runaway credit burn); **C** (auto-running small images by default still violates F4.1/F4.13).
- **Add/Change:** For multi-shot video or carousels, approve the **whole job's estimate + max auto-retry ceiling** in one click (not per-clip nagging). Offer an optional per-workspace auto-approve threshold defaulting to **$0 (off)**. Mark local HTML motion graphics and text drafts as **$0 / local** with no spend gate.

### D5. Publishing
- **Pick: C** (B now: schedule, copy text, download media, reminders, mark as posted, paste analytics screenshots, status records; publishing as a later plug-in).
- **Why:** `SPEC.md` F0.7/F0.10/F2.14 explicitly scope V1 as *"PRE publishing"* with copy/download buttons and pasted analytics screenshots; `BRIEF.md` §1 adds *"mark them as approved, rejected, sent. etc. for my own records."*
- **Eliminated:** **A** (directly contradicts F0.7 and adds heavy platform OAuth/app-review overhead—assumed from standard Meta/TikTok/LinkedIn API policies—inappropriate for a local self-hosted V1).
- **Add/Change:** Put manual export behind a `PostDelivery` interface so a future plug-in can add API publishing cleanly.

### D6. How research is done
- **Pick: B** (App-provided research tools: headless browser, `yt-dlp` download/metadata/transcripts/comments, frame sampler, citable swipe file, plus agent web search).
- **Why:** Lane explicitly wrote: *"Researching content and formats, and TRULY understanding them and being able to reproduce them is a core part of the product... web use, image and video watching skills, transcript reading, comment reading, etc. will be required."* `yt-dlp` and `ffmpeg` are already installed (`BRIEF.md` §4).
- **Eliminated:** **A** (web search alone cannot watch video, inspect pacing, or read comments); **C** (paid research APIs contradict the free, local, subscription-only model).
- **Add/Change:**
  - **What research must record:** (1) Source URL, platform, creator handle, **follower count at capture** (for size-aware scoring—`SPEC.md` F0.6), post date, views/likes/comments/shares + view-to-follower ratio; (2) cached media + **keyframe contact sheet** (0–3s hook, cut points, on-screen text) + **timestamped transcript**; (3) **top comments** (objections, questions, praise); (4) **structured format blueprint** (visual/verbal hook mechanic, cut cadence, camera/lighting/audio style, promise→delivery→CTA).
  - **When blocked or login-gated:** Never bypass CAPTCHAs or anti-bot walls. Fall back to `yt-dlp`/oEmbed/web search where public; optionally allow a local persistent browser profile the user signs into themselves in a visible window; and always provide a one-step **"Paste link / video / screenshot / transcript"** drop-in card so the user can feed blocked posts straight into the swipe file.

### D7. Front end
- **Pick: A** (React + TypeScript, porting the prototype's design tokens, motion, and canvas engine).
- **Why:** Real-time state sync (*"The user should not have to reload to see what the agent changed"*), multi-workspace state, live streaming chat, canvas + video timeline comments, and playbook diffs will become fragile in vanilla JS. TypeScript also shares schemas with the backend/MCP layer.
- **Eliminated:** **B** (evolving prototype vanilla JS will bottleneck complex interactive state and live updates).
- **Add/Change:** Port the prototype's exact visual system (black/white/gray chrome, quiet hover/selected states, Geist, Comic Sans + hand-drawn SVG curves strictly on Studio board content, blur-in media arrival, spring motion) verbatim.

### D8. Users and access
- **Pick: A** (One local user, no login; `127.0.0.1` only; token protects MCP/agent tools; remote access later).
- **Why:** Matches *"Local, self hosted"* (`BRIEF.md` §1) and *"Small teams, not for coordination"* (`SPEC.md` F0.1).
- **Eliminated:** **B** (accounts/login add friction to a local single-user tool with no V1 benefit).
- **Add/Change:** Still store `actor` (`user` vs `agent:<provider>`) on edits/comments, and validate `Origin`/`Host` (or a local CSRF token) on mutating HTTP routes so malicious web pages can't hit `127.0.0.1`.

### D9. First run
- **Pick: C** (Empty with guided setup, plus an optional load-and-delete sample workspace).
- **Why:** Balances *"moved from point A to point B clearly in a workflow"* with *"Always favor 'show don't tell' philosophy"*—real users start clean, while first-time users of the future free release can inspect a working studio without polluting their own brand.
- **Eliminated:** **B** (forcing fake sample data on every user risks context bleed and forces cleanup); **A** alone misses the low-friction "show don't tell" demo option.
- **Add/Change:** Make guided brand setup the primary CTA; keep "Load sample workspace" as a quiet secondary option in its own isolated, one-click-deletable workspace.

### D10. Clients and projects
- **Pick: A** (Workspace per client/brand with isolated accounts, strategy, backlog, library, schedule, and taste memory; global playbooks; cross-client records view).
- **Why:** Lane explicitly requires *"Creating and storing character and product sheets is critically important. ABility to manage multiple projects or clients, and mark them as approved, rejected, sent. etc. for my own records is important."* Isolation prevents cross-client brand/sheet contamination.
- **Eliminated:** **B** (single workspace with client tags risks AI context bleed across clients and clutters every view).
- **Add/Change — Statuses & records needed:** Keep **pipeline stage** distinct from **client record status**:
  - *Concept:* `proposed` → `accepted` | `rejected` (with reason)
  - *Production:* `backlog` → `board` → `draft` → `media_generating` → `in_review` → `final`
  - *Client / Record status (cross-client filterable table + CSV/JSON export):* `draft`, `in_review`, `approved`, `changes_requested`, `rejected` (with reason), `sent`, `scheduled`, `posted` (with live URL, posted timestamp, and analytics check-ins), `archived`.
  - Include lightweight optional **Campaign** grouping inside a workspace (not a heavy top-level nav—`SPEC.md` F3.8).

### D11. Learning from feedback
- **Pick: A** (Two levels: global notes and per-client notes; agent-written from feedback/rejections; visible and editable in-app; injected into every agent session).
- **Why:** Directly implements *"send general feedback during creation... save in a shared location that will help future agents"* and *"Rejected concepts should allow the user to provide a reason so that the model can learn"*, without mixing client-specific rules globally.
- **Eliminated:** **B** (pollutes one client with another's taste); **C** (opaque memory breaks multi-agent sharing across Claude/Codex/Antigravity and prevents user correction).
- **Add/Change:** Store notes as structured, dated entries with provenance (source concept/feedback) and a soft length cap / periodic consolidation so injected context stays high-signal.

### D12. The generation system (prompting structures)
- **Pick: A** (Readable per-format playbooks in the app, versioned with diff/restore, editable via agent or by hand, optionally overridden per client).
- **Why:** Lane prioritized this: *"Above all, make the generation systems (the prompting structures for AI generated media) flexible, so that they can be changed simply by the user asking in the app."* Also `SPEC.md` F0.9 (*"Nothing hard-coded"*).
- **Eliminated:** **B** (hard-coded prompts directly contradict Lane's top flexibility requirement).
- **Add/Change:** Keep playbooks tucked in Library/Playbooks (honoring `SPEC.md` F0.15: hidden during normal creation), exposed to agents via `playbook_get` / `playbook_update` with automatic versioning. Seed V1 with Lane's confirmed craft rules (`BRIEF.md` §3: grey-bg character sheets, in-hand scale product sheets, exact label text, unpolished phone UGC rules, last-frame chaining).

### D13. Where the user talks to the agent
- **Pick: A** (Contextual conversation panel beside the current view, one thread per object, plus canvas pins/stickies; agent & effort switcher in the message box, remembered per place).
- **Why:** Supports contextual collaboration, accurate typing indicators, general feedback, and the in-app agent/effort switcher without leaving the work.
- **Eliminated:** **B** (global chat breaks spatial/contextual workflow); **C** (canvas-only leaves no home for brand setup, research steering, playbook edits, or streaming chat).
- **Add/Change:**
  - **Permission requests:** Show tool/command/spending approvals **inline in the conversation** as compact action cards (and mirror spend approvals on the Draft/Media Generate button).
  - **Computer access boundary:** In-app agents should default to **app-scoped sandboxing**—full access to the app's MCP tools and the active workspace's scratch/render folder, with arbitrary shell/external filesystem actions **off by default** (or gated by explicit per-action approval).

### D14. Multi-clip video consistency
- **Pick: A** (Required shot plan before generation: continuity sheet, per-shot start/end frames, last-frame→start-frame chaining, frame review of every clip, auto-regeneration within approved budget).
- **Why:** Lane explicitly called this out (*"Video generation is particularly tricky... So the agent must be able to plan for this"*) and confirmed every step of this workflow in `BRIEF.md` §3.
- **Eliminated:** **B** (leaving it to agent judgement reliably causes skipped reference sheets, drifting faces/labels, and uninspected clips).
- **Add/Change:** Route **brand animation/motion graphics** to the deterministic HTML/CSS renderer (D3) so generative multi-shot is only used for photographic/UGC video. Enforce **ffmpeg last-frame extraction** as a deterministic app tool, run a vision QA pass on sampled frames against the continuity/label sheets, and cap auto-retries (e.g., max 2 per shot inside the approved credit ceiling) before flagging for human review.

### D15. Order of building
- **Pick: Mostly right, with two targeted reorderings/splits:**
  1. **Pull core research tools (headless browser, `yt-dlp`, frame sampler) into Slice 3** (ahead of or paired with Brand Setup) so guided Brand Setup (D9) actually researches the pasted website, competitors, and accounts instead of stubbing it.
  2. **Split Slice 6 (Media) into two reviewable milestones:**
     - **6a:** Estimates, single-asset generation/registration, versions, spot & timeline comments, **HTML/CSS motion graphics renderer** (high value, deterministic, $0).
     - **6b:** **Multi-shot generative video** (shot plan, continuity sheet enforcement, ffmpeg frame chaining, frame-by-frame QA, bounded auto-retry).
- **Why:** Slice 6 as proposed packs two distinct high-risk subsystems into one milestone, and Brand Setup in Slice 3 cannot be properly judged without real web/media inspection.

---

## Missing Decisions

1. **Local storage & portability:** SQLite (+ FTS5) for structured state/catalog + human-readable per-workspace folders on disk for sheets, swipe files, renders, and Markdown playbooks—makes backup, inspection, and client export trivial.
2. **Concurrency & edit locking:** When an external MCP agent, an in-app agent, and the user touch the same board/draft simultaneously, use optimistic revision checks + clean UI presence/conflict indicators so edits never silently clobber each other.
3. **Content catalog & duplicate prevention mechanics:** Define the structured catalog fields (topic, angle, hook, format, account, status) and a mandatory pre-pitch catalog similarity check so daily research never re-suggests produced or rejected ideas.
4. **AI disclosure & claims guardrail:** Enforce `BRIEF.md` §3 (*"no fake claims; AI-generated testimonials or presenters must be disclosed"*) via a draft/schedule checklist flag whenever a character sheet is AI-generated.
5. **Final audio/video assembly spec:** Clarify how voiceover (ElevenLabs), captions, jump cuts, and optional SFX/music (strictly off for UGC per `BRIEF.md` §3) are combined via `ffmpeg` into final downloadable exports.

---

## Three Biggest Risks

1. **AI Slop (visual & tonal):** Agents defaulting to diffusion video for brand graphics, omitting character/product/label sheets, adding polished stock music/whooshes to UGC, or skipping frame-by-frame QA. *Mitigation:* Hard-route brand motion to HTML/CSS renderer, enforce sheet attachment & shot-plan schemas in tool contracts, and require vision QA before marking clips ready.
2. **User Confusion ("How do I do the thing I want to do?"):** Blurring the `Backlog → Board → Draft → Media → Schedule` stages, hiding what the agent is currently doing, or forcing reloads/tab-hunting for approvals. *Mitigation:* One primary CTA per stage, quiet prototype-faithful chrome, accurate streaming typing/working indicators, inline approval cards, and instant live sync.
3. **Shallow Research & Unreproducible Formats:** Falling back to text search snippets instead of watching keyframes, reading transcripts/comments, and normalizing performance by creator follower size (the Mr. Beast trap). *Mitigation:* Make the swipe file require structured format blueprints + follower-normalized stats + keyframes/transcripts, with an easy manual drop-in when platforms block headless browsers.

---

## Summary Table

| ID | Pick | Eliminated |
|---|---|---|
| D1 | **C** (In-app + MCP, unified event bus) | A, B |
| D2 | **A** (Copy T3 protocol packages + thin TS/Effect adapters) | B, C |
| D3 | **C** (Agent connectors default + plug-ins + manual drop-in) + **HyperFrames / HTML-CSS→Chromium→ffmpeg** | B (and Remotion for licensing/build tax) |
| D4 | **A** (Estimate + click, job-level cap, optional $0-default threshold) | B, C |
| D5 | **C** (Manual export/schedule/records now, publish plug-in later) | A |
| D6 | **B** (App browser + `yt-dlp` + frame sampler + swipe file + manual drop-in) | A, C |
| D7 | **A** (React + TypeScript, porting prototype tokens/motion/canvas) | B |
| D8 | **A** (Single local user, `127.0.0.1`, token for MCP + CSRF guard) | B |
| D9 | **C** (Empty guided setup + optional deletable sample workspace) | B |
| D10 | **A** (Workspace per client + global playbooks + cross-client records) | B |
| D11 | **A** (Global + per-client editable notes, provenance, injected to all agents) | B, C |
| D12 | **A** (Versioned per-format playbooks, agent/hand editable, per-client override) | B |
| D13 | **A** (Contextual panel + canvas pins + inline approvals + app-scoped sandbox) | B, C |
| D14 | **A** (Required shot plan, sheets, ffmpeg chaining, frame QA, capped retries) | B |
| D15 | **Modified order** (Pull research tools into Slice 3; split Slice 6 into 6a + 6b) | — |
