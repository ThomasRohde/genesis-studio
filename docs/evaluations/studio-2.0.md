# Studio 2.0.0 candidate evaluation

[Development record](../production-log.md) · [Upgrade and use](../studio-2.0.md) · [Manual exercise](../filmmaking.md)

## Candidate

Feature freeze after [#21](https://github.com/ThomasRohde/genesis-studio/pull/21) at `2ef1b0a`. The development branch is `codex/film-studio-200`. Public release at the start of this check is 1.0.1. Only the owner approves distribution. A release signature, tag and upload are outside this run.

Each packed build is checked by its shipped identity. This evaluation directory is left out of the program. Keep pictures, films, test projects, machine paths, account details and private logs out of the repository.

## Acceptance record

| Check | Result |
| --- | --- |
| Manual short | Passed before the version change. See the 1.9.2 record for the two independent cuts and the matching WAV files. |
| Signed-in providers | Earlier Studio rounds used Codex, Claude and Antigravity. Only the selected Codex model confirmed audio samples. Fake generation only. |
| Automated | `pnpm check` passed in 153 s. 148 files, 1,592 tests passed, one opt-in provider test skipped. Desktop type check passed separately. |
| Packaged application | `node tools/desktop-smoke.ts` opened the Windows program from an empty profile in 14.49 s and reopened in 5.68 s while rendering elsewhere. Made a three-second film with 72 frames and four piano notes. Verified the movie and its link to the production. Reopened with the same timing and piano part. A stale folder correctly failed the version check. |
| Upgrade | Created a disposable profile with a copy of the 1.0.1 application. Reopened the project and both earlier movies there first. Upgraded the same profile to 2.0.0. Settings survived. Decoded and sought in the silent original and the later mix at 480 × 270. Switching tracks retained the position at 1.1 s. The three original files kept their SHA-256 digests. |
| Missing legacy score | Interrupted **Copy score** while it was checking the old scene. Reopened, selected Perpetual Machine again and waited for the network to appear. Both exports gave the same 24-second, 48 kHz, stereo 24-bit WAV, 6,912,044 bytes. Listened to the middle eight seconds. |
| Installer | Local unsigned Windows x64 build, publication off. Identity `e1e0109003f749fa5459669a`. Extracted the NSIS archive and compared all 45 payload files to the exercised folder by SHA-256. All 769,426,378 bytes matched. Did not run the OS installer or replace an installation. |
| Distribution files | Compared Node and all nine FFmpeg runtime files to the pinned archives. Checked 44 package notices including both licence texts for the Windows binding. Confirmed the four corresponding source archives match the 1.0.1 checksums. |

## Next checks

Check a portable film in a separate clean profile. Interrupt a substantial render, resume it after restart and check reuse. Direct an actual in-app agent on a scored cut. Run the graphics checks. Watch and listen to the finished flagship before making a recommendation.
