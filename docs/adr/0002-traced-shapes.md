# ADR 0002: Shapes that live on the GPU

Date: 2026-12-24. Status: accepted by the architecture owner. Contract 0.2.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | One general `traced` shape instead of a points shape and a grid shape | A cloud of a million bodies, a liquid grid and a bundle of strands differ only in how a ray meets them. One extension point serves them all, and the renderer does not change for each | Authors write a ray intersection in WGSL and answer for its speed |
| 2 | The generator owns the buffers and updates them in place | `InstanceSet.sample` places bodies on the CPU, and the top level is rebuilt there for every sample. State on the GPU would need a readback that a synchronous `sample` cannot wait for | The backend has to notice when a buffer object is replaced |
| 3 | The kernel passes the instant of the sample to the program | Bodies extrapolate along their velocity, so motion blur stays exact without a new BVH per sample | Bounds must cover the whole shutter, which is why `context.shutterSeconds` exists |
| 4 | Normal and data are fetched after traversal, for the winning hit only | Fetching shading data inside the loop slows every ray | Programs have two functions |
| 5 | `Surface.data` and `Surface.emission` | Bodies differ in state, and a material has one value for all of them | Emission from a finish is found by chance, not sampled as a light |
| 6 | `Simulation.present`, once per advance | A BVH is needed for the state that is rendered, not for each step of a seek | One more optional method |
| 7 | Simulations interleave by time, producers first, and a restart replays everything upstream | A consumer must read its producer's state of the same step. Before, one simulation ran to the end before the next began | A consumer that cooks again makes its producers replay |
