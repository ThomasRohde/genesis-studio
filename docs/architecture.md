# Architecture

Genesis Studio turns typed generator code into pictures. The same engine serves a person in the studio and an agent at a command line.

```
scenes/*.scene.ts ──► SceneDocument ──► Cooker ──► SceneValue ──► PathTracer ─┐
                          ▲   (edits)     (cached)   (functions     Raster ────┼─► PostChain ─► screen / PNG / ffmpeg
        studio, CLI, MCP ─┘                           of time)                 ┘
```

| Package | Owns | May depend on |
|---|---|---|
| `sdk` | Contracts, math, seeded randomness, parameters, documents. No DOM, no GPU calls | nothing |
| `geometry` | Outlines, extrusion, lathe, sweeps, gears, mesh checks | sdk |
| `gpu` | The one device, memory tracking, shader diagnostics, readback | sdk |
| `render` | Path tracer, raster preview, BVH, denoiser, bloom, grade | sdk, gpu |
| `runtime` | Validation, edits, history, cached cooking, simulation stepping, `Engine` | sdk, gpu, render |
| `simulation` | Stateful GPU generators | sdk |
| `library` | Generators and surface programs, and the list of all generators | sdk, geometry, simulation |
| `sound` | Sound code to plan, plan to samples, measurement, WAV. Runs anywhere without a GPU | sdk |
| `agent` | Protocol table, render host, CLI, MCP server, the process that runs sound code | sdk, sound. The sound process also library and runtime |
| `apps/studio` | The studio, the headless render page and the bridge between page and host | all |

## How a frame is made

1. The document is validated as a whole. Nothing renders from a broken document.
2. The cooker walks the graph. A node's key covers generator version, parameters, seed and upstream keys. Equal keys reuse the result.
3. Simulations advance to the opening of the shutter.
4. For every sample the tracer picks an instant inside the shutter, asks each instance set for its transforms, rebuilds the top-level BVH and traces one path per pixel. Motion blur needs no approximation and works for any motion.
5. Work is cut into submissions of about 100 ms, because Windows resets a GPU that is busy for 2 s.
6. The denoiser uses measured variance, normals, albedo and depth. Then come bloom, AgX tone mapping and the grade.

## Editable productions

[ADR 0009](adr/0009-editable-productions.md) records ownership, revision checks and the portable form. In the studio the Film layout puts Production next to Picture. Animation still edits one scene. `direction.ts` keeps the active production for the window. `production-commands.ts` describes the interface for the window, CLI and agent. `productions.ts` owns file operations and uses `project.ts` for working scenes. `share.ts` checks incoming packages and runs the existing review for foreign code. The scene engine and the sound worker read their usual inputs.

## Films

`render.video` writes every finished frame as a PNG into `<out>.frames`, and makes the video from them at the end. `film.json` in that folder holds the plan: the whole scene document and every setting that changes a pixel. The file name of the video and its codec are not part of the plan.

