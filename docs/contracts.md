# Shared contracts

Status: **stable at 0.6 (2026-12-24)**. 0.2 adds the `traced` shape, `Surface.data`, `Surface.emission`, `Simulation.present`, `context.fps` and `context.shutterSeconds`, and defines how several simulations step together ([ADR 0002](adr/0002-traced-shapes.md)). 0.3 adds `SceneValue.medium`. 0.4 lets the `ease` of a key be the four handles of a cubic Bézier. 0.5 adds `AreaLight.spread` and `ImplicitShape.detail`. 0.6 adds `SceneValue.beams`, `SceneValue.beamRegion`, `Material.dispersion`, `Material.thin` and `Material.grating`. 0.7 defines what a transparent picture holds. 0.8 adds the value type `events` (thread "Build the Sound view"). 0.9 adds `SceneDocument.aspect` and `recut`. 0.10 adds `Material.unlit`. 0.11 adds `CookContext.model` and `ImportedModel`. 0.12 adds `MeshData.uvs` and `Material.maps`. Additive changes need a note here. Breaking changes need an ADR and the agreement of the architecture owner.

The types are the contract. This page says what the types cannot.

| Contract | File |
|---|---|
| Generator, ports, cook context, simulation | [generator.ts](../packages/sdk/src/generator.ts) |
| Parameters: one definition gives type, validation, JSON Schema, controls and variation | [params.ts](../packages/sdk/src/params.ts) |
| Values on edges: scene, instances, shapes, materials, lights, camera, motion, fields | [values.ts](../packages/sdk/src/values.ts) |
| Scene document and edits | [document.ts](../packages/sdk/src/document.ts) |
| Diagnostics | [diagnostics.ts](../packages/sdk/src/diagnostics.ts) |
| Operations for the CLI, MCP and the studio | [protocol.ts](../packages/agent/src/protocol.ts) |

## Rules

1. **Cook once, sample any time.** `cook` runs when parameters change. Whatever moves is a pure function `sample(t)`. The path tracer calls it at a new instant for every sample of the shutter, in no particular order. Never keep state between calls.
2. **Loops close.** When `context.loop` is true, everything returns to its start after `context.duration`. Express speeds as whole turns per loop. `scene.validate` checks this.
3. **Simulations are the exception, and they say so.** `temporal: 'stateful'` returns a `Simulation` with a fixed timestep. The runtime steps it to the opening of the shutter. It replays from zero to seek backwards, and also when a live value or track that the simulation reads, its own or one further up, has changed. Only a slider in the studio acts on the running simulation; the next render replays. `sample(t)` may then extrapolate with velocities, but it must not step. The state can be up to one timestep after the shutter opening, so extrapolation starts at −timestep. Simulations interleave by time, and a producer steps before its consumers. `present` runs once after the last step, for work that only rendering needs.
4. **Randomness comes from `context.random`**, through named streams. Never use `Math.random` or the clock.
5. **Ids are permanent.** The same document must give the same picture. If it would not, raise the major version. Scenes pin majors, as in `mechanics.gear@1`.
6. **Refuse, do not repair.** Impossible parameters throw a `GenesisError` with a code, a path and a hint. Never clamp silently. Use `context.report` for warnings.
7. **WGSL is the shared shading language.** A `SurfaceProgram` or an implicit shape is a WGSL function with a globally unique id. Its helpers carry that id as a prefix. Backends compose the functions into their own kernels.
8. **Nothing is imported, except 3D models and audio.** A person brings them in, and an agent may do it with a file of the project folder, unless the person switches that off. No HDRIs, trained weights or pictures, and no textures except those inside such a model. The owner decided these exceptions on 25 and 26 December 2026. A film says when a recording is in it. A model gives its shape, its material values and the images inside it, only through `context.model(id)` and the generator `model.imported`. The library and the seven flagship scenes stay made by code alone.
9. **Own what you allocate.** GPU memory goes through `context.scope.own(...)`.
10. **Off means out of the picture.** A node that is switched off (`enabled: false`) shows nothing, also through the nodes that change its scene. A node that takes one scene and gives a scene is such a changer. Switched off, it passes the scene on as it came.

## Conventions

- Right-handed, Y up. Angles in radians inside code, and in degrees in parameters with `unit: '°'`.
- Transforms are three rows of four floats, object → world. Instances need uniform scale for correct tangents; mild non-uniform scale is fine for shading normals.
- 2D outlines map u → +X and v → −Z, so counter-clockwise on paper is counter-clockwise from above.
- Colour is linear Rec.709. Light is radiance. `metresPerUnit` ties scene units to the lens.
- Meshes are closed, wound outwards and bevelled. `inspectMesh` checks the first two.

