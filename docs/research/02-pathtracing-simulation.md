# 02 - Path tracing and simulation on WebGPU

2026-12-24, from project source, PRs and specs; nothing was run on our machine. **[M]** measured by the cited project, **[D]** derived here, **[U]** unverified or our judgement.

## Findings

### 0. The plan is already proven

- **higgsfield `pt`** [1] (MIT, Oct 2026) is almost exactly our plan: WGSL megakernel, per-mesh SAH BLAS, TLAS rebuilt per frame, NEE + MIS, Owen-Sobol, DOF, per-path shutter time, à-trous denoise. RTX 5090, Chrome/D3D12, 1440x1080: 115-288 Mpaths/s [M]. No thin film.
- **MuTracer** [2] (MIT) has numbers for **our GPU**: RTX 4060 Laptop, Windows 11, Chrome 156, 1280x720, 3 bounces, 32 spp in 1.4-5.2 s; shader compile 1.5-2.4 s, down from 7-8 s [M]. That is **5.7-20 Mpaths/s** [D].
- **three-gpu-pathtracer** [3] is now WebGPU (wavefront default, megakernel optional) but "not yet stable"; motion blur is an open PR [4].

At that rate (3 bounces, GPU not shared), 1080p at 256 spp takes 26-93 s per frame; 240 frames take 1.7-6.2 h [D].

### 1. BVH

**Layout.** CWBVH is not a clear win in WGSL:

| Test | BVH2 / BVH4 | CWBVH |
|---|---|---|
| three-mesh-bvh PR, four scenes [5] | BVH2 baseline | 4-12% slower |
| MuTracer layout matrix, incl. TLAS [6] | BVH2 kept as default | slower on measured scenes |
| RTX 3060 Ti, 1M-tri knot, camera / diffuse / shadow Mrays/s [7] | BVH4: 346 / 152 / 211 | 339 / 201 / 218 |
| Same, irregular tris | 210 / 71 / 98 | 112 / 87 / 124 |
| M3, 103 instances of 32k tris, diffuse Mrays/s [8] | BVH4: 38 | 18 (tinybvh), 35 (port) |

The 3060 Ti rows are single, separate runs, CWBVH without an instance layer: directional only. CWBVH helps incoherent rays in one large mesh but loses with many instances, our case. Quantising BVH2 bounds to 16 bits gave only 1-3.5% on a 5070 Ti but halved node memory [9]. Expect roughly 50-200 incoherent Mrays/s on our GPU [U].

**Node.** [1] and [3] use a 64-byte BVH2 node holding both child boxes, one fetch per step:
`[lmin, lIdx][lmax, lCount][rmin, rIdx][rmax, rCount]`; count > 0 means leaf. Triangles are 3 x vec4f (v0, e1, e2), Möller-Trumbore.

**Traversal.**
- Function-memory stack of u32: 48 BLAS + 32 TLAS entries in [1], 60 shared in [3]. No evidence found for short-stack.
- [3] walks TLAS and BLAS in **one merged loop**, keeping threads converged.
- Test triangles inline and compute normals/material data *after* the loop: +5% to +14% [10].
- Test instance world AABBs before transforming the ray [6].

**Megakernel vs wavefront.** Mixed: a Vulkan hardware-RT study found wavefront 16% faster on a 3060 Ti [11]. On an old Radeon wavefront led 17.8 to 13.8 samples/s [12]. MuTracer stays megakernel, finding no established wavefront benefit [13]. Wavefront's clearer gain is sorting by material graph: up to 1.7x with many graphs [3].

### 2. Sampling

- **Sequence:** Owen-scrambled, shuffled Sobol (Burley 2020), 4D groups per decision, is what all three ship. About 25 lines of WGSL [1]; build only the dimensions used (up to +5.5%) [14]. Seeded.
- **Blue noise:** MuTracer offers ZSobol (Morton-ordered) for low spp *without* a denoiser, and recommends plain Sobol with one [15]. [3] generates its blue-noise tile in code, which our rule allows. No tracer found uses R2 for path dimensions.
- **GGX:** spherical-cap VNDF (Dupuy & Benyoub 2023) [16]: about 8 lines, same distribution and PDF as Heitz 2018, cheaper. Bounded VNDF (Eto & Tokuyoshi) shrinks the cap to avoid below-surface reflections: 83.9 to 89.6 ms but RMSE 0.544 to 0.384 in their example [17] (search extract). It needs a matching PDF and targets reflection, so keep plain caps for glass.
- **MIS:** power heuristic, solid-angle PDFs. Uniform-area rect sampling works [1]; spherical-rectangle is an upgrade.
- **Multiscatter:** Turquin compensation [18] from a 32x32 directional-albedo table baked at startup by our own compute pass. [3] lost ~40% energy on anisotropic metal by looking up the wrong roughness [19]: keep a furnace test.
- **Fireflies:** clamp *indirect* only (default 10 in [3], 20 in [1]), roughen after the first diffuse bounce, Russian roulette after bounce 3. Clamping is biased.
- **Motion blur:** one shutter time per path, kept for all bounces and shadow rays; lerp/slerp instance transforms. No measurable cost on a 3090 [4]. Bounds must be swept **per instance**: inflating all boxes by the fastest motion cost 203x [20]. Boxes from only the two end poses miss rotation arcs, so sample intermediate poses and pad [U].

