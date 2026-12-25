# ADR 0004: Sound is code, an agent works on it and a person decides

Date: 2026-12-24. Status: accepted. The architecture owner agreed to the contract, the process and the window ticket. The rules of the work come from the design of the Sound view that the project's owner approved.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | Generators tell what their mechanism does (`events`, see docs/contracts.md). A soundtrack under `scenes/sound/<scene>` listens to it | A tick falls when a tooth meets a tooth, also after somebody changes the machine. No time is written by hand | Each mechanism has to report its events |
| 2 | The code becomes a plan of plain numbers, and only the plan becomes samples | The studio, a worker and the command line get the same samples. The state before a round of work is stored as a plan and still plays when the code has changed | A plan of 24 seconds is about 0.7 MB |
| 3 | The camera of the cut is the ear | Near is loud, and a cut in the picture is a cut in the sound | Every film with other cameras needs a sound file of its own (`sound.render --film`) |
| 4 | The host runs sound code only in a separate Node process under `--permission`: it reads `packages`, `scenes` and `node_modules`, and has no files to write, no network, no programs, no GPU, 60 seconds and 1 GB | The host never runs code of a scene. The token of the host stays out of reach | A measurement takes about 4 seconds |
| 5 | Values are plain numbers in the code. The host finds them by parsing and changes only that number | One source of truth for the editor, the network, a person and an agent | A value that is computed in the code cannot be dragged |
| 6 | A sound may swell `with` an animated value of the scene, such as `light.key`. Its amplitude is the root of the value, as a light is energy | The music grows when the light arrives, and it still does when somebody moves the light in time | Only numbers with keys in the scene can be followed. Anything else counts as constant |
| 7 | One event may play several notes, each some seconds later (`after`). A stream may say when a movement ends (`until`) | A swell gets a run of notes that lasts exactly as long as the swell | A run knows only the start and the end of the movement, not what happens between |
| 8 | A camera may report events, such as the halls that it passes. A mix with `scales: true` measures distance by what the camera looks at in that moment | The Infinite Cathedral shrinks to a third in one round, and its sound still closes exactly | The levels of two such moments can no longer be compared in metres |
| 9 | A simulation that needs the graphics card gets a voice: a second generator with the same parameters that tells the events without simulating (`simulation.colony-voice`). The sound worker puts it in its place | Sound code never gets the card. The rules of the colony decide by drawn numbers, so many of its events are known without a single body | What only the bodies know, such as where a front really runs, is not heard. The light of the whole colony is an estimate |
| 10 | A film that does not loop goes to silence in its last 0.3 seconds | Something may still ring when the picture stops, and a cut there is a click | A sound cannot be held into the last frame |
| 11 | A scene that plays slower than real time is silent (`silence.ts`). The sound goes after 0.25 seconds and comes back after one quick second, at the place of the picture. A scene that falls behind again within 10 seconds waits twice as long each time, up to 16 seconds | Single slow pictures are common. Following each of them would tear holes into the sound | After a slow moment the picture runs without sound for at least a second |

## Rules of the work

From the approved design: the agent does the work and the person watches.

- A pause stops the agent before its next change. The host refuses the change, whatever the agent does.
- A value that the person set stays. `sound.set` and `sound.write` refuse to change, hide or remove it.
- Only the person keeps a round or takes all of it back. The agent measures, but it cannot hear, so it asks the person to listen.
- A refusal says who paused or holds what, and since when. `sound.state` shows the same, so nothing happens in silence.
- The agent answers every note.
- Sound code that fails its types or does not run is refused or taken back.

These commands (`by: 'person'`) work only from a studio window. The host gives each window a ticket over its own socket, and the ticket ends with that socket. **This is no protection.** It keeps an honest agent from doing by mistake what is the person's to do. A program with a shell can write the files directly. The host cannot prevent that, so it compares and shows it: `conflicts` lists held values that say something else now, and `outside` lists files that changed around the commands.

## What this does not cover

- Nobody has judged the sound but the person who listens. Measurements only say what changed.
- Seen in a test with Node 25.9: file writes, the host's state file, child processes and `fetch` are refused. Windows gives every process a few variables such as the user name, so sound code can read those, but it has no way to send them.
