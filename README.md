# Genesis Studio

Procedural graphics and cinematic production on WebGPU, for people and coding agents. Everything is code. Nothing is imported.

## What you need
- Node 24 or newer
- pnpm 11 (`npm install -g pnpm@11`)
- Chrome with WebGPU, and a real graphics card. There is no fallback without WebGPU. If Chrome is not in its usual place, set `GENESIS_CHROME` to its program file.
- ffmpeg on the path, only for video

It is developed and tested on Windows 11.

## Start
```
git clone https://github.com/ThomasRohde/genesis-studio.git
cd genesis-studio
pnpm install
pnpm check                   # types and tests, without the graphics card, in about a minute
pnpm studio                  # opens the studio in its own window
```

The studio begins with a start page. It has all scenes, your projects and "New scene", a short guide to the window, and the way to an agent: you write what you want in the Agent view, watch each step, and keep or undo the result. The button "Start page" brings you back to it. The first time, the pictures of the scenes appear one after the other.

You can also work without the window. This renders a picture. It is saved in `out/`, which is not part of the repository:
```
pnpm genesis render.frame --scene perpetual-machine --samples 128 --out out/hero.png
```

The first command that needs it starts a render host in the background. The host stops by itself after 30 idle minutes, but never while a studio window is open. `pnpm genesis host.stop` stops it at once, and with an open window it needs `--force`. If something does not start, look in `.genesis/dev/host.log`.

## Find your way
- `pnpm genesis --help` lists all commands, and `pnpm genesis <command> --help` shows the arguments of one.
- `pnpm genesis scene.list` lists the scenes. Their code is in `scenes/`.
- `pnpm genesis host.status` shows the address of the studio, the graphics card and the running jobs.
- `node tools/quality.ts` checks pictures, physics and speed on the graphics card. See [Quality checks](tools/README.md).

[Contracts](docs/contracts.md) · [Architecture](docs/architecture.md) · [Decisions](docs/adr) · [Evaluations](docs/evaluations) · [Roadmap](docs/roadmap.md) · [Guide for agents](AGENTS.md)
