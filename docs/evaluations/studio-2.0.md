# Studio 2.0.0 candidate evaluation

[Development record](../production-log.md) · [Upgrade and use](../studio-2.0.md) · [Manual exercise](../filmmaking.md)

## Candidate

Feature freeze after [#21](https://github.com/ThomasRohde/genesis-studio/pull/21) at `2ef1b0a`. The development branch is `codex/film-studio-200`. Public release at the start of this check is 1.0.1. Only the owner approves distribution. A release signature, tag and upload are outside this run.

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
| Installer | Local unsigned Windows x64 build, publication off. Identity `21b066893042d78b86ee9368`. Extracted the NSIS archive and compared all 45 payload files to the exercised folder by SHA-256. All 769,427,165 bytes matched. Did not run the OS installer or replace an installation. |
| Distribution files | Compared Node and all nine FFmpeg runtime files to the pinned archives. Checked 44 package notices including both licence texts for the Windows binding. Confirmed the four corresponding source archives match the 1.0.1 checksums. |
| Offline update rehearsal | Checked the actual installer as data against the earlier program's size, version and digest checks. Exercised ten staged scenarios with simulated Windows prompts, network, launch, inert installer bytes and ephemeral test keys. Covered deferring, declining, skipping, a veto while work is open, newest version, invalid signature, damaged, changed and short downloads, and a valid handoff. No installation. |
| Lower hardware limits | The comparison suite passed 16 tests, followed by five simulated graphics failures and eight scenes at the smallest promised WebGPU limits. Liquid Alchemy reported the need for ten storage buffers when only eight were available. |

The local Windows installer is 208,431,286 bytes. Its SHA-256 digest is `5a447e2d5f12e6e467ea8b9cdf4012ad370e3b6c62926b4202c53d6896bd65ea`. This identifies the local candidate only.

## Feedback on the first candidate

[PR #22](https://github.com/ThomasRohde/genesis-studio/pull/22) received one independent review at `f070782`. The app version, root package and two agent entry points agree on 2.0.0.

- **Installer.** The profile upgrade and the file comparison cover different risks. Neither exercises the OS installer. The separate Windows check below remains a distribution gate.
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

**Publisher and upgrade.** Downloaded the public 1.0.1 installer, update manifest and signature. Studio's normal signature, version, byte count and SHA-512 checks passed. The 45 extracted files matched the previous test program, all 768,164,428 bytes. Used the two extracted programs for another profile upgrade, this time starting with only the old scene, films, source frames and mix files. No old settings, account or render history were needed to find this material. Both movies played and the three original hashes held. Copying the missing score gave the same WAV as the original. Extracted the local Windows test kit in PowerShell and checked its 55 files. This is separate from testing the installer.

**Graphics and interaction.** Ran the following on `b920d2a` in Chrome with an RTX 4060. A separate film job used the same GPU. Treat elapsed times here as observations under load.

| `pnpm quality` selection | Observed result |
| --- | --- |
| `window` | Passed in 167 s. Unsaved work survived the graphics failure. Window restored in 1.8 s, picture in 4.3 s. Checked permission changes, pause, corrections, project handoff, guide and playhead. |
| `host` | Passed in 64 s, including install from the lock file, a renderer restart and recovery after a broken source file. MCP advertised 89 tools. Person-only decisions were absent. |
| `shaders physics optics alpha images visual` | All 280 shader compilations and 112 texture measurements passed, along with light transport, optics and transparency. Five pictures matched exactly. The Perpetual Machine close-up used 80% of the existing noise tolerance. Kept all visual references unchanged. |
| `lifecycle` | Passed in 309 s. Three cycles held at 64 tracked GPU objects and 539.5 MB. No tracked objects remained after disposal. The engine recovered after its own GPU process stopped. |

## Before distribution

Use a disposable Windows machine to install 1.0.1, save a project and two movies, then try the candidate installer with a window open. Cancel, verify the project and finish exports. Close Studio, install the new version and repeat the project, playback and file checks. Confirm the old backups remain usable. After the owner signs the update manifest, check the normal updater from the released program and verify the four accompanying archives. The OS replacement, release signing and public update have not been tested here. A Windows VM or Sandbox was unavailable on the test machine.

## Remaining checks

Finish the flagship and watch and listen to it in full. Verify the masters against the editable production in the candidate. Run the performance and playback checks on a free graphics card. System installation and signed update checks remain separate.
