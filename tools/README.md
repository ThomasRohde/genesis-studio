# Quality checks

`pnpm check` runs types and unit tests without a GPU. The checks here need Chrome and the real GPU. Each run works from its own copy of the sources in its own browser, so edits and other threads cannot disturb it.

```
node tools/quality.ts                      # everything; `lifecycle` alone takes over 2 minutes
node tools/quality.ts shaders visual       # some of it
node tools/quality.ts visual --against HEAD    # my changes against the last commit, measured now
node tools/quality.ts budgets --against HEAD
npx vitest run --config tools/vitest.config.ts # tests of the picture comparison itself
```
Exit code 0 means that every check passed, 1 that one failed, 2 that the arguments were wrong. `--json` gives all numbers.

On Windows, after building the folder or installer, run `node tools/desktop-smoke.ts` from the repository root. This separate check drives the unpacked program through its actual window. It needs a GPU. It compares the build inputs with the checkout, verifies the displayed edit and finished movie, restarts the program and checks the length and notes. With the bundled FFprobe and FFmpeg it separately counts and decodes 72 frames, checks the size and duration, and rejects blank pictures and silent channels. Stage new source files before building. The build skips untracked files, and the smoke check reports the difference. It uses a fresh directory inside `out` for both app data and personal files and opens a temporary loopback debugging port in that process only. Updates, model downloads and recording generation are off. Success removes the working copy. A failure keeps it under `out/desktop-check-*` for diagnosis. Keep those files private.

Run `node tools/desktop-smoke.ts --cold-editor` as well. This check unpacks another disposable profile, sets aside the prebuilt Vite cache before the host starts and immediately opens Quiet figure in the Code layout. It finds the scene through Files and reads it in the editor. After restarting it delays one shader read to check that the person can still choose a file and that the scan leaves the right tab selected.

| Check | What it proves |
|---|---|
| `shaders` | Every scene, generator default, example and surface program compiles without a warning, in the path tracer and in the preview. |
| `visual` | Six small pictures of `calibration`, `perpetual-machine` and `infinite-cathedral` are the same apart from noise. |
| `physics` | White furnaces, lights, light cones and fog agree with exact answers. The denoiser adds no light around blurred outlines, and no grid to even light. One ball looks the same as a sphere, a mesh and an implicit surface. |
| `optics` | Beams of light agree with geometry and optics: a spot, a glass slab, a flint prism and a grating per colour, a shaft in fog, the same shaft in a mirror, and pulses that travel. |
| `alpha` | Transparent pictures cover what geometry says, and over black, grey and near white they differ from a real background by no more than mixing display values explains. |
| `images` | Images on models have the right place, colours, bumps and holes in the final picture and in the preview, also on a mirrored object. Light falls through the holes. Small sizes are averaged as light. Opening, swapping and closing such scenes leaves nothing on the card. |
| `budgets` | Time per sample, triangles, instances, memory, cooking and compiling stay inside `budgets.json`. |
| `play` | Proves nothing and never fails. It reports how long the studio needs for each frame while it plays, at 1920×1080. Run it on a GPU that nothing else uses. |
| `lifecycle` | GPU memory does not grow and returns to zero. The raster preview frees the scenes that it drops. A dead GPU process is reported, and a new engine works. |
| `host` | The command line, its errors and access rules, undo, saving, video, recovery, a source file that does not compile, and MCP. It uses a throw-away copy of the project with a clean install from the lock file. |
| `window` | A person and an agent work in a real studio window: the start page and its pictures, a scene that the agent changes and the person corrects, a source file that changes and breaks, a GPU process that dies, a still, saving, and a window that was closed without saving. It uses a throw-away copy like `host`. |

## A weaker computer
```
node tools/limits.ts                 # the messages, and two scenes. No GPU
node tools/limits.ts all             # the messages and every main scene, some minutes
node tools/limits.ts emergence       # only this scene
```
It opens the real studio window without WebGPU, without a card, with a card that refuses, stops or runs out of memory, and with the smallest limits that WebGPU promises. Each time a picture or a clear message must come. Liquid Alchemy needs 10 storage buffers, so with 8 it must say so. Chrome draws on the processor for this, so it runs beside work on the GPU. Pictures are in `out/quality/limits`.

## When a picture changed
Open the difference picture that the check names (`out/quality/visual`): before, after, difference. If the change is wanted, run `visual --accept`, **look at the new pictures** in `baselines/`, and commit them with the change that caused them. Never accept to make a check pass.

