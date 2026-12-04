# CS-018: skills and tools for the brand page's AI research

Research by Claude, 2026-12-04. Read only: no code changed, nothing signed up for, no paid keys used. The probes in section 6 were run on this Mac today, without any of Lane's keys.

Prices and free tiers come from vendor pages or third-party pages found today. Where sources disagree, both figures are given. Check the vendor page before paying.

## 1. What matters most

1. **The agents can't reach most outside tools today.** The Claude driver loads no skills and no user settings (`settingSources: []`), gets a fixed tool list with no `Skill` tool, and has to ask the person before every `Bash` command. Codex runs with plugins and apps switched off, and its shell is sandboxed and asks first. Antigravity gets only the studio's MCP server. So a skill, CLI or outside MCP server added the usual way either won't load or will ask the person on every call. That breaks the "no manual work" goal.
2. **So the reliable route is the studio's own MCP tools.** Anything run on the server (yt-dlp, instaloader, a page fetch, an API with a key the studio holds) shows up as a studio tool for all three agents, is allowed without asking, and records where each number came from. The know-how (how to find competitors and creators) can go in the task texts, the MCP instructions or a playbook. A skill folder is only a second channel.
3. **The biggest gaps are Instagram, TikTok follower counts, X, Facebook and Threads.** YouTube, TikTok post lists and LinkedIn company pages work today. Several free fixes worked in today's probes: TikTok exact follower counts from the profile page's own data, Instagram follower counts from instaloader without signing in, Instagram rounded counts from the link-preview tags, and X counts from a free public proxy.
4. **Lane has done this before.** For Freeze-Frame (Session AI, LinkedIn), Lane's agents researched skills and tools (`~/Documents/Freeze-Frame-Productions-site/research/linkedin/skills-and-tools.md`, `idea-sourcing.md`, `scouts/`). The marketing-site prospect pipeline holds a creator database (50k followers and up, follower counts read off each creator's own profile with a date). No scraper was installed in any project. The past tools were web search, yt-dlp with the `watch` skill, and reading profiles directly. ScrapeCreators, Apify and last30days were evaluated but not adopted.
5. **ScrapeCreators is the one paid key that would cover most gaps at once.** It reads profiles, posts and search on Instagram, TikTok, YouTube, X, Threads, Facebook and LinkedIn, with an official MCP server, CLI and agent skill. It has free starting credits (100 to 10,000 depending on the source). It is the best single candidate to test once Lane is willing to add a key.

## 2. What exists in the app now

### How each agent is launched

