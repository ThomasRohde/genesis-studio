# Genesis Studio as a program

An Electron window around the same studio and the same host as `pnpm studio`. The decisions are in [ADR 0006](../../docs/adr/0006-desktop-program.md).

## Build
This folder is a project of its own with its own lock file, so that nobody downloads Electron who only works on the studio. In the main folder, run `pnpm install` first. Then here:
```
pnpm install
pnpm check        # the types; the tests run with all others in the main folder
pnpm folder       # out/installer/release/win-unpacked, to try it
pnpm installer    # out/installer/release/Genesis-Studio-Setup-<version>.exe
```
The build also draws the pictures of the start page on your graphics card. That takes about ten minutes after a change in a scene or in the code behind it, and nothing otherwise. `node build/posters.ts` draws them for the studio in a browser too, and `node build/stage.ts --no-posters` leaves them out for a trial.

The first build downloads Node and FFmpeg from the addresses in `build/runtime.json`. Every build checks the pinned SHA-256 digests and extracts fresh copies of the archives. Staging stops if any shipped package lacks a licence notice. The Windows Rolldown binding takes its notice from the same package source and version. If the program of Electron is missing, run `node node_modules/electron/install.js` in this folder once.

`GENESIS_APP_DATA` and `GENESIS_APP_FOLDER` lead the program to other folders. Set both for a test, so that it stays away from your own files.

Test a new distribution with an empty profile and a trusted production that includes generators. Open the file as soon as the start page appears. The first unpack includes the TypeScript launcher, Windows compiler, declarations, Three.js and all the Monaco modules that Files and Code use. Vite can rebuild its cache as soon as the host starts. Open Quiet figure and try Files and Code right away, on upgrade and again after restarting.

Run `node tools/desktop-smoke.ts --cold-editor` to repeat this check without the prebuilt cache. Run `node tools/desktop-smoke.ts` from the root after a build. It compares the version and build inputs in `win-unpacked` with the checkout and drives an isolated Windows window through a short scored film, export, verification and restart. It also decodes the movie with the packaged tools. See [quality checks](../../tools/README.md). This does not install the application. For release testing, also compare the files in the installer with the unpacked program, and test a separate previous-version profile with projects and films of its own.

## The menu
The page draws the only menu bar, the same as in a browser. What the page cannot do itself it asks for with `window.genesisApp.do(name)`, and the names are in `src/orders.ts`. Scenes run in the same page and can ask too. So a new name must be harmless when a scene uses it: it takes nothing from the page, gives nothing back, and works only right after a real click or key press. The program itself keeps the keys of the window, such as F11 and Ctrl+Plus. `agents.signin.*` opens a terminal with the fixed words from `src/signin.ts`, and the page learns nothing from it. The pages in `OWN_LINKS` of `src/guard.ts` open without a question. Every other address is shown to the person first.

Files that the studio saves go into the Downloads folder without a question and never over another file, see `src/downloads.ts`. The page hears of each one through `genesisApp.onSaved` when it is written, and only then says so. Any other kind of file, or one without a press of the person, gets the usual window that asks where to save.

## The release key
Without a key the program only says that there is a new version and opens its page. With a key it can also install it. The owner does this once:

1. Run `node apps/desktop/build/sign.ts key` in the project folder. It makes two halves. The private half is written to `.genesis-studio-release/private-key.pem` in your user folder, outside the project.
2. Copy that file into your password manager. Give it to nobody, and never put it into the project, a chat or GitHub.
3. Copy the public half, which the command prints, into `src/release-key.ts`. It is no secret.

Without the private half nobody can make updates that the program accepts, not even the owner. People then have to install the next version by hand. If somebody else gets it, they still need the GitHub account to reach anyone. In both cases make a new pair and tell people to install by hand once.

## A release
1. Look at `build/runtime.json`. BtbN deletes its daily builds of FFmpeg after some weeks and keeps the last one of a month for longer, so choose that one, with its hash. For a Node update on the same line, check the exact Windows archive against its official `SHASUMS256.txt` and record that SHA-256 digest alongside the version and URL. Then run `node apps/desktop/build/sources.ts list`.
2. Raise `version` in `package.json`, and build the installer.
3. Run `node apps/desktop/build/sign.ts release "What is new, in one or two sentences"`.
4. Make a release on GitHub with the tag `v<version>` and upload the installer, `update.json`, `update.json.sig` and the files that `node apps/desktop/build/sources.ts get` puts into `out/installer/release/source`, see below. The program looks at the newest full release, so a pre-release reaches nobody.

## What others ask of us
The program brings the licences in `resources/studio/licences`, and Electron's in `LICENSE.electron.txt` and `LICENSES.chromium.html` next to the program.

| Part | Licence | What we do |
|---|---|---|
| FFmpeg with x264 and x265 | GPL 3 | It stays a program of its own that the studio starts, so the studio does not come under the GPL. We bring the licence, name the exact build, and put the source of FFmpeg, x264 and x265 and the build scripts beside the installer in the same release. The build has about 100 more libraries in it. `build/ffmpeg-sources.json` names the address and the exact version of each, and the program carries this list with the licence. The GPL allows a source on another server, but we have to look after it: when an address stops working, put that source beside the installer too. A build with `--enable-nonfree` must not be given to anybody, and `build/stage.ts` refuses it |
| lightningcss, DOMPurify | MPL 2.0 | Not changed. We bring the licence and the address of the source |
| Node, Electron, Chromium, Three.js, Monaco and the other packages | MIT, BSD, Apache and similar | We bring their notices |

H.264 and H.265 are also covered by patents in some countries. That is apart from the licences above, and we have no legal advice on it.

## Other systems
The code knows no Windows paths beyond `build/`, but nobody has tried it elsewhere.
- **macOS**: Node and FFmpeg for Apple chips, a `.dmg` for each kind of chip, and an update by hand. An unsigned program is blocked until the person allows it in the system settings. To avoid that, Apple asks for a paid developer account.
- **Linux**: Node and FFmpeg for Linux, an AppImage, and a test of WebGPU with the drivers of each maker.
