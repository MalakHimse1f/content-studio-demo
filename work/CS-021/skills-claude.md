# CS-021: skills and tools to understand an example's format

Research by Claude, 2026-12-04. Read only: no studio code changed, nothing signed up for, no keys used. Every probe in section 4 ran on this Mac today, in a scratch folder outside the repo.

The job: a person shares one example. The agent studies it and writes a style (CS-020) that lets another agent make the same format on a different topic. So the question per kind is what the agent must be able to see, hear or measure to describe the format exactly, and whether the models' own reading and vision already do it.

## 1. What matters most

1. **Delivery is the same as in CS-018.** Claude runs with no skills and asks before every shell command; Codex runs with plugins off; Antigravity sees only the studio's MCP server. So anything below reaches the agent one of two ways: a studio tool that runs on the server (no prompt, works for all three agents), or text in the instructions (the style-making task text, the MCP instructions, a playbook). An installed skill is not a dependable route. Every candidate below is marked with the route it would take.
2. **The models read and see well, but they cannot hear, and they only see the frames they are given.** For written kinds and single images, native reading and vision plus a good method are probably enough. For video, motion and voice, the limit is what the studio hands over: which frames, which numbers about sound and timing. That is where the real gaps are.
3. **The studio misses cuts on edited shorts.** On the reference short Lane already studied by hand (YouTube `HWWrHm4JbEQ`, 22 s), the studio's cut finder (`ffmpeg` scene score above 0.3, `server/src/research/video.ts:20`) found **zero** cuts. PySceneDetect's content detector found 6, at 3.9, 10.2, 12.0, 13.7, 14.6 and 17.6 s, which match the section changes in Lane's own hand analysis (4, 10, 12, 17.7 s). Frame choice, pacing and the movement readings all start from those cuts, so this is the first thing to fix for video.
4. **Several free pieces worked today with no keys.** macOS Vision OCR (4 s for 22 frames, with position and size of each line of text), whisper.cpp word timings (already installed, with a model already downloaded), YouTube word-timed captions (`json3`), instaloader carousel slides without signing in, trafilatura for article structure, librosa for pitch and loudness, and motiscope for easing (it named ease-out, linear and ease-in correctly on a test clip with known curves).
5. **Lane already has the best method for video formats.** `~/Documents/YouTube-Experiment` holds 28 format templates, each a `FORMAT.md` written by watching references frame by frame. The method there (section 3) is a better breakdown template than any outside skill found. Its own "Corrections vs catalog" tables show why: a format catalog written without watching closely was wrong about caption position, hook and CTA in most entries.
6. **The two kinds with real holes are carousels and voiceovers.** Carousels: the studio reads one picture at most, never all slides. Voiceovers: the studio keeps transcript segments with no word timing and no measure of pitch or pauses, and no agent can listen. Both need a studio tool; instructions alone will not do it.

## 2. What the studio can do today, and the gaps

Tools in `server/src/research/` and `server/src/ops/research.ts`:

| Tool | What it gives the agent |
|---|---|
| `capture_url` | Video (yt-dlp): numbers, caption, transcript from captions or local speech-to-text, comments, the file, frames, cuts, movement, sound. Page (studio browser): `innerText` of the page (up to 60,000 characters), first screenshot, a tall screenshot up to 3 screens, schema.org post data. |
| `capture_frames` | Contact sheet of 12 to 24 frames chosen around cuts, or up to 6 exact moments (`at`), or `show: movement` (half a second of trail per frame) or `show: sound` (spectrogram picture). Frames at most 720 px wide. |
| `motion.ts` | Per 0.5 s: how much the picture changes, camera move (pan, push, pull), how much moves inside the frame, per shot. |
| `hearing.ts` | Per 0.5 s loudness, hits with low/mid/high pitch band, steady pulse and BPM, quiet stretches, how many cuts land on hits. |
| `transcribe.ts` | Captions parsed from VTT (each caption line once), or faster-whisper `small` locally: segments with start times only. |
| `capture_text` | Pasted words of a post, 20 to 8,000 characters. |
| `capture_import` | A video, screenshot or document file brought in by hand. |
| `capture_analyze` | Saves the agent's breakdown: hook, beats with times, comment themes, and for word posts a `text` field that already asks for what the lines before the fold do, build, rhythm, proof, close and voice. |
| Playbooks | `shared/src/playbooks.ts` has general craft for carousels, motion, writing, text posts. None says how to study an example. |

Gaps per kind:

| Kind | Works today | Gap |
|---|---|---|
| 1. Short written | LinkedIn public posts read with exact text and line breaks (schema.org). Anything else can be pasted with `capture_text`. `capture_analyze` already prompts for the right format points. | X and Instagram captions only by paste. No numbers about shape (characters before the fold, line lengths, blank lines), so a style ends up with adjectives where numbers would do. Minor. |
| 2. Long written | Page text up to 60,000 characters. | `innerText` drops heading levels, list markers, bold, quotes and links, so the agent sees a wall of lines and must guess the outline. Pasting is capped at 8,000 characters, shorter than most newsletters. A document file (PDF, docx) brought in by hand is stored but not read. |
| 3. Images | A screenshot brought in by hand can be looked at. A page's first screenshot. | For a post read from a site, "The picture posted with it: only the words and counts were read" (`capture.ts`, `#fromPost`). No exact text, colour or size readings. |
| 4. Carousels | Nothing beyond the first picture or a screenshot. | No way to get all slides in order: Instagram image posts are not video so yt-dlp fails; LinkedIn document posts are a PDF behind a viewer; TikTok photo posts are not handled. A PDF brought in by hand is not split into pages. |
| 5. Videos | Frames, transcript, movement and sound readings, comments. | Cut finder too strict for edited shorts (zero cuts on the probe). On-screen text is only what the agent can read off small frames; no positions, sizes or timings. Word timing is lost (VTT lines deduplicated; local speech-to-text gives segments only), so caption chunking and sync can't be described. At most 24 frames, so the first 3 seconds get 5 frames. |
| 6. Motion | Same frames, movement readings per 0.5 s, `at` up to 6 moments. | 0.5 s steps are too coarse for moves that take 0.2 to 0.6 s. No easing, stagger, or hold measures. No burst of frames over a short range. |
| 7. Voiceovers | Transcript, loudness per 0.5 s, quiet stretches. | No word timing, so no words per minute per sentence and no pause map. No pitch, no emphasis, no measure of energy changes. No agent can hear the file, so tone is guessed from words. |

## 3. What Lane already has

| Where | What | Use for CS-021 |
|---|---|---|
| `~/Documents/YouTube-Experiment/Channels/*/Templates/*/FORMAT.md` (28 of them) and `concept-studio/template-references/HWWrHm4JbEQ/analysis.md` | The breakdown method that already works. Frames every 0.25 s for the first and last 6 s. Three references per format compared side by side. Fixed sections: Units, Sequence, Pacing (a change every N seconds), Transitions, Visuals (frame layout with pixel positions, text layout, text behaviour with sizes and colours, footage treatment, opening and ending frame), Audio (voice in words per second, music bed by dB floor, effects with times). A table of "reusable job / visible treatment" per time range. A "measured versus chosen" note. The topic, footage and creator are stated as not part of the template. | The best ready-made template for video and motion styles, and the right shape for the others. Put it in the instructions for making a style. It also already notes the cut-finder trap: "scene detection finds only 7 because the card is part of the frame." |
| `~/Documents/Freeze-Frame-Productions-site/research/linkedin/brand-leader.md` | LinkedIn archetypes (contrarian take, data post, story, lessons list, behind the scenes, framework carousel, before and after), hook rules, body structures (Robinson; Acosta's SLAY; PAS; Welsh's order), line break and length data, close types, 15 hook templates. | Vocabulary for naming a short post's format. Text for the instructions. |
| `~/Documents/YouTube-Experiment/concept-studio/research/drama-format-study-2026-10-15/analysis.md` | Per video: spoken opening with times, first frame, sequence with times, hook mechanism, what to reuse and what to avoid. | Second example of the same method. |
| `~/.agents/skills/hyperframes/references/motion.md` | Motion measured frame by frame from launch films: ease by role (`expo.out` arrivals, `power2.inOut` camera, `power3.in` exits), springs by damping ratio, exits 40 to 50% shorter than entrances, overlap at 30 to 50%, stagger (letters a frame apart, words 60 to 120 ms, list items 40 to 80 ms), hold of 0.5 s plus 0.3 s a word, title size 4 to 9% of frame height, cut rhythm, a table of nine transition builds, and "defaults that look generated". | The vocabulary a motion style should be written in, so the next agent can build it. Also `npx hyperframes snapshot --at ... --against ref.mp4` makes a side-by-side sheet, which is a ready scoring aid. |
| `hyperframes/references/review.md`, `story.md`, `storyboard-format.md` | Beat sheet review, "describe each beat frame in one sentence as a stranger would", storyboard front matter (`format`, `duration`, `arc`). | Shape for the video style's beat list. |
| `~/.agents/skills/media-use/scripts/transcribe.mjs` | Parakeet (via `parakeet-mlx`) or whisper.cpp, outputs `{text, words:[{text,start,end}]}`. `npx hyperframes audio <video> --json` for where sound hits and how loud. `media-treatment --analyze` for a colour grade reading. | Proof that word-level timing is the norm in Lane's stack. Parakeet is not installed; whisper.cpp is. |
| `~/.claude/skills/watch` = `~/.codex/skills/claude-video` (bradautomates/claude-video, 22.7k stars) | yt-dlp, ffmpeg frames, captions or Whisper by API key. | Same job as `capture_url`. Its Whisper fallback needs a Groq or OpenAI key (the session hook says so). Nothing new for the studio. |
| `~/.claude/skills/humanizer` | Writing cleanup. | Already a studio playbook. Not about format. |
| `~/Documents/playout/guidance/judge.md` | Four judges, each scores 1 to 10 on named dimensions, "5 is a competent first draft a team would rework", must open the images, must list what it could not check, compare sheets of expected beside actual. | The judging pattern to reuse for scoring styles (section 7). |
| `work/CS-018/harness/` (`bench.mjs`, `score.mjs`, `verify.mjs`) | Runs `agent_ask` on a fresh studio from a read-only copy of the sample data, reads back what was saved, checks it with a script. | The harness to extend for CS-021. |
| `~/.claude/skills/brandkit`, `image-to-code`, `color-expert`, `better-colors` | Making brand boards and pages; colour naming and contrast. | `color-expert` could name a palette in plain words. Minor. |

