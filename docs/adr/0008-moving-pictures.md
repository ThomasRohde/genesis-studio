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
| 9 | Outlines, patterns and mirrored lamps come from a kernel of their own that looks for one hit per pixel at a much larger size than the light. The light is then hung on them | An eye forgives a soft shadow, but not a soft edge | 1 to 3 ms, and 32 bytes per pixel |
| 10 | The next picture is prepared while the card still draws the last one, and no more than one waits | Scenes with many parts or a simulation lost up to 20 ms per picture to waiting | One picture of delay |
| 11 | The tree over moving parts keeps its order for eight pictures, and only its bounds follow | Thousands of parts took 14 ms of the processor for each picture | Rays need slightly longer in a tree that is a little old |
| 12 | A scene falls back to the raster preview only in its first seconds, and only if the preview shows much the same | A jump between two looks while a scene plays is worse than a slow picture | A slow card shows some scenes below their speed |
| 13 | Films do not use any of this | A film must not depend on what was drawn before it. The kernel of a film has the same text as before | Two kernels for a scene that is played and rendered |
| 14 | Behind the start page the scene gets 12 pictures a second of 960 pixels, with a budget of a sixtieth of a second each. It rests when the window is not in front, when it is out of view, and 40 seconds after the last touch. The film strip waits until the page is closed, and after each small picture of a scene the card rests five times as long as it worked | The page may stay open all day. It took a laptop card from 67 to 78 °C in 25 seconds, and nobody had asked for anything yet | The scene moves less smoothly there than in the studio, and new small pictures come later |

## What this does not do

- A mirror image has no motion of its own. It is followed like the surface of the mirror, and the quick memory corrects it.
- Smoke says nothing about where it went, so its memory is short.
- A simulation that takes longer than the time it simulates cannot play at its own speed. The studio then shows one frame for each picture, and the scene plays slower. It says so below the picture and stays silent, because sound cannot wait for a picture.
- The raster preview stays for the `light` quality, and for scenes without glass, haze or beams that a card traces too slowly even at the smallest size.
- Clear glass has no outline of its own. What stands behind it is as coarse as the light.
