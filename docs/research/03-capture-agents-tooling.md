# 03 Capture, agents and tooling

2026-12-24. Installed: Chrome 159.0.8154.113, Node 25.9.0, ffmpeg 8.0.1. Labels: **[M]** measured here (GPU disabled, scratch directory, machine possibly busy), **[S]** read in source, **[D]** documentation, **[U]** not verified. Nothing here exercised a GPU.

## Findings

### 1. Headless Chrome with hardware WebGPU on Windows

- **Use full Chrome.** Playwright-core 1.66.1 defaults to `chromium-headless-shell`; `channel: 'chrome'` runs the installed browser with `--headless` (new mode) [S1, S2]. The old headless shell forces software rendering unless `--enable-gpu`, `--use-gl` or `--use-angle` is present. In full Chrome 159 that fallback is compiled for Linux only [S3], so no `--use-angle` is needed on Windows.
- **Discrete GPU: `powerPreference` is not enough.** Chrome passes ANGLE's adapter LUID to Dawn, so WebGPU uses whichever GPU Chrome itself runs on [S4]. Chrome documents that `powerPreference` has no effect on Windows laptops [D1].
  - `--force-high-performance-gpu` moves the whole GPU process to the RTX [S5, D1].
  - `--use-webgpu-power-preference=force-high-performance` rejects any non-discrete adapter [S4]. Used together, a wrong GPU gives a null adapter instead of a slow render. [U: combination not run]
- **Blocklist.** NVIDIA and Intel on D3D12 are not blocklisted on x64 [S6]. `--enable-unsafe-webgpu` bypasses the list, but also exposes experimental features and permits SwiftShader [S4]. Leave it off unless headless needs it, as one third-party guide says [D2]; test this.
- **Timestamps.** Quantised to 100 µs by default. `--enable-webgpu-developer-features` disables that and adds `driver`, `backend`, `type` and `memoryHeaps` to adapter info [D3, S4].
- **Throttling.** Playwright already passes `--disable-background-timer-throttling`, `--disable-backgrounding-occluded-windows`, `--disable-renderer-backgrounding` and `--force-color-profile=srgb`. It also passes `--enable-unsafe-swiftshader` [S1]; always check the adapter.
- **Do not capture by screenshot.** The same guide reports black headless WebGPU screenshots on Windows, with no known flag fix, while offscreen readback works [D2] [U].

### 2. Readback and transport

- `copyTextureToBuffer` needs `bytesPerRow` to be a multiple of 256 [D4]. 1080p and 4K rows are already aligned for `rgba8` and `rgba16float`; other sizes need rows stripped.
- **Playwright makes large uploads slow.** It calls `Network.enable` without a body limit [S7], and CDP can include POST bodies in request events [D5]. That is the probable cause of these results [M]:

| Per frame | 1080p rgba8 (8.3 MB) | 4K rgba16 (66 MB) |
|---|---|---|
| Plain Chrome, POST typed array | 67 ms | 593 ms |
| Plain Chrome, POST Blob | 74 ms | 416 ms |
| Plain Chrome, WebSocket | 66 ms | 448 ms |
| Playwright, POST typed array | 835 ms | 5643 ms |
| Playwright, POST Blob | 137 ms | 1392 ms |
| Playwright, WebSocket | 174 ms | tab crashed (separate run) |
| Playwright, base64 binding (separate run) | 268 ms | not reached |

- **PNG 16-bit.** `fast-png` 8.0.0 and `sharp` 0.35.6 both round-tripped random 1080p RGBA16 exactly [M]: 1445 ms and 565 ms encode. Sharp needs `.toColourspace("rgb16")`.
- **EXR.** Three r188 `EXRExporter` accepts `WebGPURenderer`, half or float, with ZIP [S8]. ffmpeg's `exr` encoder takes `gbrapf32le` and can write half.

### 3. Video

- **WebCodecs.** Chrome 158+ on Windows 11 24H2+ encodes through D3D12, including HEVC Main 10 (`hvc1.2.4.L120.B0`) and AV1 10-bit (`av01.0.08M.10`), falling back to software unless `prefer-hardware` is set. Call `isConfigSupported()` [D6]. 10-bit input is planar YUV such as `I420P10`; the spec has no 10-bit or 16-bit RGB frame format [D7], so the page must do RGB to YUV itself.
- **Alpha.** WebCodecs has `alpha: 'keep'`, but Chrome's encoder support is [U]. Mediabunny can carry alpha as side data in WebM or Matroska [D8]. WebCodecs has no ProRes [D9].
- **Muxers.** `mp4-muxer` and `webm-muxer` are deprecated on npm in favour of `mediabunny` (1.66.8, MPL-2.0).
- **The local ffmpeg covers everything needed**, including 10-bit HEVC and AV1, VP9 and ProRes 4444 with alpha, and FFV1.
- **Colour tag trap [M].** With `-color_primaries`/`-color_trc` as output options, ffmpeg 8.0.1 left primaries and transfer *unknown*. Setting them last in the filter chain tagged HEVC, H.264, ProRes, VP9 and AV1 correctly:

