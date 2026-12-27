# Production development record

[Roadmap and acceptance gates](roadmap.md) · [Architecture](architecture.md) · [Contracts](contracts.md)

## Current state

**2.0.1 · Windows maintenance release.** Integrated the first-launch editor repair in [#23](https://github.com/ThomasRohde/genesis-studio/pull/23) at `4d76d0b` and the 2.0.0 verification record in [#24](https://github.com/ThomasRohde/genesis-studio/pull/24) at `1693f65`. The editor branch passed 1,598 tests, with one optional provider test skipped. No change to the project format or the update key.

**2.0.0 · Published 27 December 2026.** The owner integrated the earlier stack in `d3a76ed` and `27f83b2`, including the code in the closed dependent requests. After #11 at `d9354db`, the follow-up started from `472c285` to preserve the split fade, preview, film list, rename and paused review changes. The owner integrated #12 through #22. Tag `v2.0.0` points to `d8af1db`, with the same source tree as #22. In the source checkout, `docs/evaluations/studio-2.0.md` covers the public files and the finished film.

| PR | Head | Work |
| --- | --- | --- |
| [#4](https://github.com/ThomasRohde/genesis-studio/pull/4) | `67e4939` | Continuity |
| [#5](https://github.com/ThomasRohde/genesis-studio/pull/5) | `da4fdff` | Productions |
| [#6](https://github.com/ThomasRohde/genesis-studio/pull/6) | `fdf3be3` | Direction |
| [#7](https://github.com/ThomasRohde/genesis-studio/pull/7) | `df7f19c` | Score and mixer |
| [#8](https://github.com/ThomasRohde/genesis-studio/pull/8) | `e291274` | Takes |
| [#9](https://github.com/ThomasRohde/genesis-studio/pull/9) | `f59667a` | Handoff |
| [#10](https://github.com/ThomasRohde/genesis-studio/pull/10) | `30f3516` | Delivery |
| [#11](https://github.com/ThomasRohde/genesis-studio/pull/11) | `a8d9b88` | Verification and storage |
| [#12](https://github.com/ThomasRohde/genesis-studio/pull/12) | `089ff21` | Review of #11 · 1,541 passed, one opt-in skip |
| [#13](https://github.com/ThomasRohde/genesis-studio/pull/13) | `abf0fb5` | Film music · 1,552 passed, one opt-in skip |
| [#14](https://github.com/ThomasRohde/genesis-studio/pull/14) | `e11c16e` | First cut and task review · 1,556 passed, one opt-in skip |
| [#15](https://github.com/ThomasRohde/genesis-studio/pull/15) | `2c4ea75` | Workspace navigation · 1,563 passed, one opt-in skip |
| [#16](https://github.com/ThomasRohde/genesis-studio/pull/16) | `0f43972` | Preview continuity · 1,566 passed, one opt-in skip |
| [#17](https://github.com/ThomasRohde/genesis-studio/pull/17) | `de7d020` | Shared files · 1,581 passed, one opt-in skip |
| [#18](https://github.com/ThomasRohde/genesis-studio/pull/18) | `ba1bada` | Windows inputs · 1,584 passed, one opt-in skip |
| [#19](https://github.com/ThomasRohde/genesis-studio/pull/19) | `452d6e6` | Task playback · 1,591 passed, one opt-in skip |
| [#20](https://github.com/ThomasRohde/genesis-studio/pull/20) | `d88d9b7` | Windows import · 1,592 passed, one opt-in skip |
| [#21](https://github.com/ThomasRohde/genesis-studio/pull/21) | `2ef1b0a` | Film guide · 1,592 passed, one opt-in skip |
| [#22](https://github.com/ThomasRohde/genesis-studio/pull/22) | `680529a` | Windows candidate · 1,597 passed, one opt-in skip |
| [#23](https://github.com/ThomasRohde/genesis-studio/pull/23) | `339b053` | First use of Files and Code · separate from the 2.0.0 release |

## Flagship sketch

A small escapement sets a world in motion. Follow the pulse along an avenue of brass wheels to the armillary in a dark stone nave. A moon crosses the sun. The weight runs out. The last note is a single tooth settling into its stop. Work in a film of its own. Preserve every existing showcase scene.

## Baseline · 26 December 2026

Main, tag v1.0.1 and the latest public release agreed at `766108b`. The installed Windows executable reported 1.0.1.0 and its project pack reported 1.0.1. No open issues or pull requests. Existing experiments and older worktrees are outside this development copy.

Tested a fresh extraction of the shipped project pack with disposable data and person folders. Opened the actual Studio page on the local host in Chrome, 1350 × 840, RTX 4060. No recording generation or online import. Agent actions in this run were scripted through the product commands. Screenshots, logs and films stay local.

1. Open Perpetual Machine, inspect Sound, play, then save as a new project. The original shows its score and network. The copy has no entry in `sound.list`. The save wrote a scene alone and Sound looked for a directory with its new name.
2. Draw a box, send a task, change exposure from 0 to 0.65 and choose Undo all. `scene.get` is identical to the start, yet the window says “not saved” and `scene.kept` offers the copy after closing. The clean check compares object identity.
3. Open Quiet figure in a fresh window. Earlier work includes the unrelated request. The record has no project and the window uses the last round to suggest tasks. The Sound panel also tells people to open an external coding agent even with an in-app provider available.
4. The project pack took 4.1 s to prepare. The test page showed its cards in 1.7 s on a warm host. A 480 × 270 preview of the first three seconds at 12 fps took 4.82 s including polling. Repeating the job reused 36 of 36 frames. A procedural mix produced 3.000 s each of H.264 and AAC. A/B held a paused 1.1 s position and switched back during playback. Heard a repeating bright, pitched pulse with quieter mechanical ticks underneath.

## Continuity evidence

- Save As copies flat procedural source files independently when a scene first becomes a project. Rename changes its title, preserving the working name, version history and sound. No name heuristic is used to find the score of a legacy copy. In Sound, a person can select the original and have the isolated worker check it first.
- Exact Undo now recognizes equivalent scene data. Unsaved windows keep their saved reference and conflict hash. Projects lists recovery copies. An Undo in a different scene is refused and a later change is protected. Draft text, history and next ideas follow the scene. The remaining name-based boundary becomes an explicit production identity in 1.1.
- Repeated the baseline on the development app. Copied sound edited from 0.85 to 0.60 and back. The two 24-bit WAVs matched byte for byte (6,912,044 bytes each) after reopening. Kept an exposure of −0.25, tried 0.35, undid the second change, restarted the host and recovered −0.25 into the same save target. Quiet figure showed no earlier watch work.
- Upgraded the disposable 1.0.1 profile with the desktop working-copy builder. Its project and film were byte-identical across the change. Chose and copied the procedural score in the upgraded window. A live Codex task started there, compared the film with the alternate scene audio, changed just the copy from 0.85 to 0.70 and returned both decisions. Both were kept in the window. A separate local export confirmed the same three-second timing and quieter chimes. The measured full scene changed from −22.7 to −24.4 LUFS. The original source stayed at 0.85. No recording generation or import. One overlong listening cue was retried and led to a clearer tool description and limit.
- `pnpm check` passed 1,406 tests in 130 files with one opt-in live test skipped. Desktop types passed. A repeat staging run had a temporary browser locking its folder. The build host now prepares the page without prestarting that browser. Restaging succeeded. These trial builds omit posters. The full installer, signing and publication are outside this gate.

### 1.0.2 review and verification

Claude reviewed the initial diff at 39fbc85 once. Verified both reported object sequences already worked with the separate setting entries. Found and fixed a related case where a later edit to an agent-created object could disappear after reopening. Fixed Save As mid-task, rollback of a copied score if the scene file is locked, first save beside a scene's own score and recovery after an edit races a save. The live Studio saved a copy during a task, retained the draft, applied a second edit, undid both and saved the original exposure to the copy. A first full run caught an extra response field, now removed. The final `pnpm check` passed 1,412 tests in 130 files with one opt-in live test skipped. A fresh unpacked Windows build opened in 6.5 s, saved a scene with its own sound, showed the graph and closed normally. This build preceded the review corrections.

## Editable productions · 1.1

- [ADR 0009](adr/0009-editable-productions.md) explains the production file, separate scene and score copies, named takes, revision checks and the bounded .genesis package. The screen and tools share the same commands and protections.
- In the running development application, copied Perpetual Machine, added Calibration, kept a named take, renamed, undid and redid the rename, duplicated and exported 26,407 bytes. Refusing foreign code on a second profile wrote no projects. Accepting it opened two scenes with nine score files and three camera shots on the watch. The earlier take opened independently with its network and waveforms.
- A manual Library upload was mistaken for an agent when imports were switched off. Reproduced the refusal. Restored the window identity on upload, tested agent refusal and manual acceptance with the same settings. After adding a local four-triangle OBJ, transferred the 40,852-byte package to a second profile. The model, two scenes and both named takes arrived. A scripted host edit returned through the Agent view and Undo all reversed the title.
- A live in-app Codex round saved another named take, changed the title, reread the result, identified the opening shot and score, and returned to review in 47 s. Kept in the UI. Before and after showed identical direction and scene records. Initial checks exposed missing activity descriptions for the new commands. Check the release build again at the following gates.

- Full `pnpm check` passed 1,431 tests in 132 files, with one opt-in live test skipped. Desktop types passed. A clean unpacked Electron build on Windows took 7.1 s to open. Accepted the package, renamed it and saved a third take. Reopened in 3.5 s. Verified the three takes, the nine sound files and the model in the second scene. The start page now restores the Film layout. A test at 790 × 715 showed wrapping in the two-digit scene index. Kept that number on one line.
- Build follow-up before distribution: staging warned about the missing licence text of the Windows Rolldown binding. Verify that the matching licence is in the delivered notices. The trial build omitted posters and signing.

### 1.1 review and verification

Claude reviewed the initial diff at b42c30f once. Addressed all five findings.

- Show the imported brief and notes, even for films with no code. Treat text in a package as data. Only saving the direction in the window adopts it for creative work.
- Check every distinct incoming score, including earlier versions, with the isolated code reader and a list of allowed imports. Refuse on findings. A code check cannot replace trust in the author.
- Check the generator registry and required major versions for the current cut and every selected take before packing. Report missing generators in the working cut.
- Recover a healthy take even with damaged neighbours. Report omitted versions. Choose individual takes to send, including just the current cut.

Repeated the transfer in a fresh development profile. Adopted a changed brief, saved the current cut alone (14,129 bytes) and with one named take (27,654 bytes). Reopened both and verified 0, 1 and 2 takes across the three films. Refused then accepted a film without code. Regression tests also cover a missing generator version and a damaged take. Final `pnpm check` passed 1,442 tests in 132 files with one opt-in live test skipped. Native and live agent checks above preceded these corrections. No new provider request for this verification.

## Film direction · 1.2

- [ADR 0010](adr/0010-one-film-clock.md) gives the film clock, camera dependencies and streamed cut. The first release of the editor exports picture alone. Sound follows on that same clock.
- Development host. Built three shots in two scenes, stopped after 12 of 109 unique frames and found no unfinished film in Renders. Resumed in 12.5 s, including polling. Verified H.264, Rec.709, 480 × 270, 24 fps and 104 frames after an eight-frame dissolve and three-frame hold. Trimming reused 97 of 97 source frames (3.2 s). Changing one camera reused 57 of 97 (5.9 s). Inspected the cut at twelve positions.
- In the development window started from a watch and a material study. Set the trim, hold, fades, dissolve and marker. Split, duplicated, moved in both directions, removed and changed a camera. Played, paused, sought to frame 75 at exactly 3.125 s and exported. Checked the resulting 125-frame, 640 × 360 film. The 786 × 720 check exposed poor contrast and initially blank thumbnails. Added loading feedback and corrected the selected time label. On the source camera at one second added an elevation key at 16°. Just its 33 frames became due again. The other 91 were ready.
- Live Codex in the Agent view kept a take, lengthened the last hold by twelve frames and marked frame 89. It identified a red jewel and four metal discs on opposite sides of the cut. Confirmed both by looking at exported frames 88 and 89. The output had 137 frames. The agent reported correctly that there was no audio stream. Chose Undo all. The cut matched the original.
- Clean unpacked Windows 1.2 trial opened in 12.4 s during a test run. Accepted the new package into another profile. Stopped the render at 29 of 124 and checked the empty gallery. Chose Continue, verified one completed film with no remaining stopped job, then played the cut again in the film monitor (125 frames). An obsolete stop notice remained over the new playback and led to a window correction. Desktop types passed. No signing or distribution.
- First full check passed 1,456 tests in 134 files with one opt-in live test skipped. Tests cover command permissions, Pause, Undo, a later human change, timing, holds, overlaps, camera reuse, 8 and 16 bit light mixing, aborted encoders, package transfer and opening old takes.

### 1.2 review and verification

Claude reviewed the initial diff at 5324497 once. Addressed all four findings.

- Render the captured version through later edits and Continue. Check engine, source, options and camera keys when resuming. In the development window changed a 125-frame cut to 134 frames while rendering. The first export had 125 frames. Used Space, native ArrowRight, Undo and Redo with focus on the ruler. Stopped the next job at 27 of 124 source frames, changed the working cut to 146 frames and chose Continue in Renders. The second export had 134 frames. Verified both counts independently with FFprobe.
- A cut with several missing angles or shortened scenes can be repaired one clip at a time. Test that a new fault or a worse one is refused. When an added range shares no frames with an old one, still choose references from the same cache for pixel comparison. Both checks use local fixtures. Did not switch a hardware driver.
- Making the new wheel train exposed a separate race when drawing by name immediately after a save. The host now supplies the saved document to its render page. Verified three successive saves, renders and reopens without waiting for a refresh.
- The first path-traced wheel study used three clips and 129 source frames at 896 × 448. Exported 121 frames in 197 s including polling. Inspected twelve positions. Tighten the transition after the red bearing. Film files remain local.
- Final `pnpm check` passed 1,459 tests in 134 files with one opt-in live test skipped. The native and live agent checks above preceded these changes. Multi-session recovery after a hard crash remains a delivery check.

## 1.3 · Listen through the cut

- [ADR 0011](adr/0011-film-sound.md). Kept the film clock, the worker for procedural sound and the existing recording receipts. A scene lane follows the selected shot. Music, effects, narration and ambience can span cuts. The film ledger, takes and package carry mix instructions. A comparison WAV is disposable.
- At frame 77 of 104 at 24 fps a gear gives way to coloured spheres. First mixed two Perpetual Machine clips. A 15-frame tail continued into Calibration. The two exports had the same 208,000 stereo samples, measured −26.3 LUFS and peaked at −12.4 dBFS. First audition 2.21 s, warm 0.68 s. These measurements preceded per-camera listening.
- Added a sustained note and a bell using local PCM fixtures with test import and generation receipts. There was no provider call for recordings. With the new layers the mix measured −24.6 LUFS, −10.6 dBFS. In the 640 × 360 export I heard the high strike against the lower pulse over the new image. Inspected eight positions. Verified 104 H.264 frames and 4.333333 s duration on both streams. The visible badge, embedded comment and Renders all distinguished the two kinds of recording. Cold preview with 109 source frames took 12.73 s. After lowering the master 4 dB the next preview reused all 109 in 4.42 s.
- In the development window changed the tail, added a gain point, switched versions in motion, muted and soloed. Saved a 24-bit WAV. Refused the transferred film with only one recording checked and verified no recordings appeared. Opening it with both accepted in the second profile and re-exporting gave identical WAV bytes. Dragged a new sound from frame 19 to 29, cancelled a mix, listened again and removed the track. Checked at 786 × 720.
- A live in-app Codex run used audio and frame reviews on both completed previews and revisited the cut at 3.21 s. It saved the starting take and adjusted the low layer at frame 77. I heard a small reduction under the high note. The video stream hashes matched. The audio streams differed. Both results retained the badge. Undo restored the mix. No paid generation.
- Making the new film showed that a saved, silent scene could only borrow another score. Added Start score and `sound.compose`. Started a glass theme in the window, heard it and compared four local instrument renders. The glass had a distinct high onset. Bowed strings rose more gradually. A long organ note ended abruptly. Added a short release and a test. Also reproduced a one-sample overrun on a split at 29 fps and checked that a linked listener now uses the same camera as the picture.
- Automated checks cover refusal, stale assets, agent permission and Pause, film and score Undo, sample position, clipping protection, stop during a mix, a split through a held note, 29 fps rounding, continuous and block loudness, score round trips and transfer of a recording needed only by an earlier take.

- In a clean unpacked Windows profile opened the same transfer. A first run took 6.9 s to the cards. With camera listening the four tracks measured −25.3 LUFS and peaked at −11.6 dBFS. Started a bowed theme on the silent scene. On relaunch all five tracks were present and the new theme rendered to identical bytes. Found the still monitor kept cancelling its pending draws during music playback. Corrected it, verified motion in a development window and watched the rendered preview track the audition at 2.13 s. The video was muted during this comparison. Normal playback resumed with its own sound.
- `pnpm check` passed 1,483 tests in 137 files with one opt-in test skipped. The private development package omitted start posters. Did not generate paid recordings, test a real external narrator or evaluate every delivery codec here.

### Independent review · #7

One review of c2a0d46 raised four points. In the development window Space actually attempted a render during an audition. Now Space and a click on video stop the audition. The explicit film button can switch to normal playback. The approval button inside Add track had submit semantics. The first simulated click did not change the cut on this machine. Made the button independent and verified a second simulated request. One approval, two tracks before and after, form still open, no render or provider call.

A test of two angles through a held tone showed a zero sample. Same-scene hard cuts with continuous source time now blend camera responses over 192 samples. Tested the edge, midpoint and end. Same-camera splits retain exact sample continuity. Added age and space budgets with tests for active readers, A/B in two windows, closing one, and leaving unknown files alone. The picture source hash excludes the private worker directory. Observed the temporary directory during a concurrent 109-frame render. Both jobs completed, a four-second review succeeded and the directory was gone afterwards. Final `pnpm check` passed 1,485 tests in 138 files with one optional live test skipped.

## 1.4 · Review and compare

- Built a vaulted nave and a brass orrery with the Studio source and scene commands in the isolated production. Inspected six views at 920 × 460. A window of radial tracery and a red enamel dial carry the shape of the gear train into the wider room. The eclipse is too obscured by the foreground ring. This is a useful brief for comparing new lens positions.

- After four failing tests for proposals and their ownership, implemented [ADR 0012](adr/0012-creative-review.md). In the window, compared three 72-frame trials. Drew an area at frame 22, linked it to a node, replied, resolved and reopened. Combined the light from one take with the orbit from another. Undo restored the old scene. Redo after closing and reopening restored the combined scene. Playback drift of up to 37 ms could leave adjacent frames on pause. After snapping, all three players stopped at 2.333 s.
- Three more regressions reproduced and fixed. Held comments follow a split and never jump to a duplicate. The package leaves discussions out by default and filters decisions referring to omitted takes. New take digests reject changed files.
- Live Codex in Studio received a creative brief and a comment at frame 36. It saved the starting cut, proposed a warmer key, an overhead close shot and a moving camera. It rendered all three at 384 × 216, reviewed their media and replied in the open discussion. Independently checked the images and listened to each three-second clip. Its description matched the change of framing and the four-note phrase. The starting copy had zero differences. The window set one aside, combined four settings from the close shot with the other camera's movement, undid and redid, and sent a copy with the discussion.

- Clean unpacked 1.4.0 Windows build without start-page posters. Transferred the four takes with one thread and one decision. Confirmed imported attribution, the five settings and the rejected take. Cancelled a preview and found zero published films. Rendered 72 frames of the combination at 736 × 414 and checked movement and sound. An annotated region on an earlier framing could point at another object after adoption. A later fix hides it on a changed picture, with a regression covering Undo. Final development `pnpm check` passed 1,498 tests in 138 files, one optional test skipped. Did not repeat the live provider session on that last change.
- In the flagship, aimed the start of the pullback at the gear train and tracked the centre of the room as it came into view. Resized the orbiting moon to match the apparent size of the sun for a camera inside the sphere. The new view makes the passage across the sun legible.

### Review corrections

Reproduced stale edition writes and a hidden score after undo followed by another film edit. Check the destination just before picture or score writes. At a switch, protect a distinct outgoing version with a recovery take. A clean window can open the current version. An unsaved picture remains available for Save a copy. Copying a film with a lost take now also filters the related comments and choices.

In two Studio windows, kept an orbit in one while typing a reply in the other. The draft survived. Saving to the older version was refused. An unrelated reply during a three-way preview no longer broke the following renders. Saved a new scene title, undid the version change, renamed the film and verified the newer title in a recovery take. A regression also checks the changed score.

The first eclipse comparison uncovered repeated points in all three camera paths. Proposals now cook the picture before saving. In the actual production the same invalid path returned `camera.path-points` and left the revision unchanged. A valid alternative succeeded. Selected the annular eclipse at frame 96 of the six-second study.

Post-review `pnpm check` passed 1,501 tests in 138 files, with one optional live test skipped. Verified the corrections in the development build. The next unpacked build will include these corrections.

## 1.4.1 · Collaboration and handoff

During the in-app test, only one of nine visible models advertised audio. The generic review command still returned samples for every started agent and the activity log said a review had happened without distinguishing sent material from a response. The run controls also allowed an interrupted task with no changes to have no obvious way to finish. Separate this work from take storage so it can be exercised against all three integrations.

The current model list governs timed review. A receipt records the material returned, separately from the answer. Studio offers a listening model when available and reports disabled review before a task. A long reply and the controls for finishing it share one scroll area.

- Nine focused cases passed including a real FFmpeg excerpt. A delayed fake discovery reproduced a withdrawn task starting anyway. A further host test passed with both Stop and withdrawal after the fix.
- Sent one 2.5 s, 60-frame film through all three installed providers in separate live rounds. Claude and Antigravity identified visible materials and reported no sound samples. The selected Codex model identified three notes and their timing. All three received timed pictures and measured levels. The original film stayed unchanged. Confirmed the history entries.
- Paused, continued and stopped Codex after it proposed a 16-frame hold. Restarted the host and window, added a note and resumed with Claude. It recovered the detail, answered and closed for review with one 76-frame proposal. The working 60-frame cut stayed unchanged.
- Windows unpacked build in a clean profile. Imported a project with four takes and one decision, selected an advertised listening model and toggled film review off and back on. Verified the input summary followed the permission. Checked the panel at 1440 × 940 and 1152 × 720. The smaller layout still takes a scroll to reach Send.
- No paid generation. No claims for account tiers, models or formats outside the cases above. The unpacked build skips posters. Final installer and complete distribution notices remain open.

One Claude review of [#9](https://github.com/ThomasRohde/genesis-studio/pull/9) at `082c784` found four issues. Reproduced all four. Corrected draft focus when an answer arrives, immediate cancellation of discovery, a second task arriving while launching and receipts when a soundtrack ends first. In a development window, typed through an answer and confirmed that the same field retained focus and the whole sentence. A delayed fake program verified cancellation, both queued tasks, the different picture and sound durations and revoking review access during extraction. Aligned the stop wait in the test with the existing Windows program tests after the shorter wait expired under load. Final `pnpm check` passed 1,509 tests in 138 files, with the optional live test skipped. Live provider and unpacked checks above preceded the corrections.

Film progress. Chose the eclipse camera and the gradual stop in separate decisions. The new carillon solves a pendulum at 720 steps per second and reports both impact time and incoming speed. Checked both impacts and the wide shot, then corrected the scale location and the arc of the close camera.

## 1.5 · Queue verified

Before a queue, simultaneous H.264 and H.265 exports of 60 frames hit `film.busy` on a shared shot. The first job was cancelled and 35 frames remained. Limit the queue to production exports. Keep the existing single scene commands and contracts. A serial worker should permit reuse, avoid holding two copies of the picture at full resolution and allow the next export to run even after a failure. The project already saves the cut for each job, so keep using those snapshots and the cross-host render list.

[ADR 0013](adr/0013-delivery.md) keeps one worker per host. The waiting list has no GPU pages or open frame locks. Defer execution until disk space, the saved cut, code and permissions have been checked again. The record must exist before acknowledgement. Continue uses the old cut even if the person has made an edit. A quit asks the jobs to pause. A crash leaves a stopped job once its heartbeat expires.

- Four simultaneous exports at 704 × 396. Waiting positions 1, 2 and 3. Cancelled one and paused another before they started. Paused the active one after 9 frames. The second reused 9. The resumed first job reused 72. No waiting job published a partial film. A second resume was refused.
- Window trial with 3 formats. Paused an active job and a waiting one. The third finished. Resumed the first two, then terminated only the isolated test host. The last update showed 26 frames. A new window found 28 complete frames, reused them, finished the 960 × 540 H.264 and the waiting 640 × 360 ProRes HQ exports. A separate normal quit reached two paused records within 221 ms on this machine.
- Decoded all five formats at 72 frames and 24 fps. Checked pictures from the resumed films, the 16-bit RGB archive and the 10-bit VP9 delivery. The latter two reused the full ProRes picture cache. Rec. 709 tags for video and full range RGB for the archive. Planning estimates are budgets, not reservations.
- Clean Windows unpacked build with a transferred project. Opened in 6.86 s, again in 4.21 s. Queued and played a 72-frame screening copy with the score. The timeline reported the newly completed preview. In an actual in-app session after restart, Codex received 12 frames and three seconds of samples from the screening file. It located the early change in pitch and a reflection on the lower left. Checked the pictures and listened separately. No image or sound generation service was used. Full check passed with 1,518 tests and one opt-in skip.
- Film progress. Auditioned two versions of the physics-driven bell score. Kept the second at −23.8 LUFS and −6.5 dBFS peak. Watched samples and listened through a 328-frame, three-shot carillon study at 896 × 448 and 32 samples. This test took 223 seconds. The score for the gear train and the musical arc still need work.

One review of [#10](https://github.com/ThomasRohde/genesis-studio/pull/10) at `5a3714d`. Reproduced the work pause losing the ticket as a cancellation and the duplicate recovery choice after a blocked dismissal. Pause now parks only the agents’ film exports and leaves the person's export alone. Ending a run cancels its unfinished jobs. Retried dismissal, with a durable reference in the successor and one claim across hosts. A real request for another film immediately after Stop returned `host.closing`. Both earlier tickets were paused. Resumed a pre-fix job in a window, cancelled a preview and made another. Only the deliberate stop produced a notice. A successful preview went straight to playback.

## 1.5.1 · Verification and storage

A fault inside one valid-looking 16-bit cached picture caused the old export to fail on the frame count. Studio reported 72 ready. No incomplete film appeared, but reopening the job left the same bad frame in place. The worker now checks each file under lock. The 16-bit lossless repair reused 71 of 72 frames. All decoded pictures matched the original.

- [ADR 0014](adr/0014-delivery-proof.md). Check stream timing, size and format before publication. Verify movie and sheet on demand. Save a copy from the original private job when possible. The window found that a 72-frame export differed from a 40-frame edit. Recovered 72 frames into a separate production. The 40-frame edit remained intact. The agent could verify and could not restore on the person's behalf.
- Cleared 23.8 MB of previews. Then explicitly cleared 45.1 MB of finished-quality working frames. Both movies still verified. The paused job had 29 frames ready before and after the clear. Checked refusal on changed storage, locked and unknown files and links.
- A clean unpacked Windows build opened in 7.46 seconds, again in 4.55 seconds. Imported two local recording fixtures through the separate decisions. Exported 104 frames at 24 fps with 109 source frames. Four further formats reused all 109 frames. Verified five movie and manifest pairs before and after restart, watched samples and listened through the short H.264. The recording mark stayed through the cuts. Also checked silent H.264, VP9 and FFV1 from one frame through 31 frames at six frame rates from 23 to 120.
- The 61.5-second assembly of the flagship uses three procedural scenes and ten shots. Its physical scores are tied to the simulation. A continuous instrument part currently requires borrowing a scene score or bringing in a recording. The next step is to compose it on the existing film sound clock, with the same mixer and synthesis engine.

One independent review of [#11](https://github.com/ThomasRohde/genesis-studio/pull/11) at `a8d9b88`. An isolated change to the sound engine reproduced a misleading “different” verdict and hid even the disk estimate for a paused job. Separate the editable cut and engine fingerprints. Keep the shot keys on the private ticket. Distinguish stale locks and abandoned partial pictures from active or unfamiliar files. Check the owner and age before each removal. `renders.jobs([], [])` already reads only the current installation. The storage filter now makes that explicit.

Retested in the window with the changed engine. The file verified, its saved cut matched, and Studio warned about a new export. Recovered a separate 72-frame copy. A transfer check caught a local recording filename in the edit fingerprint. Compare its origin and content instead. An old ticket without its keys showed the sizes and blocked only clearing. After dismissing that ticket, cleared 40.1 MB of previews and 1.7 MB of other final pictures. The six required frames of the newer paused job remained. Also tested a stale lock, a partial frame, replacement by a second owner and a stalled clear with fake timestamps.

The complete first assembly used 1,440 source pictures for 1,476 frames. Listened through its 61.5 seconds and inspected samples. A light change was rebuilding the entire train and nave. Moved the lamp strengths to a small downstream node using Studio. The first 60 frames of the reveal went from a 460 ms median to 47 ms between writes. Compared all 816 regenerated PNGs byte for byte, all equal. The other 624 were reused. Timing is indicative because other work was running. The long orrery passage needs a musical line above the mechanical pulse.

## 1.5.2 · An instrument on the timeline

[ADR 0015](adr/0015-film-music.md) records why the score uses an ordinary film track. The original film mixer accepted a scene or a recording. The orrery needs notes that play past a cut, survive a recut and stay editable. Added instruments to `mix.edit`, the editor, local playback, synthesis and transfer. An oversized cue in a file was accepted until export. A failing test now passes at the same five-minute source boundary as the editor.

- Browser at 1152 × 720 and desktop at 1440 × 940. Wrote six notes. Heard them locally, moved one by a beat and two semitones and discarded. Saved a seventh on the next page. Undo, redo and a 288-frame export kept the picture and changed the music. Listened to the mix and checked the end of the AAC.
- Clean Windows profile. Received an editable file with the six-note take. Compared all 576,000 stereo sample frames of its WAV byte for byte with the original. Played the grid, stopped it and played the film. Four repeats of one clip used 72 source frames.
- Live Codex in the Windows app used the media review tools before and after a four-note answer. Verified six original notes plus A, F, E and D. Identical decoded video hashes, different audio. Listened to both, heard the answer at 6.7 s, reopened and used Undo all to get the six notes back. No external recording or paid generation.
- The 896 × 448 lighting study completed all 1,440 pictures at 24 samples. Verified the movie and checked the reveal, the eclipse and the fade. This is a working print. A sustained score and a final screening remain.

The independent review found a hidden dialog on a second Escape and a draft that could be lost after a change from another window. Reproduced both. The draft stays outside the selected channel and can be saved through fader changes. When the source changes or disappears, it can become a separate muted track. Verified those cases, next-page insertion, Delete during drag, native close and Escape. A change to a single pitch can be compared, adopted and undone.

The first flagship score places 159 notes across four tracks. Kept the mechanical score and the first setting as alternate takes. Heard the whole mix, softened the strikes as the clock recedes and lifted the sustained instruments. Heard that whole pass at −22.1 LUFS, −7.4 dBFS peak. The light study used a different mix.

## 1.6 · First visit

At 1152 × 720 the first page devoted most of the picture to an agent. Suggestions launched account work immediately. Opening a scene took away the visible route to a production. Even in Films, starting with a fully cut scene required assembling each shot by hand. New film starts with a copy. Both entry points offer the same optional first cut. The host builds it in memory with the ordinary sequence editor before installing one production. The old command still defaults to an empty cut. Direct an agent offers editable examples and shows the account and review capabilities before starting.

- Windows build, fresh disposable profile. 7.6 seconds to the first cards, 4.1 on return. Checked all 14 scene thumbnails, a suggestion that left the agent idle, manual creation, restart, the recent film, a library card, an empty cut and a second cut from inside the editor. Perpetual Machine opened with clips of 216, 156 and 204 frames, its score and a personal direction. Calibration opened either empty or as 96 editable frames. Inspected layouts from 1040 × 696 to 1440 × 940 and the agent page at 720 × 680. Full check passed with 1,555 tests and one opt-in skip.
- In the development app a live Codex task from this page made a six-second, three-shot film from two scenes with three notes. Inspected and heard the actual preview. The agent moved to a separate scene and the visible round missed the edit receipts. The independent review of [#14](https://github.com/ThomasRohde/genesis-studio/pull/14) at `a19ff3b` flagged that omission and a suggestion replacing a typed draft.
- Reproduced both. The new host test first saw zero receipts. It now sees both cut and soundtrack edits, reverses both, preserves a separate take and leaves an independent script alone. The Studio launcher keeps the film changes, preview and review with the task even beside the window. It does not move the private scene to the window. A film id connects the resulting decision to the film.
- In the corrected Windows build, tested both choices about a typed draft. A new live Codex run used a separate scene and made a five-second film. The host retained five steps and two media receipts. Inspected picture and sound. A soft second note landed on the cut. Restarted before deciding. Keep and open film showed the 120-frame sequence, markers and decision in the right production. Full check passed with 1,556 tests and one opt-in skip. Next, make the route between picture, cut and soundtrack just as clear when the editor is already open.

Received all 1,440 frames from the cache when exporting the revised working score. The verified 61.5 second film has a new audio stream and identical decoded pictures.

Ten 1920 × 960 checks at 80 samples took 6 to 17 seconds each including command overhead. Compared 128 samples at the cathedral windows, planet and gear teeth. Checked wheel motion in the 896-wide cut by fitting the tracked features of each wheel for 32 successive frames. The wheels moved in opposite directions throughout. Median travel was 0.125 and 0.127 of a tooth per frame against a design rate of 0.133. The final job started with 128 samples, six bounces, 16-bit source pictures and a 24 fps clock. Inspect and listen to the result before acceptance.

## 1.7 · The editor

In a 1040 × 696 window, the top row wrapped Render scene below the menus, even while the film monitor was in front. The scene and film clocks were both on screen. After clicking the Film preview tab at film frame 191, Right advanced the unrelated scene to 1 and left the playhead at 191. The user needs a visible path back from camera work to the same cut. Acceptance requires a correct playhead, unambiguous save and history actions, and a clear way to move from picture to cut to sound on laptop and desktop sizes.

One workspace bar now switches between Picture, Film, Sound and Renders. Current context determines the clock and history. The sequence and mixer share a playhead. Film changes save through production commands and the File menu offers an editable copy. A direct route to the scene score remains in the mixer. Keep the existing movable panels, including layouts saved at a different width.

A hidden Library asked for 34 portraits when opening a cut. All small pictures share a queue with the monitor. In a 1152 × 720 window with shipped posters and another render running, three Perpetual Machine thumbnails all appeared after 25.8 seconds. After deferring offscreen cards, 3.3 seconds. On a cold development page drawing its own posters, 30.1 and 15.5 seconds respectively. These are individual runs, not a budget. Opened Library and scrolled to the last portrait. Only that card was needed.

Exercised the editor at 760, 1152 and 1440 pixels wide. In the monitor Right went from 191 to 192. Shift and Left went back to 182. Starting at 191 again, switching through the mixer, resizing, Renders and Picture and back left the cut at 191. The scene clock advanced separately.

In a clean unpacked Windows build created 96 frames of Calibration. Added a moment, undid it in Edit, restored with Ctrl+Y, undid and restored from the keyboard, opened the file selection and cancelled. Edited the camera at film frame 37. The scene clock showed 00:01:13. Desktop types and the unsigned directory build passed. `pnpm check` passed with 1,560 tests and one opt-in skip. `pnpm quality window` passed in 172 seconds including unsaved edits after a graphics fault, project exchange and both editing clocks. Updated the recovery check to select Open it by name alongside the separate agent task notice.

One review of #15 at `851e7df`. Reproduced scene history ambiguity under a film monitor, a mixer staying in front without an Agent tab, Renders staying selected in Sound, a misleading Undo menu and Space ignored on a slider. Three tests failed, then passed with the correction. Rebuilt Windows. A scene light edit now shows its own Undo in Edit and Ctrl+Z clears its unsaved mark. Renders and an empty film disable history. Space plays with a slider focused. Checked returning to Sound and restoring trim controls after a restart with the mixer in front and Agent closed.

## 1.7.1 · Preview continuity

Play a checked preview after a restart. Renders verified an existing five-second, 480 × 270 film as current, yet its editor said it needed to draw 120 frames and offered Make preview. The editor remembered only the movie it made in its own window, at the default width. Accept a different size when the actual film, edit, sound and engine still match. Leave old movies playable. Reject damaged, muted or obsolete previews and never start playback on another editor. Expose the source frame depth and noise reduction controls needed to finish the same pictures in two formats.

Implemented the opt-in preview lookup on `sequence.plan` using Studio's current records and delivery fingerprints. No new index. The editor asks Renders to open the result only while it belongs to the current revision. Added source depth and noise reduction controls independent of output format.

- Three new tests failed before implementation, then all 26 focused checks passed. Tested missing, damaged, late, cancelled, wrong production, different engine, missing soundtrack and outdated results.
- Upgraded the unpacked Windows test profile with the original 480 × 270 preview. It opened paused and played to frame 119. Lowering the master by 3 dB kept the picture and played the new mix with the old track muted. Adding a two-frame hold made the preview ineligible. Undo returned to the original 120 frames with only one exported film.
- In the development window, exported eight path-traced 480 × 270 frames at 16 bits, six bounces and 2.15 noise reduction. H.264 started at zero, ProRes HQ reused all eight. Both verified. A separate probe confirmed eight frames each and 10-bit ProRes. Made a preview, changed to Renders and verified it stayed in front when the preview finished.
- Changed a byte of the test movie and verified it was excluded until restored. Delayed the check and found Make preview could launch a redundant job. Blocked both the button and Space during verification. Tested again with a 3.7-second delay and no extra render.

One independent review found no blockers. Verified how the edit identity handles different output sizes and how Renders checks that the file is in its folder.

## 1.8 · Preserve shared work

In a development window on 1.7.1, a round introduced a generator. A different scene used it, and a new film saved its own copy of that scene. The film initially reported no problems. Undo all in the original window deleted the generator. The second film could no longer play that scene.

Restoring an existing file can also drop a newly added generator. Both forms of Undo now use the same check. Look up dependencies only when needed. A second database could diverge from imported projects and recovered files. Keep the existing person-only Library override.

- Reproduced nine failures with the old implementation. The scene and its film stayed usable after the repair. Stopped the change when a different window had an unsaved use. Undid the other edit with Ctrl+Z. Undo all could then remove the unused file.
- Recognize compact and double-quoted generator definitions in the list and package, and follow helper imports on removal. Added the dependency explanation to the round history. All 80 focused tests passed, including references in a saved take, earlier revision, render, recovery, models and a change to Pause while waiting for the window.
- In an unpacked Windows build, used Take back, Undo all and Take everything back. The Studio named the saved scene in the notice and history. The generator stayed on disk. Reopened the app. The history still explained the decision and the other film had no missing parts.

- Full checks caught a simulated window that never responded to the new question about open scenes. It now tests silence, a live reference and the last use going away, alongside the check that only a person can remove a model.

### Review corrections

One independent review of `40926e5` found that Undo all could leave a file in place but restore a preliminary draft. In Windows, created a lens and added a new parameter on a second pass. Another film used it. After Undo all the disk hash matched the first draft. The dependency list still reported no missing file. Three additional tests failed, including an existing module and an intervening manual edit.

Undo all checks the complete chain of writes once per path and keeps the latest file if in use or the chain has gaps. A successful reversal goes straight to the original. No intermediate draft goes onto disk.

On this machine, looking up one dependency among 1,200 synthetic history and recovery records (43.9 MB) took 4–6 ms for an early hit, 0.9–1.5 s for a miss under light load and up to 3.2 s during a full test run. A separate source lookup took 105–156 ms.

After the correction all 13 code-step tests passed. Repeated the scenario in unpacked Windows. The second version survived Undo all and restart, including its exact source hash and the history explanation. Opened the scene with 13 flutes and inspected the rendered lens.

## 1.8.1 · Verified build inputs

The staged list had a placeholder for the Windows Rolldown binding and left out a bundled notice. The two distributions declare the same version, source folder and licence. Checked the local licence text against [the 1.5.1 licence](https://github.com/rolldown/rolldown/blob/v1.5.1/LICENSE). Only accept a match for the exact release and package relationship.

The Node archive matched the official SHA-256 for 26.15.1. Pin that same digest alongside the FFmpeg digest. Re-extract the verified archives for each build. Previously the script checked an archive and then used whatever remained in an earlier extraction. No change of runtime. The encoder and source list match 1.0.1. Verified the four local source archives against the published release digests and read their contents lists.

Desktop types and 31 desktop tests passed. A first test blocked local page preparation too. Repeated with loopback enabled and external runtime fetches blocked in staging. Staged 26 pictures and prepared 507 parts. Compared all ten executable and library files under the two runtime folders to the ZIP entries. Checked both Rolldown texts and all 44 package notices in the staged and unpacked outputs. Upgraded the lens test profile and verified the file, the saved explanation and the picture. One independent review found no issues.

## 1.9 · Watch before deciding

From Direct an agent in a clean Windows profile, a live Codex run made an eight-second film from two existing scenes. It chose its own commands, created three shots, let clockwork cross the cut by 15 frames and wrote a soft piano cue. Supplied the mix and then both exported soundtracks with sampled pictures, including separate half-second views of the cut. The first export cropped the arch at frame 72. The agent noticed, saved a take, slipped the middle shot, rendered again and checked the result. The revised 192-frame film reused 148 frames. Checked the full arch visually, listened to both exports and confirmed identical decoded sound. No external recordings.

The Agent view said Waiting for you during a render while the agent checked for notes. At review two previews with the same title were separated by a contact sheet. The decision offered Keep and open film, while actually watching the right cut meant finding the right link higher in the log or catching a temporary notice.

Use the existing task steps and local render tickets. Only a window can ask for its current task's films. Match the production identity and follow a pause and resume to the replacement ticket. The version control in Renders switches the entire file and keeps the transport position. The working film and decision are separate. No extra production file, index or permission for an agent.

- Regression checks for task scope, order, matching titles, unavailable films, phase, continuation and playback bounds. 42 focused tests passed. Non-person call refused in the running app.
- In the unpacked build reopened the actual task. Compared frame 72, verified both manifests and switched during playback at half speed with sound and looping off. Returned to ordinary browsing, restarted and watched the earlier movie. Keep and open film brought up the current cut with the same content digest and played to frame 191.
- With a scripted agent in the development window rendered 40 frames, paused the next, resumed as the person, compared three completed films and cancelled a fourth. Temporarily moving a file gave the missing state. Undo ended the task. Its old number returned no results.
- The sound review style had also put a second scrollbar around the decision. In a long reply at 1152 × 720, the decision area measured 80 pixels for 335 pixels of content. Keep was unreachable from the outer scroll. Scoped the style and grouped the decisions. Repeated at 1152 × 720 and 1440 × 940. The primary button was under the pointer in both and the answer used one scroll area. Added a check to the window suite.

The full window suite passed in 170 seconds. The recovery test restored the window after 2 seconds and its picture after 4.6 seconds during another render. A working copy of the flagship opened with all three takes and ten shots. The final settings produced ten identical cache keys across the source upgrade. Next, perform the release walkthrough and verify the complete master and transfer.

One independent review of [#19](https://github.com/ThomasRohde/genesis-studio/pull/19) at `cc3c78b` found that switching back before the next video loaded lost the playhead. Reproduced with a delayed open. At frame 72 it jumped to frame 0, unmuted, enabled looping and returned to normal speed. Keep the pending position until the player accepts it. Tested both a 3.6-second delay opening the file and a separate 3.3-second delay receiving the video. Both returns stayed at 3.020833 s, paused, muted, loop off and half speed. The 43 focused checks passed.

Release check in progress. Saved the flagship with the final mix as a fourth take and transferred the 172,496-byte file. All 2,952,000 stereo frames matched before and after the source upgrade. A first import in a new Windows profile failed with “The type checker stopped”. Keep the release blocked until an immediate first import works. This belongs to the Windows distribution, independently of the comparison work.

## 1.9.1 · A film with code on first launch

A second fresh Windows profile reproduced the error. The window was ready at 13.583 s, the click to accept the reviewed code came at 16.364 s and the checker had already failed by 18.015 s. Its launcher arrived at 18.513 s. In the first profile a restart after extraction accepted all eight files of code with no changes to the film. Checked three scenes, ten shots and four takes. Matched all ten render keys, all four music tracks and the entire stereo WAV.

The build assumed an agent would need time to write a generator. A file with existing generators can arrive immediately. Put the compiler and all its declarations in the first part of the working copy. A second launch still uses the existing copy. The packaging test first caught seven deferred inputs. All 46 desktop tests passed after the change. Read the actual pack and checked all 1,200 files in the three compiler and declaration folders. Zero deferred. First part 3,250 files, second 1,348.

- First start measured 11.637 s on a clean profile. Imported the same film at once. The approved step took 17.705 s. All ten render keys matched. Cold mix 42.6 s, warm mix 3.47 s. Both WAV files matched the full original.
- On a separate test copy, held background extraction for two minutes. First start 14.178 s. Passed the same import in 18.715 s while the rest was absent. Closed during setup. The unmodified build reopened in 5.883 s, finished the remaining files and had the same revision and four takes. These timings depend on other work on the machine.

One independent review of [#20](https://github.com/ThomasRohde/genesis-studio/pull/20) at `9f3f678` asked whether a generator could import a Three.js example. The authoring guide recommends the library and Genesis packages. Existing projects can nevertheless include such a reference. A local dependency check accepted a reference to the bundled convex hull helper. With just the primary part of the actual pack it passed the type check but failed to bundle. Include the Three.js examples in the primary part too. Keep only the prebuilt editor's non-worker modules in the second part.

Verified the revised Windows archive. All 469 Three.js example files and all 1,200 compiler and declaration inputs are available before the window opens. With only these first 3,719 files installed, the convex hull reference passed the real checker and bundled. The remaining 879 files are editor modules. With extraction of those modules held back for two minutes, the desktop opened after 11.767 s, brought in the film and showed its actual generator in the code editor before the wait ended. Repeated the desktop tests and type check.

## 1.9.2 · Make a film by hand

A second film exercises the ordinary window controls. Build three shots from two scenes, mark the dissolve, carry the sound of the machine across it, place a note on its first frame, keep two versions and deliver both an editable file and a screening copy. Do this without a model.

The window has the tools. Which clock, which save and which copy to send are scattered across panels. Add a guide in the workspace so the directions can stay beside the film. Read the actual production. Keep the guide out of the film file and use the same commands and views. Check the written steps and names against the Windows build.

[The eight-second exercise](filmmaking.md) uses Perpetual Machine and Calibration. In a Windows window before adding the guide, made the cut from an empty sequence, kept a take, reopened, added a twelve-frame tail and fade, wrote eight piano notes, kept a second take, saved the film as a file and restarted. Pressed Make preview and watched the player reach frame 191 at 640 × 360. Queued a path-traced screening at 896 × 504, 32 samples. Studio verified the file and the saved cut. Decoded 192 frames, 24 fps, BT.709, eight seconds each of stereo AAC and H.264. Inspected all frames in order at reduced size, the dissolve and fade at larger size, and listened through. The ruby is visible behind the escapement as the room comes in. The low D lands on frame 114. The mechanism bridges that cut, then falls away under the note.

- The film guide is optional at creation and available from Help. Tested the empty cut and the all-shots start, a trim, a second shot, switching to Picture and back and keyboard activation. The playhead stayed on frame 19. At 760 × 680 the last chapter could open scrolled past its heading. Kept the heading in view and rechecked at that size, 1,152 × 720 and 1,440 × 940.
- Repeated the cut, score, two takes and transfer steps with the guide on in an unpacked Windows 1.9.2 build. The two independent films had different identities. Each had 192 frames and the same 2,304,044-byte stereo WAV, −21.2 LUFS with a −5.9 dBFS peak. No external agent or recording used in this exercise.
- Desktop type check, full staging and Windows directory build with 26 pictures. `pnpm check` passed 1,592 tests in 148 files, one optional skip. `pnpm quality window` passed in 171 seconds with the new guide assertions. After a simulated lost graphics process, the window was back in 2.5 seconds and the picture in 4.9 seconds.

One independent review of #21 at `2ef1b0a`. No blocking findings. Confirmed the open question on an additional clean packaged profile. With no film and Production covered by the Scene tab, the guide opened Production from Film by keyboard and from Picture by mouse. It made no film.

## 2.0.0 · Release candidate

Freeze the feature set. [Release notes and upgrade](studio-2.0.md) describe what carries over. [Make a film](filmmaking.md) is the manual acceptance example. The flagship runs for 61.5 seconds, ten shots across three scenes. The master uses 1,440 path-traced source frames and 1,476 output frames at 24 fps.

The new `node tools/desktop-smoke.ts` check uses the packaged application and real window controls. Its first run on the preceding build passed. It opened a new profile, cut three seconds, added piano, verified a finished film, closed the application and reopened the notes and timing. For the upgrade gate, made a separate copy of the exact 1.0.1 program. Compared executable, application archive, project pack and distribution identity with the original. Created and reopened a project, a silent film and a version with sound. Keep their checksums for the candidate run.
## 2.0.0 · Published program and finished film

Verified the Windows installer and all four corresponding source archives against the tested files. The updater from 1.0.1 accepted the signed offer, downloaded the installer and removed it on **Not now**. The updater in 2.0.0 reported the current version. Both used the shipped update code with real networking and scripted prompts.

**The Clockwork Universe** finished its uninterrupted source render. The released desktop reused all 1,440 frames after transfer. It exported the screening MP4 and ProRes HQ master. Both files and their links to the cut passed verification. Reviewed the full 61.5 seconds as chronological groups of frames with matching stereo sound. Separately measured uninterrupted playback at normal speed in Chrome. The master’s 24-bit PCM matched the standalone WAV. A read-only live Codex session received seven consecutive audio excerpts and timed frames. It identified the click pattern under the reveal and the last note after the pulse stopped. No recording generation was used.

## After release

Reproduced a failure opening Files and Code on a first launch when Vite rebuilt its cache. Monaco could still be unpacking during the initial scan. In `codex/monaco-first-open` the editor is ready before the host starts. Delaying the shader scan also exposed a late default selection. The person's choice now wins. Confirmed in packaged Windows builds with and without a cache, through upgrades from 1.0.1 and 2.0.0 and after restart. The 2.0.0 release itself is unchanged.

**Remaining Windows test.** Exercise the actual installer, open-window cancellation and updater handoff on a separate Windows system. Use a rendered preview to judge timing in slow scenes. The playback survey met the intended frame interval at the median in 11 of 52 shots on the test laptop.