Nothing in Lane's folders has a carousel breakdown or a voice delivery breakdown.

## 4. Probes run today on this Mac (no keys)

All in the session scratch folder. Test media: Lane's reference short `HWWrHm4JbEQ` (360 x 640, 22.2 s; yt-dlp gave only 360p today), an Anthropic engineering article, NASA's public Instagram, and a 4.5 s test clip made with ffmpeg where a box moves with known easing.

| # | Probe | Result |
|---|---|---|
| 1 | Studio cut finder (ffmpeg scene score above 0.3) on the short | **0 cuts.** At 0.1: 10 hits in clusters (0.03, 0.13; 3.83, 3.93, 3.97; 4.57; 10.2, 10.23; 17.7, 17.73), which merge to 5 and still miss 12.0, 13.7 and 14.6. |
| 2 | PySceneDetect `detect-content` via `uvx --from scenedetect[opencv-headless]` | **6 cuts: 3.87, 10.20, 12.03, 13.73, 14.63, 17.60 s.** Matches Lane's hand analysis. 8 s including first install. `detect-adaptive` found none on this clip, so the detector choice matters. |
| 3 | macOS Vision OCR (25-line Swift file, compiled with the system `swiftc`) on 1 frame per second | 22 frames in 4 s. Read the captions word for word with position and size: two to three uppercase words per caption, top at 27% of frame height, text height 4.4 to 5.3% of frame; the hook headline at 10% of frame height. Also read the full in-game description card. Missed part of the stylised hook line ("VIOLET IS A MOVEMENT GOD" came back as "BOLI"). Mac only. |
| 4 | whisper.cpp (`whisper-cli`, already installed, `ggml-base.en` already in `~/.cache/whisper`) with one word per segment | 12 s. Word start and end times for the whole voice. About 3.5 to 4 words a second, no pause over 0.25 s. |
| 5 | yt-dlp `--write-auto-subs --sub-format json3` | 81 words with their own start times (for example "The" 0 ms, "new" 160, "Deadlock" 360). Free word timing for any YouTube video with automatic captions. The studio asks for VTT and keeps one time per line. |
| 6 | ffmpeg `silencedetect` (-35 dB, 0.2 s) and `ebur128` | 3 quiet gaps; integrated loudness -31.9 LUFS. Instant. |
| 7 | librosa (`uv run --with librosa`) pitch, loudness range, onsets | Median pitch 101 Hz, pitch spread 8.6 semitones (10th to 90th percentile), loudness range 11.9 dB, about 6.7 onsets a second, voiced 42% of the time. 37 s including first install. Music under the voice muddies pitch, so a voiceover reading needs the voice alone or a clean stretch. |
| 8 | motiscope `analyze_motion.py` (stdlib Python plus ffmpeg, MIT) on the test clip with known easing | Named all three moves right: ease-out, linear, ease-in. Starts within 1 to 2 frames. Ends of slow tails are cut short (the ease-out ended at 0.93 s, truth 1.1 s; the ease-in "started" at 3.4 s, truth 3.2 s), so durations read about 0.15 to 0.2 s short. 2 s to run. |
| 9 | motiscope on the gameplay short | Runs, but easing on live footage is noise (it called the whole thing "linear"). Its list of salient moments (peaks, holds, key poses) is still a good way to choose frames. It found no cuts either. |
| 10 | trafilatura `--markdown --formatting` on the article | 12 s with install. 2,700 words with the full heading tree (17 headings, two levels) and 42 list items. A 20-line stdlib script then showed the repeating shape: six "Workflow: X" sections of 120 to 220 words, 4 to 5 paragraphs and two short lists each. That repeating section template is exactly the format, and it is invisible in `innerText`. |
| 11 | textstat | Flesch-Kincaid grade 12.8, 134 sentences averaging 19.6 words. Works; adds little beyond the sentence count. |
| 12 | instaloader without signing in, NASA profile | Downloaded about 15 recent posts at 1440 x 1440, carousel slides as `_1.jpg`, `_2.jpg` in order. No login. (`--count 3` was ignored.) A single post works with `instaloader -- -SHORTCODE`. |
| 13 | Pillow palette (median cut, 6 colours) on the two slides | Hex plus share, for example `#918c7e 21% #32393f 20% ... #b2a489 9%`. Matches what native vision describes (cool grey with warm amber highlights). |
| 14 | Native vision on the same slide (Claude reading the JPG) | Described it fully without tools: top-down orbital photo, 1:1 full bleed, low warm side light, blue-grey with amber highlights, no text, window reflections at the bottom edge. Enough for a style; the palette tool only adds exact hex values. |

