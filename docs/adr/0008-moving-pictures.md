# ADR 0008: A scene plays with the light of the finished film

Date: 2026-12-25. Status: accepted by the architecture owner.

A scene that plays used to show either one path per pixel, which is a storm of dots, or the raster preview, in which glass is grey and copper is dull. Both looked like another program than the picture at rest. A person judges motion while it plays, so this was the weakest place of the studio.

| # | Decision | Why | What it costs |
|---|---|---|---|
| 1 | A moving picture has one path per pixel at a part of the size, and light is kept from picture to picture on the surface that it lies on | Thirty pictures together have thirty paths per pixel, and a person looks at them for longer than at one | Two buffers per pixel of the traced size, and filters that take 5 to 12 ms on the laptop card |
| 2 | Light is divided by the colour of the surface before it is smoothed, and multiplied after it | Texture stays sharp however strongly the light is smoothed | None |
| 3 | A second, quick memory bounds what the slow one may keep | Shadows and reflections move, although the surface under them does not | A little noise remains where light changes quickly |
| 4 | Mirrors and glass are not smoothed. They get two or four paths instead | They show other things, and smoothing along the mirror smears these | More time where a mirror fills the picture |
| 5 | Clouds and haze have a memory of their own | They hang in front of a surface and move in another way | A scene with a volume asks its volumes first, in a turn of its own |
| 6 | The full size comes from all pictures so far, because each one samples another place inside its pixels | A window of 1920 pixels is too much for one picture in 40 ms | Edges are soft for some pictures after a cut |
| 7 | One class, `LivePicture` in `runtime`, decides how to draw, at which size and when to stop | The studio and a saved web page show the same | |
| 8 | At rest the picture stops when fewer than one in a thousand pixels still changes, and after 256 samples at the latest | The card was busy for minutes without a visible gain | Who wants more can ask for it |
| 9 | Films do not use any of this | A film must not depend on what was drawn before it. The kernel of a film has the same text as before | Two kernels for a scene that is played and rendered |

## What this does not do

- A mirror image has no motion of its own. It is followed like the surface of the mirror, and the quick memory corrects it.
- Smoke says nothing about where it went, so its memory is short.
- A simulation that takes longer than the time it simulates cannot play at its own speed. The studio then shows one frame for each picture, and the scene plays slower. It says so below the picture and stays silent, because sound cannot wait for a picture.
- The raster preview stays for the `light` quality, and for scenes of meshes that a card traces too slowly even at the smallest size.
