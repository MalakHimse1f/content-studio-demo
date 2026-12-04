# R4 verification

The Windows headless Chrome walkthrough ran in a scratch studio under AppData Local Temp. It started with Lane's saved iPhone settings camera plan as a research source, kept an idea in the browser, and opened a storyboard prepared from that source. The walkthrough used two FFmpeg test camera takes and a Windows system voice test recording. The diagram, whoosh, music tone and meme cue were made locally for this check.

- Attached two rotated HEVC MOV takes and one M4A through the same file inputs the person uses. Chose the second camera take and the separate voice take. The camera preview played upright at 360 × 640. The automated test checked original bytes, source links, and the message for camera recordings missing required sound.
- Retimed three captions, set a light zoom on the cut and mixed two sound cues with music. The sound picker and Final showed the unreviewed test meme cue. The ad reel test refused a meme sound as a transition and accepted the light whoosh. The export recorded six direct input files.
- While the caption editor was open and scrolled, an external update changed another caption. The editor stayed open at the same scroll position with the local unsaved words intact. The revised caption appeared in the export.
- Approved a 7.2 s H.264/AAC video at 1080 × 1920 and 30 fps. I inspected both frame sheets, which cover the full video at ten frames per second. They show the upright camera take, the zoom settling after the cut, the caption pop and fade, and clear frames between captions.
- FFmpeg measured integrated loudness at -17.3 LUFS and true peak at -0.9 dBTP. The voice windows averaged -17.7 and -15.9 dBFS. The whoosh peaked at -15.6 dBFS. The music tone fell by 15.4 dB under speech, and the meme tone appeared at its scheduled cue. This was a measurement check.
- A simulated folder selection in Chrome kept the file's folder path and skipped a text file. A separate synthetic 10-bit HLG MOV test converted to 8-bit H.264 with BT.709 transfer. The suite passed all 173 tests. Both TypeScript checks and the production build passed.

The checks used local test files and no live agents or paid services. Mac and Safari pickers, real iPhone footage, visual HDR colour accuracy, the native folder dialog, perceptual listening and a live agent responding to a comment remain unverified. The backup test checked which files can leave after posting, using local records.

The commit review found that uploading the original sound directly could bypass its Library licence and that a short take could cut captions or voice without a warning in Final. The follow-up verifies that a restriction applies to the original and the playable copy in Edit, Join and Final. Final lists cut captions and shortened voice, and acknowledges the exact joined timing before approval. The regression test checks that an acknowledgment for the previous cut cannot approve the new one.

The recheck exposed another timing difference using a recording with 1 s of picture and 2 s of sound. Join now saves the rendered shot lengths with the cut. The test confirms that Final uses the rendered 1 s, flags both shortened and missing captions, and includes voice added for the whole video.

After merging, a fresh UX review moved the Drafts action to the next missing recording. A Windows browser walkthrough showed two recordings left, then one, then **Next: Edit**, without closing the picker during take selection.

[Recording requests](../screens/r4/02-recording-requests.png) · [Selected takes](../screens/r4/03-takes-selected.png) · [Captions](../screens/r4/04-timed-captions.png) · [Sound cues](../screens/r4/06-sound-cues.png) · [Final review](../screens/r4/08-final-review.png) · [First frame sheet](../screens/r4/09-frame-sheet-01.jpg) · [Second frame sheet](../screens/r4/09-frame-sheet-02.jpg)
