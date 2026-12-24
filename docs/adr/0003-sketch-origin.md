# ADR 0003: Sketches run on an origin of their own

Date: 2026-12-24. Status: accepted by the architecture owner.

A TSL sketch is JavaScript that runs while somebody is still typing it, and people paste sketches that they found. It needs WebGPU, and Chrome gives none to a frame without an origin. The sandbox of drafts (no origin, no GPU) therefore does not fit.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | The host answers `http://localhost:<port>` as a second origin, next to the studio's `http://127.0.0.1:<port>` | To the browser these are two sites, so the frame gets a process of its own. It cannot read the window, its storage or its address, which holds the token. No second server is needed | The host decides by the `Host` header, so this check comes before every other one |
| 2 | That origin has two GET paths, `/sketch` and `/sketch.js`. Everything else is 404, and socket upgrades are refused | What does not exist there cannot be asked for: no rpc, no source files, no `.genesis`, no Vite | The host bundles three.js with the frame once, and again after its source changed |
| 3 | The frame's policy is `default-src 'none'` with scripts from itself and `blob:`. The frame has `sandbox="allow-scripts allow-same-origin"`. The studio page allows frames only from the sketch origin | A sketch cannot fetch, load images, send forms, open windows, or carry data away by sending its frame to another site | A sketch cannot load pictures or libraries. That fits the rule that everything here is code |
| 4 | Both sides talk through `postMessage` and check origin and source. The studio takes the frame's words as data: limited in length, checked by shape, shown as text | The sketch can send whatever it likes under the frame's name | Every new report needs a check in `ui/easel.ts` |
| 5 | Loops in the shader stop after 20,000 turns per point, the next picture waits for the last one, and a frame that is silent for 9 seconds is removed. A sketch that was stopped this way waits for a person the next time | A GPU cannot be interrupted, and a script can only be ended with its frame | A sketch cannot run very long loops |
| 6 | A frozen host does not answer the sketch origin | Nobody edits there | none |

## What this does not cover

- The policy of a page does not govern WebRTC, so a hostile sketch could send out what it knows. It knows its own text, the graphics card and what the person does with the mouse in its picture.
- Cookies do not separate ports. If another program on this computer sets cookies for `localhost` that scripts may read, a sketch can read them. Genesis sets none.
- A heavy shader without loops can still slow down the whole screen, and Windows may then reset the graphics driver.