### 3. Denoising

| Option | State | Trade-off |
|---|---|---|
| À-trous, variance-guided | ~100 lines of WGSL [1] | 5 passes; denoise + tonemap 10-30 ms on a 5090 [M]. Spatial only, so animation can shimmer; author advises >=1024 spp |
| Joint non-local means | MuTracer [21] | No weights; worse than OIDN at 1-2 spp |
| SVGF / recurrent | three.js `RecurrentDenoiseNode` (raster SSR/GI) [22]; no mature WebGPU SVGF tracer found | Needs motion vectors and history; ghosting on glass, reflections, DOF |
| OIDN (`oidn-webgpu`) [23] | Mature | Best quality; 1080p in 555 ms on a 4060 Laptop at first GEMM release, later versions faster [M] |

**Rule conflict:** OIDN needs trained weights (0.6-7.7 MB, Apache-2.0). That is an imported asset. Do not ship it by default; using it at all is an owner decision.

Guides [24]: zero NaN/Inf, never clamp HDR beauty, clamp albedo to [0,1], keep bump in normals. For glass and mirrors, take guides from the first non-specular hit [U].

### 4. WGSL and Dawn pitfalls

- **Compile time** is the main Windows risk: one 79 KB material kernel took ~2.8 s on a 3060; DXC pays for every inlined function copy and unrolled loop [25]. Keep **one call site** each for closest-hit, any-hit and BSDF evaluation; compile unused features out (fog removal: +33% speed on one GPU [12b]); use `createComputePipelineAsync`.
- **Struct layout:** one leading `bool` made a kernel several times slower on Metal [13]; pack flags into u32.
- **TDR:** Windows resets the GPU after 2 s by default; repeated resets (limit 5 in 60 s) crash the machine [26]. Chromium's own watchdog is 30 s on Windows [27]. `pt` targets 120 ms per submit; MuTracer caps tiles at 350 ms and warns against tiny tiles [28]. Start with a **probe tile**: `pt` calibrates on a full frame, risky on a shared GPU.
- **Robustness:** on D3D12, Dawn skips index clamping for storage buffers *without dynamic offsets* [29], so avoid dynamic offsets on BVH buffers.
- **Floats:** implementations may assume no NaN/Inf, so `min`/`max` slab tests relying on NaN, and `x != x`, are unsafe [30]. Clamp reciprocal directions, test exponent bits for NaN, and never call `pow` with a negative base (it blackened glass in [3]).
- **Limits:** 8192 bytes of function-space variables per function [30]. Default 8 storage buffers per stage and 128 MiB per binding [31]; request the adapter's limits or merge buffers.
- **Pointers:** storage pointer parameters need `unrestricted_pointer_parameters`; prefer indices.
- **Uniformity:** barriers need uniform control flow (affects sorts, not megakernels).
- **Loops:** unbounded ones may lose the device; cap traversal steps.

### 5. Simulation

| Domain | State and reported scale |
|---|---|
| MLS-MPM | ~100k particles on an iGPU, ~300k on "decent GPUs" [32]; Splash has a 1.6M branch near buffer limits, one substep per frame [33]. P2G uses fixed-point `atomicAdd` on i32 |
| SPH | ~30k real-time on an iGPU, limited by neighbour search [32]; "tens of thousands" at 60 fps [34] |
| Smoke | Roquefort: multigrid, advertises 256^3 [35], no fps; **AGPL, do not copy** |
| Reaction-diffusion | Simple ping-pong stencil; no useful benchmarks found |
| Particle life | 65k with atomic binning + prefix sum; binning ~0.1 ms on a GTX 1060, forces dominate [36]. Million-particle claims unverified |

- **Sort/scan:** Gridwise [37] (Apache-2.0, OneSweep): 0.585 ms per 8-bit pass for 16.7M keys on a V100 [M]. `webgpu-radix-sort` [38] is simpler, subgroup-free.
- **Reproducibility [U]:** integer atomic adds are order-independent, so P2G should repeat on one GPU. Atomic *binning* yields arbitrary order, so SPH float sums can drift; use a stable sort.
- **Surfaces:** screen-space filtering is real-time but view-dependent. GPU marching cubes: 31-38 ms for 256^3 on a 3080 [39]. Density-grid ray marching reuses the MPM grid; Splash does it for shadows [33].

### 6. What can feed the path tracer

