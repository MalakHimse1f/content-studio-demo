# Content Studio

A local web app where you and your AI agents research, plan and make content together.
Claude, Codex (ChatGPT) and Antigravity (Gemini) run on your own subscriptions; the studio
never sees your passwords. Everything is kept in one folder on your computer.

## Run a local release

Give the recipient the ZIP for their computer. The links point to files generated on the release
machine.

| Computer | Release file |
| --- | --- |
| Windows PC with an Intel or AMD processor | [Windows x64 ZIP](dist/Content-Studio-windows-x64.zip) |
| Mac with an Apple chip, such as M1 or M4 | [Mac Apple silicon ZIP](dist/Content-Studio-macos-arm64.zip) |
| Mac with an Intel processor | Build on an Intel Mac to produce `Content-Studio-macos-x64.zip` |

Extract the whole folder. Double-click `Open Content Studio.cmd` on Windows or
`Open Content Studio.command` on Mac. The ZIP includes the app and Node.

For a first draft, install Chrome or Edge so Studio can read sources, then install the Codex CLI
and sign in with your own ChatGPT account. Claude Code or Antigravity can also be used. In **Your
agents**, refresh with **Check again** and look for your account or plan on the agent card.
[Codex CLI setup for Windows and Mac](https://learn.chatgpt.com/docs/codex/cli#getting-started)

`Start Here.txt` takes you from setting up a brand to reviewing research and making a first draft.
The [format guide](docs/FORMAT-SKILLS.md) shows which built-in playbooks and optional skills help
with each kind of content. Press Enter in the launcher window to stop the Studio.

The launcher prints its local address and data folder. Work stays in
`~/.content-studio` across releases. A second launch with the same data folder
opens the running Studio. If another app occupies the usual port, the Studio
picks a free local port.

## Run from source

Needs Node 26 and pnpm, and at least one of Claude Code, Codex or Antigravity installed and signed in.

```
pnpm install
pnpm build
pnpm start
```

Open http://127.0.0.1:4317.

Data lives in `~/.content-studio` (set `STUDIO_HOME` to move it, `STUDIO_PORT` to change the port).

## Backlog and Generate ideas

**Generate ideas** asks which types the brand wants: Text, Image, Carousel, Short form video and Long
form video, with how many ideas of each and, if you like, a few words on what you want from it. Formats
such as UGC, motion graphics or a viral style come from research, inside those types. The choice is
remembered for the brand; until you make one, it follows the accounts and the locked strategy. You can
then steer the run with words, a link or an image, or leave it empty and start. Every way to ask for
ideas (the side pane, Strategy, the deck, **More like this** on a card) opens the same steps.

Your agent finds its own sources: the brand's direct competitors and the creators its audience follows,
added to the Brand page with why each was picked. Add your own there; remove one and research never uses
it again. It reads their recent posts, finds what is working in the niche and pitches the brand's own
version of it. Every idea cites at least one real post and how it did against its account's usual,
and names the format it came from. You watch the counts climb and the accounts it reads, then decide the ideas one card at a
time, newest run first: **Keep** (→), **Not for us** (←) or **Undo** (Z), by button, key or swipe. Turning one down asks
why, and every agent reads your reasons before pitching again. Any idea in the table opens on its card;
a decided one shows the decision, how to undo it and the next step. Agents may start research with the
brand's types but can't change them, and any idea of another type is refused.

## Campaigns

**New campaign** on the Backlog asks what you know: what it is for, who it is for, how long, where it
posts, and anything else. **Plan it** has your agent read your strategy, notes, earlier ideas and
saved posts (researching more if it needs to), then lay out the thread that ties the pieces together
and each piece in order, with its day, platform, account and why it is there. Nothing it plans repeats
an earlier idea, and every day falls inside the campaign on one of its platforms.

Each piece is an ordinary idea. **Keep** it and it goes through the usual board, drafts, media, final
and schedule, staying linked to the campaign; its planned day is kept when a time is picked. **Not for
us** asks why, and agents learn from the reason; **Plan one in place** asks for a replacement. Ask
for any change to the plan in the side pane.

The campaign page shows at a glance where every piece is, what needs you next, and, once posts are
checked in, how many posts did above, as or below usual. A piece sits on the day it is timed for or
went out, not only the day first planned. **Keep all** takes every undecided piece at once, **Add an
idea you have** brings one into the plan, and a piece's **…** menu marks it as a paid ad or moves its
day. Changing the campaign's dates moves the pieces that have no time yet along with the start. A
campaign keeps its own client status, and an archived one stays reachable under **put away** on the
Backlog. Undecided pieces stay off the idea deck and table until kept. Campaigns live on the Backlog;
there is no campaign canvas.

## Studio

A kept idea opens as a piece. The first time, your agent puts its board together: the brief, how it
unfolds, the posts it learned from and a sticky for each finding. Add your own stickies, notes,
pictures, links and Library sheets, draw lines to what they're about, then **Send to agent** (Ctrl+S).
**Make drafts** writes carousel slides, single posts, video shot timelines (with what stays the same
across shots) or written pieces. Comment on any spot and the agent answers there. Anything it couldn't
confirm is left in [brackets] and listed beside the piece under **To fill in**.

Keys: V select, S sticky, T note, L connect, C comment, A add, 0 show everything, + and − zoom.

## Text posts

A post that is only words, such as an executive posting on LinkedIn from their own account, has no
canvas and no media step. **Make drafts** writes three takes that differ in their opening, shape and
length. Each is shown the way the feed shows it: the name on top, a dashed line where **…more** cuts
it off, and the count against the platform's limit (LinkedIn 3,000, X 280). Double-click the words, or
**Change the words**, to edit in place. Select any part and **Ask about this** to have the agent
answer about those exact words. What only the writer knows (a number, what someone said, how it felt)
is left in [brackets] and asked under **Only you know**. Your answer goes into the text and onto the
board, so agents treat it as fact. Nothing for a real person is ever made up, and a post with an
unfilled bracket can't be approved. **Copy the text** is on every draft and on the final. Then it is
scheduled and marked posted like any other piece.

The voice comes from what the person really wrote. Open their account on the Brand page, **Add a
post** (paste it, line breaks and all), then **Learn the voice**.

## Media

**Make pictures** (or **Make the video**) asks your agent to fill the draft. Slides and shots fill in
on the canvas as they arrive, and every run is kept as a version (A1, A2). Open one to see it as the
post it will be, comment on a picture or a moment, drop in your own file, download it, and **pick the
final**.

- Graphics, charts, lettering and motion graphics are drawn in code and rendered on your computer,
  free. Brand font files can be added and used.
- Photographs come from your agent's own image tool (Codex, Antigravity) on your subscription (tried
  once with Codex on the sample carousel: five photographs that stayed consistent, with flaws still to
  fix; Antigravity not yet tried). Anything that costs credits shows you the price first.