```
-f rawvideo -pix_fmt rgba64le -s WxH -r FPS -i pipe:0
-vf scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int+lanczos,
    format=yuv420p10le,
    setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709
-c:v libx265 -crf 14 -tag:v hvc1 -movflags +faststart
```

(One `-vf` argument, no spaces.) For alpha: `format=yuva444p10le` with `prores_ks -profile:v 4444 -alpha_bits 16`, or `yuva420p` with `libvpx-vp9`; both kept alpha [M]. Decode VP9 alpha with `-c:v libvpx-vp9`; ffprobe reports plain `yuv420p`.

- FFV1 was lossless for `rgba64le`, and x264 repeated byte for byte here [M]; hardware encoders are [U].

### 4. MCP TypeScript SDK

- v2 is stable: `@modelcontextprotocol/server` 2.6.0, implementing the 2026-07-28 spec. The old `@modelcontextprotocol/sdk` (1.32.3) gets fixes for at least six months after 2026-07-27 [D10].
- v2 accepts any Standard Schema library; the package depends on zod `^4.2.0`. v1 accepts `^3.25 || ^4.0`.
- API: `new McpServer()`, `registerTool(name, { description, inputSchema, outputSchema }, handler)`, and `serveStdio(factory)` from `@modelcontextprotocol/server/stdio` [D11].
- Images: `{ type: 'image', data: <base64>, mimeType }`. With an `outputSchema`, `structuredContent` must conform, and should be repeated as text. The protocol has no session, so return explicit handles such as `sceneId` [D12].
- Claude Code: 25,000-token default output limit, which also covers images; stdio calls with no progress for 30 minutes fail; calls over 2 minutes move to the background [D13]. Claude 4.7+ downsizes images beyond 2576 px or 4784 visual tokens, older models beyond 1568 px [D14].

### 5. Parameter schema

- Zod 4.6.7 gives validation and types. `z.toJSONSchema(schema, { io: 'input' })` emits Draft 2020-12 and copies custom `.meta()` fields: `ui: { control: 'slider', step }` and `unit` came through intact [M, D15]. Use `io: 'input'`, so defaulted fields stay optional.
- A private DSL would have to rebuild all of this. Thin helpers over Zod (`param.float`, `param.seed`) give the same brevity.

### 6. Editor and isolation

- **CodeMirror 6** (`view` 6.44.4, `lint` 6.9.8) accepts outside diagnostics through `setDiagnostics`. **Monaco** 0.58.0 is 80 MB unpacked, and its repository still builds against TypeScript 5.9, not the project's 7.1.2.
- TypeScript 7.1 has a programmatic API (`typescript/sync`, `typescript/async`); its browser WASM build is experimental [D16] and 58 MB unpacked. Run type checking in the Node host.
- WGSL: `getCompilationInfo()` is the authoritative compiler. `offset` and `length` count UTF-16 code units [D4], so they map directly to CodeMirror positions. I found no ready-made browser WGSL language server.
- **WebGPU works in workers** by specification [D4]; so does `VideoEncoder`, in dedicated workers [D7].
- **Sandbox test [M].** In `<iframe sandbox="allow-scripts">` with a strict CSP on 127.0.0.1:
  - The frame had an opaque origin, a secure context and `navigator.gpu`. Blob modules loaded; network and parent DOM access were blocked.
  - A blob worker inside that frame was **not** a secure context and had **no** `navigator.gpu`.
  - So untrusted GPU code runs on the frame's main thread. Whether an endless loop there also blocks the parent page is [U].
- Chrome disables Dawn's blob cache when the isolation key is empty [S4]. Opaque origins may lose the pipeline cache [U].

### 7. Visual regression

- Small libraries: `pixelmatch` 8.0.0, `@blazediff/core` 2.0.3, `@blazediff/ssim` 2.0.0 (SSIM, MS-SSIM), `odiff-bin` 4.5.1.
- NVIDIA FLIP 1.7 is made for rendered images and includes HDR-FLIP on EXR (`pip install flip-evaluator`, Python 3.10+) [D17]. I found no npm port.

### 8. Localhost control server

- MCP's HTTP transport rules fit any control server: validate `Origin` (403 if invalid), bind to 127.0.0.1, authenticate [D18]. DNS rebinding also requires a `Host` allowlist.
- Chrome's Local Network Access prompts when a public page contacts loopback, and does not check localhost to localhost [D19]. Do not rely on it.
- Vite 8: leave `server.allowedHosts` and `server.cors` at their defaults. `true` exposes source to any website [D20].

## Recommendations for Genesis

