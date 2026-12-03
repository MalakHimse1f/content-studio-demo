Delegated task node:delegated-task:command%3Amcp%3A5d34ff33-2648-45a4-85f7-bfcf9416df5f%3Adelegate-task%3Ajudge-r1-sonnet (Judge round 1: Claude Sonnet) in child thread thread:delegated-task:command%3Amcp%3A5d34ff33-2648-45a4-85f7-bfcf9416df5f%3Adelegate-task%3Ajudge-r1-sonnet [completed]:
# Judge verdict, round 1

**Basis:** I read the brief and the round file in full, and lines 1–563 of the prototype spec (of 978). I did not open the prototype source. "Checked" means a web search of the cited pages today; nothing was run on the machine. My last search (Codex and Antigravity image generation) hit the Parallel free-tier rate limit. I can report that to Parallel if wanted.

## Decisions

### D1. Agent connection: **C**
- **Fit:** "Any of my agents should be able to connect with it to work", "I should be able to interact with them… in the web application", and "The agent should be able to do everything the user can do."
- **Eliminated:** A fails "any of my agents should be able to connect". B fails "interact with them, as in the demo, in the web application".
- **Add:**
  - One tool layer used by the UI, in-app agents and outside agents, with a parity test: every UI action has a tool.
  - Attribute each change to an agent.
  - Version-checked writes, so an agent can't silently overwrite an edit the user is making.
  - Show a typing indicator for outside agents only if they report activity. Otherwise show "last change by…", because the indicator must be accurate.

### D2. Agent layer: **A**
- **Fit:** "Copy it directly wherever possible."
- **Eliminated:** B brings a coding product's interface into a content tool and works against "clear, and concise". C doesn't copy T3 and gives one prompt per run, which is weak for steering, interrupting and permissions.
- **Add:**
  - Keep Effect behind a plain TypeScript interface.
  - Keep T3's MIT notices.
  - Probe each agent at startup for sign-in, models, effort levels, image tools and connectors.
- **Release risk (checked):** Anthropic's [legal page](https://code.claude.com/docs/en/legal-and-compliance) and Agent SDK overview say third-party products may not offer claude.ai login or rate limits without approval. A user signing in to the unmodified Claude Code binary is permitted. Subscription usage through the SDK [currently still draws on plan limits](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan). So drive the user's installed `claude`, never handle credentials, keep the MCP route working, and get this confirmed before the public release.

