# Third-party notices

This file covers what the source of this repository takes from others. The packages that `pnpm install` brings are not part of the repository, and each has its own licence.

## Desktop distribution

The Windows package includes a file called `licences/Packages.txt`. It includes the MIT licence and bundled notices from `rolldown` for the matching `@rolldown/binding-win32-x64-msvc` binary. Both packages identify [the same source directory](https://github.com/rolldown/rolldown/tree/v1.5.1/packages/rolldown) at 1.5.1.

## AgX tone curve

`packages/render/src/post.ts` follows "Minimal AgX Implementation" by Benjamin Wrensch (https://iolite-engine.com/blog_posts/minimal_agx_implementation). Its values come from AgX by Troy Sobotka (https://github.com/sobotka/AgX).

```
MIT License

Copyright (c) 2024 Missing Deadlines (Benjamin Wrensch)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Published formulas

These parts follow papers and texts that others published, with their constants.

| Where | What | Source |
|---|---|---|
| `packages/render/src/pathtracer.wgsl.ts` | Scrambled Sobol points, with the hash in `lk` | Brent Burley, "Practical Hash-based Owen Scrambling", JCGT 9(4), 2020, https://jcgt.org/published/0009/04/01/. It names Laine and Karras, 2011, for the hash |
| `packages/render/src/pathtracer.wgsl.ts` | The mixing function `hash_u` | Chris Wellons, hash-prospector, The Unlicense, https://github.com/skeeto/hash-prospector |
| `packages/render/src/pathtracer.wgsl.ts` | Visible normals from a spherical cap | Dupuy and Benyoub, 2023 |
| `packages/render/src/pathtracer.wgsl.ts` | Energy lost between microfacets | After Turquin, 2019. The fit is our own |
| `packages/render/src/post.ts`, `packages/simulation/src/colony.wgsl.ts`, `packages/library/src` | The hashes pcg2d and pcg3d | Mark Jarzynski and Marc Olano, "Hash Functions for GPU Rendering", JCGT 9(3), 2020, https://jcgt.org/published/0009/03/02/ |
| `packages/sdk/src/spectrum.ts` | Fit of the CIE 1931 colour matching functions | Wyman, Sloan and Shirley, 2013 |
| `packages/sdk/src/random.ts` | The generator mulberry32 | Tommy Ettinger |
| `packages/simulation/src/cloud.ts` | Tree over points, built on the GPU | Karras, 2012 |