## Shapes a backend must support

| Shape | Use | Raster preview |
|---|---|---|
| `mesh` | Everything with parts and edges. Up to 16.7 million unique triangles per scene | yes |
| `sphere` | Exact spheres, never tessellated in the path tracer | tessellated |
| `implicit` | Signed distance functions in WGSL, marched in object space inside a box | yes, marched in the same way |
| `traced` | Particle clouds, density grids and anything else that lives in GPU buffers and brings its own ray intersection | no |

The preview never leaves out an object in silence. A scene with a traced shape, or with hardly anything beside its implicit shapes, is traced with 24 samples where a preview was asked for (`needsTracing`). Beams of light and haze are named under the picture and in the answer to an agent (`notInPreview`).

A traced shape owns its buffers through `context.scope.own`. The path tracer reads them and never destroys them. It binds 5 storage buffers itself, 7 when materials show images, and leaves the rest of `maxStorageBuffersPerShaderStage` (16 on the reference GPU) to traced shapes. More than that is refused with `gpu.limit`.

`ImplicitShape.detail` names the thinnest wall that a march must respect. Hit tolerance, normals and the distance that a ray skips when it leaves a surface all follow it. Set it when a large box holds fine detail: otherwise shadow rays pass through thin parts, and the same object leaks more light when it is small in its box.

`AreaLight.spread` limits a light to a cone. Direct sampling, chance hits, reflections, fog and the raster preview apply the same factor. From outside the cone the emitter is not seen. Fog is sampled only inside the cone, so a narrow shaft costs few samples. A lamp hidden in a tube gives the same light with far more noise.

A finish may write `Surface.emission`. Paths that hit such a surface see its light, but it is not sampled as a light. Use it for many small or dim emitters, and an `AreaLight` for anything that has to light the scene.

`Material.unlit` is for clouds, smoke and other shapes that work out their own light. The finish runs and writes `Surface.emission`. The path takes that light and ends.

- A random point inside a cloud has no real side, so emission counts from both sides, whatever the normal says. The normal still steers the denoiser.
- For the denoiser the colour of such a surface is white, because its light is not a reflection.
- It casts a shadow like any other surface. A `traced` shape can let shadow rays pass by chance in its `any_hit` test. Photons of beams end at it.
- A pixel of a transparent picture is covered as often as its paths hit the surface.
- The raster preview shows the emission alone. Shapes that the preview cannot draw stay out of it as before.

`Material.maps` holds images for colour, roughness and metal, normals and emission. `MeshData.uvs` says where they lie. Only imported models have them.

- An image stays packed (`MapImage.bytes`) until a renderer needs it. `MapStore` brings the images of a scene onto the card once for all renderers, in one storage buffer with all smaller sizes. Both renderers read it with the same functions (`maps.wgsl.ts`).
- The images change the values of the material and the normal before a finish runs. So `Surface` is the same with and without them.
- Alpha does nothing, unless `cutoff` is set. Then the surface has holes, also for shadows and for the light of beams. Half-transparent pixels do not exist.
- A scene with images binds 10 storage buffers in the path tracer and not 8. Every other scene has the same shader text, buffers and memory as before.
- One scene shows at most 512 MB of images, or less where the card allows less in one buffer. Above that the largest are halved, and the cook reports `scene.images`. An image that the browser cannot unpack is left out with `model.image`.

## Pictures in motion

`LivePicture` in `@genesis/runtime` draws a scene that plays, and refines it at rest (ADR 0008). A generator works without knowing about it. Three optional fields make it better:

- `TracedShape.volume: true` for clouds and other shapes that a ray meets by chance. They are asked first and keep their light apart from the surface behind.
- `TracedShape.moves: true` for shapes whose parts move by themselves, such as a crowd of grains. The program then also has `<id>_moved(prim, p, time, dt, a, b) -> vec3f`, the way of the point `p` in the last `dt` seconds. Without it, light trails behind the parts.
- `ImplicitShape.quick` takes the place of `b` for shadows and reflected light in motion, for a cheaper field.

Give parts the same `InstanceSet.name` in every picture. The renderer finds the place of a part in the picture before by this name.

## Air

`SceneValue.medium` fills the scene with fog, dust or haze. Its WGSL function returns the extinction per scene unit at a world-space point. In `mergeScenes` the last medium wins.