### D3. Media sources: **A, with additions**
- **Fit:** "utilize their existing AI agent subscription and harness", in a product to be released free.
- **Eliminated:** B (API keys and separate billing). C isn't contradictory, but it is scope to defer; keep a generator interface so it can be added.
- **Add:**
  - A capability registry. Claude Code and Agent SDK sessions receive claude.ai connectors (checked in the [MCP docs](https://code.claude.com/docs/en/mcp)); Codex needs its own MCP setup.
  - Don't assume Codex image generation. An [open report](https://github.com/openai/codex/issues/53870) shows it missing in app-server. Antigravity image generation is my assumption, unverified.
  - If the chosen agent can't make something, route the job to one that can, and say so.
  - A "make it elsewhere and drop the file in" path, with the prompt and references ready to copy. This covers Artlist Unlimited.

**Motion graphics: the app renders them from agent-written code, using HyperFrames behind a renderer interface.**
- Checked: [HyperFrames](https://hyperframes.heygen.com/faq) is Apache 2.0, renders locally and takes plain HTML, CSS and JS.
- It **needs Node 22.19 or newer, and this machine has 22.13**. Upgrade or bundle Node.
- Drop Remotion as the default. It is [free only for individuals and organisations of up to 3](https://www.remotion.dev/docs/license/faq), which burdens users of a free product.
- A home-grown renderer is only a fallback.
- Carousels and any image with important text should also be typeset in HTML, with generated imagery underneath.

### D4. Spending: **A, approved per batch rather than per call**
- **Fit:** "generating images costs money" (F3.5), and no media until the user sends it off (F4.1, F4.13).
- **Eliminated:** B, and the automatic-image part of C. Both make media without a click.
- **Add:**
  - One click approves a listed batch with a hard ceiling that includes a stated retry allowance.
  - A monthly budget as a second guard.
  - Show estimate against actual.
  - Label plan-allowance generation as such, and say "cost unknown" rather than inventing a number.
- **Enforcement:** with D3-A, agents call connectors directly, so a button in the UI enforces nothing. Gate paid tools in each harness's permission callback, with deny by default. If a harness can't be gated, don't let it spend in-app. Outside agents can't be gated at all; mark their uploads "generated outside the app".

### D5. Publishing: **C**
- **Fit:** the prototype's scope (F0.7, copy and download).
- **Eliminated:** A for the first version. TikTok [keeps unaudited clients' posts private and rejects tools meant only for your own team's accounts](https://developers.tiktok.com/docs/en/content-sharing-guidelines). Meta [requires app review and business verification](https://developers.facebook.com/docs/instagram-platform/overview) for apps serving accounts you don't manage. Both checked. LinkedIn not checked.
- **B vs C:** same product today. C just keeps a clean seam.
- **Add:** a record of what was actually posted (final version, caption, URL, time).

### D6. Research: **B, plus the agent's own search**
- **Fit:** "a combination of web use, image and video watching skills, transcript reading, comment reading".
- **Eliminated:** A alone can't watch video reliably or give consistent evidence. C as a requirement breaks free, subscription-based use.
- **Record for each source:**
  - URL, platform, date posted and date captured.
  - Audience size and stats, plus performance against that account's median, to separate a strong format from a big account.
  - Timestamped transcript and shot list with cut timings.
  - Key frames, on-screen text, framing, light, audio, pacing and caption.
  - Comment themes with real quotes.
- **Record for each format:** a recipe built from several examples: fixed parts, variable parts, why it works (marked as inference), what to avoid, and what is needed to produce it.
- **Integrity:** capture tools write the stats and quotes; agents can't type them. A concept links to the captures, and the app rejects missing citations.
- **Blocked or login-only sources:**
  - Try a plain fetch, then a real browser.
  - Then use an app-owned persistent browser profile where the user signs in once, in a visible window. Never ask for a password.
  - Otherwise accept a pasted screenshot or file.
  - Show "couldn't read" and never fill the gap.
- **Tool limits:** don't rely on yt-dlp for TikTok comments ([long-standing gap](https://github.com/yt-dlp/yt-dlp/issues/4012); current status not tested). Instagram often needs cookies and breaks, and [Chrome cookie extraction fails on Windows](https://techearl.com/download-instagram-reel). Add local Whisper for videos without captions. Rate-limit logged-in browsing, since accounts can be flagged.

### D7. Front end: **A**
- **Fit:** the prototype sets the quality bar, and live updates plus many states favour typed components.
- **Eliminated:** neither contradicts the experience. B is weaker for maintenance.
- **Add:** port the canvas engine as an isolated imperative module, and port the tokens and motion exactly.

### D8. Access: **A**
- **Fit:** "Local, self hosted" and "starting with me".
- **Eliminated:** B adds a login step nobody asked for.
- **Add:** Host and Origin checks, plus a session token for the web app too. Binding to 127.0.0.1 doesn't stop a malicious web page from calling the server.

### D9. First run: **A now**
- **Fit:** "moved from point A to point B clearly".
- **Eliminated:** B fills a real tool with mock research.
- **C:** acceptable later, if the sample is clearly labelled and excluded from agent context, search and duplicate checks.
- **Add:**
  - Step zero is an agent connection check.
  - Setup shows its work arriving, can be resumed, and marks each inferred claim with its source.
  - Allow "no website yet".

### D10. Clients: **A**
- **Fit:** "manage multiple projects or clients, and mark them as approved, rejected, sent".
- **Eliminated:** B risks mixing brand voice, sheets and taste between clients.
- **Keep three status fields separate:**
  - Concept: new, accepted, rejected (with reason).
  - Production: to develop, board, draft, media, done, scheduled, posted.
  - Client record: not sent, in review, sent, changes requested, approved, rejected; plus archived.
- **Records:** date, exact version, recipient, channel, note and history. They should be filterable across clients and exportable. Marking a client or project, not just a piece, should work too.

### D11. Learning: **A**
- **Fit:** "saved in a shared location that will help future agents".
- **Eliminated:** C is invisible. B leaks one client's taste into another.
- **Add:**
  - A quiet "Saved to Fernway notes · Undo · Apply to all" after each save.
  - Each note keeps the user's original words and its source.
  - Consolidate duplicates and surface conflicts.
  - Outside agents read the same notes.
  - A single rejection shouldn't become a sweeping rule.

### D12. Generation system: **A**
- **Fit:** "flexible, so that they can be changed simply by the user asking in the app".
- **Eliminated:** B contradicts that directly.
- **Add:**
  - Show the change as a plain-language diff, with scope (this piece, this client, everywhere).
  - Offer an estimated test render.
  - Stamp every asset with its playbook version and final prompt.
  - Include model-specific sections.
  - Enforce a few things in code, so an edit can't drop them: sheets passed as references, exact label text, spend gate, frame review, AI disclosure.

### D13. Conversation: **A**
- **Fit:** "interact with them, as in the demo", with feedback on the thing itself.
- **Eliminated:** B loses context. C can't carry steering, questions or an accurate typing state.
- **Add:**
  - Queue and stop controls.
  - Switching agent mid-thread hands over the context.
  - Typing dots only while real model events show thinking or writing. Show tool work and generation as separate states, and a stall or usage limit as exactly that.
- **Permissions:** yes, show them in the conversation as plain-language cards, with a global "waiting for you" marker.
- **In-app agent rights:**
  - Allowed: app tools, research tools, and files in a per-project working folder.
  - Asks first: shell commands or anything outside that folder.
  - Spending: only under D4.
  - Blocked: sending, posting, purchasing, and unrelated connectors.
- **Why this matters:** Lane's claude.ai connectors can load into SDK sessions, including ones that send email. A hostile web page or comment could try to use them. Use a strict tool allowlist.

### D14. Multi-clip video: **A, refined**
- **Fit:** "the agent must be able to plan for this".
- **Eliminated:** B.
- **Add:**
  - The shot plan appears on the video board, and the user approves keyframe stills before paying for video.
  - Pass the character, product and environment sheets to **every** shot.
  - Chain last frame to start frame for continuous action. Use deliberate cuts elsewhere, to limit drift.
  - Keep one voice and audio plan across shots.
  - Review continuity across the assembled cut as well as each clip.
  - Cap retries; after two similar failures, change the shot.
  - Keep failed takes visible and never auto-pass them.
  - UGC pieces keep the unpolished rules: no music, no end card, jump cuts.

### D15. Build order: **change it**
The proposed order has a dependency error: brand setup in slice 3 needs the research tools in slice 4.
1. Foundation, live updates, shell, workspaces.
2. Agents, app tools, permission and spend gate, capability probe, basic notes.
3. Research tools and capture records. Prove them on real TikTok, Instagram and YouTube links.
4. Brand setup, Library and sheets, playbooks.
5. Research runs, concept deck, rejection learning, catalog and duplicate prevention.
6. Board and drafts.
7. Media: estimates, images, HTML graphics, versions and comments.
8. Multi-shot video.
9. Schedule, records, check-ins.

Put a thin end-to-end path (one link → concept → draft → one asset) right after slice 3 to expose quality problems early.

## Important missing decisions
1. **Anti-slop quality gate:** a rubric and a separate critique pass on concepts, copy and media before the user sees them.
2. **Scoring honesty:** the prototype's weighted scores and reach ranges would be false precision on real data. Show evidence and confidence, and no number when the sample is thin.
3. **Duplicate prevention:** what counts as a repeat (topic, angle, hook, format), checked by the app at concept creation.
4. **Long jobs:** queueing, resume after restart, and never charging twice on retry.
5. **Concurrent edits:** undo and conflicts between the user and several agents.
6. **Storage:** where media lives, backup and export.
7. **Disclosure and rights:** AI presenter and testimonial labels, music and font licences, and use of downloaded reference media (study it; don't reuse it).
8. **Video editor scope:** how much of the prototype's timeline ships in version one.
9. **Public release:** installer, Mac and Windows support, dependencies and platform terms.

## Three biggest risks
1. **Slop:** generic concepts backed by thin evidence, and media with warped products, drifting faces, bad text or over-polished "UGC". Counter with captured evidence, the quality gate, sheets on every call, typeset text and frame review.
2. **Confusion:** a canvas, chat, comments, permissions and three agents with unequal abilities, plus indicators that lie. Counter with one clear next action per stage, capability-aware choices and event-driven status.
3. **Hollow research:** blocked platforms, so the agent works from search snippets and fills gaps. Counter with app-enforced citations, visible coverage ("read 6 of 20; 3 blocked") and a test that recreates a known format and compares it side by side.

## Summary

| ID | Pick | Eliminated |
|---|---|---|
| D1 | C | A, B |
| D2 | A | B, C |
| D3 | A + capability routing and manual drop-in; HyperFrames renderer | B (C deferred; Remotion not the default) |
| D4 | A, per batch with a hard ceiling | B, C |
| D5 | C | A (for the first version) |
| D6 | B + agent search | A, C (as requirements) |
| D7 | A | B (weaker, not contradictory) |
| D8 | A + Host/Origin checks and UI token | B |
| D9 | A (labelled sample later) | B |
| D10 | A, three status fields | B |
| D11 | A | B, C |
| D12 | A + enforced guardrails | B |
| D13 | A, permissions inline | B, C |
| D14 | A, refined | B |
| D15 | Reorder: research before brand setup | The proposed order as written |