# Genesis Studio Web

[Open the studio](https://thomasrohde.github.io/genesis-studio/) in a browser with WebGPU and graphics acceleration. Try a current Edge or Chrome for manual editing. For an agent working in the same picture, use [Ternlet](https://github.com/ThomasRohde/ternlet).

## Make a shot

1. Open **Scenes**. Choose **Quiet figure**, or start with **New scene** and add parts from **Library**.
2. Select **camera**. Change **Focal length** from 50 to 68 mm. The woman fills more of the frame. Use **Undo** and **Redo** to compare.
3. In **Animation**, move the playhead. Use the diamond beside a number to set a key. Move to a second time and set a different value. **Curves** shows how it changes between keys.
4. **Look around** lets you move the camera freely. Choose **New shot from here** to keep a view. Switch back to **Follow the cut** for playback.
5. Turn on **Path trace** and pause for the picture to settle. **F** presents the picture and **Esc** returns to the editor. Space plays or pauses when the stage has focus. Left and right step one frame, or ten with Shift.
6. **Save** (Ctrl+S) keeps a named copy in **Scenes**. Each save adds another version. To keep a file you can open on another computer, choose **Download .genesis**.

## Use Ternlet

Open the [public page](https://thomasrohde.github.io/genesis-studio/) in a regular Ternlet tab. Wait for the first picture. Choose **WebMCP** to see whether the browser connected. Ternlet lists page tools under **Ctrl+Shift+I**. If the list is stale, open **Ctrl+K** and choose **Rescan Page WebMCP Tools**.

Try this in the agent panel with the Studio tab selected.

```text
Use the page tools to open Quiet figure. Pause at two seconds and show me the picture.
Set the camera lens to 68 mm in one edit. Show me the same frame and explain what changed.
Leave the scene open so I can compare with Undo and Redo.
```

Check any review card in Ternlet before allowing a change. The agent and its account belong to the browser. The page has no model account or API key. A connected agent can receive the active scene, including its text. Ternlet controls other browser abilities such as taking screenshots.

The **WebMCP** menu starts at **Read and edit**. **Read only** leaves the nine inspection tools. **Off** withdraws all registrations. The setting applies to this tab and is remembered for future loads if the browser allows site storage. Other open tabs keep their own setting. With storage blocked, tools start off.

| Tool | Purpose |
| --- | --- |
| `studio_status` | Read the open scene name, revision, camera, selected node, time and problems. |
| `scene_list`, `scene_get` | List built-in examples or read the current document. |
| `generators_list`, `generators_describe` | Find a generator and read its inputs, parameters and ranges. |
| `scene_inspect`, `camera_inspect`, `scene_validate` | Inspect the geometry and framing, then check the scene and its loop. |
| `scene_history` | Read the steps and their authors. |
| `scene_open` | Open an example by name or use `untitled` for a new scene. Unsaved changes block this action. |
| `studio_playback`, `studio_select` | Seek, play, pause, choose a shot or show a node in the inspector. |
| `scene_edit` | Apply 1–64 edits together as a single step. |
| `scene_undo`, `scene_redo` | Move back or forward over WebMCP steps. A person's changes are protected. |

For a direct test, run `scene_open` with `{"scene":"quiet-figure"}`, then use these arguments for `scene_edit`.

```json
{
  "scene": "quiet-figure",
  "label": "Frame the figure more closely",
  "edits": [{ "op": "set-param", "node": "camera", "param": "focalLength", "value": 68 }]
}
```

For changes based on an earlier reading, pass the `revision` from `studio_status` with the edit, undo or redo. If it changed, read the scene again. An open dialog blocks changes. Page tools have no commands for browsing saved copies, accessing local files, downloading, running source code or starting desktop agents.

## Files and exports

The editor works on one scene in the tab. It keeps a recovery copy in tab storage when available. Named copies use this browser's site storage. Clearing site data can remove them. Studio does not upload scenes to GitHub. Download a file to keep your work.

- **.genesis** carries the scene, animation and grade. Open it with **Scenes → Open .genesis** or **File → Bring in a project** in Studio for Windows. In the desktop app use **File → Projects → Save as a file** to come back. The browser accepts single-scene files up to 2 MiB using built-in generators. It rejects packages containing extra code, models, recordings or a film.
- **PNG** saves the current picture without the controls. From a shot camera you can also trace a larger picture with a chosen sample count.
- **WebM** records a real-time preview from the playhead for up to 60 seconds where the browser supports recording. Keep the tab visible. The playhead holds still while the encoder starts, then loops at the end of the scene. Slow scenes can skip frames. The soundtrack switch includes the built-in score when available. No microphone or system sound is captured. Studio checks that the browser can decode a picture before offering the download.
- **WAV** downloads the full built-in score in stereo at 48 kHz. Scores are computed from the bundled sound code. The scene file carries no audio samples.

Use [Studio for Windows](https://github.com/ThomasRohde/genesis-studio/releases/latest) for multi-scene film production, source editing, agents hosted inside Studio, external models and recordings, or frame-by-frame movie rendering.

## Build and test

Use the Node and pnpm versions in the root `package.json`. Run from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm run build:web
pnpm run test:web
```

The Vite build writes only the static page, assets and licences to `out/pages`. Serve that directory at `/genesis-studio/` on localhost or HTTPS. The smoke test starts a temporary loopback server and a disposable WebGPU browser with a test WebMCP host. It uses Edge on Windows and Chrome elsewhere. It plays a downloaded WebM and decodes the score, then checks scene edits, file exchange and page tool permissions. Run `pnpm run test:web --public` to check the published site in the same way.

The [Pages workflow](../.github/workflows/pages.yml) builds a clean checkout, runs the type checker and web tests, and deploys the contents of `out/pages` from `main`. Only the deploy job has Pages write access. Publishing the site does not package or release the desktop program.
