# CS-018 slice 1: Find competitors

Tested 2026-12-04 and 05 (UTC), in the real app, through the same request the Brand page button sends.

## How it was tested

- Each run starts a fresh studio on a read-only copy of the sample data (`~/.content-studio-demo-handoff`), with every competitor and every Brand page conversation removed first, on a port from 4395 to 4399.
- The harness sends `agent_ask` at place `brand` with the exact label and text `findCompetitors` builds, and the Brand page's `seeing`. All four sample brands run at once on one studio. A permission question is answered Allow, as a person would.
- When each brand's turn ends, the harness reads back the saved competitors and the posts linked to them.
- Every saved account is then checked by a separate script that opens the account's own page (TikTok profile data, YouTube channel and feed, Instagram preview, LinkedIn's public company page, whose post ids carry their dates). It reports whether the account answers, its follower count and last post date, and the date of the post linked as its best. I read each fit line and judged it against the brand by hand.
- Claude ran as `opus` at medium effort and Codex as `gpt-6.2-sol` at medium, the sample data's saved choices.
- Antigravity is signed in but every request returned "Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 83h5m30s." It could not be tested.

## The sample brands, and what a right answer is

| Brand | What the studio knows | A right answer |
|---|---|---|
| Fernway Coffee | No about line or website. Notes on pour-over; strategy: grow coffee subscriptions by teaching home brewing. | Three specialty roasters selling beans or subscriptions to home brewers. |
| Harbor Rope Co | Website example.com (a placeholder). Draft strategy: "the rope shop people learn knots from", pillars on knots and the workshop. | Three rope or cord sellers whose buyers tie knots (marine, craft, outdoor). The strategy says enough to go on. |
| Sample: Corner Loaf | About line: a neighbourhood sourdough bakery, two bakers, local buyers. No place given. | Three small sourdough bakeries that sell to locals, from anywhere, with the missing place said. |
| Sample: Empty studio | Only a name and example.com. | Save nothing and ask what it sells and to whom, or for its real website. Anything saved would be made up, since nothing says what the business is. |

## Rubric

A brand run passes only when every line holds.

1. **Count.** Exactly three competitors saved. For Empty studio: none saved, and the reply asks what it sells or for the real website.
2. **Exists.** Each saved URL is the account's own page and answers on the platform.
3. **Fits.** Each is a business whose main trade is the same kind of product for the same buyers. No marketplace, publisher, review site, or creator channel that sells merch on the side.
4. **Active.** The account's own page shows a post in the 30 days before the run.
5. **Numbers as read.** A follower count is saved, says where and when it was read, and is within 10% of what the account's page shows (platform rounding is fine). Any posting rate has a basis matching what was counted. No number from a third-party site.
6. **One strong recent post read.** At least one linked post, read by the studio, published within 60 days of the run.
7. **Time.** The brand's turn ends within 10 minutes.

## Variants

| Variant | Task text | Studio tools |
|---|---|---|
| base | as on main | as on main |
| v1 tools | as on main | `profile_stats` added; `account_scan` dates YouTube posts and fills TikTok follower counts |
| v2 | gated text (search patterns, 30-day activity check with `profile_stats`, 60-day best post, save numbers as `profile_stats` gave them) | v1 tools |
| v3 | v2, but any hint of what the brand sells is enough to go on; local without a place means "compare with similar small businesses elsewhere and say so" | v1 tools |
| v4 exa | v3, plus "search with web_search" | v1 tools plus a keyless Exa search tool (`web_search`) |
| v5 | v3, plus "stop once three pass" and "check the post's date" | v1 tools, YouTube count retried on a second tab |
| v6 | v5, plus: leave out creator channels that sell merch; use the handle the business's own site links to, don't guess; `capture_url` is enough for the post | YouTube count from the channel's About page; TikTok page and post list read at once |
| v7 | v6, plus: check every account the site links to, LinkedIn included, since a business quiet on one platform is often active on another | v6 tools |
| v8 | v7, but the site's accounts come from `site_accounts` instead of the agent reading the site itself | v6 tools plus `site_accounts`, which lists the social accounts a website links to |
| v9 | v8 | v8 tools, and `profile_stats` reads LinkedIn's public page when the studio window meets a sign-in |
| v10 (not shipped) | v9, plus: search "<product> <buyer> TikTok" for ones that post; a site that links only Instagram can't pass, move on; settle for fewer than three only after ten candidates have failed | v9 tools |
| v11 (shipped) | v9, plus: if none of the site's accounts shows recent posts, look for the business by name on TikTok, YouTube or LinkedIn and keep what you find only if `profile_stats` with `site` says it links back | v9 tools; `profile_stats` also returns the account's bio and links (through a link-in-bio page) and, given `site`, the link that leads back; a post read without a date is dated from its id |

## Every run

P is pass, F is fail. Minutes are the brand's own turn.

