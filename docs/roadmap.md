# Roadmap

Progress is measured in working capability and looked-at pictures, not in files. The app is the product, and the films show what it can do. Each piece of work gets one independent review at most, then the owner decides.

## Milestone 1: first vertical slice (this thread)
- [x] SDK, geometry kernel, runtime, path tracer, host and CLI
- [x] First frames of Perpetual Machine on the RTX 4060
- [x] Two rounds of independent critique, see `evaluations/perpetual-machine.md`
- [x] Raster preview with Three.js on the shared device
- [x] Studio: viewport, hierarchy, inspector, timeline with keys, library, variations, history, render dialog, presentation
- [x] MCP server
- [x] Rendered loop

## Milestone 2: the flagships
State on 2026-12-25. "Score" is the average without performance from an independent critic who saw only pictures; critics differ, so small steps say little. **New films are paused since 2026-12-25, until the studio app is finished.** The last column says what comes after that.

| Scene | State | Last score | Next |
|---|---|---|---|
| Perpetual Machine | Film of the second version finished | 7.2, for the draft | The owner's opinion |
| Infinite Cathedral | Film finished | 7.1, for the fourth version | The owner's opinion |
| Emergence | Film finished, chosen by the owner | 6.5, for the first film | Version with sound |
| The Light Laboratory | Fifth version ready | 5.9, for the fourth | Final film |
| Liquid Alchemy | Scene and simulation work | none yet | One review, final film |
| World Engine | Ready for its film | 6.4 | Final film |
| Perfect Order | Ready for its film | see `evaluations/perfect-order.md` | Final film |

Perpetual Machine and Emergence also have a vertical version for tall screens.

## Milestone 3: the studio and its tools
- [x] Renderer: beams traced forwards, caustics, dispersion, soap films, gratings, pulses of light, fog, unlit materials, a denoiser that knows the lens
- [x] Studio depth: curve editor, source and shader editor with hot reload, viewport modes, profiler, projects
- [x] Sketches in TSL on origins of their own (`adr/0003-sketch-origin.md`)
- [x] Cinematic production: films that continue, camera language, 10-bit, transparent output, 4K stills and short tests, reels
- [x] Quality checks for shaders, physics, optics, transparency, pictures, budgets, lifecycle and playback (`../tools/README.md`)
- [x] Faster preview: Perpetual Machine and The Light Laboratory shade each pixel once
- [ ] Sound computed by code, with a view where a person watches and decides. Engine, commands and panels are there. The first soundtrack is a draft
- [x] Renders view: running films of every host, finished pictures, contact sheets and films with a player
- [ ] A full film in 4K, and the showreel

## Known limits
- The GPU is a laptop RTX 4060 with 8 GB that other programs also use. Two render-heavy streams at once is a sensible ceiling.
- Scenes whose subject is an implicit or traced shape play as one traced sample at a lower resolution, at 4 to 19 pictures per second (`../tools/README.md`).
- The preview has shadows from the sun or from the strongest small lamp, but none from large soft lamps, and no reflections between parts. One clear thing behind another is not seen through both. Under a sky or beside a sea it begins with a simple form, and the clouds and the waves follow.
- A look of an agent waits for new shaders after each new generator, 15 to 40 s in the scenes measured (`research/05-waiting-for-shaders.md`).
- The denoiser works on single frames, so low sample counts can shimmer in motion.
- Glass focuses the light of a `BeamLight`. It only tints the shadows of area lights.
- Spots and caustics of beams are not seen in mirrors or through glass. Shafts are, inside `beamRegion`.
- A lost device reloads the page. A running job then fails with a clear message.
