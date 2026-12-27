# Roadmap

Progress is measured in working capability and looked-at pictures, not in files. The app is the product, and the films show what it can do. Each piece of work gets one independent review at most, then the owner decides.

## The road from 1.0.1 to 2.0

A film stays editable from the first idea to a second cut on another computer. One local production connects scenes, cameras, simulation, sound, direction and delivery. Keep the existing engines, the reviewed project import path and the same commands for the app and its agents. The [development record](production-log.md) tracks tests, branches, decisions and open work. The versions below are engineering gates. Only the owner releases them.

| Gate | A person can… | Proof needed |
|---|---|---|
| 1.0.2 | Save a copy, change its picture and score, decide on the changes and come back tomorrow | Independent sound, accurate saved state, scoped history, interrupted work and a disposable upgrade from 1.0.1 |
| 1.1 | Keep a production together, duplicate it and carry it to another installation | Stable references, revisions, safe import of local dependencies and an actionable missing file report |
| 1.2 | Cut and preview shots from different scenes using one film clock | Three shots from two scenes. The cut frames agree with export. A local change leaves other renders usable |
| 1.3 | Place a cue on a frame and carry sound across a cut | A procedural score, a continuous layer, editable fades, alternatives, a checked mix and disclosure on export |
| 1.4 | Direct an agent and choose parts of its takes | Three alternatives, synchronized review, a decision that survives restart, pause, takeover and a live in-app run |
| 1.5 | Finish a long film in several sessions | Queue different formats, interrupt, relaunch and verify the exported frames |
| 1.5.1 | Check and move the work | Inspect a manifest, recover bad frames, manage space and transfer a real production |
| 1.5.2 | Compose a continuous score across scene changes | Edit the notes of a film track, audition it, reopen it and hear the same entrances in a transferred film |
| 1.6 | Make an editable first cut on the first visit | An unobstructed scene, an explicit agent handoff, a manual start with camera shots, a saved film and a way back |
| 1.7 | Move between a scene, the edit and the soundtrack without losing the playhead | The visible clock, frame keys and changes agree. Reopen, edit and export from the same film on laptop and desktop |
| 1.7.1 | Return to a verified preview after a restart | Reuse the film only for the corresponding cut, mix and engine. Finish in two formats using one set of source frames |
| 1.8 | Undo an experiment without breaking another film | Protect code and models in earlier edits, open work, saved takes and render recovery. Unused experiments can still go |
| 1.8.1 | Build a repeatable Windows distribution | Pinned runtime archives, verified package notices and matching source archives |
| 1.9 | Watch an agent’s cuts before deciding | See render progress in the task and compare its exports at the same moment. Keep, undo and redirect stay available |
| 1.9.1 | Bring in an editable film on a first visit | Trust a reviewed project immediately on first launch, verify all dependencies and reopen it |
| 1.9.2 | Finish a short film by hand | Follow the directions in the window from an empty cut to a mixed screening and an editable file |
| 2.0.0 | Start from an idea or an example, finish unaided, revise with an agent and deliver another cut | Clean and upgraded desktop, visual and audible review of the entire flagship, passing tests and a local release candidate |

**The Clockwork Universe** completed the production test. Follow a pulse through three scenes and ten shots, from two brass wheels to the eclipse in a cathedral. The film runs for 61.5 seconds. The released app opened the transferred project, reused the source pictures and delivered both the screening copy and the editing master. The existing showcase scenes remain intact.

**2.0.0 was published on 27 December 2026.** The [release notes](studio-2.0.md) describe the upgrade. The source checkout includes `docs/evaluations/studio-2.0.md` with the full screening, performance figures and outstanding Windows installer test. **2.0.1** includes the [first-launch editor fix](https://github.com/ThomasRohde/genesis-studio/pull/23). Files and Code are available when the window opens, including on an upgrade that rebuilds the cache.

## Earlier milestones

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
