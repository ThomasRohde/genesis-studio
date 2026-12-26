# Reviewing a soundtrack in Genesis Studio

## Work on an editable film

1. Open a film and choose **Soundtrack** in Sequence. A scene with a score has a track that moves with the shot. Use **Start score** in the Sound layout on a saved, silent scene to write a first theme. Change the tempo or tone by selecting the part. The notes live in the scene's own code.
2. Select a shot's sound. A lead starts it before the cut and a tail carries it across the next cut when the original has material to spare. Drag an independent track to change its start. **+ Track** can place a scene score as music across many shots, even if the scene itself is never on screen.
3. **Mix and listen** prepares the waveforms. Check the level and listen to the transition. Place the playhead where another voice needs space, add a level point there and another where the music should return. Use Solo to check the source. Mute applies to the export.
4. Compare the last two auditions at the same time. Keep a named take to come back to this cut after a restart. **Save WAV** writes the complete mix. **Export film** includes the soundtrack by default.

A saved WAV is 48 kHz stereo with 24-bit samples. If the channels would exceed −1 dBFS, Studio turns down the entire mix by the amount shown. Listen again after lossy encoding. When a recording is used, check the disclosure on the actual film.

## Review a rendered file

Open a film in **Renders** and choose **Improve soundtrack**. Studio prepares an editable task for that file. Choose **Codex**, open **Model** and select a model marked **Audio input**. Select **Give to Codex**. The first comparison uses the original recording or a new render of the procedural scene.

Agents may review films by default. To stop that, switch off **App settings → Send sound and film frames to the agent**. The switch is independent of window pictures. Each request can share up to ten seconds and twelve frames.

**Listen with …** selects an available Codex model that explicitly advertises audio. With its usual model or an unconfirmed input, Studio shares measured levels only for the sound. Screenshots and timed pictures can help with rhythm and motion, but they say nothing about how an instrument sounds. When the model advertises text alone the film review omits the pictures too.

Open **Review material** in the task or in **Earlier work** to check which interval was returned, whether pictures went with it, and whether the agent received samples or measurements. The measurements describe a 24 kHz mono excerpt before playback, so they can differ from stereo export metering. The record tells you what Studio supplied. Check the reply for what the agent actually saw or heard.

If the scene has code in `scenes/sound`, edit that code and listen to the result in Sound. Decide on those changes there. A comparison mix is for a film without sound code or for extra layers.

For a new instrumental or effect, ask for a take. The agent writes a text, and the studio sends it to OpenAI through your signed-in Codex account. Each attempt uses the allowance of that account, even one that fails. The Agent view shows the text while the recording is being made. This is on by default. Switch it off with **App settings → Generate recordings**, or choose **Ask me before each recording** to approve or refuse each text first. Stopping cannot recall a request already sent. Codex runs without direct Sound access. Studio uses a separate local Codex app-server for the approved call and result lookup. Availability depends on your installed version and account.

To bring in an existing recording, choose **Import a WAV**, listen to it and import it. An agent can bring in a WAV that lies in the project folder with `sound.import`, unless you switch off **Import audio and 3D models**. Studio accepts WAV files up to 116 MB. It stores a fingerprint with the take. If the file changes or has no receipt, import it again.

**Play original** and **Play new mix** open the films in Renders. The export in `out/sound/versions` is named after its film, such as `emergence-mix-2.mp4`, and has a `.mix.json` recipe and a WAV snapshot for a procedural layer. Keep the referenced files with the recipe. A label in the film, its metadata, Renders and Agent identifies imported or generated audio, even after another mix. **Undo all** removes unchanged comparison exports from this round. Recordings stay available. Studio reports files it could not safely remove.

## Keeping a score

Choose **File → Projects → Save a copy** for an independent scene and score. Rename a project there to keep its versions and score together. Sound code is saved as you edit it. Decide on its round under **Sound edits** and on scene changes under **Task**. You can choose and start the same agent in Sound as in Picture.

A project saved in an older version may have no score. In **View → Sound**, choose its original score and select **Copy score**. Studio checks the saved scene before making a copy. Pick a score written for that scene's events. A scene with no source of those events may be silent.

If a window closed with edits, select **Open it** on the start page or **Recover** in Projects. New recovery copies remember where they were last saved. Save under a different name if somebody else changed that project. Older copies without that information need a new name.

## Comparing versions

In Renders, switch between **Original** and **New mix** while playing or paused. The player seeks to the same time and keeps your speed, mute and loop choices. The file details and file actions stay with the film you opened. A kept mix can find its original from the adjacent recipe while both files remain available.

## Agent permissions

Studio tells the agent which actions are off when it starts and when it picks up work. If the task requires a disabled action, the Agent view shows the command and its inputs. **Allow once** runs that request only. **Open settings** takes you to the persistent switches. **Continue without** declines the request. Pause, Stop and a two-minute timeout cancel unanswered requests. A separate recording decision still applies when enabled.

Consecutive reads share one line. Choose **Show all** for the individual actions.

## What the agent gets

- `sound.review` returns 12 ordered frames per film interval plus a mono 24 kHz WAV of up to ten seconds. It can substitute a scene mix, one procedural voice, or a take. Use shorter intervals for rapid motion. A film without sound returns images alone unless a replacement source is selected.
- `sound.takes` lists the imported and generated WAVs in `out/sound/takes`. Native generation is optional. Existing takes can be reused without it.
- `sound.remix` exports a new MP4 with AAC. It copies the video unless adding a visible label, which requires FFmpeg with drawtext and H.264 encoding. It adjusts gain, bass and treble, replaces the soundtrack or mixes a delayed layer with the original. Set `at` and `until` to limit an added layer to an interval, with `originalDb` set to 0 to preserve the bed. A short replacement ends in silence. Long recordings are trimmed to the film. The host needs FFmpeg and ffprobe. A video codec that cannot be copied into MP4 requires a compatible render first.
- Audio input and generation are independent capabilities. If a client cannot receive audio, it must disclose that limitation. Measurements alone cannot establish what the clip sounds like.

## Live acceptance check

Use an isolated host and a short test film containing a spoken cue that is absent from the filename and task. Ask for the exact cue, visual details at several times, and a comparison mix. Verify the transcript, the picture sequence, the actual calls to review both versions and the two playback controls. For the native path, request one new take. Check that the generated WAV is new, the recording label appears throughout the exported film, and the agent reviewed the last interval. The automatic tests use local media only.