1. **Split control from bulk data.** The planned host, CLI and MCP layout holds, but do not send full-resolution frames through a Playwright-attached page. For production, the host spawns `chrome.exe` directly and the page dials back over a WebSocket. Use Playwright for tests, console logs and small stills. If Playwright must carry frames, POST a `Blob`.
2. **Launch flags:** `--headless=new --force-high-performance-gpu --use-webgpu-power-preference=force-high-performance --enable-webgpu-developer-features`, a dedicated `--user-data-dir`, and Playwright's three anti-throttling flags when spawning directly.
3. **Fail at start** unless the adapter is NVIDIA and `type` is a discrete GPU. Store adapter, driver and Chrome version in every render manifest.
4. **Video: ffmpeg in the host is the only production path.** Render a fixed frame index, convert to `rgba64le`, stream to ffmpeg stdin with backpressure. Keep an FFV1 or EXR master and derive deliverables from it. WebCodecs with mediabunny is for quick previews.
5. **Budget transport:** about 0.4 to 0.6 s per 4K 16-bit frame.
6. **MCP:** SDK v2 over stdio. Return an image of at most 1568 px, plus `structuredContent` holding paths, hash, seed, time and timings. Long renders return a job ID.
7. **Schema:** Zod 4 with thin `param.*` helpers. Its JSON Schema plus `ui` metadata serves agents, the CLI and the panel.
8. **Editor:** CodeMirror 6, TypeScript diagnostics from the host, WGSL diagnostics from the real device.
9. **Isolation:** trusted repository scenes run in the page. Untrusted modules run in the sandboxed frame with `connect-src 'none'`, a heartbeat, and a browser restart as the last resort.
10. **Regression:** golden images per adapter and driver. Exact hash on the same machine; MS-SSIM plus a maximum-error check across drivers; FLIP for review. Calibrate thresholds from repeated runs. Compare linear buffers before grain and dithering.
11. **Server security:** bind 127.0.0.1, random port, per-launch 256-bit bearer token in a user-only file, exact `Host` and `Origin` checks (WebSocket upgrades included), JSON content type required, output paths confined to the project.

**Lead should test first:** the flag set on the RTX in headless mode; device loss and pipeline caching over a long warm session; WebGPU in the sandboxed frame with a real device.

## Sources

- S1 [chromiumSwitches.ts](https://raw.githubusercontent.com/microsoft/playwright/main/packages/playwright-core/src/server/chromium/chromiumSwitches.ts), [chromium.ts](https://raw.githubusercontent.com/microsoft/playwright/main/packages/playwright-core/src/server/chromium/chromium.ts)
- S2 https://playwright.dev/docs/browsers
- S3 [headless_mode_init.cc](https://raw.githubusercontent.com/chromium/chromium/159.0.8154.113/chrome/browser/headless/headless_mode_init.cc), [headless_content_main_delegate.cc](https://raw.githubusercontent.com/chromium/chromium/main/headless/lib/headless_content_main_delegate.cc)
- S4 [webgpu_decoder_impl.cc](https://raw.githubusercontent.com/chromium/chromium/main/gpu/command_buffer/service/webgpu_decoder_impl.cc) (also checked at 159)
- S5 [gpu_process_host.cc](https://raw.githubusercontent.com/chromium/chromium/159.0.8154.113/content/browser/gpu/gpu_process_host.cc)
- S6 [webgpu_blocklist_impl.cc](https://raw.githubusercontent.com/chromium/chromium/main/gpu/config/webgpu_blocklist_impl.cc)
- S7 [crNetworkManager.ts](https://raw.githubusercontent.com/microsoft/playwright/main/packages/playwright-core/src/server/chromium/crNetworkManager.ts)
- S8 [EXRExporter.js r188](https://raw.githubusercontent.com/mrdoob/three.js/r188/examples/jsm/exporters/EXRExporter.js)
- D1 https://developer.chrome.com/docs/web-platform/webgpu/troubleshooting-tips
- D2 https://agent-browser.dev/webgpu (third party)
- D3 https://developer.chrome.com/docs/web-platform/webgpu/developer-features
- D4 https://www.w3.org/TR/webgpu/
- D5 https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/json/browser_protocol.json
- D6 https://developer.chrome.com/blog/d3d12-video-encoding
- D7 https://www.w3.org/TR/webcodecs/
- D8 https://mediabunny.dev/guide/media-sources
- D9 https://mediabunny.dev/guide/supported-formats-and-codecs
- D10 https://github.com/modelcontextprotocol/typescript-sdk
- D11 [SDK tools](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/servers/tools.md), [SDK stdio](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/serving/stdio.md)
- D12 https://modelcontextprotocol.io/specification/2026-07-28/server/tools
- D13 https://code.claude.com/docs/en/mcp
- D14 https://platform.claude.com/docs/en/build-with-claude/vision
- D15 https://zod.dev/json-schema
- D16 https://devblogs.microsoft.com/typescript/announcing-typescript-7-1/
- D17 https://github.com/NVlabs/flip
- D18 https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http
- D19 https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access
- D20 https://vite.dev/config/server-options
- Package versions: `npm view`
