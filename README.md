# Genesis Studio

Genesis Studio makes moving 3D scenes and films from code. Start with a scene, arrange the shots, write music and keep the versions you like. Direct an agent for part of the work or make the whole film yourself. The pictures, sound and decisions stay editable.

[What changed in 2.0](docs/studio-2.0.md) · [Make a short film](docs/filmmaking.md) · [Quality checks](tools/README.md)

**[Open Genesis Studio Web](https://thomasrohde.github.io/genesis-studio/)** · [Web guide and Ternlet tools](docs/web.md)

**[Download it for Windows](https://github.com/ThomasRohde/genesis-studio/releases/latest)** · [Start from the source](#start-from-the-source) · [Find your way](#find-your-way)

The seven showcase scenes are built from code. You can bring your own 3D models and recordings into a production.

![The window of the studio with Perpetual Machine open: the picture in the middle, the parts of the scene and their settings on the right, the film with its keys below](docs/images/window.webp)

<table>
<tr><td width="50%"><img src="docs/images/perpetual-machine.webp" alt="A round machine of steel, brass and copper gears that carries black balls and one red ball along a wave"><br><b>Perpetual Machine</b></td><td width="50%"><img src="docs/images/infinite-cathedral.webp" alt="A Gothic cathedral of pale stone with coloured windows, where one arch leads to the next"><br><b>Infinite Cathedral</b></td></tr>
<tr><td width="50%"><img src="docs/images/perfect-order.webp" alt="Thousands of small golden pieces that form a part of a ring above a fine drawing"><br><b>Perfect Order</b></td><td width="50%"><img src="docs/images/light-laboratory.webp" alt="White light that a cut crystal splits into rainbows on a dark optical table"><br><b>The Light Laboratory</b></td></tr>
<tr><td width="50%"><img src="docs/images/world-engine.webp" alt="A volcano island in a glass basin, cut open to show the lava below, with an ash cloud and lightning"><br><b>World Engine</b></td><td width="50%"><img src="docs/images/emergence.webp" alt="A colony of 1.4 million bodies that has grown into a glowing ball of veins"><br><b>Emergence</b></td></tr>
</table>

These scenes come with the studio, and it drew every picture on this page itself. You can open them, change every number, and play them.

## The program for Windows
Download the installer from the [release page](https://github.com/ThomasRohde/genesis-studio/releases/latest). The link always points to the latest published version. Check its version before following the 2.0 instructions on this branch.

The program includes the browser, Node and the movie tools. You need Windows 11 and a graphics card with WebGPU. Leave room for the application, a working copy and your renders. Studio estimates storage for each film before you add it to the queue.

**The program is not signed.** Windows does not know who made it and warns you:
- Your browser may say that the file is not often downloaded. Choose to keep it.
- Windows shows "Windows protected your PC". Press **More info**, then **Run anyway**.
- If **Smart App Control** is on, Windows blocks the program and offers no way around it for a single program. Then start the studio from its source instead. We do not advise you to switch this protection off for the studio.

Download it only from the release page above. If you do not want to trust an unsigned program, the source below is the same studio.

**Your files** are in the folder `Genesis Studio` in your user folder: projects, generators, models and renders. An update or a removal of the program leaves this folder alone. The menu **File → Open my folder** leads there. A generator is program code, so put only files there that you trust.

**Updates.** The program asks GitHub once a day whether there is a newer version. GitHub sees your internet address then, as with any visit, and nothing else about you is sent. You can switch this off in the view **App settings**. Nothing is downloaded or installed before you say yes. The program installs only a file that was signed with the release key of this project, so it refuses a damaged file and one from somebody else. This protects updates, but not your first download, and it cannot help if the release key itself is stolen.

**Agents.** The Agent view starts Claude, Codex or Antigravity if you have them. To use an agent in your own terminal, copy its command from the menu **Agents**.

How the program is built, and what macOS and Linux need: [apps/desktop](apps/desktop/README.md).

## Finish a film

[Make an eight-second film by hand](docs/filmmaking.md) from two scenes. Cut three shots, let the mechanism sound across a dissolve, place the last piano note on the cut and send someone an editable copy. Choose **Show film guide** when creating the film or use **Help → Film guide** later.

In **Sequence**, choose **Soundtrack → Write music**. Try **Play bars**, change the instrument, then drag a note. Click an empty spot for a new note. Gold lines mark the cuts. **Add to film** places the phrase on its own track, where it can play across scenes. Choose **Mix and listen** in the Mixer to hear the result with all other sounds. Choose **Listen** to play it again. Use **Edit notes** to change it later. **Set aside** holds a draft in this window while you work on the picture. Choose **Resume music draft** and save before closing the window. The instruments run locally without an account.

In **Sequence**, choose **Make preview** to check the timing. **Export film** lets you choose a quick review, a screening copy, the finished film, an editing master or a lossless archive. Check the size and free space, then **Add to queue**. In **Renders**, pause a film to let another run. Resume after reopening to use the original settings and completed frames. For an editable copy, use **Save film as a file** in Production.

Open a finished sequence in **Renders** and choose **Verify film** to check the file and see whether the saved production still matches it. **Open cut as a copy** uses the local export job to make a separate editable film when the original sources are available. Keep the `.cues.json` file with the movie for verification. **Storage** can remove temporary pictures after an export. It leaves the movie and your project in place.

## Start from the source
You need:
- Node 25 or newer
- pnpm 11 (`npm install -g pnpm@11`)
- Chrome with WebGPU, and a real graphics card. There is no fallback without WebGPU. If Chrome is not in its usual place, set `GENESIS_CHROME` to its program file.
- FFmpeg and ffprobe on the path for video export, playback checks and audio or video review

It is developed and tested on Windows 11.

Then:
```
git clone https://github.com/ThomasRohde/genesis-studio.git
cd genesis-studio
pnpm install
pnpm check                   # types and tests, without the graphics card
pnpm studio                  # opens the studio in its own window
```

On the start page choose **New film**. Pick a scene, name the film and choose **Create film**. Studio copies the scene with its sound. Leave **Start with all camera shots** on for an editable first cut, or clear it to assemble your own shots. **Continue a film** returns to a recent cut. **Films** shows them all.

Choose **Direct an agent** to start with an idea and an empty stage. Try a suggestion, edit the words, choose a provider and send the task when ready. This uses the account you choose. To work on an existing scene, open it first and use **Agent**.

Below are your projects, the scenes that come with the studio and a short guide to the window. **New scene** gives you an empty stage with a plinth and light. **File → Start page** brings you back. The desktop app brings the pictures of the scenes with it. In a copy of the source the window draws them the first time, one after the other, or `node apps/desktop/build/posters.ts` draws them all in better quality.

To tell the agent about one place, press **Comment** on the picture (or the key C), click there and write. You can also paste, drop or link a picture beside your words. The pictures go to the agent, and so to its maker.

To use a 3D model of your own, open the Library and press "Bring in a model", or drop the file on the picture. The studio reads .glb, .gltf, .obj and .stl files with up to 500,000 triangles and 256 MB. It takes the shape and the materials with their images (PNG, JPEG and WebP). When the images lie beside the model, choose them together with it. Large images are made smaller. Movement, cameras and lights of the file stay out, and the studio tells you so. The model is then in the folder `models/`, so take that folder along when you move the project.

Agents can also work on the sound of a film: listen to it, mix it, bring in a WAV from the project folder, and generate a recording. For a generated recording the studio sends a text to OpenAI through your own Codex account and uses its allowance. The film then says that a recording is in it. You can switch this off in **App settings → Generate recordings**, or choose there to decide about each one. See [Reviewing a soundtrack](docs/sound-review.md).

For a single scene, choose **Save as a file** in Projects. The `.genesis` file holds the saved scene, its models, and the code of the generators that you or an agent made for it. Its sound and earlier versions stay with you. To send a complete production with sound and selected takes, use **Save film as a file** in Production. To receive either kind, choose **Bring in a project** or drop the file on the picture.

To show a scene to somebody who does not have the studio, choose **File → Save as a web page**. You get one HTML file of about 1 MB that draws the scene live, with its camera, time and sound. It opens with a double click and loads nothing from the internet. The browser needs WebGPU, as recent versions of Chrome and Edge have it. Without WebGPU the page shows a picture. The file holds the scene and its code, so whoever gets it can read both.

Scenes and models are only data. Code is a program, and code that runs in the studio can do there what you can do: read and change your projects, and start agents. So if a project brings code, the studio says so, shows you every file, and runs nothing before you say yes. Without the code the project still opens, and the studio names the parts that are missing. The studio also refuses code that openly reaches for the network or for files, but somebody who hides it well can get past that check. In the desktop app such code still cannot send anything to the internet by itself. In a browser, with `pnpm studio`, it can, because a browser gives the studio no way to close every road out, such as direct connections (WebRTC). Say yes only to people you trust. The same holds for a whole folder or repository of the studio that you get from somebody else: whoever starts it runs its code, and there the studio cannot ask first.

You can also work without the window. This renders a picture. It is saved in `out/`, which is not part of the repository:
```
pnpm genesis render.frame --scene perpetual-machine --samples 128 --out out/hero.png
```

The first command that needs it starts a render host in the background. The host stops by itself after 30 idle minutes, but never while a studio window is open. `pnpm genesis host.stop` stops it at once, and with an open window it needs `--force`. If something does not start, look in `.genesis/dev/host.log`.

## If the picture does not come
The studio draws everything on the graphics card, through WebGPU. If that does not work, it says why in the window:
- **No graphics card was found**, or the studio **needs WebGPU**: install the newest driver from the web page of the maker of your card. In Chrome, "Use graphics acceleration when available" must be on (Settings, System).
- **This graphics card allows less than the scene needs**: open another scene. Liquid Alchemy asks most of a card. The other scenes also draw on cards that offer only what WebGPU guarantees.
- **The graphics card keeps stopping**, or **has no memory left**: close other programs that use it, such as games, and start with the small test scene.

The studio was developed on a laptop with an RTX 4060.

## Find your way
- `pnpm genesis --help` lists all commands, and `pnpm genesis <command> --help` shows the arguments of one.
- `pnpm genesis scene.list` lists the scenes. Their code is in `scenes/`.
- `pnpm genesis host.status` shows the address of the studio, the graphics card and the running jobs.
- `node tools/quality.ts` checks pictures, physics and speed on the graphics card. See [Quality checks](tools/README.md).

[Contracts](docs/contracts.md) · [Architecture](docs/architecture.md) · [Decisions](docs/adr) · [Evaluations](docs/evaluations) · [Roadmap](docs/roadmap.md) · [Guide for agents](AGENTS.md)

## Licence and safety reports
Genesis Studio is free under the [MIT licence](LICENSE). What it takes from others is in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). If you find a way to harm people who run the studio, please report it in private: on GitHub, open "Security", then "Report a vulnerability".