- Words over a photograph are set by the studio, in the typeface your agent picks to match the brand,
  so they stay editable and spelled right. Agents are told to leave that part of the picture calm.
- A video made of shots gets an **Edit** step: the shots in order on a time line, with their words,
  voice and music. Trim (by dragging a shot's edge), reframe, reword or swap a shot there, comment on
  a spot in the picture or on the sound, or say what should change; the agent is told what you have
  picked. Joining makes
  one video file on your computer, free (ffmpeg). It is joined by itself the first time every shot is
  filled; after a change you join it again, and earlier cuts are kept.
- A video joined from still pictures is a timing draft, and the studio says so before you pick it.
  Unfilled [blanks] in anything that would be posted are pointed out too.

Drawing uses Chrome or Edge, with no way out to the network, and ffmpeg for video.

## Your own voice or footage

When an idea calls for something only you can record, **Recordings** in Drafts shows what to film
or say, why the shot needs it, and about how long it should run. Use **Attach takes** to choose one
or more files from your computer. You can preview them and pick **Use take**. Studio keeps the
original and makes a playable copy for the edit, including for iPhone MOV files.

In **Edit → Production**, you can set caption words and timing, add music and sound cues, or change
the production preset. The presets give a starting point for formats such as a demo to camera or
voiceover commentary. Pick **No preset** for a custom approach. Review where each sound came from
in **Sound library**, then join the video to hear the mix and check the captions in Final.

## Reaction videos and silent memes

Use the **Reaction** preset when research supports showing a source and your response. In Drafts,
open **Source clips** on the relevant shot. Attach a file or pick a saved Research source, record
who made it and where it came from, and choose the seconds to use. Add your take when the
storyboard asks for one. You can show the source full-frame or above your take and choose which
clip is audible. Final shows the source details and your reuse decision.

A silent meme can use **Text and sound short** with timed captions and optional sound cues.

## When a clip goes wrong

Generated video is the expensive part, so a clip that goes wrong part way is not thrown away. In
**Edit**, pause where the shot goes wrong and either **End it there** (free) or **Remake the rest**:
your agent keeps the first seconds, generates only what is missing from the frame at the cut, joins the
two into one clip, checks the seam, and prices only the new seconds. It is a new version, so the old
clip is still there. If it is the start that is wrong, begin the shot there instead (free). Comments,
**Fix it** and anything else that remakes a shot keep its clip until a new one replaces it. Only a
**Whole new take**, or **Make again** with nothing said, starts over, and the second one tells you how
many clips that is. The rules are in the **video** playbook, “Use what you paid for”.

The joining has been run with a real agent on test clips. It has not yet been run with a paid video
model.

## A real app on a device

For app videos ("why did nobody tell me about this?"), a shot can show your real screen recording on
a phone, laptop or desktop someone is using. A draft marks such shots when the researched format calls
for it; in **Edit** you can also pick a shot and **Set it up**. The shot then shows four steps, each with
its one action:

1. **Your screen recording**: add it.
2. **A real photo to start from**: someone using the device, no face. **Find one** asks your agent,
   which looks for free-to-reuse photos first and keeps the page, author and licence; **Use mine** takes
   your own. Where it came from, and whether it may be reused, shows beside it.
3. **The clip with a green screen**: **Make it** asks your agent to turn the photo into a short clip
   with the screen bright green. That costs money, so you see the price first. **Use mine** takes a clip
   you made elsewhere (for example on a free plan in a browser).
4. **Your recording laid over it**: the studio does this itself, on this computer, free. It finds the
   green screen in every frame, follows its corners as the camera and hands move, keeps fingers in
   front, follows rounded corners, removes green spill and matches the screen to the room's light.

Where the clip lost its green, the studio says from when to when (pick it to jump there). The screen
is still filled there, following how the device moved, but fingers may vanish behind it, so keep the
good part: end the shot before it, or remake only the rest, which is made from the green-screen clip
and laid again by itself. When the green is lost only at the start (many video models keep the
photo's own screen for a moment), **Start after it** trims that lead-in, free. Where the screen runs
off the picture or a hand covers an edge, the studio keeps its shape and says where. **Adjust**
changes what counts as green, the screen edge, light, softness, grain, which way up and where the
recording starts, then **Lay it again**, free; your trim stays as long as the clip and recording are
the same. A lay never replaces a clip you put in the shot yourself; it waits beside it with **Put it
in**. Agents do every step the same way and look at the frames the studio hands them.

A clip remembers the photo it was made from. Choosing another photo afterwards clears the clip, and a
photo that something was made from is put away when removed, so its source and licence stay.

The overlay has been run on made-up clips (a moving phone with a finger crossing the screen and a
lost stretch; a real Unsplash laptop photo pushed in by hand) with real screen recordings of this app.
It has not yet been run on a clip from a paid video model.

## Real photos for people

A picture or clip of a person that should look real (organic, UGC, influencer) starts from a real
photo of a similar scene, with the person swapped for your character from the Library. That is the
default in the **real-photo** playbook; change it by asking. The start photo, its source and licence
stay with the file: they show beside the shot in **Edit** and in the corner of the picture. A photo
whose licence is unclear, or that may not be reused, is flagged in the checks, and so is a swapped-in
person without an AI disclosure. In **Edit**, **Start it from my own photo** uses yours instead, for
pictures and carousels as well as clips. Each photo says whether anyone's face shows.

## Not paying twice

Every paid call the studio lets through is written down.

- If a call is cut off (you stop the agent, it times out, or the studio closes), the next request
  about that thing tells the agent to look for it before paying again.
- Sending the identical request again asks you first.
- When a service's answer says it charged more credits than were quoted, nothing more is spent under
  that approval.

This is covered by tests with a stand-in agent. It has not yet been run against a paid service, and a
service that doesn't report what it charged can't be checked this way.

## Does it hold up

Before you call something finished, the studio shows what would give it away.

- Free rules check the words: phrases on the writing playbook's cut list, words your notes say never
  to use, claims that something was tested or photographed, figures nothing the studio has read or
  been told backs, and emoji bullets or repeated long dashes. Agents get the same list as they write.
- **Have a fresh agent look** sends a version to an agent that has seen none of the making, a
  different one from the maker's when you have two. It can only look: no connected tools, no spending,
  nothing that needs a yes. It says whether it believed it and what gave it away. Pick a finding to
  see the slide or shot.
- Each thing has **Fix it** and **It's fine**. Say why something is fine and agents learn it. Picking a
  final with something serious still flagged takes a second press.
- What the reader looks for is the playbook **A second pair of eyes**; change it by asking.

It is a check, not a score, and it can miss things or be wrong.

## Writing that doesn't read as AI

Every agent, inside the app or connected from your terminal, writes under the **humanizer** playbook:
[blader/humanizer](https://github.com/blader/humanizer) 4.0.0 (MIT), carried whole in
`third_party/humanizer`. Drafts, ideas, campaign plans and slide words that an agent saves with a
long dash, chatbot residue or a staged run-up are sent back to be rewritten, unless your own posts
use long dashes. "Not just X, but Y" is flagged on the piece for you to judge. Your own wording is
never refused.

## Schedule and records

**Schedule** holds when finished pieces go out. The studio posts nowhere: you copy the text, download
the files, post, and mark it posted.

- Picking a final asks your agent for a time, with its reason. On the Schedule page you choose whether
  that time stands or waits for your yes. You can also set times yourself.
- A time you set is never moved for you: an agent can only suggest another. Any time an agent moved
  can be put back.
- Posts of one account on one platform are kept at least 20 hours apart when an agent picks, closer only
  where the posting plan asks for more than one a day.
- Only you know what went out, so an agent marking something posted waits for your OK.
- Marking a post as posted starts its after-post steps. At a check-in you paste a screenshot of the
  post's insights; the agent reads the numbers, you correct and confirm them, and the lessons you keep
  become team notes.
- How often each account posts is set per platform, by you or by the agent.

**Records** is your own list across every brand and client: in review, sent, changes requested,
approved, rejected, posted or archived, with who, how and a note, and the full history.

## Backup

**Backup** copies every file to your own Cloudflare R2 bucket. Make a bucket, then an API token with
Object Read & Write for that bucket only, and paste the four values in.

- Once a piece is posted (and nothing else is scheduled for it), files only it uses are removed from
  this computer a few minutes later, after the stored copy is read back and found identical. Anything unfinished work, the
  library, the brand or a saved format still uses stays.
- Nothing is removed while an agent or a render is working, or soon after something asked for the file.
- You can still watch a removed file. Work that needs it fetches it back, and so does undoing "posted".
- Stopping backup brings everything home first. If one file can't be fetched, backup stays on;
  if the bucket no longer has it, you can choose to stop without it.
- Don't add an expiry (lifecycle) rule to the bucket: for removed files it holds the only copy.
- The keys are kept in `backup.json` in the studio's folder. The studio never hands them to agents,
  but anything running as you on this computer could read that file.

## Research

Agents read real posts, videos and pages for you, and you can paste a link yourself on the
Research page. That uses free programs already on your computer:

- [yt-dlp](https://github.com/yt-dlp/yt-dlp) for video sites, and [ffmpeg](https://ffmpeg.org) for frames and cuts
- Chrome or Edge, run with a separate profile that belongs to the studio; your own browser and its cookies are never touched
- Python, only for speech-to-text on videos without captions (set up from the Research page, into the studio folder)

What a site won't show is listed as missing. Some sites need you to sign in once in the studio's own window.

LinkedIn, without signing in: a post's page gives the whole text with its line breaks, who wrote it
and their followers, the date, reactions, comments and the first few comments. Agents find such posts
by searching the web, and each one is broken down into its opening before the fold, structure,
rhythm, proof, ending and how it sounds. A company page lists its recent posts with reactions, which
gives the usual for that company. LinkedIn never shows views to anyone but the poster, so reactions
are the measure there. Not readable without signing in: a person's profile and their list of posts
(the usual for a person comes from at least four of their posts read one by one), most comments, and
any picture posted with the words. LinkedIn also sends a visitor who reads many pages in a row to its
sign-in page, so a company page can fail for a while. Each of these is said where it applies, never
filled in. Signing in to LinkedIn once in the studio's window lifts most of it.

The studio's browser and video reader reach the web through a small filter on your computer that
refuses addresses on this machine or your home network.

When several strong posts share a shape, agents can save it as a **format**: at least three broken-down
posts that worked, from two accounts, plus an ordinary post read to compare against. An idea is only
called **strong** when posts from two accounts that did at least twice their usual show it.

Once an agent has read the web, what it wants every future agent to remember waits for your **Keep**
(unless it is your own words), and changes to the workspace, accounts, client statuses, your decisions
and anything it wants removed wait for one tap from you.

## Brand

One page per client: the accounts that post, the strategy, how they sound, competitors and creators.

An agent drafts strategy v1 and you **lock** it. After that nothing changes it but you: ask for a
change (or an agent suggests one from research, at most once a month) and it arrives as a proposal
showing exactly what would differ, with a reason for each change. Apply it as the next version or
discard it. Applying has an agent re-check the ideas still waiting. Every version stays in History.

Voice rules, words and examples are notes every agent reads, for the whole client or one person.
Competitors and creators show only what was read: a follower count or posting rate an agent records
has to say where it came from.

## Library

Sheets for characters, products, places, the brand kit and references: each shows the views it
still lacks, and the words every prompt repeats for it. Drop photos in, or ask an agent. Codex and
Antigravity can be asked to make missing views with their own image tools (not yet tried end to end);
an agent without one uses a connected image tool once you OK the cost, or writes the prompts for you.

**Playbooks** say how images, video, multi-shot video, creator-style video, motion graphics,
carousels, writing and sheets get made. Agents read them before making anything. Open one and say
what should be different ("get this light in our videos", with a picture attached): the page shows
exactly what changed, keeps every version, and can be undone. A change applies to one client unless
you choose everyone. No playbook can switch off spending approval or your OK.

## Agents outside the app

The Agents page shows the one command that connects an agent running in your own terminal.
It gets the same actions the app has, and its changes appear in the open app as they happen.

## Working on it

```
pnpm dev        # rebuilds the web app and restarts the server on change
pnpm test
pnpm typecheck
```

To build a downloadable ZIP, use the official Node distribution pinned in
`.node-version` with its `LICENSE` beside the install, on the OS and architecture
you plan to distribute. Run `pnpm install --frozen-lockfile` and then `pnpm release`.
Use `pnpm release --offline` if the dependencies are already cached. The ZIP is
written to `dist/Content-Studio-<os>-<arch>.zip`.

- `shared/` the product model and the words used for it
- `server/` storage, actions (one definition each, used by the app and by agents), agent drivers
- `web/` the app
- `packages/` protocol clients copied from T3 Code (MIT); see `third_party/t3code`

## License

Content Studio is open source under the [MIT License](LICENSE): free to use, change and share, including
commercially, as long as the copyright and license notice stay with it. Code in `packages/` and
`third_party/` keeps its own MIT notices.

To contribute, see [CONTRIBUTING.md](CONTRIBUTING.md). Every change reaches `main` through a pull request.
