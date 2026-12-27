# Studio 2.0.0 release verification

[Development record](../production-log.md) · [Upgrade and use](../studio-2.0.md) · [Manual exercise](../filmmaking.md)

## Published build

The [2.0.0 release](https://github.com/ThomasRohde/genesis-studio/releases/tag/v2.0.0) was published on 27 December 2026. Its tag points to `d8af1db`. This has the same Git tree as the last candidate commit `680529a` in [#22](https://github.com/ThomasRohde/genesis-studio/pull/22). The owner integrated #12 through #22. The baseline was 1.0.1. Final candidate testing began at the feature freeze at `2ef1b0a`.

The public installer and all four source archives match the local candidate by SHA-256. Both published manifests passed the signature check in the released updater. The updater checks are described below. The installer has no Windows publisher certificate.

Each packed build is checked by its shipped identity. This evaluation directory is left out of the program. Keep pictures, films, test projects, machine paths, account details and private logs out of the repository.

## Acceptance record

| Check | Result |
| --- | --- |
| Manual short | Repeated in the candidate from a blank profile. Three independent cuts now match. The full screening copy matched the earlier export byte for byte. |
| Signed-in providers | Earlier Studio rounds used Codex, Claude and Antigravity. Only the selected Codex model confirmed audio samples. Fake generation only. |
| Automated | `pnpm check` passed in 156 s and again in 168 s after the shutdown fix. 150 files, 1,597 tests passed, one opt-in provider test skipped. Desktop type check passed separately. |
| Packaged application | `node tools/desktop-smoke.ts` opened the Windows program from an empty profile in 16.69 s and reopened in 5.39 s while rendering elsewhere. Made a three-second film with 72 frames and four piano notes. A separate decode confirmed the 480 × 270 picture and stereo audio. Verified the movie and its link to the production. Reopened with the same timing and piano part. A stale folder correctly failed the version check. |
| Upgrade | Created a disposable profile with a copy of the 1.0.1 application. Reopened the project and both earlier movies there first. Upgraded the same profile to 2.0.0. Settings survived. Played and sought in the silent original and the later mix at 480 × 270. Switching tracks retained the position at 1.1 s. The three original files kept their SHA-256 digests. |
| Missing legacy score | Interrupted **Copy score** while it was checking the old scene. Reopened, selected Perpetual Machine again and waited for the network to appear. Both exports gave the same 24-second, 48 kHz, stereo 24-bit WAV, 6,912,044 bytes. Listened to the middle eight seconds. |
| Installer | Windows x64 candidate built with publication off. Identity `21b066893042d78b86ee9368`. Extracted the NSIS archive and compared all 45 payload files to the exercised folder by SHA-256. All 769,427,165 bytes matched. Did not run the OS installer or replace an installation. |
| Distribution files | Compared Node and all nine FFmpeg runtime files to the pinned archives. Checked 44 package notices including both licence texts for the Windows binding. Confirmed the four corresponding source archives match the 1.0.1 checksums. |
| Offline update rehearsal | Checked the actual installer as data against the earlier program's size, version and digest checks. Exercised ten staged scenarios with simulated Windows prompts, network, launch, inert installer bytes and ephemeral test keys. Covered deferring, declining, skipping, a veto while work is open, newest version, invalid signature, damaged, changed and short downloads, and a valid handoff. No installation. |
| Lower hardware limits | The comparison suite passed 16 tests, followed by five simulated graphics failures and eight scenes at the smallest promised WebGPU limits. Liquid Alchemy reported the need for ten storage buffers when only eight were available. |

The local Windows installer is 208,431,286 bytes. Its SHA-256 digest is `5a447e2d5f12e6e467ea8b9cdf4012ad370e3b6c62926b4202c53d6896bd65ea`. The public installer has the same size and digest.

## Feedback on the first candidate

[PR #22](https://github.com/ThomasRohde/genesis-studio/pull/22) received one independent review at `f070782`. The app version, root package and two agent entry points agree on 2.0.0.

- **Installer.** The profile upgrade and the file comparison cover different risks. Neither exercises the OS installer. The separate Windows check below is still outstanding.
- **Before updating.** The instructions now start with completing exports. They name the folder that holds the work and the separate local state folder, in the order you can safely copy them. No promise that a 1.0.1 render can resume on another engine.
- **Failure reporting.** Simulated an unavailable page after launching a real test window. Closing the process tree alone left a detached render host. The test now stops the host through the exact profile that it started. Repeated the failure and verified that the window and host closed and the first error remained visible.
- **Build identity.** The stamp covers inputs in the archive and the desktop sources. The smoke check compares the checkout, the distributed stamp and the running working copy. A previous 2.0.0 folder failed the check as intended. A report in this directory does not affect the program.
- **Finished movie.** The test counts frames and decodes the movie with FFprobe and FFmpeg independently of Studio's verification. It checks size, timing, light and dark pixels in the calibration scene and energy in each sound channel. Negative cases cover silent, blank, short, cropped and missing streams.

## Through the application

**Directing an existing film.** In an isolated Windows session, opened the eight-second exercise in the first 2.0.0 build. The in-app Codex model reported audio input. Recording generation and imports were off. Asked for a more audible piano with the last note and the cuts fixed. The round reached review in 155 seconds. It made two named proposals and left the saved working mix alone.

The input report contained six entries. The model received an eight-second mix, a first screening, both exported takes and two 1.5-second excerpts across the dissolve. Movie reviews included sampled pictures and actual mono sound. The separate exports had stereo AAC. The new take lowered both mechanical lanes 5 dB and automated the piano. On listening to the two exports, the middle notes are easier to follow and the mechanical tail continues after the change of room. The decoded picture hashes were identical for all 192 frames in the 480 × 270 pair.

After restart, compared the exports at frame 114 and while playing at half speed. The earlier cut matched the saved production and the later one differed. Kept only **Soundtrack** from the later take, with a reason. The later export then matched the working cut. The original two takes, timing, twelve-frame tail and all eight notes survived. A non-window client was refused access to the person's review action. Reopened the kept film in the rebuilt candidate, checked the reason, six piano automation points and four takes, saved an editable package and played through frame 191.

**Transfer and interruption.** Imported the editable flagship into another empty profile. It had three scenes, ten clips, four takes, the same mix and all ten source cache identities. The stereo WAV matched all 2,952,000 sample frames at 48 kHz. Wrote a new copy of the film package. Started a 640 × 320 preview with a cold cache, paused at 171 of 1,440 source frames and closed the desktop. No partial movie appeared. The next launch recovered 171 frames and resumed the job, including a matching redraw of source frame 170. The output has 1,476 frames at 24 fps. An independent decode counted them and confirmed 61.5 seconds of Rec. 709 video and stereo AAC. **Verify film** matched the file and the saved production.

## Repeatable checks

**By hand.** Ran the [film guide](../filmmaking.md) in the extracted 2.0.0 desktop, with no agent. Opened an empty cut, added Hero, Heart and main, and set Rest at frame 114. Held six frames, dissolved for six, extended the mechanical sound for twelve and wrote eight piano notes. Saved an editable film and the full soundtrack. On restart the picture, two takes, timing, bridge and notes were still there. Chose **Screening copy** at 896 × 504, 32 samples, seven bounces, noise reduction 2.5. All 192 source frames were cold. The queue needed 792 s while sharing the graphics card with the flagship. The finished film and its saved cut both passed **Verify film**.

The independent decode counted 192 Rec. 709 frames and eight seconds of 48 kHz stereo. Checked the individual frames across the dissolve and listened to the film. The last note comes through as the fast clicks die away. The WAV was identical in 1.9.1, 1.9.2 and 2.0.0. The whole 8,846,818-byte MP4 matched the one from 1.9.1 on this machine. Each version kept its own delivery manifest.

**Publisher and upgrade.** Downloaded the public 1.0.1 installer, update manifest and signature. Studio's normal signature, version, byte count and SHA-512 checks passed. The 45 extracted files matched the previous test program, all 768,164,428 bytes. Used the two extracted programs for another profile upgrade, this time starting with only the old scene, films, source frames and mix files. No old settings, account or render history were needed to find this material. Both movies played and the three original hashes held. Copying the missing score gave the same WAV as the original. Checked all 55 files in the first local test kit. The later kit includes signed update metadata for both releases. This is separate from testing the installer.

**Graphics and interaction.** Ran the following on `b920d2a` in Chrome with an RTX 4060. A separate film job used the same GPU. Treat elapsed times here as observations under load.

| `pnpm quality` selection | Observed result |
| --- | --- |
| `window` | Passed in 167 s. Unsaved work survived the graphics failure. Window restored in 1.8 s, picture in 4.3 s. Checked permission changes, pause, corrections, project handoff, guide and playhead. |
| `host` | Passed in 64 s, including install from the lock file, a renderer restart and recovery after a broken source file. MCP advertised 89 tools. Person-only decisions were absent. |
| `shaders physics optics alpha images visual` | All 280 shader compilations and 112 texture measurements passed, along with light transport, optics and transparency. Five pictures matched exactly. The Perpetual Machine close-up used 80% of the existing noise tolerance. Kept all visual references unchanged. |
| `lifecycle` | Passed in 309 s. Three cycles held at 64 tracked GPU objects and 539.5 MB. No tracked objects remained after disposal. The engine recovered after its own GPU process stopped. |

## The Clockwork Universe

The finished cut runs for 61.5 seconds at 24 fps. Three scenes supply ten shots. One six-frame dissolve and a 42-frame hold turn 1,440 source frames into 1,476 output frames. The editable package includes the three scenes, five local code files, the score and four takes. All the audio comes from the production's instruments and mechanical events.

The original 16-bit source render ran uninterrupted in a separate working copy from the 1.5.2 milestone. It took 10 h 22 min at 1,920 × 960, 128 samples per pixel, six bounces and noise reduction 2.15. Opened the package in the program extracted from the public 2.0.0 installer. All ten source keys matched. Supplied copies of the saved source frames. The export window reported **1440 of 1440 source frames cached**. The separate cold transfer test drew all ten shots of The Clockwork Universe at 640 × 320 in Preview mode, with a pause and restart after 171 frames. The 2.0.0 master exports reused the 1.5.2 path-traced pictures. They did not retrace them.

| Export from 2.0.0 | Verification |
| --- | --- |
| H.264 MP4, stereo AAC | 247 s using the saved frames. Byte-identical to the earlier finished MP4. |
| ProRes 422 HQ, 10-bit 4:2:2, stereo PCM | 133 s using the same frames. Decoded all 2,952,000 stereo sample frames at 48 kHz. The 24-bit samples matched the standalone WAV byte for byte. |

Both passed **Verify film** against the manifest and the saved cut. Decoded both independently, including timestamps, all 1,476 pictures and the audio. The master measured −22.1 LUFS integrated, with 8.4 LU range and a peak of −7.3 dBTP. Compared the direction and speed of the meshing wheels in the opening. The measured travel was about 0.127 and 0.128 teeth per frame in opposite directions.

Screened the MP4 in chronological groups of frames with matching stereo sound, then listened through the soundtrack again. The small ticks give way to a heavier stroke and two answering bells. Their tails carry across the cut. The six overlapping frames at 25.75 s join the gear train to the climb. As the planet covers the light the pulse stops. The stillness from 53.75 s to 55.5 s is the deliberate hold. A final chord opens onto the wide shot and decays with the picture.

Also played the MP4 at normal speed in a separate headless Chrome run. From the start of playback to the end took 61.52 s. The browser reported 1,476 frames and zero dropped frames, with no waiting or seeking events. A separate frame callback observed 1,475 presentation times through frame 1,475. Both audio channels registered signal in each of the 62 time bins, including the final half-second. Output to the speakers was muted. This was an instrumented playback check. The visual and listening judgments above came from the decoded material.

A live in-app Codex session in a second 2.0.0 profile received the actual MP4 through seven consecutive calls to `sound.review`. The round recorded mono samples and timed frames starting at 0, 9, 18, 27, 36, 45 and 54 s. The last excerpt covered 7.5 s. The response identified the paired clicks during the reveal, the missing pulse at the eclipse and the final chord and high note. It had sampled pictures and mono sound, so it could not assess every motion or stereo placement. The transferred movie passed its file check. The independently imported production had a new identity, so the app could only compare the original in the exporting profile. Editing, importing and recording generation were off for the agent. The content, four takes and only render stayed unchanged.

## Playback on the test laptop

Ran `pnpm quality budgets play` at `d8af1db` after the long render finished. The graphics card was idle at the start. The laptop reported power and temperature limits. The three cost checks passed. Relative to the calibration reference, a sample cost 1.3 of the allowed 4 in Calibration, 9.0 of 12 in Hero and 10.9 of 20 in Cradle.

The playback check measures 60 frames per shot. It has no pass threshold. Of 52 shots across 14 scenes, 11 met their intended frame interval at the median. Only eight met it for all 60 frames. Use a rendered preview to judge timing in the slower scenes.

| Shot | Live picture | Median | 95th percentile |
| --- | --- | ---: | ---: |
| Perpetual Machine, Hero | Preview at 1,920 × 1,080 | 23.0 ms | 27.0 ms |
| Quiet figure | Preview at 1,920 × 1,080 | 115.5 ms | 125.4 ms |
| Infinite Cathedral, Journey | One traced sample at 768 × 432 | 184.7 ms | 190.1 ms |

## Public update check

Tested both unmodified updater modules from the shipped Electron application archives in isolated test profiles. Checked the release key module and the code that decides what to download against the checkout first. A direct attempt to control the packaged 1.0.1 main process timed out. The successful test used a separate Electron main process, real networking and scripted dialog responses. The harness also refused requests to quit for installation. No private key was involved.

| Version | Observed result |
| --- | --- |
| 1.0.1 | Found 2.0.0 on GitHub, accepted the signature and offered the update. Selected **Download**. After the size and SHA-512 checks, independently matched the staged file against the candidate by SHA-256. Selected **Not now**. The download folder was removed and the updater never requested shutdown. |
| 2.0.0 | The same live check reported that the program was current. No installer was downloaded. |

Also rehearsed the local Windows checklist. Extracted the kit in PowerShell, checked all 57 listed files and confirmed both installer versions without running them. Opened its editable short film in the upgraded test profile. The three source frame keys, two takes, marker at frame 114 and all 384,000 stereo sample frames matched. The older project remained unchanged.

## Remaining Windows test

A separate Windows VM or Sandbox was unavailable. The native installer, open-window prompt, OS replacement and final updater handoff have not been exercised. Use a disposable Windows system with a working graphics driver.

1. Install 1.0.1 in the guest. Keep a project, a silent film and a later mix. Finish exports. Back up the work and local state separately as described in the [upgrade guide](../studio-2.0.md).
2. Make an unsaved change. Start the new installer while the old window is open. Cancel at the request to close Studio. Confirm the window and the unsaved change survived. Save the project.
3. Close Studio, complete the upgrade and check the project, setting, playback and digests of the earlier films. Check the backups. Restore the clean guest before trying a first installation of 2.0.0.
4. For a separate online test of the updater, restore the 1.0.1 guest from step 1 with its test project, setting, films and backups. Finish all exports and save the work. Use **Help → Search for updates**. If the offer is for a version other than 2.0.0, choose **Later** and record that the live 2.0.0 handoff could no longer be tested.
5. For the expected 2.0.0 offer, choose **Download**, then **Install** when asked to install 2.0.0. Check that Studio closes, installation completes and Studio starts again. Confirm version 2.0.0 under **Help → About**. Repeat the project, setting, playback, checksum and backup checks from step 3. Record any failure, including a failure to relaunch, before resetting the guest.

## First use of Code in 2.0.0

A clean Windows launch with an empty Vite cache reproduced a later report. Open **Quiet figure**, then **View → Code**. Files and Code could both fail. The host began looking for Monaco while 879 of its JavaScript files were still waiting for the window to open. Even after the files appeared the request for `monaco.ts` returned 404. Restarting that profile recovered. A second test reproduced the failure with stale cache metadata. These tests establish the startup race. They do not establish why a particular machine rebuilt its cache.

[Pull request #23](https://github.com/ThomasRohde/genesis-studio/pull/23) moves those files into the initial unpack and keeps a file chosen while the shader list is loading. This change is separate from the published 2.0.0 installer. Tested a new Windows application folder with the bundled cache, without a cache, on the failing profile, on an interrupted copy with an unsynced scene, after 1.0.1 and after restart. The scene and older film kept their SHA-256 digests. The test delayed a shader read and checked which file the editor refreshed. Restoring the old behavior in the disposable profile made it report the wrong shader in place of the chosen scene.

## Assessment

The manual film, directed revisions, save and recovery, transfer and two delivery formats passed. Reviewed every frame in groups with matching stereo sound. A separate real-time playback test reported zero dropped frames. The published build still has the first-use editor issue above. Include the fix in the next Windows build. Run the separate Windows installer exercise on a disposable system. Neither step requires changing an existing installation used for production.
