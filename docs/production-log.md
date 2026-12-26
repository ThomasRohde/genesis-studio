# Production development record

[Roadmap and acceptance gates](roadmap.md) · [Architecture](architecture.md) · [Contracts](contracts.md)

## Active work

**1.1 · Editable productions** follows [#4](https://github.com/ThomasRohde/genesis-studio/pull/4) on `codex/continuity-102` from `766108b`. Next, build and test the multi-scene file, named snapshots and portable copies with real picture and sound. Keep the changes in reviewable branches, run `pnpm check` and request one independent review of each. No branch is a release.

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

## Remaining checks

Through 2.0 use the gates in the roadmap. Keep measurements separate from creative judgments. Exercise real providers only through the in-app integration, use fake generation for tests, verify the release build on a clean profile and an upgrade, and watch and listen to the finished production before recommending release.