Not tested: LinkedIn document carousels (no public example URL to hand; the page loads the document through a viewer, and fetching its PDF or page images needs checking in the studio browser), TikTok photo posts (gallery-dl claims support), Gemini video (needs a key), Deepgram and AssemblyAI (need keys).

## 5. Candidates, by kind

Columns: what it adds; cost and auth; route (S = studio tool on the server, I = instruction text); tried here without keys.

### General (every kind)

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **A study method in the instructions** (Lane's FORMAT.md shape, adapted per kind; "measured versus chosen"; strip the topic; name what could not be read) | Makes every style the same shape and about format. Likely the biggest single win. | Free | I | Method read; it produced 28 working templates |
| **Format-not-topic check** in the method: list the example's nouns, then make sure none is in the style | Stops topic leaking into the style | Free | I (or a stdlib check in the scoring harness) | No |
| Gemini native video and audio input | The only option that hears and sees together; describes tone, delivery, music and timing at up to 24 frames a second. | API key. Flash-Lite about $0.10 to $0.30 per million input tokens, roughly 6,000 tokens a 60 s clip at default resolution, so a fraction of a cent. Free tier exists. | S (studio calls the API with a key it holds) | No (key) |
| openclaudia `video-ad-analysis` skill (757 stars, updated 2026-12-01) | A breakdown template: first 3 s hook, timeline, tactics, CTA, "replicable patterns". No video engine of its own. | Free | I (copy the headings) | Read only |
| Anthropic `brand-voice` plugin (`guideline-generation`) | How to write a voice guide from sources. Brand-wide, not one example. | Free | I | No |
| Twelve Labs MCP (Pegasus, Marengo) | Video search and analysis across a library | Free plan, then paid; key | MCP connector, asks per call | No. Overkill for one example. |

### 1. Written, short form

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **None: native reading plus method** | Reads hook, line breaks, rhythm, proof, close. `capture_analyze` already asks for these. | Free | I | Yes, in effect: CS-018 voice work used this |
| **Shape numbers** (stdlib): characters before the fold (LinkedIn about 210, X 280), lines, words per line, share of one-line paragraphs, blank-line ratio, sentence length spread, questions, emoji, hashtags, list markers, links | Turns "short punchy lines" into "14 lines, 11 of them under 8 words". Makes the style checkable. | Free, about 30 lines of code | S (a field in `capture_get` for word posts) | Equivalent stdlib code run on the article |
| **Format vocabulary** from `brand-leader.md`: archetype names, hook types, body structures (SLAY, PAS, AIDA, BAB, Hook-Story-Offer), close types, broetry | Lets the style name the structure so another agent can follow it | Free | I | Read |
| voice-analyzer (michael-f-bryan) and voice-calibrator (notque) skills | Pattern: measure first, then interpret, then write a SKILL.md. Built for 3 to 50 samples and for voice, not one example's format. | Free | I (borrow the pattern) | Read only |
| linkedin-analyzer (ClawHub) | "Single post deconstruction" headings | Flagged suspicious by ClawHub, needs a scraping key | Headings only | No |
| Capture for X and Instagram captions | Exact text without pasting | CS-018 options (proxy, instaloader caption) | S | instaloader yes (captions turned off in the probe) |

### 2. Written, long form

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **Markdown page read** (trafilatura, or Mozilla Readability plus Turndown inside the studio browser) | Heading tree, lists, quotes, bold, links kept. Without it the outline is guessed. | Free. trafilatura is Python (studio venv); Readability and Turndown are npm and run in the page the studio already opens. | S (`capture_url` page text becomes markdown) | Yes, trafilatura: full tree kept |
| **Outline numbers** (stdlib on the markdown): heading tree, words, paragraphs and lists per section, intro and close length, repeated section shapes | Shows the template (for example six sections of the same build) | Free | S | Yes |
| **None: native reading plus method** | Agents read markdown well. With Claude's own WebFetch the page may come back summarised by a small model, so exact structure is not guaranteed. | Free | I | Partly (depends on the fetch) |
| Longer paste and documents: raise `capture_text` above 8,000 characters; read PDF and docx brought in with `capture_import` (`pdftotext`, already installed with poppler) | Newsletters that arrive by email, gated articles | Free | S | `pdftoppm` present; not run |
| textstat readability | Grade level and sentence stats | Free | S | Yes; marginal |
| Frameworks: inverted pyramid, skyscraper, newsletter section templates, Ann Handley on ledes | Names for structures | Free | I | Read |
| style-analyzer, style-forensics skills | Paragraph and heading measures, "style DNA". Low adoption; voice-focused. | Free | I (ideas only) | No |

### 3. Images

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **None: native vision plus a fixed rubric**: aspect and crop, grid and margins, focal point, reading order, type (class, weight, case, size as a share of the frame), text placement and safe zones, palette in words, light, photo or illustration or render, treatment (grain, shadow, outline), what repeats as a brand device | Covers almost all of it | Free | I | Yes (probe 14) |
| **Read the posted picture** at full size in `capture_url` | Today the picture is skipped for posts | Free | S | instaloader got 1440 px images |
| **OCR with boxes** (Vision on Mac; RapidOCR or Tesseract elsewhere) | Exact words, line count, text size and position as fractions of the frame | Free. Vision is Mac only; the studio also runs on Windows | S | Yes (probe 3) |
| **Palette numbers** (Pillow, or `ffmpeg palettegen`) | Hex and share of each colour, so the next agent matches colour exactly | Free | S | Yes (probe 13) |
| design-spec-extraction (pedronauck): one pass per dimension, JSON out | Method: separate passes for colour, type, layout | Free | I | Read only |
| CLIP Interrogator, image-to-prompt | A prompt guess. Weak on layout and text. | Free, heavy | Skip | No |

### 4. Carousels

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **All slides in order, Instagram**: instaloader (`-- -SHORTCODE`), no sign-in | The slides themselves. Without them there is nothing to study. | Free; Instagram rate limits; terms apply | S | Yes (probe 12) |
| **All slides, LinkedIn document posts**: read the document link the viewer loads in the studio browser, then `pdftoppm` to pages | Same, for LinkedIn | Free; may need the person's LinkedIn sign-in, which the studio browser already supports | S | No (needs a real post) |
| **PDF brought in by hand split into pages** (`pdftoppm`, installed) | Fallback for any platform: the person downloads or screenshots | Free | S | Tool present |
| **Slide sheet plus per-slide reading**: reuse `contactSheet` in `video.ts` for slides in order, OCR per slide, palette across slides | Words per slide, what repeats (page number, handle, header) by position, consistent grid | Free | S | OCR and palette yes |
| **Slide role rubric** in the method: hook slide, one idea per slide, swipe pull (cliffhanger line, arrow), recap, CTA slide; slide count; size (1080 x 1350 or 1080 x 1080) | Names the sequence | Free | I | Read |
| linkedin-asset-analyzer (reymerekar7) | Visual and structural reading only. Low adoption. | Free | I | No |
| ig-download-mcp (KaiQin04, instaloader inside) | Same as the first row, as an MCP server | Free; asks per call as a connector | Prefer S | No |
| gallery-dl | TikTok photo posts and more sites | Free | S | No |

### 5. Videos

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **Better cut finding**: PySceneDetect `detect-content` in the studio venv, or a lower ffmpeg threshold with merging plus a check | Right cuts, so frames, pacing and shot list are right | Free. PySceneDetect plus OpenCV headless about 60 MB in the studio venv. | S | Yes (probes 1 and 2) |
| **Denser opening and ending frames**: every 0.25 s for the first and last 3 to 6 s (Lane's rule), plus each cut | The hook, built frame by frame | Free (ffmpeg) | S | Method proven by Lane |
| **On-screen text over time**: OCR on the sampled frames, saved with time, position, size | Caption style (words per caption, case, position), hook text, labels, how long each line holds | Free | S | Yes (probe 3) |
| **Word timing**: YouTube `json3` captions; `word_timestamps=True` in the faster-whisper call the studio already makes; or whisper.cpp | Words a second, caption sync, where the speaker pauses | Free | S | Yes (probes 4 and 5) |
| **None: today's tools plus Lane's FORMAT.md method** | Baseline. Today's frames, transcript, movement and sound are decent once cuts are right. | Free | I | The method yes; the studio run not yet |
| Gemini video input | Sees and hears together, up to 24 frames a second | Key; under a cent a short | S | No |
| openclaudia `video-ad-analysis` headings | Extra names for hook and tactics | Free | I | Read |
| Hook Point, hook in 0 to 3 s then beats then proof then CTA, loop endings | Vocabulary. Most retention numbers online come from vendor blogs; use the structure, not the numbers. | Free | I | Read |
| Google Video Intelligence (shot and text detection) | Same as PySceneDetect plus OCR, hosted | First 1,000 minutes a month free, then $0.05 a minute; GCP account | S | No; local tools did the same |

### 6. Animations and motion graphics

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **Frame bursts**: `capture_frames` takes a range and a rate (for example 2.0 to 3.0 s at 15 a second) instead of at most 6 moments | Lets the agent see a 0.3 s move happen | Free (ffmpeg) | S | No, but it is a small change |
| **motiscope `analyze_motion.py`** | Per move: start, end, ease class and bezier, holds, stagger hint, loop check, salient frames | Free, MIT, stdlib Python plus ffmpeg | S (run on the server) | Yes (probes 8 and 9): right ease class on clean graphics; durations about 0.15 to 0.2 s short; noise on live footage |
| **hyperframes `motion.md` vocabulary** in the method | Writes the style in terms a maker can build: ease by role, overlap, stagger in ms, hold rule, transition builds, "defaults that look generated" | Free, Lane's | I | Read |
| **OCR per burst frame** | When each word or line appears and leaves, so holds and stagger can be measured | Free | S | OCR yes |
| **None: today's 24 frames plus `motion.ts` plus method** | Baseline. Enough for layout and type; not for timing. | Free | I | Not yet |
| Gemini at 10 to 24 frames a second | Describes kinetic type; not reliable for easing curves | Key | S | No |
| LottieFiles `motion-design-skill` | Easing and duration tables | Free | I | No |
| UX in Motion principles, Disney's 12 for motion design, Material 3 easing values | Names | Free | I | Read |

### 7. Voiceovers

| Candidate | Adds | Cost, auth | Route | Tried |
|---|---|---|---|---|
| **Word timing plus pause map**: as for video, plus `silencedetect` | Words per minute overall and per sentence, pause count and length, where pauses fall (before the payoff, after the question) | Free | S | Yes (probes 4, 5, 6) |
| **Prosody numbers**: pitch median and range, loudness range, energy per sentence, voiced share. librosa in the studio venv, or a pitch tracker in TypeScript next to the FFT `hearing.ts` already has | The only way an agent that cannot hear learns "low, flat, steady" versus "wide, rising, punchy" | Free | S | Yes, librosa (probe 7) |
| **Script shape from the transcript**: sentence length, direct address, questions and answers, lists, sign-off; norms (narration about 150 words a minute, ads about 170, tutorials 130 to 145) | Script structure; delivery norms for comparison | Free | I | Yes, from probe 4's transcript |
| Gemini audio | Tone, emphasis and energy described by a model that hears | Key | S | No |
| Deepgram Nova-3, AssemblyAI | Hosted word timing; filler words; diarisation | $200 and $50 free credit; keys | S | No; local timing already works |
| Hume Expression (prosody) | Emotion in the voice | Status unclear (a sunset notice for some products in 2026); key | S | No |
| **None: transcript only** | Script shape only. Delivery would be guessed. | Free | I | Probe 4 shows how much the numbers add |

## 6. Ranking: what to test first, per kind

"None" means today's studio tools plus a good study method in the instructions and no new tool. It is in every list as the baseline, and every combination is scored against it.

### 1. Written, short form
1. **None** (native reading plus the study method plus format vocabulary from `brand-leader.md`). Likely enough.
2. Shape numbers in `capture_get` for word posts.
3. Voice-calibrator's order (numbers first, then reading) written into the method.
4. Paste or capture for X and Instagram captions, so examples from any platform can be studied.
5. linkedin-analyzer headings as a checklist (no code).

### 2. Written, long form
1. Markdown page read (Readability plus Turndown in the studio browser, or trafilatura).
2. Outline numbers from the markdown.
3. **None** (native reading of whatever the agent fetches).
4. Longer paste and reading PDF or docx files brought in by hand.
5. textstat.

### 3. Images
1. **None** (native vision plus the rubric).
2. Read the posted picture at full size in `capture_url`.
3. OCR with boxes.
4. Palette numbers.
5. Per-dimension passes (design-spec-extraction method) in the instructions.

### 4. Carousels
1. All slides in order: instaloader for Instagram, PDF pages for LinkedIn, PDF split for files brought in by hand.
2. Slide sheet plus OCR per slide.
3. Slide role rubric in the method.
4. Palette and grid check across slides.
5. **None** (first picture or a screenshot). Expected to fail; tested only to show the gap.

### 5. Videos
1. Better cut finding (PySceneDetect content detector).
2. On-screen text over time (OCR on frames).
3. Word timing (`json3`, faster-whisper word timestamps).
4. **None** with Lane's FORMAT.md method and denser opening frames.
5. Gemini video input, once Lane adds a key, as the "sees and hears" comparison.

### 6. Animations and motion graphics
1. Frame bursts over a range.
2. motiscope on the server.
3. hyperframes `motion.md` vocabulary in the method.
4. OCR on burst frames for text timing.
5. **None** (24 frames plus `motion.ts`).

### 7. Voiceovers
1. Word timing plus pause map.
2. Prosody numbers (pitch, loudness range, energy per sentence).
3. Script shape and norms in the method.
4. Gemini audio, once a key exists.
5. **None** (transcript only).

### Order of work
The cheapest wins that help several kinds come first: the study method (all kinds), word timing (video, voice), OCR (images, carousels, video, motion), better cuts (video, motion), markdown page read (long form). Then the per-kind tools: slides for carousels, frame bursts and motiscope for motion, prosody for voice. Gemini goes last, as a comparison, since it needs a key.

Cross-platform note: Vision OCR runs on Mac only. The studio supports Windows (`tools.ts`), so a shipped OCR needs a fallback (RapidOCR in the studio venv is the likely one; not tested).

## 7. How to score a style

Reuse the CS-018 harness: fresh studio from the read-only sample data, the same request the app sends, read back what was saved, check it with a script, then judge.

**Per run:**
1. **Study.** Agent A gets one example and the request to make a style (CS-020 entry point). The style is saved.
2. **Make.** Agent B, a fresh session and the other provider where possible, gets only the style and a new topic for a different sample brand, and makes the thing (text in full; for images, carousels, video and motion, a storyboard or HTML render; for voiceover, a script with delivery marks, plus a TTS render only once costs are approved).
3. **Judge.** Three to four judges, as in Playout's `judge.md`, with images opened and anything they could not check listed.

**Scores:**
- **Same-format test (main score).** The judge gets the original, the made piece, and a decoy on the same new topic in a different format (made from a different style). Asked which of the two is the same format as the original, without being told which is which. Pass rate over runs is the headline number. This is hard to game and does not depend on taste.
- **Rubric, 1 to 10 per dimension, "5 is a competent first draft"**, dimensions per kind: short written (opening, length, line rhythm, structure, close, devices); long written (outline, section build, lede, close, lists and quotes); image (layout, type, palette, light and treatment, text placement); carousel (slide count, slide roles, per-slide layout, repeated elements, swipe pull); video (hook in the first 3 s, beat order, cut rate, caption style, framing, audio shape); motion (layout, ease character, timing and holds, transitions, type behaviour); voiceover (words per minute, pauses, pitch and energy shape, script shape).
- **Measured match where possible.** Compare the same numbers on both: characters before the fold and line counts for text; heading tree and section lengths for long form; palette distance and text size for images; slide count and words per slide for carousels; cuts per 10 s, caption position and size, words a second for video; ease class and hold lengths for motion (motiscope on both); words a minute, pauses and pitch range for voice. Pass inside a stated tolerance.
- **Topic leak.** Script check: the example's distinctive nouns (names, product, subject words) found in the style. Zero allowed. And the judge confirms the made piece is on the new topic.
- **Consistency.** At least three examples per kind, each studied by Claude and by Codex, each style followed on two new topics. The kind holds when the same-format pass rate and the rubric median clear the bar on every example and both providers.

**Fixtures with known answers** make the measured checks trustworthy: render motion clips with HyperFrames where the easing, holds and stagger are set in code (probe 8 did this with ffmpeg); write a text post with known shape numbers; build a carousel with a known slide count and grid. A tool or method that can't recover a fixture's known values is not ready for real examples.

**Variants to compare per kind:** none; each tool alone; the top two or three together; Claude versus Codex as the one studying. Record time and tokens too: a tool that adds a minute for no score gain is out.

## Sources

- Studio code: `server/src/research/{capture,video,motion,hearing,transcribe,tools,ytdlp,browser}.ts`, `server/src/ops/research.ts`, `server/src/mcp/instructions.ts`, `shared/src/playbooks.ts`.
- Earlier survey: `work/CS-018/skills-claude.md`, `work/CS-018/results-competitors.md`, `work/CS-018/harness/`.
- Lane's: `~/Documents/YouTube-Experiment/Instructions/format-templates.md`, `Channels/AI/Templates/overhead-evidence-cards/FORMAT.md`, `concept-studio/template-references/HWWrHm4JbEQ/analysis.md`, `concept-studio/research/drama-format-study-2026-10-15/analysis.md`; `~/Documents/Freeze-Frame-Productions-site/research/linkedin/brand-leader.md`; `~/.agents/skills/hyperframes/references/{motion,review,story,storyboard-format}.md`; `~/.agents/skills/media-use/scripts/transcribe.mjs`; `~/Documents/playout/guidance/judge.md`.
- PySceneDetect: https://www.scenedetect.com
- trafilatura: https://trafilatura.readthedocs.io
- instaloader: https://instaloader.github.io
- librosa: https://librosa.org
- whisper.cpp: https://github.com/ggml-org/whisper.cpp
- motiscope: https://github.com/kumarsashank/motiscope (134 stars, MIT, last push 2026-07-28)
- bradautomates/claude-video: https://github.com/bradautomates/claude-video
- openclaudia video-ad-analysis: https://github.com/openclaudia/openclaudia-skills
- Anthropic brand-voice: https://github.com/anthropics/knowledge-work-plugins (partner-built/brand-voice)
- voice-analyzer: https://skills.sh/michael-f-bryan/skills/voice-analyzer ; voice-calibrator: https://skills.sh/notque/claude-code-toolkit/voice-calibrator
- design-spec-extraction: https://skills.sh/pedronauck/skills/design-spec-extraction
- linkedin-asset-analyzer: https://skills.sh/reymerekar7/rm-skills/linkedin-asset-analyzer ; linkedin-analyzer (flagged): https://clawhub.ai/Behruamm/linkedin-analyzer
- ig-download-mcp: https://glama.ai/mcp/servers/@KaiQin04/ig-download-mcp
- LottieFiles motion-design-skill: https://github.com/lottiefiles/motion-design-skill
- UX in Motion: https://uxmag.com/articles/creating-usability-with-motion-the-ux-in-motion-manifesto
- Gemini video understanding and pricing: https://aistudio.google.com/docs/video-understanding , https://aistudio.google.com/docs/pricing (prices as of early December 2026; check before paying)
- Twelve Labs MCP: https://docs.twelvelabs.io/docs/advanced/model-context-protocol
- Google Video Intelligence pricing: https://cloud.google.com/video-intelligence/pricing
- Deepgram pricing: https://deepgram.com/pricing ; AssemblyAI billing: https://assemblyai.com/docs/billing-and-pricing ; Hume: https://dev.hume.ai/docs/expression-measurement/faq
