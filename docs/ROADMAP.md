# Roadmap

Lane's words for R1 and R2 are in `BRIEF.md`, B4. Each is its own item. Test both once built.
Both are built (2026-12-03). What is proven and what is not is at the end of each item.

## R1. Screen-in-hand video (a real screen recording on a device someone is using)

For app and SaaS videos ("why did nobody tell me about this???"). Research still comes first: the
workflow is offered when the researched format calls for it.

1. The person adds a screen recording of the app.
2. The agent finds a photo of someone using the target device (laptop, desktop or phone). No face in it.
3. The photo is the start frame for a video model, asked to turn the device's screen into a green screen.
4. The studio lays the screen recording over the green area, following it as the camera and hands move.

Done when: a finished clip made this way, reviewed frame by frame, holds up (screen stays inside the
device, fingers pass in front of it, no green fringe, text readable).

To work out while building: following a moving, partly covered screen (keying plus corner tracking);
matching brightness, blur and reflections; what to do when the model fails to keep the screen green.

Built: Edit → the shot → four steps (recording, photo, green-screen clip, overlay). The overlay is
`server/src/media/screen.ts` (pure) run by `screen-run.ts` in its own process. Proven on made-up and
real-photo clips with real screen recordings of the app; frames in `docs/judges/screens/r1-r2/`.
First real clip (Kling, 2026-12-03, 500 credits): the screen stayed green except a 0.6 s lead-in,
where the model kept the photo's own screen. The studio now carries the screen through such
stretches, offers the lead-in trim, and the playbook greens the still first when the model keeps its
first frame. The dark fringe around the thumb was removed (crops `fringe-*-before-after` in the same
folder). All 121 frames of the relaid clip were reviewed.
Not yet proven: a clip from a paid video model made with the green still.
The owner on the phone sample (2026-12-03): "in a real scenario we would need to capture screen
recording of a real mobile app. The UI doesn't fit here." That clip used a recording of the studio's
own web interface at phone width. It shows the overlay holding up and is not an example of a finished
piece. Nothing more is generated for it. A real one needs a recording made on a phone in a real
mobile app, which the playbook and the shot's first step now ask for.

## R2. Real-photo start frames for organic-looking people

Any photo or video with a person that should look real rather than cinematic or produced (organic,
UGC, influencer, when research says that is the right kind) starts from a real photo of a similar
scene, not a generated one. The person in it is replaced using the character sheet.

Done when: images and clips made this way, next to ones generated from nothing, look like a phone
photo of our character; no trace of the original person; the character matches the sheet.

Built: the real-photo playbook (default), `startPhoto` with source and licence, `start` on every
place, shown beside the result; checks for licence and disclosure.

Tested with paid models (2026-12-03): two free-licence start photos, the character and product sheets
swapped in with Nano Banana 2 (260 credits), animated with Kling 3.0 Pro (800). The hook clip went
soft and lunged at the lens in the middle; the studio kept both good ends and remade only 3 s (300).
The agent's review passed that repair, but the second judge panel found the loaf still changed shape
from about 1.8 s to 3.1 s. Those frames are now cut out for free (one jump cut, 3.2 s shot) and all
214 frames of the rejoined video were reviewed.

Side by side with the hook generated from nothing (same model, sheets, words and motion prompt; 130
for the still, 400 for one 4 s take): both stills pass as phone photos. The one from nothing is more
centred and tidy, with a posed smile; the one from a real photo keeps the odd framing, the crowded
loaf and the crumbs on the counter. The take from nothing turned the loaf right round and broke into
a wide grin; the first take from the real photo lunged at the lens. One take each is too small a
sample to say which start animates better.

## R3. Text-only posts (built 2026-12-03)

The owner's words: "We need support for text only posts. For example: exec on LinkedIn. Research and
building need to be updated. I think the workflow itself also needs to allow the user to select types
of posts they want to generate."

