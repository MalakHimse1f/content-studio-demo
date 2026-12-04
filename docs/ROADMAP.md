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
First real clip (Kling, 2026-12-03): the screen stayed green except a 0.6 s lead-in, where the model
kept the photo's own screen. The studio now carries the screen through such stretches, offers the
lead-in trim, and the playbook greens the still first when the model keeps its first frame. A dark
fringe around the thumb was halved (before/after crops `fringe-*-before-after` in the same folder);
a faint edge remains on some frames.
Not yet proven: a clip from a paid video model made with the green still.

## R2. Real-photo start frames for organic-looking people

Any photo or video with a person that should look real rather than cinematic or produced (organic,
UGC, influencer, when research says that is the right kind) starts from a real photo of a similar
scene, not a generated one. The person in it is replaced using the character sheet.

Done when: images and clips made this way, next to ones generated from nothing, look like a phone
photo of our character; no trace of the original person; the character matches the sheet.

Built: the real-photo playbook (default), `startPhoto` with source and licence, `start` on every
place, shown beside the result; checks for licence and disclosure. Not yet proven: a real swap with a
paid image model, judged against the character sheet.

## Both

- Keep where each start photo came from, and its licence, with the file.
- Prefer photos that are free to reuse (the person's own, or a licence that allows changing them).
  A photo taken from elsewhere without that can get the published post taken down or claimed by
  whoever owns it.
- AI-made presenters and testimonials stay disclosed.
