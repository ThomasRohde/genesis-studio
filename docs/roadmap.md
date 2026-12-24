# Roadmap

Progress is measured in working capability and looked-at pictures, not in files.

## Milestone 1: first vertical slice (this thread)
- [x] SDK, geometry kernel, runtime, path tracer, host and CLI
- [x] First frames of Perpetual Machine on the RTX 4060
- [x] Two rounds of independent critique, see `evaluations/perpetual-machine.md`
- [x] Raster preview with Three.js on the shared device
- [x] Studio: viewport, hierarchy, inspector, timeline with keys, library, variations, history, render dialog, presentation
- [x] MCP server
- [x] Rendered loop

## Milestone 2: independent workstreams
| Stream | Owns | First result |
|---|---|---|
| Implicit architecture | `packages/library/src/implicit`, its scenes | Infinite Cathedral |
| Simulation | `packages/simulation` (new), its scenes | Emergence, then Liquid Alchemy |
| Quality and performance | `packages/*/test`, `tools/` | Visual regression on `calibration`, performance budgets |

## Milestone 3: after the slice, because they touch its files
- Optics, in the renderer: beams traced forwards, caustics, dispersion, soap films, gratings, pulses of light. The Light Laboratory uses all of them; four independent critiques are done (`docs/evaluations/light-laboratory.md`), and the final film is next.
- Grid shape for liquids and smoke, with the simulation stream.
- Studio depth, done: curve editor, source and shader editor with hot reload, viewport modes, profiling panel, projects.
- Cinematic production, done: films that continue, camera language, 10-bit, transparent output, 4K (measured with short tests, no full 4K film yet).
- Perfect Order and World Engine.

## Known limits
- The GPU is a laptop RTX 4060 with 8 GB that other programs also use. Two render-heavy streams at once is a sensible ceiling.
- The preview has no shadows and no reflections between parts. Clear stones look milky in it.
- The denoiser works on single frames, so low sample counts can shimmer in motion.
- Glass focuses the light of a `BeamLight`. It only tints the shadows of area lights.
- Spots and caustics of beams are not seen in mirrors or through glass. Shafts are, inside `beamRegion`.
- A lost device reloads the page. A running job then fails with a clear message.