- It dims everything seen through it: surfaces, area lights, the environment, emission and shadow rays.
- Each of the first three path segments scatters light once, from one area light, with one shadow ray. Points are drawn half towards the light (equiangular) and half by transmittance. For a light with a `spread` they are all equiangular, inside its cone.
- With `sky: true`, a medium also scatters the light of the environment. Without it, fog under a grey sky is black. A medium may bring `<id>_depth` and `<id>_reach`, which save marching: see `packages/sdk/src/values.ts`.
- Not modelled: scattering more than once, and scattering of the light of emissive surfaces. Thick fog lit by lamps alone therefore comes out too dark.
- Optical depth is marched in 12 jittered steps per segment and 5 per shadow ray. Density that changes within a step makes the transmittance slightly too high. `maxDistance` shortens the march when segments are long.
- The denoiser sees fog as the albedo of the medium, weighted by its opacity. Scenes with visible shafts need `denoise` near 3 or 4, or more samples.
- A scene without a medium compiles the same kernel as before.

## Surroundings

`SceneValue.environment` is what rays meet that leave the scene. Its text defines `fn environment(d: vec3f) -> vec3f`, or `fn environment(d: vec3f, a: vec4f, b: vec4f) -> vec3f` to read the eight numbers beside it. Values that move belong in the numbers: both renderers then keep their shaders. In `mergeScenes` the last surroundings win.

## Beams and optics

`SceneValue.beams` holds lamps whose light is followed forwards, photon by photon. Use them for shafts that go through mirrors and glass, for focused caustics and for rainbows. The path tracer cannot find such light from the camera. `node tools/quality.ts optics` compares all of this with answers worked out by hand.

- Every point where a photon scatters, in the medium or on a surface, is joined to a random point of the lens, with the shutter moment, the lens and the pixel filter of the path tracer. The result is a picture of its own, added after the denoiser. It is therefore never blurred, and it needs more samples where few photons arrive. What a rough surface has scattered before goes through the path tracer's own picture instead, with its denoiser and its limit on indirect light.
- No light counts twice. Beams light nothing in the path tracer itself, and area lights send no photons.
- `Material.translucency` and `openness` are for thin things that light shines through without being clear: curtains, leaves, petals, paper, lampshades. Both go from 0 to 1 and are off by default. Translucency is the share of the scattered light that leaves on the far side. Openness is the share that goes straight on between the threads, on meshes only. Model such things as one surface, not as a closed body. They exclude `transmission` (error `material.sheet`). The quick preview lets lamps behind the cloth shine through, but it has no shadows and shows only the surroundings in the gaps. Beams of light in air see the cloth as solid.
- `Material.dispersion`, `thin` and `grating` act only where `transmission` is 1. A path stays white until glass or a grating splits it. Then it follows one wavelength. All wavelengths together average to white again. A grating sends 20% of its light straight on, 60% into order +1, 10% into −1 and 10% into +2.
- `BeamLight.pulses` lets light travel. A pulse is slower inside glass by the index of its wavelength. The state is a pure function of time.
- Seen directly, a beam is exact. In a mirror or through glass it is seen only inside `beamRegion`, from a grid of at most four million cells, on the first three path segments after the camera, and only in the medium. **Not covered:** spots and caustics on surfaces that are themselves seen in a mirror or through glass. They stay dark there.
- The raster preview draws no beams. It shows the parts and the area lights, so a scene lit by beams alone is black in it.
- A photon follows at most 12 surfaces. With `maxBounces` 0 or 1 no photons are sent.
- Light is summed as whole numbers of 1/1024 with a carry, so it cannot overflow. A single contribution above 64 is cut off. Fractions below one step are rounded by chance, which adds noise but no error on average.
- Scenes with beams need 64 bytes more per pixel. Scenes without them compile the same kernel as before.

## Transparent pictures

`RenderOptions.transparent` asks for a picture without its surroundings. Colour is straight (not premultiplied) and display-encoded like any other picture. `node tools/quality.ts alpha` compares it with geometry, and laid over a background with the same scene rendered in front of that background.

