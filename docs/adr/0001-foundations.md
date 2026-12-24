# ADR 0001: Foundations

Date: 2026-12-24. Status: accepted. Evidence: [research](../research) and the first renders.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | Write our own WGSL path tracer for final pictures | Light transport is what separates cinema from a demo. Hardware ray tracing has not shipped in WebGPU, and the existing WebGPU tracers are not stable | We maintain about 500 lines of WGSL |
| 2 | Add Three.js r188 with TSL as the raster preview, on the same `GPUDevice` | 60 fps while editing. Sharing the device was tested | Two looks to keep close. Three is pinned exactly, because interop uses internals |
| 3 | Share a neutral scene value, not Three objects | Generators stay testable in Node, and backends stay replaceable | Each backend packs its own buffers |
| 4 | Motion is a pure function of time. One instant per sample | Exact motion blur, random access, perfect loops | The top-level BVH is rebuilt for each sample |
| 5 | WGSL functions are the material language | One finish works in both backends | Authors write WGSL, not node graphs |
| 6 | BVH2 with both child boxes per node, megakernel | Best measured trade-off in WGSL today (research 02) | Wide BVH and wavefront remain as later options |
| 7 | Own à-trous denoiser | Trained denoisers need imported weights, which the brief forbids | Needs more samples than a neural denoiser |
| 8 | Own parameter definitions, Zod for the protocol | Parameters carry units, ranges, live flags and variation rules. The protocol needs nested unions | Two small schema systems |
| 9 | The host spawns Chrome and the page dials back | Sending frames through Playwright was 3 to 12 times slower in our test | We manage a browser process |
| 10 | ffmpeg in the host encodes video | 10-bit, ProRes and correct colour tags | ffmpeg must be installed |
