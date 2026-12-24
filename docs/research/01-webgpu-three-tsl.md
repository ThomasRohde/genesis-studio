# 01 WebGPU, Three.js WebGPURenderer and TSL

Researched 2026-12-24 against three **0.188.0** (r188, 2026-12-21) and Chrome stable **159**.

Evidence tags: **[T]** run by us: three 0.188.0 in headless Chrome 159 on this machine (RTX 4060 Laptop + Intel Arc). **[S]** read in r188 source. **[D]** docs or release notes. **[U]** not verified.

## Findings

### 1. Releases (r181 to r188)

In 2026 releases arrived every 7 to 11 weeks, each with breaking changes. `@types/three` 0.188.0 exists. [D] [1][2]

| Release | Change that matters |
|---|---|
| r181 | `renderAsync`, `computeAsync`, `clearAsync`, `hasFeatureAsync` deprecated; `await renderer.init()`, then call the sync methods. `waitForGPU()` removed. |
| r182 | `colorBufferType` renamed `outputBufferType`. |
| r183 | **`PostProcessing` renamed `RenderPipeline`** (old name is a warning wrapper). `Clock` deprecated for `Timer`. |
| r184 | `TAAUNode`, `FSR1Node` added. |
| r185 | `directionToColor`/`colorToDirection` renamed `packNormalToRGB`/`unpackRGBToNormal`. `storageTexture3D` added. `TiledLighting` replaced by `ClusteredLighting`. GTAO is darker. Premultiplied alpha changed. |
| r186 | `compileComputeAsync()`, `SunLight` (cascaded shadows), `OITPassNode`, `SSAONode`, `batchIndirectIndex` added. `PCFSoftShadowMap` removed (`PCFShadowMap` is soft). |
| r187 | PMREMs are now cube render targets. Struct storage is always an array: `storage(b, S).element(0).get('x')`. `CustomLight.registerNode()`. Experimental `renderer.drawingPipeline` (meshlet and visibility-buffer add-ons). |
| r188 | `builtinGIContext()` replaced by `builtinIndirectDiffuseContext()`. SSR now composites through `builtinIndirectSpecularContext()`. AO is multi-bounce, so weaker. `LightProbe` deprecated. `storageStruct()` added. |

### 2. Sharing one GPUDevice

**Public** [S][3][4]
- `new WebGPURenderer({ device })`. `powerPreference` and `requiredLimits` are then ignored, and `dispose()` does not destroy the device [T].
- `new ExternalTexture(gpuTexture)` wraps a native texture. Sampling `rgba16float` and `rgba32float` compute output works [T]. Set `.type` (`HalfFloatType`/`FloatType`) and `needsUpdate = true`. Disposing it leaves the GPUTexture alive [T].
- `renderer.onDeviceLost`, `renderer.onError`, `renderer.getArrayBufferAsync()`, `renderer.readRenderTargetPixelsAsync()`.

**Internal: works in r188, no stability promise** [T]
- `renderer.backend.device`.
- `renderer.backend.get(attribute).buffer` gives the GPUBuffer. Storage attributes have usage 172: STORAGE, VERTEX, COPY_SRC, COPY_DST.
- `renderer.backend.get(texture).texture` gives the GPUTexture. Render-target textures lack STORAGE_BINDING; use `StorageTexture` if native compute must write.
- `renderer.backend.createStorageAttribute(attr)` forces allocation before first use.
- Setting `backend.get(attr).buffer = myBuffer` before first use makes three adopt a native buffer. There is no public `ExternalBuffer`.

**Ordering.** Three creates its own encoder and calls `queue.submit` for each render and each `compute()` call. We found no hook to pass in an encoder. [S] Queue order is therefore call order: three interleaved native-submit/three-render pairs in one task read back 1, 2, 3 [T].

**Loss and errors.** Three overwrites `device.onuncapturederror`; use `addEventListener('uncapturederror')`, which fires alongside it [T]. `onDeviceLost` is skipped when the reason is `destroyed`. After a loss three only sets a flag and stops rendering; there is no recovery. [S]

### 3. Post effects, environments, lights, shadows

