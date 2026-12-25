# ADR 0006: The studio as a program for everybody

Date: 2026-12-25. Status: accepted. The project's owner decided for Electron, for an unsigned program from GitHub releases, and for a check for updates there.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | Electron shows the same studio page from the same host. A second, hidden start of the program takes the place of Chrome for renders | One studio, not two. On the test computer a picture from Electron and from Chrome had no differing value, and the frame times were alike | Electron must keep up with Chrome's WebGPU |
| 2 | The program brings its own Node, a full Vite and TypeScript | A person or an agent writes a generator, and it must compile without anything else on the computer. The host's workers need `--permission`, so Electron does not play Node, and the switch for that is off | About 100 MB |
| 3 | Three places: the program, which an update replaces as a whole; a working copy in the app data, in which the host works; the person's folder with projects, generators, models and renders | The studio changes its own source, and an update must not touch that. In one folder nobody could tell the two apart | Two copies of the source, which `keep.ts` holds in step |
| 4 | The working copy can be made again at any time. It has links to models, renders and state, which are taken away before the copy is removed. `wipe` in `layout.ts` never follows a link, because `rmSync` in Electron 45 does | Whatever removes the copy must never follow a link into the person's files | A new version takes some seconds longer at its first start |
| 5 | The project and its packages come as one file, `project.pack`, which the program unpacks into the working copy | The installer copied some 6,000 small files one by one, at about 17 in a second. That takes six minutes | The first start does this work, in some seconds |
| 6 | If an update and the person changed the same file, the person chooses. The other version goes to `.removed` | A silent choice loses work or breaks the new version | One question after some updates |
| 7 | The page gets no Node, stays in the sandbox and reaches only its own host. A web address opens in the normal browser after the person has seen it. Everything else goes to a proxy that does not exist, because WebRTC does not ask the filter for requests. The update check has a session of its own | Code of an agent runs in the page, and an address can carry data away | A question for each link outside the project |
| 8 | An updater of our own: `update.json` with the hash of the installer, signed with Ed25519. Each address on the way must be on GitHub | electron-updater 26 trusts the hash from the same release when the program has no certificate, so whoever can publish there could give everybody a program | The owner has to keep a key |
| 9 | Nothing is downloaded or installed without a yes | It is the person's computer | Some stay on an old version |
| 10 | `apps/desktop` stands outside the workspace, with its own lock file | Its tools bring some 250 packages, which work on the studio never needs | Its types have a check of their own: `pnpm check` in that folder |

## Limits

- The program is installed for one person, without the rights of an administrator. Any other program of that person can change its files, as with every program of this kind.
- The signature protects updates. The first download has only GitHub and the person's care.
- Somebody with the GitHub account, but without the key, can hide a new version or write false words on the release page. The program then installs nothing.
- An unfinished film depends on the hash of the source, so it may not continue after an update. The program says so before it installs.
- Agents that a person starts in a terminal use the MCP server with that agent's own permission rules.