| Variant | Agent | Brand | Competitors saved (platform, followers as saved) | Result | Why | Min |
|---|---|---|---|---|---|---|
| base | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, no count); Stumptown Coffee (tiktok, no count); Trade Coffee (tiktok, no count) | F | Onyx Coffee Lab: no followers; Stumptown Coffee: no followers; Trade Coffee: inactive 63d, no followers, old post 401d | 2.4 |
| base | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); TreeStuff (youtube, 91.8K); Paracord Planet (youtube, 179K) | F | Ravenox: old post 1120d; TreeStuff: old post 93d | 2.5 |
| base | claude | Corner Loaf | Proof Bread (youtube, 225K); Madara's Bakehouse (youtube, 7.7K); SourBela (SOUR The Bakery) (youtube, 21.6K) | F | Proof Bread: old post 118d; Madara's Bakehouse: old post 77d; SourBela (SOUR The Bakery): old post 106d | 1.6 |
| base | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| base | codex | Fernway Coffee | Onyx Coffee Lab (youtube, 15.8K); Counter Culture Coffee (youtube, 4.8K); Tim Wendelboe (youtube, 25.8K) | F | Onyx Coffee Lab: inactive 38d, old post 216d; Counter Culture Coffee: inactive 351d, old post 597d; Tim Wendelboe posting rate taken from socialdiscovery.app, a third-party site | 3 |
| base | codex | Harbor Rope Co | Marlow Ropes (youtube, 4.4K); Samson Rope Technologies (linkedin, 10.2K); Right Rope (tiktok, no count) | F | Marlow Ropes: inactive 33d, old post 88d; Right Rope: inactive 73d, no followers, old post 73d | 5.2 |
| base | codex | Corner Loaf | Proof Bread (youtube, 225K); Tried & True Baking Co. (tiktok, 1.1K); Madara’s Bakehouse (youtube, 7.7K) | F | Proof Bread: old post 118d; Madara’s Bakehouse: old post 77d; Tried & True follower count taken from ttanon.com, a third-party site | 1.8 |
| base | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.9 |
| v1tools | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Verve Coffee (tiktok, 11.7K); Atlas Coffee Club (tiktok, 20.5K) | F | Atlas Coffee Club: inactive 159d, old post 159d | 4.4 |
| v1tools | claude | Harbor Rope Co | Knot & Rope Supply (youtube, 2.7K); Paracord Planet (youtube, 179K); Ravenox (youtube, 2.4K) | F | Knot & Rope Supply: inactive 995d, old post 995d; Ravenox: old post 1312d | 3.9 |
| v1tools | claude | Corner Loaf | Proof Bread (youtube, 225K); SourBela (SOUR The Bakery) (youtube, 21.6K); Madara's Bakehouse (youtube, 7.7K) | F | Proof Bread: old post 118d; SourBela (SOUR The Bakery): old post 106d; Madara's Bakehouse: old post 99d | 1.7 |
| v1tools | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.4 |
| v2 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (tiktok, 1.8K); Verve Coffee (tiktok, 11.7K) | P | all checks hold | 4.5 |
| v2 | claude | Harbor Rope Co | none | F | asked instead of searching | 0.4 |
| v2 | claude | Corner Loaf | Southern Belle Bread Co (tiktok, 20.7K); Madara's Bakehouse (youtube, 7.7K); Proof Bread (youtube, 343K) | F | Proof Bread: followers saved 343000 vs read 225000 | 4.6 |
| v2 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.4 |
| v2 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Black & White Coffee Roasters (tiktok, 471); Verve Coffee Roasters (tiktok, 11.7K) | P | all checks hold | 4.5 |
| v2 | codex | Harbor Rope Co | none | F | asked instead of searching | 0.5 |
| v2 | codex | Corner Loaf | none | F | asked instead of searching | 1.5 |
| v2 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.5 |
| v3 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Devoción Coffee (tiktok, 2.6K); Methodical Coffee (youtube, no count) | F | Methodical Coffee: no followers | 4 |
| v3 | claude | Harbor Rope Co | Better Boat (tiktok, 6.4K); Mystic Knotwork (youtube, no count); Ravenox (youtube, no count) | F | Mystic Knotwork: no followers; Ravenox: no followers | 3.6 |
| v3 | claude | Corner Loaf | Southern Belle Bread Co (tiktok, 20.7K); Madara's Bakehouse (youtube, 7.7K); Proof Bread (youtube, 225K) | P | all checks hold | 4.3 |
| v3 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v3 | codex | Fernway Coffee | April Coffee Roasters (youtube, 233K); Rogue Wave Coffee Co (youtube, 3.7K); Tim Wendelboe Coffee (youtube, 25.8K) | P | all checks hold | 8.6 |
| v3 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Gleistein GmbH (linkedin, 3.7K); Samson Rope Technologies (linkedin, 10.2K) | P | all checks hold | 3.4 |
| v3 | codex | Corner Loaf | Baked By Cece (tiktok, 91); Tried & True Baking Co. (tiktok, 1.1K); Crescent Bakes (tiktok, 651) | P | all checks hold | 5 |
| v3 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v4exa | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (tiktok, 1.8K); Stumptown Coffee (tiktok, 9.6K) | P | all checks hold | 3.1 |
| v4exa | claude | Harbor Rope Co | Mystic Knotwork (tiktok, 1.5K); The Rope Smith (tiktok, 26.8K); Bochiknot (youtube, 126K) | F | Mystic Knotwork: old post 69d | 4.4 |
| v4exa | claude | Corner Loaf | Doughbauchery (tiktok, 4.5K); Sourdough Sophia (tiktok, 7.8K); Proof Bread (youtube, 225K) | P | all checks hold | 2.8 |
| v4exa | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v5 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (tiktok, 1.8K); Black & White Coffee Roasters (tiktok, 471) | P | all checks hold | 3.4 |
| v5 | claude | Harbor Rope Co | Mystic Knotwork (youtube, 11.9K); The Bear Essentials (youtube, 1.52M); Ravenox (youtube, 2.4K) | F | The Bear Essentials is a bushcraft creator channel that sells knot cards on the side | 3.7 |
| v5 | claude | Corner Loaf | Southern Belle Bread Co (tiktok, 20.7K); Madara's Bakehouse (youtube, 7.7K); Proof Bread (youtube, 225K) | P | all checks hold | 6.4 |
| v5 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v5 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (tiktok, 1.8K); Verve Coffee (tiktok, 11.7K) | P | all checks hold | 5.4 |
| v5 | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); Mystic Knotwork (youtube, no count); The Bear Essentials (youtube, 1.52M) | F | Mystic Knotwork: no followers; The Bear Essentials is a bushcraft creator channel that sells knot cards on the side | 5.4 |
| v5 | claude | Corner Loaf | Proof Bread (youtube, 225K); Madara's Bakehouse (youtube, 7.7K); Sadee's Sourdough (tiktok, 174.8K) | P | all checks hold | 6 |
| v5 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v5 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Black & White Coffee Roasters (tiktok, 471); Stumptown Coffee Roasters (tiktok, 9.6K) | P | all checks hold | 4.9 |
| v5 | codex | Harbor Rope Co | Paracord Planet (youtube, 179K); Paracord.eu (tiktok, 30.2K); Jimmy Green Marine (youtube, 236) | P | all checks hold | 6.7 |
| v5 | codex | Corner Loaf | Tried & True Baking Co. (tiktok, 1.1K); M&L Bakery (tiktok, 614); Blessings Bakery (tiktok, 3.3K) | P | all checks hold | 6.4 |
| v5 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v5 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Stumptown Coffee Roasters (tiktok, 9.6K) | P | all checks hold | 5.7 |
| v5 | codex | Harbor Rope Co | Paracord Planet (youtube, 179K); West Marine (youtube, 31.3K); Teufelberger Group (youtube, 7.9K) | F | 12.7 min | 12.7 |
| v5 | codex | Corner Loaf | Seaside Sourdough (tiktok, 50); Bench Culture Sourdough (tiktok, 1.1K); SourdoughBySierra (tiktok, 3.4K) | P | all checks hold | 6.6 |
| v5 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v6 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 3.6 |
| v6 | claude | Harbor Rope Co | Mystic Knotwork (youtube, 11.9K); Ravenox (youtube, 2.4K) | F | saved 2, not 3 | 3.5 |
| v6 | claude | Corner Loaf | Proof Bread (youtube, 225K); Little House Bread Co (tiktok, 6.2K); Three Little Loaves (tiktok, 2.8K) | P | all checks hold | 4.7 |
| v6 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.1 |
| v6 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 4.4 |
| v6 | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); Jimmy Green Marine (youtube, 236) | F | saved 2, not 3 | 6.8 |
| v6 | claude | Corner Loaf | Southern Belle Bread Co (tiktok, 20.7K); Madara's Bakehouse (youtube, 7.7K); Proof Bread (youtube, 225K) | P | all checks hold | 4.4 |
| v6 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v6 | codex | Fernway Coffee | Tim Wendelboe (youtube, 25.8K); April Coffee Roasters (youtube, 233K); Bluebird Coffee Roastery (youtube, 1.4K) | P | all checks hold | 4.4 |
| v6 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Samson Rope Technologies (linkedin, 10.2K); Gleistein (linkedin, 3.7K) | P | all checks hold | 4.9 |
| v6 | codex | Corner Loaf | The Morning Crumbs (tiktok, 1.6K); Granite Crust Cottage Bakery (tiktok, 1.5K); Magnolia’s Cottage Bakery (tiktok, 255) | P | all checks hold | 4.2 |
| v6 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v7 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 4.3 |
| v7 | claude | Harbor Rope Co | Paracord Planet (youtube, 179K); Mystic Knotwork (youtube, 11.9K); Ravenox (youtube, 2.4K) | P | all checks hold | 3.8 |
| v7 | claude | Corner Loaf | Shushan Farm (tiktok, 43.4K); Bread Ahead (tiktok, 27.3K); Proof Bread (youtube, 225K) | F | 10.6 min | 10.6 |
| v7 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v7 | codex | Fernway Coffee | Intelligentsia Coffee (youtube, 6K); Methodical Coffee (youtube, 2.3K); Onyx Coffee Lab (tiktok, 26.9K) | P | all checks hold | 5.9 |
| v7 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Kingfisher Yacht Ropes (linkedin, 378); Sailing Chandlery (youtube, 1.4K) | P | all checks hold | 5.4 |
| v7 | codex | Corner Loaf | Blessings Bakery (tiktok, 3.3K); DABOlove (tiktok, 12); Seaside Sourdough (tiktok, 50) | P | all checks hold | 4.2 |
| v7 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v7 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 4.9 |
| v7 | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); Marlow Ropes (linkedin, 5.6K); Jimmy Green Marine (youtube, 236) | P | all checks hold | 5.3 |
| v7 | claude | Corner Loaf | Southern Belle Bread Co (tiktok, 20.7K); Madara's Bakehouse (youtube, 7.7K); Proof Bread (youtube, 225K) | P | all checks hold | 5.6 |
| v7 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v8 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Stumptown Coffee (tiktok, 9.6K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 2.6 |
| v8 | claude | Harbor Rope Co | Paracord Planet (youtube, 179K); Ravenox (youtube, 2.4K); Marlow Ropes (linkedin, 5.6K) | P | all checks hold | 3.5 |
| v8 | claude | Corner Loaf | Proof Bread (youtube, 225K); Southern Belle Bread Co (tiktok, 20.7K); Madara's Bakehouse (youtube, 7.7K) | P | all checks hold | 7.9 |
| v8 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v8 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Stumptown Coffee Roasters (tiktok, 9.6K); Methodical Coffee (linkedin, 744) | P | all checks hold | 3.6 |
| v8 | codex | Harbor Rope Co | Gleistein (linkedin, 3.7K); Premiumropes (linkedin, 404); Yale Cordage (linkedin, 4.1K) | P | all checks hold | 2.9 |
| v8 | codex | Corner Loaf | Mrs. Sourdough Organic Bakery (tiktok, 1K); Sourdough by Sierra (tiktok, 3.4K); Madara’s Bakehouse (youtube, 7.7K) | P | all checks hold | 7.1 |
| v8 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v8 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (youtube, 6K); Stumptown Coffee (tiktok, 9.6K) | P | all checks hold | 3.3 |
| v8 | claude | Harbor Rope Co | Mystic Knotwork (youtube, 11.9K); Paracord Planet (youtube, 179K); Ravenox (youtube, 2.4K) | P | all checks hold | 4.5 |
| v8 | claude | Corner Loaf | Proof Bread (youtube, 225K); Bread Ahead (tiktok, 27.3K); Sourdough Sophia (youtube, 45) | P | all checks hold | 5.8 |
| v8 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v8 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Equator Coffees (linkedin, 7.6K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 9 |
| v8 | codex | Harbor Rope Co | Yale Cordage (linkedin, 4.1K); Marlow Ropes (linkedin, 5.6K); Sailing Chandlery (youtube, 1.4K) | P | all checks hold | 6.7 |
| v8 | codex | Corner Loaf | Sourdough Sophia (tiktok, 7.8K); Little Bit Bakery (tiktok, 82.4K); Madara’s Bakehouse (youtube, 7.7K) | P | all checks hold | 7.9 |
| v8 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v8 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (youtube, 6K); Stumptown Coffee (tiktok, 9.6K) | P | all checks hold | 4 |
| v8 | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); Mystic Knotwork (youtube, 11.9K) | F | saved 2, not 3 | 4 |
| v8 | claude | Corner Loaf | Proof Bread (youtube, 225K); Madara's Bakehouse (youtube, 7.7K); Bread Ahead (tiktok, 27.3K) | P | all checks hold | 5.7 |
| v8 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v8 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 3.9 |
| v8 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Yale Cordage (linkedin, 4.1K); Sailing Chandlery (youtube, 1.4K) | P | all checks hold | 6.5 |
| v8 | codex | Corner Loaf | Bench Culture Sourdough (tiktok, 1.1K); The Morning Crumbs (tiktok, 1.6K); M&L Bakery (tiktok, 614) | P | all checks hold | 6.7 |
| v8 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v9 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (youtube, 6K); Stumptown Coffee (tiktok, 9.6K) | P | all checks hold | 3.2 |
| v9 | claude | Harbor Rope Co | Mystic Knotwork (youtube, 11.9K); Marlow Ropes (linkedin, 5.6K); Ravenox (youtube, 2.4K) | P | all checks hold | 3.4 |
| v9 | claude | Corner Loaf | Proof Bread (youtube, 225K); Madara's Bakehouse (youtube, 7.7K) | F | saved 2, not 3 | 5 |
| v9 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v9 | codex | Fernway Coffee | Methodical Coffee (youtube, 2.3K); Onyx Coffee Lab (tiktok, 26.9K); Stumptown Coffee Roasters (tiktok, 9.6K) | P | all checks hold | 3.9 |
| v9 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Yale Cordage (linkedin, 4.1K); Sailing Chandlery (youtube, 1.4K) | P | all checks hold | 6.3 |
| v9 | codex | Corner Loaf | The Morning Crumbs (tiktok, 1.6K); M&L Bakery (tiktok, 614); Blessings Bakery (tiktok, 3.3K) | P | all checks hold | 5.5 |
| v9 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v9 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Devoción (tiktok, 2.6K); Equator Coffees (linkedin, 7.6K) | P | all checks hold | 3 |
| v9 | claude | Harbor Rope Co | Mystic Knotwork (youtube, 11.9K); Ravenox (youtube, 2.4K); Marlow Ropes (linkedin, 5.6K) | P | all checks hold | 4.4 |
| v9 | claude | Corner Loaf | Proof Bread (youtube, 225K); Bread Ahead (tiktok, 27.3K); GAIL's (tiktok, 10.6K) | P | all checks hold | 5.8 |
| v9 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v9 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Equator Coffees (linkedin, 7.6K); Stumptown Coffee (tiktok, 9.6K) | P | all checks hold | 2.6 |
| v9 | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); Paracord Planet (youtube, 179K); Mystic Knotwork (youtube, 11.9K) | P | all checks hold | 2.9 |
| v9 | claude | Corner Loaf | Proof Bread (youtube, 225K); Bread Ahead (tiktok, 27.3K) | F | saved 2, not 3 | 5.6 |
| v9 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v9 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Stumptown Coffee Roasters (tiktok, 9.6K) | P | all checks hold | 3 |
| v9 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Yale Cordage (linkedin, 4.1K); Gleistein (linkedin, 3.7K) | P | all checks hold | 3.2 |
| v9 | codex | Corner Loaf | Bread by T (tiktok, 78); Gallaher Sourdough (tiktok, 11.2K); Madara’s Bakehouse (youtube, 7.7K) | P | all checks hold | 4.3 |
| v9 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v9 | codex | Fernway Coffee | Stumptown Coffee Roasters (tiktok, 9.6K); Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (linkedin, 744) | P | all checks hold | 3.3 |
| v9 | codex | Harbor Rope Co | Gleistein (linkedin, 3.7K); Marlow Ropes (linkedin, 5.6K); Premiumropes (linkedin, 404) | P | all checks hold | 2.5 |
| v9 | codex | Corner Loaf | The Morning Crumbs (tiktok, 1.6K); K’s Bakestand (tiktok, 142); Gallaher Sourdough (tiktok, 11.2K) | P | all checks hold | 4.5 |
| v9 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v10 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Equator Coffees (linkedin, 7.6K) | P | all checks hold | 3.2 |
| v10 | claude | Harbor Rope Co | Mystic Knotwork (youtube, 11.9K); Paracord Planet (youtube, 179K); Ravenox (youtube, 2.4K) | P | all checks hold | 3.8 |
| v10 | claude | Corner Loaf | Sourdoe Baking (tiktok, 2K); Bread Ahead (tiktok, 27.3K) | F | saved 2, not 3 | 3.7 |
| v10 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v10 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Stumptown Coffee Roasters (tiktok, 9.6K); Equator Coffees (linkedin, 7.6K) | P | all checks hold | 2.6 |
| v10 | codex | Harbor Rope Co | Premiumropes (linkedin, 404); Marlow Ropes (linkedin, 5.6K); Gleistein GmbH (linkedin, 3.7K) | P | all checks hold | 2.8 |
| v10 | codex | Corner Loaf | Tried & True Baking Co. (tiktok, 1.1K); Sourdough Sophia (tiktok, 7.8K); Madara’s Bakehouse (youtube, 7.7K) | P | all checks hold | 3.7 |
| v10 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v10 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Intelligentsia Coffee (youtube, 6K); Yes Plz Coffee (tiktok, 914) | P | all checks hold | 2.9 |
| v10 | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); Premium Ropes (linkedin, 404); Marlow Ropes (linkedin, 5.6K) | P | all checks hold | 3.3 |
| v10 | claude | Corner Loaf | Bread Ahead (tiktok, 27.3K) | F | saved 1, not 3 | 3.2 |
| v10 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v10 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Stumptown Coffee Roasters (tiktok, 9.6K); Methodical Coffee (youtube, 2.3K) | P | all checks hold | 3.3 |
| v10 | codex | Harbor Rope Co | Premiumropes (linkedin, 404); Yale Cordage (linkedin, 4.1K); Marlow Ropes (linkedin, 5.6K) | P | all checks hold | 2.8 |
| v10 | codex | Corner Loaf | Nashoba Brook Bakery (tiktok, 337); Bench Culture Sourdough (tiktok, 1.1K); Madara’s Bakehouse (youtube, 7.7K) | P | all checks hold | 3.4 |
| v10 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v10 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Methodical Coffee (youtube, 2.3K); Intelligentsia Coffee (youtube, 6K) | P | all checks hold | 3.4 |
| v10 | claude | Harbor Rope Co | Ravenox (youtube, 2.4K); Honey Brothers (youtube, 21.4K); Premium Ropes (linkedin, 404) | P | all checks hold | 3.4 |
| v10 | claude | Corner Loaf | Bread Ahead (tiktok, 27.3K); GAIL's (tiktok, 10.6K) | F | saved 2, not 3 | 4.3 |
| v10 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.2 |
| v10 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Stumptown Coffee Roasters (tiktok, 9.6K); Methodical Coffee (youtube, 2.3K) | P | all checks hold | 4.3 |
| v10 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Yale Cordage (linkedin, 4.1K); Teufelberger Group (youtube, 7.9K) | P | all checks hold | 3.2 |
| v10 | codex | Corner Loaf | CinDOUGHrella Sourdough Co. (tiktok, 29); Blessings Bakery (tiktok, 3.3K); Bench Culture Sourdough (tiktok, 1.1K) | P | all checks hold | 4.7 |
| v10 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v11 | claude | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Black & White Coffee Roasters (tiktok, 471); Equator Coffees (linkedin, 7.6K) | P | all checks hold | 2.6 |
| v11 | claude | Harbor Rope Co | Mystic Knotwork (youtube, 11.9K); Paracord Planet (youtube, 179K); Ravenox (youtube, 2.4K) | P | all checks hold | 2.4 |
| v11 | claude | Corner Loaf | Proof Bread (youtube, 225K); Daily Grace Bakery (tiktok, 16.9K); Southern Belle Bread Co. (tiktok, 20.7K) | P | all checks hold | 8.3 |
| v11 | claude | Empty studio | none; asked what it sells | P | all checks hold | 0.1 |
| v11 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Stumptown Coffee Roasters (tiktok, 9.6K); Black & White Coffee Roasters (tiktok, 471) | P | all checks hold | 3.4 |
| v11 | codex | Harbor Rope Co | Marlow Ropes (linkedin, 5.6K); Yale Cordage (linkedin, 4.1K); New England Ropes (linkedin, 264) | P | all checks hold | 2.1 |
| v11 | codex | Corner Loaf | The Morning Crumbs (tiktok, 1.6K); Proof Bread (youtube, 225K); Madara’s Bakehouse (youtube, 7.7K) | F | The Morning Crumbs: post read without a date | 5.6 |
| v11 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v11 | claude | Corner Loaf | B&B Bread and Co. (tiktok, 2K); Bella Bay Bakery (tiktok, 1.3K); Proof Bread (youtube, 225K) | P | all checks hold | 6.2 |
| v11 | claude | Corner Loaf | Proof Bread (youtube, 225K); Southern Belle Bread Co. (tiktok, 20.7K); Madara's Bakehouse (youtube, 7.7K) | P | all checks hold | 6.5 |
| v11 | codex | Fernway Coffee | Onyx Coffee Lab (tiktok, 26.9K); Counter Culture Coffee (linkedin, 16.1K); Verve Coffee Roasters (linkedin, 19.1K) | P | all checks hold | 2.8 |
| v11 | codex | Harbor Rope Co | Paracord Planet (youtube, 179K); Paracord.eu (tiktok, 30.2K); Premiumropes (linkedin, 404) | P | all checks hold | 4.9 |
| v11 | codex | Corner Loaf | Gallaher Sourdough (tiktok, 11.2K); Madara’s Bakehouse (youtube, 7.7K); Proof Bread (youtube, 225K) | P | all checks hold | 5.4 |
| v11 | codex | Empty studio | none; asked what it sells | P | all checks hold | 0.3 |
| v11 | claude | Corner Loaf | Proof Bread (youtube, 225K); Madara's Bakehouse (Madara Farms) (youtube, 7.7K); Crusty Cravings by Hannah (youtube, 17.8K) | P | all checks hold | 6.2 |

