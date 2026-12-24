# Genesis Studio

Procedural graphics and cinematic production on WebGPU, for people and coding agents. Everything is code. Nothing is imported.

Needs Node 24 or newer, pnpm, Chrome with WebGPU, and ffmpeg for video.

```
pnpm install
pnpm genesis host.status     # prints the address of the studio
pnpm genesis render.frame --scene perpetual-machine --samples 128 --out out/hero.png
```

[Contracts](docs/contracts.md) · [Architecture](docs/architecture.md) · [Decisions](docs/adr/0001-foundations.md) · [Roadmap](docs/roadmap.md) · [Guide for agents](AGENTS.md)