| | Claude (`server/src/agents/claude.ts`) | Codex (`server/src/agents/codex.ts`) | Antigravity (`server/src/agents/acp.ts`) |
|---|---|---|---|
| Runs as | Claude Agent SDK over the installed `claude` (2.1.336), on Lane's sign-in | `codex app-server --disable apps --disable plugins` (codex-cli 0.174.0), on Lane's ChatGPT sign-in | Antigravity ACP runtime (`agy` or T3 Code's managed copy) |
| Working folder | `~/Library/Application Support/ContentStudio/work/<workspace>/<place>` (not a git repo) | same | same |
| Skills read | **None.** `settingSources: []`, and `tools` is a fixed list without `Skill`. `~/.claude/skills` is not loaded. | Codex reads user skills from `~/.agents/skills` (and older `~/.codex/skills`) and `.agents/skills` from the working folder up to a repo root. Nothing turns skills off in the launch, so Lane's user skills probably load. Not verified in a studio run. | Unknown under ACP. Antigravity docs give `.agents/skills` in the workspace and `~/.gemini/antigravity/skills` (paths disagree between sources). |
| MCP servers | The studio's server over HTTP. When the person switches a connector on under Agents, Claude's own MCP config (`~/.claude.json`, claude.ai connectors) is let through (`strictMcpConfig: false`) and gated by `permission()`. | The studio's server. Lane's own `mcp_servers` from `~/.codex/config.toml` are set to off unless switched on as a connector, then they ask per call (`default_tools_approval_mode: 'prompt'`). | Only the studio's server, through `server/src/mcp/bridge.ts` over stdio. The probe reports no connectors. |
| Web | `WebSearch`, `WebFetch` allowed without asking | `web_search: 'live'` | its own `search_web`, `read_url_content` |
| Shell and CLIs on PATH | `Bash` asks the person every time ("Run a command on this computer") | sandbox `workspace-write`, approval `on-request`. Network from the shell is normally off in this sandbox, so a CLI that fetches will ask or fail. | asks unless the call is a read or search inside the folder |
| Outside tool cost rule | `paid.ts` judges by tool name: names with get/list/search/read are free, generate/render are paid, others ask. Apify's `call-actor` or a ScrapeCreators tool with an unclear name would ask every time. | same | same |

On PATH today: `yt-dlp` 2026.08.19, `ffmpeg`, `python3` 3.14, `uv`/`uvx`, `node`, `npx`, `deno`, `gh`, `jq`, Chrome (used by the studio browser, `puppeteer-core`). Not installed: gallery-dl, instaloader (it runs with `uvx instaloader`), apify, any search CLI. Note: `timeout` is not on PATH.

### Ways to give an agent a new capability, best first

1. **A studio MCP tool** (an op in `server/src/ops/research.ts`, run on the server). Works for all three agents, no permission prompt, keys stay in the studio, results recorded with source and time. This is how yt-dlp and the browser are already used.
2. **Know-how in words**: the task text in `web/src/lib/tasks.ts`, `INSTRUCTIONS` in `server/src/mcp/instructions.ts`, or a playbook read with `playbook_get`. Works for all three. Best place for query patterns and checklists.
3. **A skill folder.** Codex and maybe Antigravity would pick up `.agents/skills/<name>/SKILL.md` in the working folder or `~/.agents/skills`. Claude needs a code change: pass `plugins: [{ type: 'local', path }]` (or a `user`/`project` setting source), set `skills`, and add `'Skill'` to `tools`. A skill that runs scripts still hits the Bash prompt.
4. **An outside MCP server as a connector.** Works for Claude and Codex once the person switches it on under Agents. Not for Antigravity. Tool names decide whether each call asks.
5. **A CLI the agent runs itself.** Asks every call in Claude and Codex. Use only by wrapping it in a studio tool (route 1).

### Studio research tools today

| Tool | What it does | Limits |
|---|---|---|
| `videos_search` | YouTube search through yt-dlp (`ytsearchN:`), titles, channels, views | YouTube only. No date filter. |
| `account_scan` | Recent posts with views and "times usual" for YouTube and TikTok (yt-dlp `--flat-playlist`), and LinkedIn company or showcase pages (studio browser, schema.org data, reactions) | Throws for Instagram, X, Facebook, Threads, LinkedIn people. TikTok listing returns no follower count (probe: `channel_follower_count` null). YouTube listing defaults to `/shorts` and the flat list has no dates (probe: `timestamp` null), so posting rate can't be worked out from it. |
| `capture_url` | Reads one post or page: numbers, caption, transcript, comments, frames, cuts (yt-dlp for video, studio browser for pages) | Instagram works only for single reels or posts where yt-dlp can read them without signing in. LinkedIn person profiles need sign-in. |
| `capture_frames`, `capture_analyze`, `capture_text`, `capture_own`, `capture_import` | Look at a source, save a breakdown, paste words, mark own posts, bring in a file | Fine |
| `browser_signin` | The person signs in once in the studio's own Chrome profile; cookies are then used by yt-dlp and the browser | Only LinkedIn cookies are wired into page reads today (`browser.ts` line 242) |
| Agent's own web search | Claude WebSearch, Codex live search, Antigravity search_web | Finds links; quality depends on the queries |

### Each slice today

| Slice | Task text | Uses today | Can't read today |
|---|---|---|---|
| 1. Find competitors | `findCompetitors` | own web search, `account_scan`, `capture_url`, `peer_save` | Instagram, X, Facebook accounts; TikTok follower counts; no guidance on how to search, so results depend on the model |
| 2. Find creators | `findCreators` | own web search, `videos_search` (YouTube), `account_scan`, `capture_url` | no TikTok or Instagram search, no creator database, no audience-overlap check |
| 3. Read latest posts | `readPeer` | `account_scan`, `capture_url`, `capture_frames`, `capture_analyze` | Instagram profiles (yt-dlp `instagram:user` fails, probe below), X, Facebook, Threads, LinkedIn people; YouTube post dates |
| 4. Find accounts, check followers | `findAccounts`, `checkNumbers` | web fetch or `capture_url` of the site, `account_scan` audience | Instagram, TikTok, X, Facebook counts; social links drawn by script may be missed by a plain fetch |
| 5. Read the website | `readSite` | `WebFetch`/`capture_url` page read, web search | one page at a time; no crawl of about, product, FAQ, pricing pages |
| 6. Learn voice | `learnVoice` | `captures_list`, `capture_get`, `account_scan`, `capture_url`, `capture_own` | Instagram captions, X posts, LinkedIn person post list; spoken voice needs transcription installed |
| 7. Draft strategy | `draftPlan` | everything above, `strategy_draft` | depends on slices 1 to 6 |
| Generate ideas (CS-017) | `findSources`, `learnFormat` | `videos_search`, `account_scan` outliers | no search by niche on TikTok, Instagram, LinkedIn, X, Threads; no split by post type |

## 3. What Lane already has

| Where | What | Use for CS-018 |
|---|---|---|
| `~/.claude/skills/watch`, `~/.codex/skills/claude-video` (bradautomates/claude-video) | yt-dlp plus ffmpeg plus captions or Whisper for any yt-dlp URL | Same job as `capture_url`; nothing new |
| `~/.claude/skills/humanizer`, `~/.agents/skills/humanizer` | Writing cleanup | Already in the studio as a playbook |
| Synced Anthropic skills: `deep-research`, `chrome-browser` (Claude in Chrome), `built-in-browser` | Multi-source research; driving Lane's real signed-in Chrome | Claude in Chrome can read Instagram while Lane is signed in. Works only in Claude apps, not in the studio's SDK run. |
| Claude plugins installed: `chrome-devtools-mcp`, `playwright` | Browser MCP servers | Could be switched on as connectors for Claude; each call asks |
| `~/Documents/Freeze-Frame-Productions-site/research/linkedin/skills-and-tools.md` and `idea-sourcing.md` (2026-11-26) | Earlier evaluation: last30days (Adopt, minus ScrapeCreators, cookies, publishing), anthropics/knowledge-work-plugins `marketing/competitive-brief` (Adapt), BrianRWagner `competitor-intel-brief` and `content-idea-generator`, coreyhaines31/marketingskills `customer-research` and `content-strategy`, charlie947 `content-matrix` and `niche-research`, sergebulaev/linkedin-skills (Adapt, remove Apify), AuthoredUp MCP for LinkedIn analytics, SparkToro MCP ($150 a month), Apify LinkedIn scrapers (Skip) | Reuse the method skills; the verdicts on scraping were about LinkedIn client accounts |
| `.../research/linkedin/scouts/sourcing/` (2026-11-27) | Tested in practice: Shopify Community JSON, trade RSS, YouTube through yt-dlp and `watch`, Hacker News Algolia API all worked free. Reddit public JSON and RSS were blocked (403, 429). Web search for LinkedIn posts gave stale results with no reactions. last30days was cloned but not run (123k lines of Python, Reddit path blocked). | Shows what works without keys on this network |
| `~/Documents/marketing-site/docs/prospect-pipeline.md` | Creator database for 50k-plus creators. Rule: follower count only from the creator's own profile, with the date; "YouTube and TikTok print their counts publicly, Instagram does not without signing in." | Same rule the studio needs. Method was web search plus reading each profile. |
| `~/Documents/Codex/2026-10-02/.../research/Media-Workflows.md` | Earlier study: discovery, access and analysis are separate jobs; yt-dlp marks Instagram profile listing and TikTok hashtag search broken; TikTok Research API is closed to commercial users; Meta API is not an open public feed | Same conclusions hold today |
| MCP servers in `~/.claude.json` and `~/.codex/config.toml` | idea-reality, supabase, notion, docket, krea, mobbin, postman, netlify, filesystem, memory, elevenlabs and others | None read social accounts or search for brands |

Nothing in Lane's projects or past sessions installed Apify, ScrapeCreators, instaloader, gallery-dl, Exa, Tavily or Modash. The ScrapeCreators and Apify mentions come from reading other skills' docs.

## 4. Candidates

Each entry: slices served, what it returns, cost, auth, install per driver, reliability and terms risk, and whether it can be tried now on this Mac without Lane's keys. Slice numbers: 1 competitors, 2 creators, 3 latest posts, 4 accounts and counts, 5 website, 6 voice, 7 strategy, I ideas.

"Studio tool" under install means: wrap it as a server-side op in the studio so all three agents get it with no prompt.

### 4.1 Free readers that work without keys (probed today)

**yt-dlp (already used)**
- Slices: 2, 3, 4, 6, I. Returns: YouTube and TikTok post lists with views and durations; YouTube channel follower count; single videos with stats, captions, comments.
- Cost: free. Auth: none (cookies optional). Install: already a studio tool.
- Reliability: high for YouTube, good for TikTok lists. TikTok follower count missing. YouTube flat lists lack dates. Instagram profile listing broken. Terms: downloading is against YouTube and TikTok terms in principle; reading metadata is low risk at this volume.
- Try now: yes, installed.

**TikTok profile page data (the page's own JSON)**
- Slices: 1, 2, 4. Returns: exact `followerCount`, likes, video count from `statsV2` in the profile HTML.
- Cost: free. Auth: none. Install: studio tool (one fetch and a regex), or add to `account_scan` so TikTok gets an audience.
- Reliability: worked today (Liquid Death 7,307,785). TikTok changes page structure now and then. Terms: scraping is against TikTok terms; one page per account is low volume.
- Try now: yes.

**instaloader** (Python CLI, 13k stars, maintained)
- Slices: 3, 4, 6. Returns: Instagram profile (exact followers, bio, external link); posts with likes, comments, captions, dates when allowed.
- Cost: free. Auth: none for the profile; posts usually need a signed-in session (anonymous post listing stalled for 3 minutes today, likely the 401 "please wait" limit).
- Install: studio tool running `uvx instaloader` or the Python module, with the studio browser's Instagram cookies when the person has signed in.
- Reliability: profile counts good; post lists fragile without sign-in. Terms: against Instagram terms; signed-in scraping can get the account limited. Use a separate account, low volume.
- Try now: yes for profiles (`uvx instaloader --no-posts liquiddeath` gave 6,878,569 followers).

**Instagram link-preview tags**
- Slices: 4, and checking a competitor exists. Returns: rounded followers, following and post count (for example "7M Followers, 1,767 Following, 1,060 Posts") from `og:description` when fetched with a link-preview user agent.
- Cost: free. Auth: none. Install: studio tool.
- Reliability: worked today; numbers are rounded so must be saved as read ("7M"). Terms: low risk.
- Try now: yes.

**Instagram `web_profile_info` endpoint**
- Returned 404 here today. Many Apify actors still use it from rotating IPs. Not worth building on.

**YouTube channel RSS feed** (`youtube.com/feeds/videos.xml?channel_id=...`)
- Slices: 3, 7, I. Returns: last 15 uploads with publish dates and view counts.
- Cost: free. Auth: none. Install: studio tool or inside `account_scan` to fill dates and posting rate.
- Reliability: high, official. Try now: yes (worked today).

**X counts through api.fxtwitter.com**
- Slices: 4, some of 1. Returns: followers and post count for a handle (LiquidDeath: 52,986 followers, 2,017 posts).
- Cost: free. Auth: none. Install: studio tool.
- Reliability: a third-party community proxy; can disappear. Terms: grey. Good for "check follower counts", not for post reading.
- Try now: yes.

**Studio browser, extended**
- Slices: 3, 4, 5, 6. Returns: rendered pages, links, schema.org data, screenshots; with the person's one-time sign-in, Instagram and LinkedIn person pages.
- Cost: free. Auth: optional sign-in once per site (the person does it once in `browser_signin`).
- Install: already in the studio; would need Instagram support (read the profile grid or intercept its JSON responses, reuse cookies for instaloader and yt-dlp).
- Reliability: medium; layouts change. Terms: automated reading of a signed-in session is against Instagram and LinkedIn terms; account risk.
- Try now: yes for public pages.

**Jina Reader (`r.jina.ai/<url>`)**
- Slices: 5. Returns: a page as clean Markdown. Cost: free basic use; key raises limits. Auth: none.
- Install: the agent's own fetch already can; or a studio tool. Reliability: good. Try now: yes (worked today on liquiddeath.com).

**Exa hosted MCP, keyless** (`https://mcp.exa.ai/mcp`)
- Slices: 1, 2, 5, I. Returns: semantic web search (`web_search_exa`) and page fetch (`web_fetch_exa`). With a key the open-source server adds company research, LinkedIn search and `competitor_finder`.
- Cost: free keyless with a daily limit; $10 starting credit with an account. Auth: none for keyless.
- Install: Claude connector (`claude mcp add --transport http exa https://mcp.exa.ai/mcp`), Codex `[mcp_servers.exa] url = ...`, Antigravity not reachable; or call it from a studio tool. Tool names contain "search" and "fetch", so the studio treats them as free.
- Reliability: good results for "brands like X" queries today (returned BevNET, The Drum and "12 Brands Like Liquid Death" lists). Terms: fine.
- Try now: yes.

**Hacker News Algolia API, Shopify Community JSON, trade RSS** (Lane's scouts tested these)
- Slices: I, 7. Returns: what a niche is talking about, with points or views. Free, no key. Only for some niches.

### 4.2 Paid or keyed social data services

**ScrapeCreators** (scrapecreators.com)
- Slices: 1, 2, 3, 4, 6, I. Returns: profiles, recent posts, reels, comments, search (TikTok keyword and user search, "popular creators", Instagram, YouTube), ad libraries, across TikTok, Instagram, YouTube, X, Threads, Facebook, LinkedIn and more (110 endpoints listed).
- Cost: credits, 1 request = 1 credit, cached results free. Free start: 100 (plus up to 1,200 more), 1,000, or 10,000 depending on the source; paid from about $47 a month (third party).
- Auth: API key. Install: official MCP server (`@scrape-creators/mcp`), CLI, and agent skill (`npx skills add scrapecreators/agent-skills --skill scrapecreators-api`). For the studio: a studio tool calling its REST API with the key, or a connector for Claude and Codex.
- Reliability: used as the TikTok, Instagram, Threads and LinkedIn source by last30days (75k stars). Terms: a third-party scraper; the risk sits with the vendor, but results are still scraped data.
- Try now: no (needs a key).

**Apify** (actors plus hosted MCP at `mcp.apify.com`)
- Slices: 1, 2, 3, 4, 6, I. Returns: anything an actor scrapes: Instagram profile, posts, hashtag and search scrapers; TikTok profile, hashtag, search, trending creators; Threads; Facebook ads; "Influencer Discovery Agent".
- Cost: free plan with a small monthly usage credit (about $5, check); official Instagram Scraper about $2.30 per 1,000 results, TikTok from $1.70 per 1,000 (third party).
- Auth: API token. Install: hosted MCP (`mcp.apify.com?tools=<actor>`) as a connector, or a studio tool calling the REST API. Its generic `call-actor` name would make the studio ask every call; a studio wrapper avoids that.
- Reliability: high for the official actors; community actors vary. Terms: scraping; vendor carries it.
- Try now: no.

**Bright Data MCP**
- Slices: 1, 3, 4, 5, I. Returns: search, page unlocking, and 60-plus structured scrapers (Instagram, TikTok, LinkedIn, X, YouTube, Facebook).
- Cost: free 5,000 requests a month for search and page scraping; whether the social scrapers are in the free tier is unclear (sources disagree). Auth: API token. Install: `npx @brightdata/mcp` as a connector, or studio tool.
- Try now: no.

**EnsembleData**
- Slices: 2, 3, 4, I. Returns: TikTok, Instagram, YouTube, Threads, Reddit, Twitch, X, Snapchat data. Cost: free 50 units a day with no time limit (no card); paid from about $100 a month. Auth: key. Try now: no.

**SocialCrawl, TikAPI, Xpoz and similar**
- SocialCrawl: free 100 credits, then from £15. TikAPI: TikTok only, from $29 a month after a 5-day trial. Lower priority than ScrapeCreators and Apify.

**X API (official)**
- Slices: 3, 4, 6. Pay per use since February 2026. Key needed. Exact user lookup price not found. Only worth it if X matters for the sample brands.

**twscrape, Scweet** (open source X readers)
- Need X accounts or cookies; against X terms; break when X changes its code. Skip.

### 4.3 Official platform APIs

**YouTube Data API v3**
- Slices: 2, 3, 4, I. Returns: search with `publishedAfter`, `order=viewCount`, region, duration filters; channel statistics (`subscriberCount`); video statistics.
- Cost: free, 10,000 units a day; `search.list` costs 100 units (100 searches a day), `channels.list` and `videos.list` 1 unit. Auth: a Google API key (no OAuth). Install: studio tool. Reliability: high, official. Terms: clean.
- Try now: no key here. Best official upgrade for creator search and "recent outliers per niche" on YouTube.

**Instagram Graph API, Business Discovery**
- Slices: 1, 3, 4. Returns: another business or creator account's `followers_count`, `media_count`, and its media with like, comment and view counts.
- Cost: free. Auth: a Meta app plus an Instagram professional account and a token (Lane's or the client's). Personal accounts are not readable. Install: studio tool. Reliability: high, official. Terms: clean.
- Try now: no. The clean, long-term route for Instagram numbers.

**Threads API**
- Keyword and topic search (needs `threads_keyword_search` approval) and profile lookup (no follower counts). Slices: I. Needs a Meta app. Later.

**Meta Ad Library**
- API covers political ads and ads shown in the EU only. The website shows all commercial ads without login. Slices: 1 (who is advertising in a category), I (proven ad angles). Read the website with the studio browser; skip the API.

**TikTok Research API, Commercial Content API**: closed to commercial users. **TikTok Creator Marketplace (TikTok One) API**: partners only. **TikTok Creative Center** (top ads, trending creators, hashtags): public website, no API; useful through the browser. **LinkedIn APIs**: need an approved app; only your own pages' analytics.

### 4.4 Search APIs (for discovery)

| Service | Cost | Auth | Note |
|---|---|---|---|
| Agents' own search (Claude WebSearch, Codex web search, Antigravity) | free in the subscription | none | Already there. The query patterns in section 5 matter more than switching engines. |
| Exa | keyless free hosted MCP; $10 start credit | none or key | Semantic "brands like X" search worked today. Best extra search to test. |
| Tavily | 1,000 credits a month free | key | Search plus extract; MCP exists |
| Firecrawl | 1,000 credits a month free | key | Search, scrape, crawl and map a site; MCP exists. Good for slice 5. |
| Brave Search API | about $5 of credit a month (about 1,000 queries), card needed | key | Free tier replaced by credits in Feb 2026 |
| Perplexity (Sonar, Search API) | Search API $5 per 1,000; Sonar models changing | key | Cited answers; optional |
| SerpAPI | free tier (250 a month reported, not verified) | key | Google results including "People also search for" and autocomplete, useful for "brand vs" patterns |

### 4.5 Influencer databases

| Service | Returns | Cost | Fit |
|---|---|---|---|
| Modash | 250M+ creators, discovery filters, lookalikes (0.025 credits each), audience data; MCP for data in your account | Discovery API from $16,200 a year; Raw API from $10,000 a year; app plans from $120 to $299 a month (sources differ) | Best quality for slice 2, far too expensive for now |
| HypeAuditor | Discovery, audience quality, AI search, lookalikes | $200 to $299 a month, API add-on, $30k a year reported | Same |
| Upfluence, Phyllo/InsightIQ, IQFluence, influencers.club | Discovery and creator data APIs | custom, from about $199 a month | Same |
| SparkToro | What an audience reads, watches and follows (creators, podcasts, sites) | $150 a month, MCP included | Good for "creators whose audience overlaps" (slice 2) and strategy; Lane already marked it "adopt later" |
| Social Blade | Follower history and rankings | API price not found; site returned 403 to a plain fetch today | Skip |

### 4.6 Agent skills (method, mostly)

| Skill | What it does | Slices | Needs | Verdict |
|---|---|---|---|---|
| anthropics/knowledge-work-plugins `marketing/competitive-brief` | Competitor profiles, messaging matrix, topic and format gaps, actions; web research only | 1, 7 | nothing | Adapt its checklist into the task text |
| BrianRWagner/ai-marketing-claude-code-skills `competitor-intel-brief` | One competitor teardown, every claim sourced or tagged missing | 1, 3 | nothing | Borrow the "missing data" rule (the studio already has it) |
| coreyhaines31/marketingskills `competitors` / `competitor-alternatives` | "Alternatives to" and "X vs Y" research, review mining on G2, Capterra, TrustRadius | 1 | nothing | Borrow the query patterns |
| coreyhaines31/marketingskills `customer-research`, `content-strategy`, `social-content` | Voice of customer, pillars, scoring | 6, 7, I | nothing | Adopt the method for draftPlan and ideas |
| gooseworks-ai/goose-skills `tiktok-influencer-finder`, `find-influencers`, `influencer-prospecting` | Finds TikTok creators through Apify's Influencer Discovery Agent; scores fit, content, engagement quality, brand safety | 2 | Apify token or GooseWorks key | Test once an Apify token exists; borrow the scoring now |
| lemonhall/influencer-marketing-claude-skills | `niche-researcher`, `influencer-discovery` (IMPACT method) | 2 | nothing | Read for prompts |
| scrapecreators/agent-skills `scrapecreators-api` | Teaches an agent the 110 endpoints | 1, 2, 3, 4, 6, I | ScrapeCreators key | Use with the key |
| mvanhorn/last30days-skill | Last-30-days research across Reddit, HN, YouTube, X, TikTok, Instagram, web; ranks by engagement | I, 7 | free core; ScrapeCreators for TikTok and Instagram | Lane rated Adopt but did not run it (Reddit blocked here, large codebase). Borrow its engagement ranking. |
| charlie947/social-media-skills `niche-research`, `content-matrix` | Stories of the week with attention signals; pillar by format grid | I, 7 | logged-in feeds for niche-research | Borrow the output tables |
| sergebulaev/linkedin-skills | Voice profile, hook library, post audit | 6 | Apify optional | Borrow the voice profile questions |
| BrianRWagner `content-idea-generator` | Six idea frameworks, freshness search, fluff filter | I | nothing | Borrow for CS-017 |

### 4.7 Browser MCP servers

| Server | Note |
|---|---|
| Playwright MCP, Chrome DevTools MCP (both installed as Claude plugins) | Can drive a browser with a persistent profile. Each call asks in the studio. Duplicates the studio browser. |
| Claude in Chrome | Lane's real signed-in Chrome. Only in Claude apps, not in the SDK run. Good for Lane's own manual checks. |
| stickerdaniel/linkedin-mcp-server | Drives a signed-in LinkedIn session. Lane already rated Skip (account risk). |

## 5. Query patterns and methods that find the right accounts

These cost nothing and belong in the task texts or a "research" playbook. They are what a person does by hand.

### Finding competitors

1. Start from what the brand sells and to whom (the facts from slice 5), not from its name alone.
2. Run several kinds of search, then keep brands that show up in more than one:
   - `"<brand> vs"` and `"<brand> alternatives"` (what people compare it with)
   - `"brands like <brand>"`, `"<brand> competitors"`, listicles such as "12 brands like Liquid Death" (Exa did well here)
   - category plus buyer: `"best <product> for <audience> <year>"`
   - review sites: G2, Capterra, TrustRadius alternatives pages (software); Amazon "compare with similar items" and category best sellers (products); Google Maps and Yelp for local businesses in the same city
   - who advertises in the category: Meta Ad Library website (search the category word, country, All ads), TikTok Creative Center top ads
   - trade press and funding news (BevNET, Retail Dive, TechCrunch) for new entrants
3. Check each candidate before saving: it sells to the same buyer at a similar price, it has at least one active account (a post in the last 60 days), and its handle is the official one (linked from its own website). Drop marketplaces, publishers and giant conglomerates unless the brand competes with them directly.
4. Mix: one direct, one bigger, one smaller but fast-growing usually gives the most useful contrast.

### Finding creators

1. Define the audience first (from facts and the brand's own followers), then search by topic, not by "influencer".
2. Patterns:
   - YouTube search by niche keywords, recent and sorted by views (today `videos_search`; better with the YouTube Data API `publishedAfter` and `order=viewCount`)
   - `site:tiktok.com/@ <niche>` and `site:instagram.com <niche> creator` web searches; TikTok and Instagram hashtag pages for the niche
   - "best <niche> creators", "<niche> YouTubers to follow" lists, newsletter and podcast guest lists
   - who competitors already work with: "paid partnership with <competitor>", competitor tags and collabs, creators commenting on competitors' top posts
   - lookalikes: once one good creator is found, search "creators like <handle>", and check who they collaborate with or mention
   - adjacent niches the audience also follows (a meal brand looking at fitness creators)
3. Qualify on evidence: independent (not a brand or media account), posted in the last 30 days, recent posts get views well above what is usual for them, audience fit stated with a reason, size band set by the brand (micro 10k to 100k is often the useful range). Follower counts only as read from their own profile, with the date (the marketing-site rule).

### Reading posts and checking numbers

- Always pair a post's number with what is usual for that account (the studio's "times usual"). Outliers teach more.
- Prefer exact counts (TikTok `statsV2`, instaloader, YouTube channel data) and save rounded ones as shown ("7M").
- Say where and when each number was read.

### Generate ideas per post type

| Post type | Where recent outliers can be found | Free now | With a key |
|---|---|---|---|
| Long video | YouTube search by niche, filter by duration over 8 minutes, compare with channel median | yt-dlp search, RSS feed for dates | YouTube Data API `videoDuration=long`, `publishedAfter` |
| Short video | YouTube Shorts, TikTok accounts found by search, `account_scan` outliers | yt-dlp | ScrapeCreators or Apify TikTok keyword and hashtag search; YouTube API `videoDuration=short` |
| Carousel and image | Instagram accounts and hashtags, LinkedIn document posts | instaloader profile only; web search for post links | ScrapeCreators or Apify Instagram hashtag and profile posts (likes, type) |
| Text | LinkedIn posts (Exa or web search for `linkedin.com/posts` plus reactions read by the studio browser), X, Threads, Reddit, Hacker News | Exa keyless, HN Algolia | ScrapeCreators X, Threads, LinkedIn; Threads keyword search API |

## 6. Probes run today on this Mac (no keys)

| Probe | Result |
|---|---|
| `yt-dlp -J --flat-playlist https://www.tiktok.com/@liquiddeath` | Posts with views and dates; `channel_follower_count` null |
| `yt-dlp -J --flat-playlist https://www.youtube.com/@mkbhd/videos` | Followers 21,500,000; views per video; `timestamp` null |
| `yt-dlp https://www.instagram.com/liquiddeath/` | `ERROR: [instagram:user] liquiddeath: Unable to extract data` |
| TikTok profile HTML, `statsV2` | `followerCount` 7,307,785, `videoCount` 343 |
| Instagram `web_profile_info` with app id header | HTTP 404 |
| Instagram page with a link-preview user agent | "7M Followers, 1,767 Following, 1,060 Posts" |
| `uvx instaloader --no-posts liquiddeath` | Exact followers 6,878,569. Listing 3 posts stalled for over 3 minutes and was stopped. |
| YouTube channel RSS | Publish dates and view counts for the latest uploads |
| `api.fxtwitter.com/LiquidDeath` | 52,986 followers, 2,017 posts |
| Threads and Facebook page tags | Nothing usable |
| Social Blade | HTTP 403 |
| Jina Reader on liquiddeath.com | Clean Markdown of the page |
| Exa keyless MCP, `web_search_exa` "canned water brands competing with Liquid Death" | Five relevant results including competitor round-ups |

## 7. Ranking: what to test first, per slice

Each slice's first test should be the free, no-key combination, run in the app with Claude and Codex on every sample brand. Paid keys come in only where the free route can't do the job.

### 1. Find competitors
1. **Query-pattern checklist in `findCompetitors` (section 5) plus the existing tools.** Free, works for all three agents now, and fixes the main cause of bad results: unguided searching.
2. **Studio `profile_stats` tool** (TikTok `statsV2`, YouTube channel data, Instagram via instaloader or preview tags, X via fxtwitter, LinkedIn page). Lets the agent confirm a candidate is active and save real follower counts on any platform. Free, all tested today.
3. **Exa (keyless MCP, or called from a studio tool).** Semantic "brands like X" search found competitor round-ups today. Free.
4. **Meta Ad Library and TikTok Creative Center websites through the studio browser.** Shows who actually spends in the category. Free.
5. **ScrapeCreators** for Instagram and TikTok post reads once a key is allowed. One key covers the remaining gaps.

### 2. Find creators
1. **Creator query patterns and qualifying rules in `findCreators`** (topic search, competitor collabs, lookalikes, size band, active in 30 days). Free, immediate.
2. **`profile_stats` studio tool** (same as above) so TikTok and Instagram creators get real counts. Free.
3. **YouTube Data API key in a studio tool** (search by niche, recent, by views, by duration, with subscriber counts). Free key, official, reliable.
4. **ScrapeCreators TikTok keyword and user search, or Apify TikTok search with goose-skills' scoring.** The only practical way to search TikTok and Instagram by niche. Paid key.
5. **SparkToro** for "who this audience follows". Paid ($150 a month), later.

### 3. Read a competitor or creator's latest posts
1. **Fix the free gaps in `account_scan`:** YouTube dates from the RSS feed (posting rate), TikTok followers from `statsV2`. Free.
2. **Instagram through the studio: instaloader for the profile, and posts using the studio browser's Instagram cookies after a one-time sign-in.** Free, but account risk and fragile.
3. **ScrapeCreators** (Instagram posts and reels, X, Threads, Facebook, LinkedIn people). One paid key, broadest coverage.
4. **Apify official Instagram and TikTok scrapers** as the second paid option.
5. **Instagram Business Discovery API** with a professional account token. Official and exact; needs a Meta app.

### 4. Find a brand's accounts from its website, and check follower counts
1. **Read the rendered site with the studio browser:** all `a[href]` to social domains plus schema.org `sameAs`, from the home page footer and contact page. Free; fixes links drawn by script.
2. **`profile_stats` studio tool** for counts on TikTok, Instagram, X, YouTube, LinkedIn. Free, tested.
3. **instaloader** as the exact Instagram count (rounded preview tag as fallback, saved as shown). Free.
4. **ScrapeCreators profile endpoints** where the free routes fail (Facebook, Threads). Paid.
5. **Instagram Business Discovery API** for the long run. Official.

### 5. Read the website into the facts agents know
1. **Multi-page read:** home, about, products or services, pricing, FAQ, contact, found from the sitemap and navigation, with the studio browser. Free; one rule in `readSite`.
2. **Jina Reader** as a fallback for clean text. Free, tested.
3. **Exa `web_fetch_exa`** keyless, plus a web search for outside facts (press, reviews) clearly marked as not from the site. Free.
4. **Firecrawl map and crawl** (1,000 credits a month free) if sites are large or heavy on scripts. Free key.
5. **marketingskills product-marketing-context method** for which facts to pull (who it is for, problem, offer, proof, prices, places). Free.

### 6. Learn an account's voice
1. **Existing tools plus transcription installed** (`transcription_install`), so spoken video voice is read, not only captions. Free.
2. **LinkedIn person posts found with Exa or web search** (`site:linkedin.com/posts/<slug>`), each read with `capture_url`. Free.
3. **Instagram captions** through instaloader or the signed-in studio browser. Free, account risk.
4. **ScrapeCreators** for X, Instagram and LinkedIn post lists. Paid.
5. **Voice-profile questions from sergebulaev/linkedin-skills and the humanizer playbook** for what to write down. Free method.

### 7. Draft the strategy
1. **Slices 1 to 6 working**; the strategy is only as good as the peers and numbers it reads.
2. **marketingskills `content-strategy` method** (pillars, buyer stage, 60/30/10 mix, scoring) folded into `draftPlan`. Free.
3. **Real cadence numbers from peers** (YouTube RSS dates, TikTok timestamps, Instagram post counts) so cadence lines cite read numbers. Free.
4. **anthropics `competitive-brief` gap table** (topics and formats competitors leave open). Free.
5. **SparkToro** for audience channels. Paid, later.

### Generate ideas (CS-017)
1. **YouTube long and short outliers by niche:** `videos_search` plus `account_scan` times-usual today; YouTube Data API with `publishedAfter`, `order=viewCount` and duration filters next. Free.
2. **TikTok outliers** from competitor and creator accounts already saved (`account_scan` works). Free.
3. **ScrapeCreators or Apify keyword and hashtag search** for TikTok short video and Instagram carousels, images and reels by niche. Paid; the only way to search those platforms by niche.
4. **Exa keyless search for LinkedIn and X text posts**, numbers read by the studio browser; Hacker News, trade RSS and Shopify Community where the niche fits. Free.
5. **last30days method** (engagement-ranked, last 30 days, cited) adapted into the task text. Free.

## 8. Suggested order of tests

1. Free, no code: put the query patterns and qualifying rules into the slice's task text, run it in the app on each sample brand with Claude and Codex, judge the results.
2. Free, small code: a `profile_stats` studio tool (TikTok `statsV2`, instaloader profile, Instagram preview tags, fxtwitter, YouTube channel and RSS), and YouTube dates in `account_scan`.
3. Free key: YouTube Data API in a studio tool; Exa as a studio tool or connector.
4. Ask Lane before: one paid key (ScrapeCreators first, Apify second) wired as a studio tool so all three agents get it without prompts.
5. Ask Lane before: Instagram sign-in in the studio browser (account risk) or a Meta app for Business Discovery.

## Sources

- Lane's earlier research: `~/Documents/Freeze-Frame-Productions-site/research/linkedin/skills-and-tools.md`, `idea-sourcing.md`, `scouts/BRIEF.md`, `scouts/sourcing/index.html`; `~/Documents/marketing-site/docs/prospect-pipeline.md`; `~/Documents/Codex/2026-10-02/i-have-a-concept-for-a/outputs/app-planning/research/Media-Workflows.md`
- Agent SDK skills: https://code.claude.com/docs/en/agent-sdk/skills
- Codex skills: https://developers.openai.com/codex/skills
- Antigravity MCP and skills: https://dev.to/gde/configuring-mcp-servers-and-skills-for-antigravity-cli-and-ide-2bh0
- ScrapeCreators: https://scrapecreators.com, https://cdn.jsdelivr.net/gh/scrapecreators/agent-skills@master/README.md, https://composio.dev/toolkits/scrapecreators
- Apify: https://www.shortsintel.com/alternatives/apify-alternatives, https://apify.com/futurizerush/tiktok-profile-scraper/api/mcp
- Bright Data MCP: https://docs.brightdata.com/ai/mcp-server/faqs, https://brightdata.com/ai/mcp-server/social-media
- Exa MCP: https://exa.ai/mcp, https://glama.ai/mcp/servers/@MrunmayS/exa-mcp-server/tools/competitor_finder_exa
- Modash: https://www.modash.io/influencer-marketing-api/creator-lookalikes, https://www.modash.io/influencer-marketing-api/discovery
- Influencer API prices: https://awisee.com/blog/influencer-marketing-apis/, https://influencers.club/blog/influencer-marketing-apis/
- EnsembleData, SocialCrawl, TikAPI: https://www.socialcrawl.dev/blog/best-tiktok-data-apis-2026
- Instaloader: https://instaloader.github.io/troubleshooting.html, https://www.socialcrawl.dev/blog/instagram-scraping-2026
- Instagram Business Discovery: https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery
- Threads API: https://developers.facebook.com/documentation/threads/keyword-search
- Meta Ad Library: https://www.shortsintel.com/guides/meta-ad-library-api
- YouTube quotas: https://developers.google.com/youtube/v3/determine_quota_cost
- TikTok Research API: https://developers.tiktok.com/docs/en/research-api-faq
- TikTok Creator Marketplace API: https://ads.tiktok.com/help/article/marketing-api
- TikTokApi: https://davidteather.github.io/TikTok-Api
- X scraping and API: https://twitterapi.io/blog/twscrape, https://dev.to/getdataforme/scraping-twitterx-the-2026-guide-4423
- Proxycurl shutdown: https://nubela.co/blog/what-is-proxycurl-api-now-in-2026-im-the-founder/
- Search APIs: https://www.firecrawl.dev/pricing, https://www.firecrawl.dev/blog/best-free-web-search-apis, https://www.implicator.ai/brave-drops-free-search-api-tier-puts-all-developers-on-metered-billing.md, https://docs.perplexity.ai/getting-started/pricing
- Skills: https://github.com/lemonhall/influencer-marketing-claude-skills, https://www.skills.sh/gooseworks-ai/goose-skills/tiktok-influencer-finder, https://skills-hub.ai/skills/goose-skills-influencer-prospecting, https://www.skills.sh/coreyhaines31/marketingskills/competitor-alternatives, https://github.com/mvanhorn/last30days-skill
- Browser MCP comparison: https://dev.to/debs_obrien/testing-in-a-logged-in-state-with-the-playwright-mcp-browser-extension-4cmg
- Competitor and creator discovery methods: https://www.searchenginejournal.com/5-ways-discover-alternatives-compare-site-competitors/132346/, https://modash.io/blog/how-to-find-micro-influencers, https://blog.hypeauditor.com/how-to-find-a-micro-influencer/, https://influencity.com/blog/en/finding-influencers-niche-beyond-hashtags