- **Coverage** is the share of a pixel's camera paths that meet something: a surface, or an area light that the camera may see. Soft edges from motion and lens blur are part of it. In the path tracer it is the fourth number of the second guide. The denoiser does not touch it.
- **Glass covers completely.** It shows the environment that it refracts, not what an editor puts behind it.
- **Fog** covers by the light it holds back: 1 − transmittance, for paths that meet nothing behind it. Light of beams adds colour and no coverage.
- **The environment** still lights the scene and shows in reflections. Only the direct view of it is left out.
- **Glow** has light but hardly any coverage. Pixels far brighter than their coverage explains get the alpha that is right over black and over middle grey. Over a white background glow comes out as a faint shade, so set `bloom` to 0 for that.
- **Edges** cannot match everywhere. An editor mixes display values, and a lens mixes light. They agree where object and background are equally bright. A mid-grey edge over black is up to 38 of 255 too dark.
- The vignette is left out, because it belongs to the whole picture. Grain stays.
- The raster preview gives coverage from its four samples per pixel, and skips the same shapes as always.

## Events

A generator may offer an output `events` of type `events`: what its mechanism does over time, for sound and for anything else that answers to it. It holds named streams. `contacts` are moments, such as a tooth that meets another. `sliding` is motion without a break, such as a rolling sphere.

- Find the moments from the same functions that place the parts. Never write a time by hand. `crossings` and `contacts` in the SDK do the work.
- Compute them when somebody asks, not in `cook`. A person who drags a parameter must not wait for them.
- The list is sorted by time, lies in [0, duration), and is equal for equal parameters.
- In a loop the end is the start of the next round. An event at the seam stands at 0 and never at `duration`, so none is missing and none comes twice.
- `at` is where it happens, in scene units. `speed` is the speed of the parts there, in scene units per second. `part` tells planets or spheres apart. `weight` (0 to 1) and `until` (seconds) are optional, for events that matter more or last.
- Do not claim more than the mechanism does. The balance of the tourbillon swings freely, so its stream is a swing and not an escapement.

## Adding a generator

[writing-generators.md](writing-generators.md) has a whole example. One file in `packages/library/src/made/` is listed by itself, which is the way for agents in the studio. For a generator that belongs to an area:

1. Write it in `packages/library/src/<area>/<name>.ts` with `defineGenerator`.
2. Add it to `packages/library/src/index.ts`.
3. Use it in a scene under `scenes/`.
4. Run `pnpm check`, then `pnpm genesis scene.validate --scene <name>`.
5. Render it and **look at the picture**. Compiled is not finished.
## Editable films · production format 1

An editable film is an application document. The scene SDK stays at its current version. A film has a permanent id, a mutable title, a creative brief, integer frame rate and ordered scene references. `production.read` reports the current revision, dependencies, shot ids and working scene names. Use those names with the same picture and procedural sound commands as for any saved project. Film operations require the current `base`. The next revision is in the result. A film or a take never borrows the working name of its source.

`production.create` with `firstCut: true` assembles the camera shots in scene order with the same timing and validation as `sequence.edit`, before it installs the film. Omit it or use `false` for an empty sequence. `production.list` may include the shot count, frame count and rate of a readable cut.

A production in a `.genesis` file starts with `genesis-production-1.json`. A single scene still starts with `genesis-project-1.json`. Each entry is bounded and validated. Opening a production allocates a fresh film id and remaps its working names. Foreign generators and scores require the person's decision in the window. Agent settings still gate model and recording imports. A missing model, unreadable scene, stale revision, or newer file format must be reported. Do not guess its intended content. See [ADR 0009](adr/0009-editable-productions.md).
### The sequence

`sequence.edit` takes the film id, current revision and a batch of changes. Insertion uses a scene id and one of its shot ids. All times use integer film frames. `from` and `at` are inclusive, `until` exclusive. `frames` counts moving samples. `hold` repeats the last image. `over` overlaps the preceding clip, except on the first clip where it fades in. `fade` is the final fade to black. Named moments are absolute. `production.read` supplies both the editable sequence and its derived timing. The derived timeline is never stored as a second edit list.

`sequence.plan` counts cached source frames for the chosen output settings. Optional `findPreview: true` also looks for an existing playable preview of this edit, with its saved soundtrack. A match adds `preview` with the relative file path, width and height. This movie can be another size. It does not change the cache counts or start a render. `sequence.render` starts a job with the same settings. The result names a new output file. Follow `job.status` until done. The number of output frames may differ from the number of source frames. `job.cancel` leaves the source frames and publishes no unfinished sequence. See [ADR 0010](adr/0010-one-film-clock.md).

