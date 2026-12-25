# Genesis Studio

Procedural graphics and cinematic production on WebGPU, for people and coding agents. Everything that comes with it is made by code: no models, no textures, no pictures. You can bring in 3D models of your own.

## The program for Windows
Download the installer from the [release page](https://github.com/ThomasRohde/genesis-studio/releases/latest). It brings everything with it, so you need no Node, no Chrome and no terminal. You need Windows 11, a graphics card that supports WebGPU, and about 1.2 GB on the disk. The download has about 210 MB.

**The program is not signed.** Windows does not know who made it and warns you:
- Your browser may say that the file is not often downloaded. Choose to keep it.
- Windows shows "Windows protected your PC". Press **More info**, then **Run anyway**.
- If **Smart App Control** is on, Windows blocks the program and offers no way around it for a single program. Then start the studio from its source instead. We do not advise you to switch this protection off for the studio.

Download it only from the release page above. If you do not want to trust an unsigned program, the source below is the same studio.

**Your files** are in the folder `Genesis Studio` in your user folder: projects, generators, models and renders. An update or a removal of the program leaves this folder alone. The menu **File → Open my folder** leads there. A generator is program code, so put only files there that you trust.

**Updates.** The program asks GitHub once a day whether there is a newer version. GitHub sees your internet address then, as with any visit, and nothing else about you is sent. You can switch this off in the view **App settings**. Nothing is downloaded or installed before you say yes. The program installs only a file that was signed with the release key of this project, so it refuses a damaged file and one from somebody else. This protects updates, but not your first download, and it cannot help if the release key itself is stolen.

**Agents.** The Agent view starts Claude, Codex or Antigravity if you have them. To use an agent in your own terminal, copy its command from the menu **Agents**.

How the program is built, and what macOS and Linux need: [apps/desktop](apps/desktop/README.md).

## Start from the source
You need:
- Node 25 or newer
- pnpm 11 (`npm install -g pnpm@11`)
- Chrome with WebGPU, and a real graphics card. There is no fallback without WebGPU. If Chrome is not in its usual place, set `GENESIS_CHROME` to its program file.
- ffmpeg on the path, only for video

It is developed and tested on Windows 11.

Then:
```
git clone https://github.com/ThomasRohde/genesis-studio.git
cd genesis-studio
pnpm install
pnpm check                   # types and tests, without the graphics card, in about a minute
pnpm studio                  # opens the studio in its own window
```

The studio begins with a start page. Write what you want to make, or press one of the ideas, and the agent of your choice begins on a new scene while you watch. Below are your projects, the scenes that come with the studio, and a short guide to the window. **New scene** gives you an empty stage with a plinth and light. **File → Start page** brings you back. The desktop app brings the pictures of the scenes with it. In a copy of the source the window draws them the first time, one after the other, or `node apps/desktop/build/posters.ts` draws them all in better quality.

To use a 3D model of your own, open the Library and press "Bring in a model", or drop the file on the picture. The studio reads .glb, .gltf, .obj and .stl files with up to 500,000 triangles and 256 MB. It takes the shape and the materials with their images (PNG, JPEG and WebP). When the images lie beside the model, choose them together with it. Large images are made smaller. Movement, cameras and lights of the file stay out, and the studio tells you so. The model is then in the folder `models/`, so take that folder along when you move the project.

To give a project to somebody, press "Save as a file" in the Projects dialog. The `.genesis` file holds the saved scene, its models, and the code of the generators that you or an agent made for it. Its sound and earlier versions stay with you. To take one in, press "Bring in a project", or drop the file on the picture.

To show a scene to somebody who does not have the studio, choose **File → Save as a web page**. You get one HTML file of about 1 MB that draws the scene live, with its camera, time and sound. It opens with a double click and loads nothing from the internet. The browser needs WebGPU, as recent versions of Chrome and Edge have it. Without WebGPU the page shows a picture. The file holds the scene and its code, so whoever gets it can read both.

Scenes and models are only data. Code is a program, and code that runs in the studio can do there what you can do: read and change your projects, and start agents. So if a project brings code, the studio says so, shows you every file, and runs nothing before you say yes. Without the code the project still opens, and the studio names the parts that are missing. The studio also refuses code that openly reaches for the network or for files, but somebody who hides it well can get past that check. In the desktop app such code still cannot send anything to the internet by itself. In a browser, with `pnpm studio`, it can, because a browser gives the studio no way to close every road out, such as direct connections (WebRTC). Say yes only to people you trust. The same holds for a whole folder or repository of the studio that you get from somebody else: whoever starts it runs its code, and there the studio cannot ask first.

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

## Licence and safety reports
Genesis Studio is free under the [MIT licence](LICENSE). What it takes from others is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). If you find a way to harm people who run the studio, please report it in private: on GitHub, open "Security", then "Report a vulnerability".