| Source | Fit |
|---|---|
| MPM density / SDF grid | **Best.** TLAS leaf of type "grid"; march to the isosurface in the AABB, normal from the gradient. No BVH build |
| Smoke grid | Good. `pt` delta-tracks a 112x256x112 grid in the same kernel [1] |
| Particles as spheres | Good as analytic leaves; millions need a GPU-built BVH |
| Marching-cubes mesh | Needs readback plus CPU build, or a GPU LBVH; no solid WGSL build benchmark found |
| Reaction-diffusion | Good as baked texture, bump or displacement |
| Screen-space fluid | **Cannot feed it**: no geometry off-screen or behind surfaces |

## Recommendations for Genesis

1. **Build v1 as one megakernel** with the 64-byte BVH2, a merged TLAS/BLAS loop, 16-bin SAH in a Worker, leaves of at most 4 triangles, inline leaf tests and deferred hit data. Keep MIT notices if code is adapted from [1] or [2].
2. **Give TLAS leaves a primitive type now** (mesh, grid, sphere) for later simulations.
3. **Upgrade in this order:** feature-compiled variants; 16-bit quantised BVH2 or BVH4; wavefront only once many material graphs exist. Skip CWBVH unless our benchmark says otherwise.
4. **Rebuild the TLAS on the CPU.** 10,000 instances should be feasible per frame [U]; measure, and refit above ~5 ms.
5. **Sampling:** Owen-Sobol, spherical-cap VNDF, power-heuristic MIS, Turquin table, indirect clamp. Thin film replaces the Fresnel term [U].
6. **Scheduling:** probe tile, then adapt to ~100 ms per submission, hard cap 350 ms, at most one or two submissions in flight. Read accumulation back periodically so `device.lost` can resume.
7. **Denoise with our à-trous filter**, albedo-demodulated. For film, spend samples first; temporal filtering later.
8. **First simulation: MLS-MPM** at 100-300k particles, rendered through a grid leaf. Smoke next.
9. **Tests from day one:** white furnace per BSDF, brute-force vs BVH hits, NEE-only vs BSDF-only vs MIS agreement, compile time and Mrays/s on the 4060.

**Open:** Mrays/s on our 4060, grid-leaf and thin-film cost, TLAS rebuild time, shimmer at 256 spp.

## Sources

GH = https://github.com; PT = GH/gkjohnson/three-gpu-pathtracer; BVH = GH/gkjohnson/three-mesh-bvh

1. GH/higgsfield-ai/higgsfield-video-engineer (skills/code-based-films/engine)
2. GH/pissang/mutracer/blob/main/CHANGELOG.md (0.2.0)
3. GH/gkjohnson/three-gpu-pathtracer (README, CHANGELOG, src/webgpu); GH/gkjohnson/three-mesh-bvh (src/webgpu)
4. PT/pull/1075
5. BVH/pull/926
6. GH/pissang/mutracer/blob/main/docs/technical/acceleration.md
7. GH/bhouston/tinybvh/pull/1 (comment)
8. GH/bhouston/three-mesh-bvh/pull/18
9. BVH/issues/994
10. GH/bhouston/three-mesh-bvh/pull/17
11. https://arxiv.org/html/2605.27323
12. PT/pull/1034; 12b: PT/pull/1010
13. GH/pissang/mutracer/blob/main/docs/technical/megakernel-value-layouts.md
14. PT/pull/1011
15. GH/pissang/mutracer/blob/main/docs/sampling.md
16. https://arxiv.org/abs/2306.05044
17. https://gpuopen.com/download/Bounded_VNDF_Sampling_for_Smith-GGX_Reflections.pdf
18. https://blog.selfshadow.com/publications/turquin/ms_comp_final.pdf
19. PT/issues/984
20. BVH/pull/1049
21. GH/pissang/mutracer/blob/main/docs/denoising.md
22. GH/mrdoob/three.js/blob/dev/examples/jsm/tsl/display/RecurrentDenoiseNode.js
23. GH/pissang/oidn-webgpu (README, CHANGELOG)
24. PT/issues/829
25. PT/issues/924
26. https://learn.microsoft.com/en-us/windows-hardware/drivers/display/tdr-registry-keys
27. https://chromium.googlesource.com/chromium/src/+/main/gpu/ipc/common/gpu_watchdog_timeout.h
28. GH/pissang/mutracer/blob/main/docs/technical/tiling.md
29. https://dawn.googlesource.com/dawn/+/refs/heads/main/src/dawn/native/d3d12/ShaderModuleD3D12.cpp
30. https://www.w3.org/TR/WGSL/
31. https://www.w3.org/TR/webgpu/#limits
32. GH/matsuoka-601/WebGPU-Ocean
33. GH/matsuoka-601/Splash
34. GH/jeantimex/fluid
35. GH/Bercon/roquefort
36. https://lisyarus.github.io/blog/posts/particle-life-simulation-in-browser-using-webgpu.html
37. https://gridwise-webgpu.github.io/gridwise/sort
38. GH/kishimisu/WebGPU-Radix-Sort
39. https://www.willusher.io/graphics/2024/04/22/webgpu-marching-cubes/
