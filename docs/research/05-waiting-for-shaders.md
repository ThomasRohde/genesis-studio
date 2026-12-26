# Waiting for shaders

Date: 2026-12-26. Status: open, for the time after 1.0.0.

An agent that adds a new generator waits for its next picture. Since 1.0.0 the drawing of such a look has a time limit (`within` of `render.frame` and `render.sheet`). The shaders do not, and now they take the larger part. The answer of both commands says where the time went: `spent: { building, shaders, drawing }`.

## Measured
RTX 4060 laptop, 69 to 72 °C, nobody else on the card, no studio window open, a new browser without stored shaders. Seconds.

| Picture | Scene | Shaders | Drawing |
|---|---|---|---|
| Lighthouse in a storm (sky, sea, five new generators), first picture, 320 x 180, 4 samples | 3.8 | 37.0 | 2.2 |
| The same scene, 1280 x 720, 48 samples, no limit | 0 | 0 | 18.2 |
| The same with the limit of 8 s | 0 | 0 | 8.3, for 22 samples |
| World Engine, first picture, limit of 1.5 s | 14.5 | 15.8 | 2.1 |

In a real round with an open window, the first look at a scene took 35 s, and the next one without a new shader 2 s.

## Why
- The path tracer is one kernel. The text of every finish, implicit shape, traced shape, sky and medium of the scene is part of it. One new or changed generator makes a new text, so all of it is compiled again.
- Several programs compile for one change: the kernel for final pictures in the render page, and in the window the kernel for moving pictures, the outlines and the quick preview. They run at the same time. How much they slow each other down is not measured.
- Not known: how the time divides between Chrome's translation and the driver, and which parts of the kernel cost most.

## Ideas, in the order to try them
1. Measure first: the kernel without each part of the lighthouse, and one program alone against all together.
2. One kernel for the look and the window. The window compiles its kernel anyway as soon as the scene changes, so a look could be drawn there.
3. A kernel for looks with less in it. Films keep theirs, and their pictures stay the same to the last bit.
4. Kernels that are split, one for rays and one for each finish, so that a new finish compiles alone. This is the real cure and the largest change.
5. Begin to compile when a generator is written, before it stands in the scene.
