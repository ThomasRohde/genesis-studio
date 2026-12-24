# Quality checks

`pnpm check` runs types and unit tests without a GPU. The checks here need Chrome and the real GPU. Each run works from its own copy of the sources in its own browser, so edits and other threads cannot disturb it.

```
node tools/quality.ts                      # everything, about 4 minutes
node tools/quality.ts shaders visual       # some of it
node tools/quality.ts visual --against HEAD    # my changes against the last commit, measured now
node tools/quality.ts budgets --against HEAD
npx vitest run --config tools/vitest.config.ts # tests of the picture comparison itself
```
Exit code 0 means that every check passed, 1 that one failed, 2 that the arguments were wrong. `--json` gives all numbers.

| Check | What it proves |
|---|---|
| `shaders` | Every scene, generator default, example and surface program compiles without a warning, in the path tracer and in the preview. |
| `visual` | Six small pictures of `calibration`, `perpetual-machine` and `infinite-cathedral` are the same apart from noise. |
| `physics` | White furnaces, lights, light cones and fog agree with exact answers. The denoiser adds no light around blurred outlines. One ball looks the same as a sphere, a mesh and an implicit surface. |
| `optics` | Beams of light agree with geometry and optics: a spot, a glass slab, a flint prism and a grating per colour, a shaft in fog, the same shaft in a mirror, and pulses that travel. |
| `alpha` | Transparent pictures cover what geometry says, and over black, grey and near white they differ from a real background by no more than mixing display values explains. |
| `budgets` | Time per sample, triangles, instances, memory, cooking and compiling stay inside `budgets.json`. |
| `play` | Proves nothing and never fails. It reports how long the studio needs for each frame while it plays, at 1920×1080. Run it on a GPU that nothing else uses. |
| `lifecycle` | GPU memory does not grow and returns to zero. The raster preview frees the scenes that it drops. A dead GPU process is reported, and a new engine works. |
| `host` | The command line, its errors and access rules, undo, saving, video, recovery, a source file that does not compile, and MCP. It uses a throw-away copy of the project with a clean install from the lock file. |

## When a picture changed
Open the difference picture that the check names (`out/quality/visual`): before, after, difference. If the change is wanted, run `visual --accept`, **look at the new pictures** in `baselines/`, and commit them with the change that caused them. Never accept to make a check pass.

Identical pixels pass at once. Otherwise the check renders several pictures with other random numbers and compares the averages with the noise. `visual --prove` plants twelve faults, such as a key light that is 2% too bright or fog that is 10% denser, and four harmless changes. Run it after any change to `image.ts` or `checks/visual.ts`.

`--only machine` limits any of this to pictures whose name starts like that. Use it to save GPU time. A wanted change to one of these scenes also changes its picture, so accept it in the same commit.

## When the browser crashes
On an overloaded GPU, Chrome sometimes gives up. The check then runs once more in a new browser, and its first note starts with `RETRIED`. If that happens on a quiet GPU, look for a cause.

## Reading the budgets
Other programs use the same GPU, and it slows down when it is hot, so milliseconds change by a factor of three from minute to minute. Costs are therefore multiples of a fixed kernel (`lab/reference.wgsl.ts`) that runs before and after every sample. Even so, the same code measured 1.3 on a quiet GPU and 2.6 on a busy one. The limits only catch a cost that grows two to three times. For less, use `--against`: it found 1.00 ± 0.05 for identical code on `calibration`, but only 0.7 to 1.6 on `perpetual-machine`. Raise a limit in the commit that needs it, and say why.

## Adding to it
- A new generator is covered by `shaders` and, when it cooks without a GPU, by `packages/library/test` as soon as it is registered.
- A new picture goes into `PICTURES` in `checks/visual.ts`. Keep it small and quick to converge.
- A repaired fault gets a check that would have caught it. Plant the fault once to see the check fail.
