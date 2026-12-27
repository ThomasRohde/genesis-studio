# Genesis Studio 2.0

A film now has its own scenes, sequence, soundtrack and history. You can move between a single camera and the whole cut, keep alternatives, and return to the exact moment you were watching.

[Make an eight-second film](filmmaking.md) · [Review a soundtrack](sound-review.md) · [Build the Windows program](../apps/desktop/README.md)

## 2.0.1 for Windows

You can open **View → Code** as soon as the first window appears. Studio unpacks the editor before it starts, including when it has to rebuild its cache. This can add a little time to the first start after an update.

You can search **Files** while Studio finds the shaders in the picture. The file you choose stays open when that search finishes. Existing projects and films keep their formats.

## Begin with a scene or an idea

Choose **New film**. Start with all the cameras in a scene, or leave the cut empty and browse shots. **Show film guide** puts the next steps beside your work. The guide is available again in **Help**.

Choose **Direct an agent** to start with a brief. For an existing film open it first and use **Agent**. You can give a direction for the whole production, point to a place in a frame, or ask for alternatives. Check the provider, model and permissions before sending anything. The agent uses your account. **Picture**, **Film**, **Sound** and **Renders** also work without an agent.

## What stays editable

| Work | Where to find it |
| --- | --- |
| Geometry, camera, lighting and simulation | **Picture** and the scene source. **Edit camera** opens the selected shot at the right moment. |
| Timing | **Film**. Trim, split, move or repeat clips. Set holds, fades and dissolves. Give a moment a name. |
| Music and effects | **Sound**. Follow a scene's action or place an independent track on the film clock. Write and revise notes, bridge a cut and compare mixes. |
| Creative decisions | **Production**. Keep takes, leave comments, compare versions and accept selected changes. Use **Open as a copy** to branch from an earlier take. |
| Screenings | **Renders**. Follow or pause a job, resume a stopped export, verify a finished copy and manage temporary pictures. |

The cut saves as you edit it. Use **Save scene** for picture edits. **Keep a take** preserves a version of the production. **Save film as a file** makes an editable `.genesis` package. Choose the takes to include. Comments and decisions are opt-in. **Export film** makes a movie for watching. **Save WAV** writes the full mix.

## Coming from 1.0.1

### Before updating on Windows

1. Save each open scene, decide on any agent changes and finish running exports. Plan to start a new export if you leave one unfinished. An earlier version may have used a different renderer.
2. Choose **File → Open my folder**. Leave this folder open in Explorer. Close all Studio windows and wait for Studio to finish saving.
3. Copy that entire folder somewhere safe. Include projects, changed code, generators, recordings, models, renders and earlier versions. A single scene saved as a file omits its score and history.
4. To keep local settings, render records and agent history as well, back up `%LOCALAPPDATA%\Genesis Studio\state` separately. Keep both backups private. Leave the program and its temporary working copy out of the backup.
5. Update Studio, reopen your work and check the pictures and soundtrack before removing either backup.

### Opening earlier work
- Existing projects remain available in **File → Projects**. Keep editing a single scene, or use it as an opening scene for a new production. The film works on a copy.
- A scene saved by an earlier release can be missing its procedural score. Open the scene and choose **View → Sound**. If the original is available, find it under **Choose a score** and press **Copy score**. The choice is yours. Studio does not guess the source from a title.
- **Renders** can still show earlier films, including silent films. Older exports may have no verification data. For new sequence exports, keep the `.cues.json` file beside the movie. **Verify film** checks the file and reports whether the saved cut has changed.
- A paused 2.0 export resumes from its saved settings when its inputs still match. Studio checks the sources, engine and cached frames. If those no longer agree, read the message in **Renders**. Keep the original sources and start a fresh job for a changed cut.
- Use this version or a later compatible version to continue a multi-scene film. The older editor does not understand the film package. A single-scene file and a complete production share the same extension. Review the contents before sending or accepting either.

## Control what leaves the computer

Making and scoring a film by hand works locally. An agent request can send instructions, code and approved media to the chosen provider. Review permissions in **App settings**. Check the task's input report to distinguish actual pictures and sound from measurements. A model that gets only levels cannot judge musical balance by ear.

Importing media, reviewing excerpts and generating recordings have separate permissions. Recording generation can use the allowance on your Codex account. You can turn it off or require a decision about individual recordings. A film using a recording carries that fact with it, and Renders shows it too.

Read code that comes with a production. Accept it only from a source you trust. A generator runs inside Studio. You can inspect the contents before committing to a copy.

## What to check before delivery

1. **Make preview** checks movement and the mixed soundtrack. Some reflections, glass and soft lights look different in a path-traced export.
2. Keep a take and try a short screening at the intended quality. Look for flicker on fine detail and apparent reversals in repetitive motion. More samples can reduce noise. Slower motion or a higher frame rate can help with reversals.
3. Check storage before starting a large job. Reuse depends on the shot, source, engine and quality settings. Stills and soundtracks are not a replacement for a backup of the editable film.
4. Watch the entire movie with sound. Verification checks the file and its technical properties. You decide if the picture and sound work together.