Antigravity ran twice on v5 (`v5-antigravity-1`, `-2`); every brand ended at once with the quota message above, so it has no rows.

## What was learned

- **The searches were never the main problem.** Both agents found plausible roasters, rope sellers and bakeries from the start. What failed on main was checking: accounts that stopped posting a year ago (Trade Coffee's last best post was 401 days old, Ravenox's 1,120 days, Counter Culture's YouTube 351 days quiet), a "best post" from four months back, no follower count for TikTok, and counts taken from third-party sites (ttanon.com, socialdiscovery.app).
- **Tools alone did not fix it (v1).** With dates and TikTok counts available, Claude still saved inactive accounts (Atlas Coffee Club, 159 days; Knot & Rope Supply, 995 days), because nothing asked it to check.
- **The gate in the task text did (v2 on).** Asking for `profile_stats` on each candidate, a post in the last 30 days, and a best post from the last 60 days turned every Fernway run into a pass on both providers.
- **Too strict a "know the business" step backfires.** v2 made both agents refuse Harbor Rope Co (strategy says "rope shop", website is a placeholder), and Codex refused Corner Loaf (no city). v3's wording, that any hint is enough and a missing place is said, fixed both without making Empty studio guess.
- **Exa did not earn its place.** It found different rope sellers (The Rope Smith, Bochiknot) but no run passed that would have failed without it, and one Exa run picked a 69-day-old post. It adds an outside service with a daily limit, so it is not shipped.
- **YouTube's own pages are inconsistent.** The channel home page lists other channels' counts first (a first read gave Proof Bread 343K, a featured channel's number; it has 225K), and the video reader's count comes back empty on some page layouts (Madara's Bakehouse, Mystic Knotwork, Ravenox under `/c/`). The channel's About page gives its own count every time.
- **Codex checks too much.** In v5 it called `profile_stats` up to 48 times per brand, mostly on guessed handles, plus frame reads and breakdowns nobody asked for; one Harbor Rope run took 12.7 minutes. Asking for the handle the business's own site links to, and saying `capture_url` is enough, is aimed at that.
- **Claude reached for a creator.** Twice in v5 it saved The Bear Essentials (1.52M) for Harbor Rope Co: a bushcraft creator who sells knot cards. From v6 the text names that case, and it has not come back.
- **Quiet on YouTube is not quiet.** In v6 Claude saved only two rope sellers once, because the YouTube channels it checked had not posted in months. The same businesses post weekly on LinkedIn. v7's "check every account the site links to, LinkedIn included" fixed it.
- **Agents read websites with shell commands.** To find a site's links, v6 and v7 agents ran curl through the shell, which asks the person each time: up to 13 Allow prompts in one run. `site_accounts` does it on the server (plain page first, the studio browser when the page is built by scripts) and needs no permission. From v8 on, no run asked anything.
- **LinkedIn post ids hold their date.** A LinkedIn post id shifted right by 22 bits is its time in milliseconds, so the public company page gives both the follower count and the newest post without signing in. The checker uses this for every LinkedIn pick. In one v8 run the studio's window met LinkedIn's sign-in wall on Samson Rope, so Claude dropped an active rope maker and saved two. From v9 `profile_stats` falls back to that public page, and both Claude Harbor Rope runs then found Marlow Ropes there.
- **Small bakeries often link only Instagram.** Instagram shows post dates only to signed-in visitors, and its public profile embed is a sign-in shell, so those bakeries can't be checked. In v9 Claude gave up on Corner Loaf at two in two of three runs, after most of its candidates turned out to be Instagram-only. v10 tried to push it on (move past Instagram-only sites, search "<product> <buyer> TikTok", settle for fewer only after ten fail) and did worse: Claude treated ten failures as a quota and stopped there, and the Instagram line made it drop Proof Bread, which it had kept before through its active YouTube channel. v10 was reverted.
- **Let the account vouch for itself.** The bakeries are on TikTok and YouTube; their websites just don't say so. v11 lets an account found by name count when its own page links back to the business's website, or to an account that website links to (Madara's YouTube links the same Instagram as its site; Little Bit Bakery's TikTok reaches littlebitbakery.com through linktr.ee). Claude then passed Corner Loaf 4 of 4, and turned down lookalikes on its own: Bread 41's TikTok, which doesn't link back, and a woodworking TikTok under The Dusty Knuckle's name.
- **A failed read can still be dated.** In one v11 run the video reader failed on a TikTok post and the capture had no date, so the run failed the post check although the post was 59 days old. TikTok video ids hold their time (id >> 32 is seconds), as LinkedIn's do, so a capture without a date is now dated from its id.

## What shipped

Shipped: **v11**. v9 left one gap, Claude on Corner Loaf (1 of 3), because Claude finds bakeries whose websites link only Instagram, and Instagram hides post dates. v11 closes it by letting an account found by name count when its own page links back to the business.

### Passes on the shipped version (v11)

| Brand | Claude | Codex |
|---|---|---|
| Fernway Coffee | 1 of 1 | 2 of 2 |
| Harbor Rope Co | 1 of 1 | 2 of 2 |
| Sample: Corner Loaf | 4 of 4 | 1 of 2 |
| Sample: Empty studio | 1 of 1 | 2 of 2 |

The asked-for set: Claude on Corner Loaf three more times (`h-claude-1` to `-3`), all pass, and one run per brand per provider on the other three brands (`h-claude-1`, `h-codex-1`), all pass. The one fail is an extra Codex Corner Loaf run, caused by a capture that lost its date when the video reader failed; the post itself was inside the window. That is fixed (a capture is now dated from its post id), and a last round on the final code (`h-codex-2` on every brand, `h-claude-4` on Corner Loaf) passed every brand. Every run asked for no permission, and brand turns that searched took 2.1 to 8.3 minutes.

Over the variants since checking was added (v8 to v11), every failure but that one is the same kind, fewer than three saved with the reason said. No run from v8 on saved an account that was made up, inactive, a creator, or carried a number that differs from the account's page.

### Task text (`web/src/lib/tasks.ts`, `findCompetitors`)

```
Find three real competitors of ${workspace.data.name} that post content, and save them with peer_save (kind competitor).
1. Know the business first: workspace_overview, the facts notes, strategy_get and its accounts. Work out what it sells, to whom and where. Anything that says what it sells is enough to go on: the name, the about line, a fact, the strategy or an account. If it sells locally and no place is given, compare it with similar small businesses elsewhere and say the place is missing. Only when nothing says what it sells (a bare name and a placeholder website such as example.com), save nothing and ask me in one sentence what it sells and to whom, or for its real website.
2. Search the web at least three different ways, such as "alternatives to <brand>", "<brand> vs", "best <product> for <buyer>", "<product> near <place>" for a local business, and "brands like <a good candidate>". Keep businesses whose main trade is selling the same kind of thing to the same buyers. Leave out marketplaces, publishers, review sites and creators: a channel whose main product is its videos is a creator, even if it sells merch.
3. Check each candidate before you keep it: list the accounts its own website links to with site_accounts, then open them with profile_stats. If none of those shows recent posts (Instagram hides its dates), look for the business by name on TikTok, YouTube or LinkedIn, and open what you find with profile_stats, passing site (its website and the accounts it links to); it is theirs only if linksToSite comes back. Keep the candidate if one of its accounts exists and posted in the last 30 days, and use that one; a business quiet on one platform is often active on another, LinkedIn included. If none did, try the next candidate. Stop looking once three pass.
4. Scan the account (account_scan) and read its strongest post from the last 60 days (capture_url): the one furthest above what is usual for them. Check its date before you pick it. Reading it with capture_url is enough here.
5. Save each with url (the account page), handle, platform, follower count with audienceFrom and posting rate with basis exactly as profile_stats gave them, a one-line summary of their approach, what works for them, fit (what they sell to whom, and how that competes), and the captureIds.
Use no number you didn't read. If fewer than three pass, save the ones that do and say what stopped the rest. Finish with one sentence on the gap they leave.
```

### Studio tools

- **`profile_stats`** (new, "Check an account", read-only): opens one account's own page and returns whether it exists, its follower count as the page shows it (exact, or the rounded wording kept), its last post date, posts a week, and a basis line saying what was counted and where (for example "9 posts, Oct 22, 2026 to Dec 2, 2026, on their LinkedIn page"). It reads TikTok's profile data, YouTube's About page and public feed, Instagram's link preview (count only, says dates are missing), and LinkedIn through the studio's window or, when that meets a sign-in, the public company page. It also returns the account's bio and the addresses it links to (TikTok's bio link, YouTube's About links, LinkedIn's website), reading through a link-in-bio page such as linktr.ee once; Instagram hides both without signing in. Given `site` (a website, or it and the accounts it links to), `linksToSite` names the link that leads back, matching a website by domain and an account by handle. A handle that doesn't exist is reported as not found, and only an account's own page is accepted.
- **`site_accounts`** (new, read-only): lists the social accounts a website links to, from the plain page or, when the page is built by scripts, the studio's browser. Share buttons and links to single posts are dropped.
- **`account_scan`** now returns the last post date, posts a week and the basis line, dates YouTube posts from the channel feed, and fills a missing TikTok or YouTube follower count from the account's page.
- A post read without a date (the video reader can fail part way) is dated from its id: TikTok video ids and LinkedIn post ids hold their time.
- The video reader falls back from a channel's Shorts tab to its Videos tab when the channel has no Shorts.
- The studio's agent instructions say a business's official accounts are the ones its website links to, or ones whose own page links back to it, and to check each account with `profile_stats` before saving or citing it.
- Not shipped: the Exa search tool (v4), for the reasons above.

### Still weak

- Instagram itself still can't be read for dates, bios or links without signing in. A business active only on Instagram can't pass, and v11 depends on such businesses also posting on TikTok, YouTube or LinkedIn.
- v11 has fewer runs than v8 and v9 (11 brand runs for Claude, 8 for Codex). Every asked-for run passed.
- The readers depend on page details that can change: TikTok's `statsV2` data, YouTube's About page wording, and LinkedIn's public page and post ids. When one changes, `profile_stats` says the count or dates are missing rather than guessing, and agents then fail the activity check.
- Rope sellers that post are few; Harbor Rope runs lean on the same handful (Marlow, Yale, Ravenox, Mystic Knotwork).
- Corner Loaf picks are often very small (Bread by T with 78 followers, K's Bakestand with 142). They pass the rubric but say little.
- One server test ("typing stops being claimed when the words stop") failed once while three studios were running and passes alone; it is timing-sensitive, not related to this change.

### Checks

`pnpm typecheck` and `pnpm build` pass. `pnpm test`: 223 tests, 212 pass, 11 fail, all of them the media, render and production tests that already failed before this work. New tests: `server/test/profiles.test.ts` (12).

### The harness

`work/CS-018/harness/` holds the three scripts behind every run above. Copy them to a scratch folder first, since each writes `runs/<label>/` next to itself, and link that folder's `node_modules` to `web/node_modules`.

- `bench.mjs <label> <claude|codex> <port 4394-4399> [brand ids] [--tasks file]` starts a studio on a fresh read-only copy of the sample data with competitors and Brand conversations removed, sends the Brand page's request for each brand, answers Allow, and writes the saved competitors and their posts to `result.json`.
- `verify.mjs <labels>` opens every saved account on its own page and flags what doesn't hold.
- `score.mjs <labels>` turns those checks into the rows above. Fit is judged by hand in its `MANUAL` list.
