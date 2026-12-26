# Reviewing a soundtrack in Genesis Studio

Open a film in **Renders** and choose **Improve soundtrack**. Studio prepares an editable task for that file. Choose **Codex**, open **Model** and select a model marked **Audio input**. Select **Give to Codex**. The first comparison uses the original recording or a new render of the procedural scene.

For an original instrumental alternative, turn on **Allow Sound generation for this run** and ask for a new take. This uses the signed-in account and can consume its Sound allowance. The switch resets on launch. Generation depends on the account and installed Codex runtime. The app allows only Sound generation and result lookup for this run. The empty working directory, read-only sandbox and shell restrictions still apply. The private importer saves a validated recording and its continuation separately in the project's ignored output tree.

**Play original** and **Play new mix** open the films in Renders. The mix is a separate export in `out/sound/versions`. The film and source files stay intact. If you ask for procedural code changes, review those separately in the Sound tab and keep or undo them there.

## What the agent gets

- `sound.review` returns 12 ordered frames per film interval plus a mono 24 kHz WAV of up to ten seconds. It can substitute a scene mix, one procedural voice, or a take. Use shorter intervals for rapid motion. A film without sound returns images alone unless a replacement source is selected.
- `sound.takes` lists WAVs in `out/sound/takes`. Native generation is optional. Existing takes can be reused without it.
- `sound.remix` copies the video stream into a new MP4 and encodes AAC. It adjusts gain, bass and treble, replaces the soundtrack or mixes a delayed layer with the original. Set `at` and `until` to limit an added layer to an interval, with `originalDb` set to 0 to preserve the bed. A short replacement ends in silence. Long recordings are trimmed to the film. The host needs FFmpeg and ffprobe. A video codec that cannot be copied into MP4 requires a compatible render first.
- Audio input and generation are independent capabilities. If a client cannot receive audio, it must disclose that limitation. Measurements alone cannot establish what the clip sounds like.

## Live acceptance check

Use an isolated host and a short test film containing a spoken cue that is absent from the filename and task. Ask for the exact cue, visual details at several times, and a comparison mix. Verify the transcript, the picture sequence, the actual calls to review both versions and the two playback controls. For the native path, explicitly opt in and request one new take. Check that the generated WAV is new, the exported video stream matches the original, and the agent reviewed the last interval. The automatic tests use local media only.