Identical pixels pass at once. Otherwise the check renders several pictures with other random numbers and compares the averages with the noise. `visual --prove` plants twelve faults, such as a key light that is 2% too bright or fog that is 10% denser, and four harmless changes. Run it after any change to `image.ts` or `checks/visual.ts`.

`--only machine` limits any of this to pictures whose name starts like that. Use it to save GPU time. A wanted change to one of these scenes also changes its picture, so accept it in the same commit.

## A fine grid in the picture
The noise filter can leave a pattern at every second pixel, mostly in blurred areas. It is faint, but compression and enlarging bring it out.

```
node tools/frames.ts film.mkv                  # 60 frames, evenly spread. No GPU
node tools/frames.ts films/emergence.frames --count 0    # all frames of a folder
```
It needs the lossless film or the PNG frames, and says where the grid is. Exit code 1 means that a frame shows one. `visual` looks for it too: a grid that the reference does not have is a failure, and `visual --accept` warns when a new reference has one.

A picture counts as faulty when more than 1% of its area has over 2.1 times as much of the finest pitch as of the pitches around it, in waves at least 0.2 brightness steps (of 255) high. `physics` tests the filter itself, on evenly lit blurred light and in even fog. The proof is in `test/lattice.test.ts`, with one place of Emergence at 21 s, with the filter and without. It misses a grid that covers less than about 1% of the picture, and one that is much fainter than the grain. The faint one in the fire shot of World Engine is only just found (1.4%).

## When the browser crashes
On an overloaded GPU, Chrome sometimes gives up. The check then runs once more in a new browser, and its first note starts with `RETRIED`. If that happens on a quiet GPU, look for a cause.

## Reading the budgets
Other programs use the same GPU, and it slows down when it is hot, so milliseconds change by a factor of three from minute to minute. Costs are therefore multiples of a fixed kernel (`lab/reference.wgsl.ts`) that runs before and after every sample. Even so, the same code measured 1.3 on a quiet GPU and 2.6 on a busy one. The limits only catch a cost that grows two to three times. For less, use `--against`: it found 1.00 ± 0.05 for identical code on `calibration`, but only 0.7 to 1.6 on `perpetual-machine`. Raise a limit in the commit that needs it, and say why.

## How fast the preview plays
Median milliseconds per frame on 2026-12-24, on a laptop RTX 4060 that heat and power often slowed down. "Kept stages" is 4c519af and "depth first" is 9db46ec. The first three columns come from one run, during which other short tests used the GPU a little. The last column repeats "depth first" with the GPU alone. The commit message of 9db46ec mixes both runs.

| Raster, 1920×1080 | Before | Kept stages | Depth first | Repeated |
|---|---|---|---|---|
| Light Laboratory, ride | 148 | 70 | 27 | 23 |
| Light Laboratory, film | 147 | 23 | 13 | 13 |
| Light Laboratory, mirrors | 142 | 39 | 26 | 24 |
| Light Laboratory, wide | 210 | 118 | 58 | 50 |
| Perpetual Machine, hero | 48 | 46 | 32 | 27 |
| Perpetual Machine, cradle | 54 | 51 | 34 | 24 |
| Perpetual Machine, heart | 48 | 53 | 34 | 26 |

Scenes that `needsTracing` picks play as one traced sample at 768×432. In the repeated run: Emergence 53 to 74 ms, Liquid Alchemy 91 to 98 ms, Infinite Cathedral 149 ms, World Engine 259 to 273 ms.

The path tracer used to sort all instances of a scene again for every sample. Large sets that stand still now keep their tree. World Engine before and after, each version twice in turn with the GPU alone and the processor busy: 252 to 437 ms per frame, now 43 to 63 ms. These numbers are from the World Engine before 6547444, which added 1,040 flying rocks. Where two trees of its forest overlap, a ray can meet both at exactly the same distance. The one tested first wins, so a few pixels can differ from older pictures. One view each of the other flagships was identical to the last bit.

When `play` says "The preview leaves out ...", its number is not the frame rate of the scene.

## Adding to it
- A new generator is covered by `shaders` and, when it cooks without a GPU, by `packages/library/test` as soon as it is registered.
- A new picture goes into `PICTURES` in `checks/visual.ts`. Keep it small and quick to converge.
- A repaired fault gets a check that would have caught it. Plant the fault once to see the check fail.
