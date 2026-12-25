# Working on Genesis Studio

Read [docs/contracts.md](docs/contracts.md) first, then [docs/architecture.md](docs/architecture.md).

## The loop
Generate → compile → render → **look** → critique → refine. Never report a visual result that you have not opened as a picture.

The app is the product. Films show what it can do, so work on the app goes before another round on a film.

One independent review for each piece of work at most. Correct what it finds, check the result yourself for faults, and hand it to the owner of the project, who is the final reviewer. Do not order a second review.

```
pnpm check                                             # types and tests
pnpm genesis generators.list
pnpm genesis generators.describe --id mechanics.wave-cam
pnpm genesis scene.validate --scene perpetual-machine
pnpm genesis render.frame --scene perpetual-machine --shot cradle --samples 32 --out out/look.png
pnpm genesis render.sheet --scene perpetual-machine --sweep '{"node":"light","param":"key","values":[6,14,24]}'
```
The first command starts a render host that stops by itself after 30 idle minutes, but never while a studio window is open. `pnpm genesis host.stop` stops it now. Editing source reloads its page, so a running render fails; run it again.

## Working side by side
- Agents that share a host set `GENESIS_AGENT` to a name of their own. Each then has its own open scene, or stays in the studio window where it began (`scene.use`), and undoes only its own steps. See "Several windows and agents" in docs/architecture.md.
- When a person watches in a studio window, work in rounds: `work.wait` gives you their task, `work.begin` starts it, `why` in `scene.edit` and `source.write` says what a change is for, and `work.show` asks them to look. Only they keep or undo the round. See "Agents and the person who watches" in docs/architecture.md.
- When a studio window is open, `studio.look` tells what the person sees (`--picture true` for the picture), `studio.show` opens a view for them, and `studio.measure` measures the speed of a scene, with `--edits` before and after. Read `window` in the answer to a change: it has new messages and problems. The person can switch these off (`agent.permission`). Then go on without them, and do not look for a way around.
- Add `--frozen` to any command for a second host that works from a snapshot of the source. Use it for long renders. `host.stop --frozen` ends it, and the next start takes a new snapshot.
- A film that stopped continues when you run the same `render.video` command with the same `--out`. Its frames are in `<out>.frames`. See "Films" in docs/architecture.md.
- `--mode preview` draws with the real-time backend. A whole film takes about a minute, so check motion with it before any path-traced film.
- Look for strobing: a repeated part must not move by about half its spacing per frame. `experiments/strobe.py` measures it.
- `node packages/agent/src/mcp.ts` is the MCP server. `.mcp.json` registers it for clients that read that file. Its tools come from the same table as the CLI.
- Set `GENESIS_HOST=<your-stream>` so that you get your own browser and queue.
- Stay inside the folders your stream owns (docs/roadmap.md). Shared contracts change only by agreement.
- Commit only your own paths. Do not switch branches in a shared folder.
- `main` is also on GitHub (`origin`). The repository is public under the MIT licence, so everybody can read each file, each commit message and the whole history, and a push cannot be taken back. Never push keys, private data, names of people, personal paths, texts from a chat, or films. Say "the owner" for the person who decides. What you take from others needs a licence that allows it, and a line in THIRD_PARTY_NOTICES.md.
- After a commit that passes `pnpm check`, run `git push origin main`. Never force a push. If the push is refused, tell the lead thread instead of merging.
- `out/` is not in the repository, so films and renders exist only on the computer that made them.
- Copies of the project for films and tests stay inside `out/`. Never put one in the temp folder, because its files can disappear there. No copy links to project files outside itself (`out/films` above all): whatever empties the copy can follow the link and delete the real files. To remove a link, remove only the link and never what is behind it.
- Never stop GPU programs that you did not start.

## Rules that are easy to break
- No imported assets of any kind, trained weights included, with one exception: a person may bring 3D models into the project. The owner decided this on 25 December 2026.
  - Shape, material values and the images inside the model come in. An image never comes in by itself. HDRIs, trained weights and generated pictures stay out. The owner decided this on 25 December 2026.
  - An agent uses the models that `model.list` shows, through the generator `model.imported`. It never brings one in unless the person asked for that model.
  - The seven flagship scenes stay made by code alone.
- No WebGL fallback and no placeholder features.
- WGSL ids must be globally unique, and helpers need the same prefix.
- `three` is pinned to an exact version.