Built: kinds of posts picked wherever ideas are asked for, remembered per workspace and enforced for
agents. LinkedIn post pages read through their structured data (words, author, reactions, comments).
Text breakdowns and text formats. Own posts pasted on the account for the voice. A Writing view in
place of the canvas: three drafts in a feed frame with the fold and the limit, editing in place,
asking about selected words, gaps answered inline, copy, final.

Run end to end with a live agent (Claude Opus, medium) for a made-up executive with four pasted
posts: the voice was learned and held for approval, research gave four text ideas from real LinkedIn
posts and their reactions, saved no format because it could not confirm an outlier, and three
distinct drafts came out in that voice with the unknown facts left as blanks.
Limits: LinkedIn shows single posts without signing in, not a person's post list or views; company
pages come through unreliably.
Next: signed-in LinkedIn reading of a person's own posts; X post pages (X shows little without
signing in); a "first comment" field for links, since LinkedIn shows posts with links to fewer people.

## Both

- Keep where each start photo came from, and its licence, with the file.
- Prefer photos that are free to reuse (the person's own, or a licence that allows changing them).
  A photo taken from elsewhere without that can get the published post taken down or claimed by
  whoever owns it.
- AI-made presenters and testimonials stay disclosed.

## Next, one at a time in this order

Lane's words are in `BRIEF.md`, 1c. Each one is reviewed by a judge when built, and its fixes land
before the next begins. Every change on an open screen appears without a reload.

## R4. Recorded voice and camera, and formats as a framework

When research says a format needs the person's own voice or footage, the studio asks for that
recording, takes the file (a picker that works on Mac and Windows, iPhone `.mov` included) and lets
them choose between takes. Sound effects, transition sounds, music and animated captions are building
blocks an agent can combine. Formats the owner already makes are offered as presets, and any other kind
of content can still be made. Research, then concept and storyboard, then refinement from comments.
Each sound keeps its source and licence, and unreviewed ones are marked where they are chosen.

Built 2026-12-04. The Windows walkthrough went from a researched idea to an approved 7.2-second
video using two test camera takes, a voice recording, timed captions, a whoosh and music. It exercised
rotated HEVC import and a live edit while the caption dialog was open. See the
[verification notes](judges/results/r4-evidence.md) for the remaining platform and recording checks.

## R5. Meme and reaction videos

Offered when research supports it, for any kind of client: the person reacts to a clip, case or post,
with the source and the reaction laid out together.

Built 2026-12-04. A shot can use one credited source excerpt full-frame or stacked above a
recorded take, with independent timing and a choice of which clip is heard. The local export tests
checked both pictures, timing, audio, and approval of a silent meme with captions.
Chrome also verified the preselected research clip, camera upload, visible stacked portrait
preview before joining, and the source credit in Final.

## R6. Final step with the timeline and comments

A playback bar with the video and audio channels from Edit. The "ready to look at" panel is removed or
rebuilt. A Comment button (key C) turns on comment mode: select a stretch of any channel and say what
is wrong. The agent works on it, reports in the comment as it goes, and the page updates in place.

Video Final shares Edit's timeline and adds review-only controls. A click marks a time, and dragging
or using the keyboard marks a range. The comment stays with the reviewed cut, and the comment thread
shows its own request's progress and links to the finished revision when available. Standalone and
earlier renders use Video and Mixed audio when the source timing cannot be verified.

## R7. One feedback rail

The side rail reads oldest to newest with the latest at the bottom, and gathers all feedback given
anywhere in the studio.

The project Feedback rail links a comment to the original card, draft or cut when it is available.
A saved comment keeps its original label even if its target was removed. Board sends, reviews
and general requests appear in the same list. New replies follow the bottom while you are there.
When you scroll back to read, use Latest feedback to return to the newest entry.

## R8. Comments on Board and Drafts

The same comment mode on the Board and Drafts steps, as the way to send feedback about a specific thing.