- **Stop and continue.** The same command with the same `--out` renders only what is missing. A later `--to` makes the film longer. `job.cancel`, a crash or a restart of the computer cost the frames that were in work, and nothing else. A crashed host blocks the folder for up to 30 s.
- **Another format** of the same film needs no render: give the same name with another ending, such as `--codec prores --out out/a.mov` after `out/a.mp4`. H.264 and H.265 share the ending mp4, so the second replaces the first.
- **No silent change of look.** Before a run adds to finished frames, or goes on after its page was lost, it renders one of them again and compares every pixel. When the source, the browser or the GPU driver changed, it compares three. A difference stops the film and names the first changed pixel and the likely reason. An edit that changes no compared frame goes through, and the report says so. Such an edit can still change the frames in between, so use `--frozen` for anything long.
- **16 bits.** `--depth 16` keeps the frames in 16 bits per channel, dithered for 10-bit video. Use it with `h265`, `prores` or `ffv1`, or to grade a still later. H.264 stays at 8 bits. Frames take several times the disk space, and those of 8 bits cannot join them.
- **Transparent.** `--transparent true` leaves out the environment and gives every pixel an alpha. `prores` becomes ProRes 4444 for editing, `ffv1` holds the exact frames, and `vp9` plays in browsers with colour at half resolution. The frames folder is a PNG sequence. Floors and walls belong to the scene, so switch them off, as in `--edits '[{"op":"set-param","node":"light","param":"floor","value":false}]'`. What the numbers mean is in [contracts.md](contracts.md#transparent-pictures).
- **4K.** 3840×2160 fits easily. Measured on the RTX 4060 laptop with 8 GB: the engine holds 1.1 GB for `calibration` and up to 1.9 GB for `light-laboratory`, and the whole card used at most 2.9 GB over all six scenes. A 7680×4320 still of `calibration` came out too, with 4.3 GB in use. Time and heat are the limit, not memory. A film of `perpetual-machine` with 16 samples took 7.8 s per frame at 16 bits, and the card slowed itself down on the way. Such a frame takes about 40 MB, so 20 s at 24 frames per second need about 19 GB of disk.
- **Shape.** A scene may say what shape its cameras were made for, such as `aspect: [9, 16]`. Without a size, a render has that shape: 720 × 1280 for this film. One side alone, such as `--width 1080`, sets the other.
- **Another cut.** `recut` makes a second film of the same world: new cameras for the shots that it names, its own keys for a parameter such as the light where it gives them, and everything else from the scene, also later changes. `scenes/perpetual-machine-vertical.scene.ts` and `scenes/emergence-vertical.scene.ts` are the vertical films. Sound follows the camera, so a film with other cameras needs its own: `sound.render --scene perpetual-machine --film perpetual-machine-vertical`. Google keeps 15% at the top, 35% at the bottom, 48 px on the left and 192 px on the right of 1080 × 1920 for the buttons of a Short, so the subject belongs above the middle. These numbers come from search results that quote Google, and are not checked against its own document.
- **Reels.** `film.reel --name showreel` joins parts of finished films after `reels/showreel.reel.json`. Every clip says why it is there. Cuts are exact to the frame. A clip and the reel may each have a sound file, and `<name>.cues.json` tells a composer where every cut lies. The command refuses clips of another frame rate or shape. `--draft true` leaves out clips whose film is not finished.
- **Simulations** replay from their start in a new page, which takes a while late in a film. Emergence came out identical after 15 s of replay, with a tenth of its bodies. If a replay ever differs, `--redoFrom <seconds>` starts again at a cut and sets the old frames aside.
- **Disk.** The job says how much the frames can take, and refuses to start when less than 2 GB would stay free. Frames are never deleted. Remove the folder yourself when the film is final.
- **Lost pages** are tried again three times in a row. The report counts them as `lostPages`.

The command ends with exit code 1 unless every frame is in the video.

## Renders
The view `renders` shows what runs, what stopped halfway and everything that is finished, whoever started it.

- **One list for all hosts.** Each host writes a small file per render to `.genesis/.renders` (`packages/agent/src/renders.ts`): scene, size, progress, and whether a person or an agent started it. The file beats every 5 s, so a render whose host went away shows as not finished after 30 s. Hosts in copies of the project under `out/` count too. A film of an older host has no such file, and its frames folder with the lock stands in.
- **Finished files** are found by a walk through `out/`, which takes about a second for 5000 files and happens at most every ten seconds. The formats of a film are one entry. Rows of 24 or more numbered pictures are frames of something and stay out.
- **Addresses.** A video element cannot send the token of the studio, so `/genesis/media/` has signed addresses. Each is good for one file in one form while the host runs (`media.ts`). It serves only pictures and films below `out/`.
- **Small pictures and copies** are made by ffmpeg at low priority and kept in `.genesis/.thumbs` and `.genesis/.copies`. A browser plays neither FFV1 nor ProRes, so such a film gets a copy the first time that it is opened, unless an mp4 of the same name is there. FFV1 with 16 bits decodes at about 4 frames per second, so the copy of a long film takes minutes.
- **Continue** takes the plan from `film.json` and not from the scene, so it is the same film even after the scene has changed. The comparison of frames above still applies. Films of a copy continue only from there.
- **Agents** read the same list with `renders.list`, for example to see whether another film holds the graphics card. Opening, stopping and continuing from the list belongs to the person. An agent stops its own film with `job.cancel`.
- Code opens the view at a render with `showRender(session, path)` from `ui/renders.tsx`.

## Cameras
A camera is a node like any other: a pure function of time that returns a pose. Two kinds place it, and four change or join what they get, so moves stack.

| Generator | What it does |
|---|---|
| `camera.framing@1` | Says what the picture shows: a subject, how much of the frame it fills, where it sits. Keys on `focalLength` alone make a dolly zoom |
| `camera.path@1` | Flies a smooth curve through up to eight points at an even speed. A closed path loops |
| `camera.move@1` | Adds dolly, truck, pedestal, arc, crane, pan, tilt, roll or zoom to any camera, within a given time |
| `camera.focus@1` | Stays sharp on a point while everything moves, and racks to another |
| `camera.handheld@1` | Adds the restlessness of a person. It differs by seed and closes with the loop |
| `camera.blend@1` | Travels from one camera to another, so two shots become one take |

- `camera.move` travels in shares of the focus distance, so a move works at every scale. A move in a loop needs `after: return`.
- `camera.inspect --scene <name>` tells how a camera feels without a render: speed in frame widths per second, jolts, the seam of the loop, and the range that is sharp.
- It also says what a shot shows. `shows` lists the objects that are in the picture all the time, and `outside` those that leave it or never enter: side, distance in frame widths and scene units, times to the frame, the place of the object (`at`) and a place at the same distance that is seen (`middle`). An object that no shot shows is also a note. A single part that no shot shows is listed as `part`, without a note, because it may stand there on purpose. `--edits` tries a place before the scene changes. Lighting rigs, and whatever surrounds the camera, are left out. The check measures outlines, so it does not know when one object hides another. The height of the picture follows from `aspect`, or 16:9.
- The preview has no depth of field and does not draw implicit surfaces. Check a rack focus with a few path-traced samples.

## Agents

`packages/agent/src/protocol.ts` lists every operation once. The CLI, the MCP server and argument checks derive from it. The host spawns Chrome without a window on the discrete GPU, and the page dials back. Pixels return over HTTP from an offscreen texture, never from a screenshot. The host listens on 127.0.0.1 only, and checks a per-launch token, `Host` and `Origin`.

### Agents and sound
Sound is worked on in rounds: `sound.begin` with the task in the person's words, `sound.work` to say where, `sound.set` and `sound.write` for changes, `sound.wait` and `sound.answer` for what the person says, `sound.listen` to ask them to decide. `source.write` refuses files under `scenes/sound` to agents, because a person may have paused the work or hold a value there. See [ADR 0004](adr/0004-sound.md). `sound.render` writes a WAV to `out/sound/`, or where `--out` says.

### Agents and the person who watches
The Agent view (`apps/studio/src/ui/agent.tsx`) shows the work of an agent, and the bar shows its state in one line. `WorkDesk` in `packages/agent/src/work.ts` keeps the rules, and the host asks it before every change that an agent makes in a studio window. An agent that works beside the windows is not held back.

- **A round** starts with `work.begin`, or with the first change. It belongs to one window and has one task. When that window is closed, the round goes on in the next window that has the same scene open and in which the person acts. A host has one round at a time.
- **Steps.** Each `scene.edit`, `source.write` and `scene.open` of the agent is one step, and `why` says what it is for. The person can take back one step. This is refused (`work.later`) when the same place changed again after it.
- **Notes.** The person writes a note, also about one thing in the scene, and `work.wait` gives it to the agent. `work.answer` answers it.
- **What the person shows.** Pictures that a person pastes, links, picks or draws on go with a task or a note (`shown.ts`, `STATE_DIR/work/shown`). The host reads their first bytes, keeps at most 8 MB each, and loads a web address itself, only from public addresses. The MCP server hands them out as images, once to each agent. They are for looking at only: no scene, project or web page can use them.
- **What the person changes is theirs.** A value they set during a round is held, and the agent's changes to it are refused (`work.held`) until they release it. It belongs to its scene: when the agent opens another scene, it goes with the copy of the person and comes back with it.
- **Pause** refuses every change (`work.paused`) until the person lets the work go on. Reading and rendering stay possible. There is one pause for picture and sound, and only a studio window can set or end it.
- **Values under an animation.** Keys on the timeline win over the value of a parameter. An edit that sets such a value is refused (`track.wins`), also in the trial edits of a render or a check, and the message names the edits that do work: `move-track` moves the whole animation, `set-key` changes one time. In the window a person's change adds a key at the playhead, says so, and offers to move the whole animation in its place.
- **Messages.** `work.show` and `work.answer` take up to 12,000 characters with simple Markdown, so a report fits. The view shows the beginning, and all of it in a window of its own. The text stays under "Earlier work".
- **What goes on.** `Launcher` follows the stream of a program that the studio started. `launch-read.ts` has one reader for each program, and `Watch` in `work-live.ts` turns what they read into sentences: what the agent reads, writes, tries, and what did not work, with the code while it is typed. The host sends this as the event `live`, at most eight times a second, and the view shows it below the steps (`agent-now.tsx`). A tool that takes longer says how far it is: the render page reports the samples of a picture, and a trial names its steps (`Launcher.step`). Claude keeps its thoughts to itself but tells how long they are. A program that sends nothing for four seconds is named as quiet, with the time. The tests play recorded streams from `packages/agent/test/streams`.
- **Working beside a window.** A Studio-started agent can keep a separate scene while it edits a film. The film, sequence, score creation, mix, take and preview commands still give their results to the round in the originating window. The permission checks and the target of scene commands stay the same. A step identifies the film separately from an undo receipt. Only the exact edit at the top of history can be taken back. A film and a named take survive Undo. The decision follows the film to its own working scenes. A subsequent empty stage has no claim on that history.
- **Ideas.** `work.show` may bring up to three ideas for what the person could ask next (`next`). They are buttons, and one press gives the words to the agent, as if the person had written them.
- **The end.** `work.show` asks the person to look. Only they can keep the round or undo all of it, which puts back what the agent changed in the scene and in files. Values that the person set stay, unless the agent had opened another scene in the round. When reversing a step or round, remove a new module in `library/src/made/` only if it is unused. Protect generators added in existing files too. Check the other windows, agent scenes, saved scenes, earlier versions, takes, recovery and saved render jobs, then check the file hash at the change. A file in use, changed later, new outside that folder or unsafe to check stays. The answer and the history name it (`left`) and can explain why (`whyLeft`). Notes, steps and texts are in `.genesis/<host>/work` and survive a restart.
- **What agents are told** is in three places: the prompt of a started agent (`packages/agent/src/launch.ts`), the instructions of the MCP server (`mcp.ts`), and two guides that they read as `scene.guide` ([making-good-scenes.md](making-good-scenes.md)) and `source.guide` ([writing-generators.md](writing-generators.md)). The examples in both guides are tested.
- **Code of an agent** is tried before it is written (`packages/agent/src/drafts.ts`, [ADR 0005](adr/0005-started-agents.md)): names that lead out of a picture, types, a run in the sandbox of the render page, and the shader compiler. A draft that fails is no step. `source.guide` gives an agent [writing-generators.md](writing-generators.md).

The commands are in `work-commands.ts`. Those marked `by: 'person'` need the ticket of a studio window, so no agent can keep its own work.

### What an agent sees of the studio
The decisions are in [ADR 0007](adr/0007-agents-look-into-the-studio.md).

- **`studio.look`** says what the window shows: scene, open views, time, shot, selection, camera, the kind of picture, speed, problems and the last message (`ui/report.ts`). With `picture` it also returns the picture. The last drawing is repeated into a texture of its own, so nothing on the screen changes, and the person is told each time: with a step in the Agent view while a round is open, and otherwise with a message. Of unsaved code an agent learns only how many files there are.
- **News.** The answer to a change carries `window` when the window said something new or its problems changed. It waits at most a second for the picture of that change, and a change never fails because of it. A scene that plays much slower after a change is news too (`RateWatch`).
- **`studio.show`** opens a view. It never closes or moves one, and opens nothing while the person types, drags, presents or has made one view large. The answer then says why.
- **`studio.measure`** plays a scene in the render page and measures each picture (`measure.ts`). With edits, both versions play the same moments of the film in turns (A B B A), and a difference counts only when it is larger than what the pairs differ among themselves. Windows refine nothing in that time. It is refused while a film renders. The answer names a part of the film that is much slower than the rest.
- Texts from a window may come from somebody else's project, so they are data. Folders of the computer and the token are taken out (`words.ts`).

### App settings
The view App settings (`ui/app-settings.tsx`) has the settings of the app itself. What agents may do is in `.genesis/settings.json` and holds for every window and host of the project. The desktop app reads from the same file whether it may search for updates once a day. That is only on or off: where an update comes from and which key it needs stand in the program. The rest, such as how long a resting picture is refined, is kept in the browser (`ui/prefs.ts`).

- Everything is allowed until the person switches it off, also importing audio and 3D models from the project folder and generating audio with a sound model. One choice is off at first: that the person decides about each generated recording. `needsOf` in `settings.ts` says which switch a command needs, and a test fails when a new command has no decision.
- The host checks it in `run()` for every caller without the ticket of a window, so also for MCP and the command line. The refusal is `agent.permission`.
- A file that is missing allows everything. A damaged one never does: the last good settings hold, or nothing is allowed when there are none, and the view says so.
- Code from somebody else's project still runs only after a yes, and web sites still cannot reach the host. No switch changes that.

### Several windows and agents
- **A caller** is a person, known by the ticket of a studio window, or an agent, known by its name in `x-genesis-agent`. The name comes from `GENESIS_AGENT`. The MCP server makes one up for each connection, and the command line is `agent`. Names keep honest agents apart and protect nothing.
- **Place.** `Windows.place` decides where a call about the open scene goes. An agent stays with the window that was in front when it began, also when that window reloads. If the window was closed, its next change is refused once, so that it cannot land in another window. Without a window, or after `scene.use --window beside`, an agent has an open scene of its own in the render page (`createExecutor` keeps one history for each).
- **Whose work.** Every step carries its author. An agent undoes only its own steps. When it opens another scene over unsaved steps of the person, the host first writes a copy with the project and the last saved state (`yours-` under `kept`), and the window offers it back. `work.swap` changes the two scenes, keeps the one of the agent beside it, and pauses the agent. Taking back the round gives the person their unsaved scene too. A change is refused when another scene is open than the one the agent worked on last (`scene.changed`).
- **Nothing is lost.** Unsaved scenes of windows and agents are copied to `.genesis/<host>/kept`, 50 at most, and the copy goes when the scene is saved. A new window offers the last one of a closed window. The render page gets the scenes of the agents back after a reload, without their steps.
- **One host.** The host stays on while a window is open, and `host.stop` then needs `--force`. When several programs need a host at the same moment, only one starts it.

## The studio window

Everything between the bar and the play controls is a view in a dockview layout: it can move, float, open in a window of its own (`popout.html`) or close. `ui/views.ts` lists the views and is all that the rest of the studio knows about them, so a test or an agent can open one with `genesis.views.show('code')`. The View menu brings closed views back. `ui/menus.ts` lists the commands of the one menu bar, in a browser and in the desktop app alike. What only the app can do stands there too and shows when the app gives the page `genesisApp`. A command is in a menu or a button in the bar, never both. Each starting layout keeps its own arrangement in this browser.

A WebGPU canvas cannot change its document, so the picture gets a new canvas when it moves to another window. Time runs on without a picture.

### The Sound layout
The views `agent`, `network` and `score` (`src/sound`) show one round of work on the sound. Code and Picture are the shared views, so the editor follows the agent or what the person selects.
- `Room` is the one place that knows the state. There is one for each session, and it reads `sound.state` when the host says that something changed.
- `render.worker.ts` makes samples from the plan, one sound at a time, and keeps the sounds whose part of the plan did not change. The picture's time follows the sound while it plays.
- A number is written once, when the person lets go of it, and never while they drag. The host then holds it.
- Brass marks the agent and what it changed. White marks what the person selected.

## A scene as a web page

`packages/agent/src/web.ts` builds one HTML file from a scene. Vite bundles `apps/studio/src/web/main.ts` with the scene, its models, its soundtrack and only those files of `library/src/made/` that it uses. The code stands in the file as compressed text, is unpacked by the browser and starts from a blob, because a page that is opened from a folder may load no module beside it. `Share.partsOf` says which files and models belong to a scene, for project files and for pages. A window sends its open scene with a picture to `/genesis/web`, and the answer is shown before anything is saved. An agent uses `web.save`, which writes to `out/web`.

## Editing source in the studio

The editor reads and writes files only through the host (`source.*`). Writable are `.ts` files under `scenes`, `packages/library/src` and `packages/simulation/src`, without tests. Dotfiles and `.genesis` can never be read. A file is written only when a person presses Save, and never over a change on disk that they have not seen.

The editor is Monaco (`src/code`, loaded with the first code view). It has one language: TypeScript that knows the WGSL in templates marked `/* wgsl */`. Everything it says about a shader comes from the browser's own compiler, so the editor and the picture cannot disagree:
- `templates.ts` fills the holes of a template. Values come from the shaders that the window has compiled (`recordShaders`), so types work in files whose shader has run. A shader counts as readable only when its version on disk compiles.
- `lens.ts` asks for the type of an expression by adding `let x: bool = …;` before the statement and reading the complaint. The rest of the function goes, so half a line does no harm.
- `explain.ts` turns complaints into plain words and a repair. `words.ts` holds what the editor knows about each function, type and keyword, with graphs.

Two changed copies of a shader can lie over the draft. Both exist in this window only (`Session.lay`), and both have limits on their loops:
- **A value in the picture.** `probe.ts` copies the program, notes the chosen value at its place and paints it as the base colour. Everything else gets a colour that means "no value". The path tracer takes one sample of the first surface, so each pixel is a real value, and the number under the mouse is exact. It works for finishes and implicit shapes, not for traced shapes, fog and compute kernels.
- **A number that somebody drags.** The number becomes `frame.knob`, so the picture follows without a new compile. The text changes at the same time, and the draft takes over at the end of the drag. Whole numbers, constants and the heads of loops only change the text. `source.write` refuses files that read `frame.knob`, because it is 0 in every render outside of the editor.

There is one editor for all views. A view points it at code with `session.reveal({ file, find, by: 'person' })` (`ui/place.ts`), by file or by scene node, and by text or by line. Text is better, because it stays right when lines move. `session.codeAt` is the line that a person chose there, so a view can select what belongs to it. A person always gets to the place that they selected. An agent's place waits behind a button while a person works in the editor or has edits that are not saved. `session.mark(file, changes)` shows old values struck through before the new ones, without a change to the file, and `session.below` draws under the text.

A frozen host leaves the editor out (`source.frozen.tsx`), because nobody can edit there.

### TSL sketches

A sketch teaches TSL, the shading language of three.js, and has nothing to do with the film. It exports the parts of a material (`colorNode`, `positionNode` and so on) and a `shape`. Its text stays in this browser, and nothing is written to disk.

- `sketch/frame.ts` runs it in a frame with an origin of its own (see Trust). three.js remembers where in the sketch each node was made. While it writes the shader, the frame notes the type and the WGSL of each node and the lines of the sketch behind each line of WGSL.
- `ui/easel.ts` is the studio's side: the sketches, the frame, and what the frame reports. `ui/sketch.tsx` shows the text, the picture and the WGSL.
- `code/tsl.ts` holds what is known about each word, `code/js.ts` turns mistakes into reasons and repairs, and `code/tsl-language.ts` brings both into the editor.
- A shown value is written to a variable at the place where its node is computed. The frame then draws it into floating-point numbers and reads them back, so the number under the mouse is exact.
- three.js 0.188 frees the buffer behind `time` with the first material that used it. The frame therefore keeps old materials and frees them together.

A draft passes three stages while it is typed, and each one names the line that is wrong:
1. The TypeScript service checks types.
2. The host bundles the draft, and a worker in a sandboxed frame cooks the open scene with it. The frame has no origin, network, storage or GPU, and it ends after 12 seconds.
3. The GPU compiles changed surface and shape programs. Loops get a limit, a small picture measures the cost, and then the draft shows in the picture.

After Save, new generators replace the old ones between two pictures. Undo steps, the camera and the time stay. The render page reloads instead, so a running job fails rather than mix two versions. Projects (`project.*`) live in `scenes/saved`. Each save keeps the version before it, and a removed project moves to `scenes/saved/.removed`.

Broken source does not need a restart. Each scene file loads on its own, so a half-written one is only left out (`scene.broken`). When the library does not load, `start.ts` reports the file, the line and the reason (`page.broken`), and the page starts again at the next source change. A frozen host keeps its source, so there the fault is final.

## Models that a person brings in

`models/<name>-<hash>.model` is the studio's own form of a model: a short description and the numbers of its triangles. The original file is not kept. The hash comes from the content, so the same file gets the same name in every copy of the project (except a file with a PNG that the reader makes smaller, because another version of zlib may pack it in another way), and a scene that misses its model works again when somebody brings the file in.

- **The way in.** The Library view and a drop on the picture send the file to the host (`POST /genesis/models`), and `pnpm genesis model.import --file` does the same from a terminal. Reading takes place in a process of its own without rights: it can read the source of the studio, and nothing else. It has no environment, no way to start programs and two minutes of time. It opens no address that the file names.
- **Limits.** 256 MB, 500,000 triangles, 1.5 million points and 128 materials. A file beyond them is refused with the reason in words. The first picture of a model with 500,000 triangles holds the window for about two seconds (measured on the reference computer), once per window.
- **Images.** PNG, JPEG and WebP, taken by what the bytes are and not by their name. The reader checks type and size, and copies only the parts that make the picture, so place, time and camera of a photo do not stay in the project. It unpacks nothing, with one exception: a PNG above 2,048 pixels is written smaller there, for at most a minute for each model. The browser unpacks the images for the picture. Limits: 8,192 pixels on a side in the file, 2,048 when shown, 48 MB packed and 256 MB on the card for each model, 128 images. What is made smaller or left out stands in `notes`. After large scenes with images, the browser may keep some hundred MB on the card until it closes. Measured with Chrome 159.0.8154.113: about 800 MB after a few swaps, then level, while the studio's own memory came back each time. An empty page that only unpacks and closes images shows the same, so the cause is assumed to be in the browser. An image outside the file must be chosen together with the model.
- **In a scene.** The generator `model.imported` has the parameters `model` and `size` and those of every plain shape. A cook asks for the model with `context.model(id)`. It is one object in memory for as long as it is in use, so the triangle tree is built once. Moving, turning and scaling only change its matrix.
- **What stays out.** Movement, bones, cameras, lights, painted shadows (occlusion) and images for special effects. `notes` in `model.list` says what was left out.
- **Agents** import a file that lies in the project folder with `model.bring`. A path or a link that leads out of the folder is refused, and the file passes the same reader and limits. The switch **Import audio and 3D models** takes it away. Work without a way to the models, such as the trial of a draft, uses a plain block in their place.
- **Removing** moves the file to `models/.removed`, which is not in the repository. Check for uses in the same scene records as for generator removal. Only a person can explicitly override that check in the Library.

## Trust

A model file is data from a stranger. "Models that a person brings in" says how it is read.

A saved scene or generator runs as trusted code in the page. The sandboxed frame protects only the trial of a draft, so read a module from a stranger before you save it.

A TSL sketch runs on an origin of its own, such as `http://s4k2x.localhost:<port>`, that has two files and may connect to nothing. It cannot read the studio, its token or a source file. ADR 0003 has the reasons and the limits.
### Film guide

The optional guide is a docked view. The start page passes the choice to the window when the film opens. The guide reads the same production as Sequence, including its frame rate and duration. It opens the existing panels and never writes an edit, permission or preference into a project. The ordinary workspace remembers its tab. The [manual exercise](filmmaking.md) uses the controls in a Windows build.

### Editing time

[ADR 0010](adr/0010-one-film-clock.md) defines the sequence. The Production, Shots, Sequence and Film preview views share a session through `direction.ts` and `cut.ts`. Thumbnails use a separate cooker. The saved source is selected by scene id and camera id. `sequence.ts` contains the edit algebra and the mapping between clocks. `sequence-render.ts` plans groups of the same view, feeds them to the host's normal frame writer and streams the cut to FFmpeg. A cue sheet and a completed film are published only after the exact output length is checked.
### Sound on the cut

[ADR 0011](adr/0011-film-sound.md) explains the film mixer. `mix.ts` places sound from a cut. `mix-assets.ts` resolves local receipts. `mix-render.ts` captures score performances and prepares temporary decodes. `mix-output.ts` streams the master using the pure envelope and meter functions in `packages/sound`. The timeline and Mixer share `listening.ts`. When comparing two versions the audio player supplies the playhead. The film's render job uses the same master writer.

[ADR 0015](adr/0015-film-music.md) covers independent music. `music.tsx` owns one unsaved phrase. `music-audition.ts` plays a selection in a worker and stops it when the selection of bars or the notes change. `musicPlan` in `packages/sound` shares the scene instrument compiler with the host. A save is a single revision-checked `mix.edit`. The editor cannot write a recording.
### Directing alternatives

[ADR 0012](adr/0012-creative-review.md) records the ownership of a creative decision. `alternatives.ts` derives the editable fields. `Productions` alone allocates a new working scene edition and publishes the change. The window compares up to three takes, optionally beside today's cut. It uses `ReviewClock` over actual exported previews for synchronized playback and `thumbnail` for the frame under the pencil. The agent can submit named trials and review the resulting media through Studio's existing permission checks. The person closes a thread and chooses a combination in the same window, including when no agent has run.
### Review input and handoff

For a started program, model discovery belongs to the launcher. Film review sends sample data only for a selected model advertising audio. The host checks cancellation and the permission again at the end of the extraction. A review stays possible while the work is paused. An excerpt's peak and root mean square describe the same mono conversion used for listening. Only a short receipt of the material returned survives with the round. The existing external MCP contract can return both media types and the client decides which blocks it can use.

Launching can take long enough for an earlier window to withdraw the task. Recheck the launch request, current round, pause and presence of the requested task before spawning. A new task can still join the queue during discovery. A stopped provider leaves the round and its decisions on disk. A person can close it or choose a provider to resume. On restart a program receives the last step states and outstanding notes through `work.wait` and `work.state`. A handoff carries no program credentials or private model session.
### Delivering a film

[ADR 0013](adr/0013-delivery.md) describes the queue. `Delivery` in the window and `sequence.plan` share the host's size and storage calculation. `sequence.render` saves the immutable render input and a visible job before entering `DeliveryQueue`. Only the worker acquires `Film` locks, computes a new mix and streams frames into the encoder. `RenderEntry` persists transitions alongside the host heartbeat. Renders discovers existing jobs after restart. A user can choose which to continue and in what order. The app waits briefly for cleanup on normal shutdown.
### Verification and picture storage

Opening the Film editor asks `sequence.plan` to check for a local preview. The host checks completed delivery records for the same production, starting with the latest. Only compatible preview formats qualify. It matches the edit, build and audio, then verifies the manifest and movie bytes before returning a path. Unrelated edits do not require reading movie bytes. The window uses the ordinary Renders player address. A stale response never switches the editor or starts playback. If a clip changes, the old movie is still in Renders. For a live sound edit, the existing audition path can mute the original soundtrack and play the current mix over unchanged pictures.

[ADR 0014](adr/0014-delivery-proof.md) separates playback, verification and an editable copy. `manifest.ts` checks the probed streams before publication and computes the delivery fingerprints. `sequence-render.ts` checks the frozen picture and sound inputs. `renders.verify` reads the finished file on demand, compares the saved production and checks whether the ticket can still supply an independent cut. A changed or missing file is never silently rebuilt.

A listed frame may be incomplete. The worker checks PNG structure, dimensions, precision and chunk checksums under the shot lock before counting reuse. It renders faulty frames again. `storage.ts` clears only identified, single-link pictures in an ordinary shot folder with its own Studio plan. Running sequence jobs block a clear. Paused and interrupted jobs keep their files. A cancelled or failed job reserves its cache for seven days unless dismissed or replaced. A current ticket protects its own shot keys across engine updates. When a legacy job cannot be reconstructed, Studio still shows estimates and withholds the clear action. A picture lock has an owner token and expires after 30 seconds. A new job or a clear may take over an expired lock. Both check their ownership before changing files. Old numbered frame fragments can be cleared after their job no longer needs them. The top-level desktop output location can be on a different drive.