TSL effects live in `three/addons/tsl/display/` [S]:
- **AO/GI:** `ao` (GTAO), `ssao`, `ssgi` (needs `rg11b10ufloat-renderable`), `sss` (contact shadows, one directional light). VXGI is in `addons/lighting`.
- **Reflections:** `ssr` (mirror or `stochastic: true`).
- **Temporal:** `traa`, `taau`, `temporalReproject`, `reprojectedBeauty`. MSAA must be off.
- **Denoise:** `denoise`/`temporalDenoise` (SVGF), `recurrentDenoise` (REBLUR-derived).
- **Lens:** `bloom`, `dof`, `motionBlur(input, velocity, samples)` (plain gather along the pixel's own velocity, no tile dilation), chromatic aberration, lensflare, godrays, film, LUT.
- **Tone mapping:** Linear, Reinhard, Cineon, ACESFilmic, AgX, Neutral.

**MRT:** `pass.setMRT(mrt({ output, velocity }))`. Current examples use a cheap pre-pass (packed normals + velocity) followed by a beauty pass whose `contextNode` receives AO, GI or SSR. Attachments copy the output's type, so set velocity to `HalfFloatType` explicitly. The default device limit is 32 colour bytes per sample; the adapter here offers 128 [T].

**Environment:** `new PMREMGenerator(renderer).fromScene(scene, sigma, near, far, { size, position })`; minimum size 256. It returns a cube render target; assign `.texture` to `scene.environment` [T].

**RectAreaLight:** works after `RectAreaLightNode.setLTC(RectAreaLightTexturesLib.init())` [T]. It has **no shadows** [S].

**Shadows:** Basic, PCF, VSM; `shadowMap.transmitted` for coloured shadows; per-light `shadow.filterNode` and `biasNode`; CSM, tiled shadows and `SunLight` as add-ons. [S]

### 4. Materials and instancing

`MeshPhysicalNodeMaterial` has nodes for clearcoat, sheen, iridescence (IOR, thickness), anisotropy, transmission, thickness, attenuation, IOR, dispersion, specular, diffuse roughness and retroreflectivity [S]. Raster transmission is a screen-space approximation; expect visible differences from the path tracer [U for r188 detail].

- **InstancedMesh:** per-instance parameters via `instancedBufferAttribute(attr)` assigned to material nodes. One `vec4` driving roughness, metalness, iridescence and clearcoat compiled and rendered without errors [T].
- `instanceMatrix` is a uniform buffer up to 64 KiB (1,024 instances on the default limit), then vertex attributes. If it is a `StorageInstancedBufferAttribute` it is bound as storage. [S]
- **BatchedMesh:** matrices and colours live in data textures. Index your own storage buffer with `batchIndirectIndex` (r186+). [S]
- Storage attributes with `itemSize` 3 are silently padded to 4 [S].

### 5. Chrome 159

All of these are exposed on this adapter [T]: `subgroups`, `subgroup-size-control`, `shader-f16`, `timestamp-query`, `float32-filterable`, `float32-blendable`, `texture-formats-tier1`, `texture-formats-tier2`, `primitive-index`, `atomic-vec2u-min-max`, `bgra8unorm-storage`. Subgroup size is 32.

- **Immediates shipped** (149-150) [5]. `maxImmediateSize` is 64 bytes. `requires immediate_address_space; var<immediate> p: P;` plus `pass.setImmediates(0, data)` works in compute [T].
- **Subgroup size control** (151-152): `@subgroup_size(N)` [6]. **`buffer_view`** (153-154): reinterpret one storage buffer as several types [7].
- **Bindless: not shipped.** The proposal is Draft; Dawn has only `chromium_experimental_resource_table` [8][9]. **Hardware ray tracing: not shipped**; open issues only [10].
- **Read-write storage textures** with tier 2: `rgba16float`, `rgba32float`, `r32float`, `rgba8unorm` accepted; `rgba16unorm` rejected [T].
- **Timestamps** are quantised to 100 microseconds by default [11].

| Limit | Default | This adapter [T] |
|---|---|---|
| `maxStorageBufferBindingSize` | 128 MiB | 2 GiB - 4 |
| `maxBufferSize` | 256 MiB | 2 GiB |
| `maxStorageBuffersPerShaderStage` | 8 | 16 |
| `maxComputeWorkgroupStorageSize` | 16 KiB | 32 KiB |
| `maxComputeInvocationsPerWorkgroup` | 256 | 1,024 |
| `maxStorageTexturesPerShaderStage` | 4 | 8 |

**Adapter choice:** on Windows, `powerPreference` has **no effect**; Chrome uses the GPU it already runs on. Workarounds are `chrome://flags/#force-high-performance-gpu` [12] or Windows Graphics settings [U]. Here `high-performance`, `low-power` and unset all returned the NVIDIA GPU [T]; headed Chrome may differ [U].

### 6. Pitfalls

1. **Silent WebGL2 fallback.** If WebGPU init fails, including on an unmet `requiredLimits`, `WebGPURenderer` switches to WebGL2 with only a console warning [T].
2. **Swapping `ExternalTexture.sourceTexture` throws** "Texture already initialized" in r188. Call `ext.dispose()` first, then swap and set `needsUpdate` [T].
3. `renderer.compute()` called inside a render pass (`onBeforeRender`) runs *before* the whole pass; fix still open (#36004).
4. `compileAsync()` misses shadow and fullscreen pipelines, so first frames stutter (#35086, #36123).
5. Cloned textures are uploaded again (#36127).
6. Windows resets the GPU when it cannot preempt work within `TdrDelay`, 2 s by default [13]. Long path-tracing dispatches risk device loss.
7. An injected device must request its own features. Three enables every feature it knows only on devices it creates [S].

## Recommendations for Genesis

1. **Keep the two-backend design; it holds up.** Pin `three` and `@types/three` to exactly 0.188.0 and upgrade deliberately.
2. **Genesis owns the device.** Request the adapter, features and limits ourselves, then inject. After `init()`, assert `renderer.backend.isWebGPUBackend === true` and throw otherwise. This enforces the no-WebGL rule.
3. **Put all interop in one `GpuInterop` module.** Only it touches `renderer.backend.get()`. Cover it with a browser test like ours, because it relies on internals.
4. **Share through a neutral scene, not three's buffers.** Generators emit typed arrays (geometry, instances, materials). The path tracer packs its own BVH and material buffers; three builds its own. Share GPU buffers only for GPU-simulated data.
5. **Show path-traced frames through `ExternalTexture`** (`rgba16float` or `rgba32float`) and feed them to the same `RenderPipeline` grade and tone map, so both backends match.
6. **Use one frame scheduler** that orders simulation, path-trace and three submissions explicitly. Never call `renderer.compute()` from render callbacks.
7. **Path tracer layout:** request 16 storage buffers but design for 8 or fewer. Merge data into a few large buffers. Use texture arrays or procedural WGSL materials instead of bindless. Use immediates for tile and sample indices.
8. **Tile and time-slice dispatches**, targeting well under 100 ms per submit (our judgement), and measure with `timestamp-query`.
9. **Handle device loss ourselves:** listen to `device.lost`, then rebuild device, renderer and buffers from scene source. Checkpoint accumulation for long renders.
10. **Show the active adapter in the UI** and warn when it is integrated.
11. **Area lights:** the preview will lack their shadows. Add a shadow-casting proxy light, or label the difference.
12. **Study before writing:** `three-mesh-bvh/webgpu` (0.10.1) and `three-gpu-pathtracer/webgpu` (0.0.31), both MIT. The latter now has a WebGPU path tracer but calls itself "not yet stable" [14]. Useful as a reference image source.

## Sources

1. https://github.com/mrdoob/three.js/wiki/Migration-Guide
2. https://github.com/mrdoob/three.js/releases
3. https://unpkg.com/three@0.188.0/src/renderers/webgpu/WebGPURenderer.js, `WebGPUBackend.js` and `utils/` in the same folder
4. https://unpkg.com/three@0.188.0/src/textures/ExternalTexture.js
5. https://developer.chrome.com/blog/new-in-webgpu-149-150
6. https://developer.chrome.com/blog/new-in-webgpu-151-152
7. https://developer.chrome.com/blog/new-in-webgpu-153-154
8. https://github.com/gpuweb/gpuweb/blob/main/proposals/bindless.md
9. https://dawn.googlesource.com/dawn/+/main/docs/tint/extensions/chromium_experimental_resource_table.md
10. https://github.com/gpuweb/gpuweb/issues/535, also #11053 and #11055
11. https://developer.chrome.com/blog/new-in-webgpu-120
12. https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips
13. https://learn.microsoft.com/en-us/windows-hardware/drivers/display/tdr-registry-keys
14. https://github.com/gkjohnson/three-gpu-pathtracer

Effects and examples: https://unpkg.com/browse/three@0.188.0/examples/jsm/tsl/display/ and https://github.com/mrdoob/three.js/tree/r188/examples (`webgpu_postprocessing_*`). Three.js issues: https://github.com/mrdoob/three.js/issues/ followed by the number.
