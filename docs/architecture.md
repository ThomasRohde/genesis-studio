# Architecture

Genesis Studio turns typed generator code into pictures. The same engine serves a person in the studio and an agent at a command line.

```
scenes/*.scene.ts ──► SceneDocument ──► Cooker ──► SceneValue ──► PathTracer ─┐
                          ▲   (edits)     (cached)   (functions     Raster ────┼─► PostChain ─► screen / PNG / ffmpeg
        studio, CLI, MCP ─┘                           of time)                 ┘
```

| Package | Owns | May depend on |
|---|---|---|
| `sdk` | Contracts, math, seeded randomness, parameters, documents. No DOM, no GPU calls | nothing |
| `geometry` | Outlines, extrusion, lathe, sweeps, gears, mesh checks | sdk |
| `gpu` | The one device, memory tracking, shader diagnostics, readback | sdk |
| `render` | Path tracer, raster preview, BVH, denoiser, bloom, grade | sdk, gpu |
| `runtime` | Validation, edits, history, cached cooking, simulation stepping, `Engine` | sdk, gpu, render |
| `simulation` | Stateful GPU generators | sdk |
| `library` | Generators and surface programs, and the list of all generators | sdk, geometry, simulation |
| `agent` | Protocol table, render host, CLI, MCP server | sdk |
| `apps/studio` | The studio, the headless render page and the bridge between page and host | all |

## How a frame is made

1. The document is validated as a whole. Nothing renders from a broken document.
2. The cooker walks the graph. A node's key covers generator version, parameters, seed and upstream keys. Equal keys reuse the result.
3. Simulations advance to the opening of the shutter.
4. For every sample the tracer picks an instant inside the shutter, asks each instance set for its transforms, rebuilds the top-level BVH and traces one path per pixel. Motion blur needs no approximation and works for any motion.
5. Work is cut into submissions of about 100 ms, because Windows resets a GPU that is busy for 2 s.
6. The denoiser uses measured variance, normals, albedo and depth. Then come bloom, AgX tone mapping and the grade.

## Agents

`packages/agent/src/protocol.ts` lists every operation once. The CLI, the MCP server and argument checks derive from it. The host spawns Chrome without a window on the discrete GPU, and the page dials back. Pixels return over HTTP from an offscreen texture, never from a screenshot. The host listens on 127.0.0.1 only, and checks a per-launch token, `Host` and `Origin`.

## Trust

Scenes and generators in this repository run as trusted code in the page. Running modules from strangers needs the sandboxed frame described in [research 03](research/03-capture-agents-tooling.md). It is not built, so do not load untrusted modules.