`sequence.plan.storage` estimates cache and output bytes, the reserve and free space at the time of the request. The worker repeats this check. `job.status` returns `state: running` while a job has a `phase` such as `queued`, `drawing` or `encoding`. `ahead` counts earlier tickets on this host. `job.pause` requests a pause. Wait for `state: paused`, then `job.resume` returns a **new** id. In-app agents can pause and resume only their own exports. Pausing the work parks the agent’s jobs. After the person resumes the work, request `job.resume` for each paused export. A run that ends stops its unfinished exports. The person can continue in Renders. The window can use `renders.continue` for an interrupted local film. An obsolete or incompatible saved input is refused. See [ADR 0013](adr/0013-delivery.md).

### Film sound

`mix.edit` uses the same film id and revision. `link` sets a clip's levels, fades and source handles. `add`, `set` and `remove` edit independent tracks. `master` sets the overall gain. Time fields and offsets of envelope points are integer film frames. Gains are in dB. `production.read` reports the stored mix, resolved lanes and scene names. Earlier films without a mix receive default levels. A scene without a score has no linked lane.

For `add` supply exactly one of `scene`, `take` or `music`. The last accepts `instrument`, `notes` and optional `tempo`, `attack`, `release`, `colour`, `decay` and `amount`. A note uses a zero-based `beat` offset and positive `beats` length, `pitch` in MIDI semitones, optional `level` from 0 to 1 and `pan` from −1 to 1. The window labels the first beat 1. The tempo defaults to 96 beats per minute. At 24 fps and 96 bpm, beat 4 in the command is 60 frames from the start of the source. Keep `from + frames` within 300 seconds for each instrument. `set` on an instrument accepts a whole replacement `music` object. Leaving it out preserves every note. See [ADR 0015](adr/0015-film-music.md).

`mix.render` auditions the cut or one lane as stereo WAV. `save` keeps the result. `sound.review` can sample it when the person allows media review. A Studio-started run receives the review WAV only when its selected model advertises audio input. `levels` describes the mono excerpt independently of that choice. Unavailable media is absent. `round.reviews` records material returned, never a claim of perception. `sequence.render` includes the mix by default when there is sound. `sound: false` requests picture only. Linked recordings must match the receipt and content hash. [ADR 0011](adr/0011-film-sound.md) covers timing, disclosure and transfer.

`sound.compose` starts an editable score on a silent saved project. It needs both code and change permissions. `definePhrase` is a sound part with typed notes. Beat zero starts at scene time zero. `beats` is the duration before release. Pitch 69 is 440 Hz, pan ranges from −1 to +1 and level is a multiplier. `felt`, `glass`, `organ` and `bowed` use local synthesis. No recording or account is required.
### Takes and review

`production.propose` accepts the latest `base`, a title and an explanation, optional parent `from` and picture, cut or audio edits. `production.compare` describes the changed fields of up to three named takes against the saved cut. Only the Studio window receives full comparison documents. `sequence.render` accepts `take` to preview that version. A successful proposal is a new take. It never advances the working edit.

`production.note` anchors a comment to a film frame and optionally a take, object and normalized rectangle. It also appends replies. A missing sample has `now: null`. Use `production.decide` and `production.adopt` in the window only. A setting in the latter is the pair of take id and comparison key. Supply a reason. The whole selection succeeds together or leaves the working sources alone.

`base` protects edits including changes to notes. `content` identifies the working film for audition, so a reply does not interrupt playback. Existing productions without a review, take digest or scene edition keep their original meaning. See [ADR 0012](adr/0012-creative-review.md).
### Delivery records

The version 1 sequence sheet has optional `delivery` and `checksum` fields. See [ADR 0014](adr/0014-delivery-proof.md). `renders.verify({path})` checks local film bytes and the sheet. Expect `verified`, `changed`, `invalid` or `legacy`. A verified result contains the SHA-256, Studio version, source digest, picture and audio formats. `saved` may be `same`, `different`, `missing` or unavailable. It describes the saved local production, which can differ from an open edit. The editable input and engine have separate fingerprints. A verified cut with `buildChanged` may open as a copy even if its output would change. Continuing a job remains strict about the engine. Only use the film path from Renders. The command shares no pictures, samples or source text.

The window can pass the returned input digest and path to `renders.recover` when `canCopy` is true. This requires a completed local job with matching input and working dependencies. The result is a separate production with the exported cut and its sources. It has no earlier takes. `renders.storage` and `renders.clear` also belong to the person. The latter requires a current inventory stamp and a separate choice for final pictures. Removed bytes are file sizes. Free space is measured on the output drive.
