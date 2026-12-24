/** Sketches to start from. Each one adds one idea to the one before it. */
export interface Example { readonly id: string; readonly name: string; readonly text: string }
const sketch = (id: string, name: string, text: string): Example => ({ id, name, text: `${text.trim()}\n` });

export const EXAMPLES: readonly Example[] = [
  sketch('place', '1. Colour from a place', `
import { uv, vec3 } from 'three/tsl';

// uv() is the place in the picture. x and y go from 0 to 1.
// Put the cursor on a word to see what it does and which WGSL it becomes.
const place = uv();

// Red grows to the right, green grows upwards.
export const colorNode = vec3(place.x, place.y, 0.4);
`),
  sketch('rings', '2. Rings that move', `
import { color, mix, screenSize, sin, time, uv, vec2 } from 'three/tsl';

// Zero in the middle, and as wide as the picture is.
const wide = screenSize.x.div(screenSize.y);
const place = uv().sub(0.5).mul(vec2(wide, 1));

// Hold Alt and drag a number. The picture follows.
const distance = place.length();
const wave = sin(distance.mul(48).sub(time.mul(2.5)));
const fade = distance.mul(1.5).oneMinus().saturate();

export const colorNode = mix(color(0x101418), color(0xffd9a8), wave.mul(0.5).add(0.5).mul(fade));
`),
  sketch('function', '3. A function of your own', `
import { Fn, abs, color, length, max, mix, screenSize, smoothstep, time, uv, vec2 } from 'three/tsl';

// The distance to the rim of a box. It is negative inside.
const box = Fn(([place, half]) => {
  const d = abs(place).sub(half);
  return length(max(d, 0)).add(max(d.x, d.y).min(0));
});

const wide = screenSize.x.div(screenSize.y);
const place = uv().sub(0.5).mul(vec2(wide, 1));

// Two shapes melt into each other when their distances are mixed.
const round = length(place).sub(0.28);
const square = box(place, vec2(0.24));
const shape = mix(round, square, time.mul(0.6).sin().mul(0.5).add(0.5));

const inside = smoothstep(0.004, 0, shape);
const lines = smoothstep(0.35, 0.65, shape.mul(28).sub(time).fract().sub(0.5).abs().mul(2));

export const colorNode = mix(mix(color(0x0d1117), color(0x2c3e50), lines), color(0xf2e6d0), inside);
`),
  sketch('noise', '4. Clouds of noise', `
import { Fn, color, mix, mx_fractal_noise_float, mx_noise_vec3, smoothstep, time, uv, vec3 } from 'three/tsl';

// Noise moves the place at which the next noise is read. Straight clouds start to curl.
const clouds = Fn(() => {
  const place = vec3(uv().mul(3), time.mul(0.12)).toVar();
  place.addAssign(mx_noise_vec3(place.mul(0.8)).mul(0.9));
  place.addAssign(mx_noise_vec3(place.mul(1.7)).mul(0.4));
  return mx_fractal_noise_float(place, 4).mul(0.5).add(0.5);
});

const thick = clouds();
const warm = mix(color(0x0b1026), color(0xd9622b), smoothstep(0.35, 0.65, thick));

export const colorNode = mix(warm, color(0xfff1d6), smoothstep(0.62, 0.85, thick));
`),
  sketch('loop', '5. A loop that bends space', `
import { Fn, Loop, color, float, mix, screenSize, sin, smoothstep, time, uv, vec2 } from 'three/tsl';

export const colorNode = Fn(() => {
  const wide = screenSize.x.div(screenSize.y);
  const place = uv().sub(0.5).mul(vec2(wide, 1)).mul(4.5).toVar('place');

  // Each turn pushes the place sideways along a wave of the other direction.
  Loop(6, ({ i }) => {
    const turn = float(i).add(1);
    const push = sin(place.yx.mul(turn).mul(0.7).add(time.mul(0.35)).add(turn));
    place.addAssign(push.mul(0.8).div(turn));
  });

  // Now simple stripes look like folded silk.
  const silk = sin(place.x.mul(3.5).add(place.y.mul(1.5))).mul(0.5).add(0.5);
  const shine = smoothstep(0.82, 1, silk);
  const cloth = mix(color(0x1b0a2a), color(0xc2456b), silk);
  return mix(cloth, color(0xffe3c7), shine.mul(0.85));
})();
`),
  sketch('surface', '6. Move a surface', `
import { bumpMap, color, mix, mx_fractal_noise_float, normalLocal, positionLocal, smoothstep, time } from 'three/tsl';

export const shape = 'sphere';

// positionNode runs once for each corner of the sphere, before anything is drawn.
const place = positionLocal.mul(1.6).add(time.mul(0.15));
const height = mx_fractal_noise_float(place, 4);

export const positionNode = positionLocal.add(normalLocal.mul(height.mul(0.32)));

// The colour uses the same height. Drag the picture to turn the sphere.
const low = color(0x14323f);
const high = color(0xe8c48a);

export const colorNode = mix(low, high, smoothstep(-0.25, 0.4, height));
export const roughnessNode = smoothstep(0.5, -0.4, height);

// The corners moved, but the light still sees a smooth sphere. This bends it to the new hills.
export const normalNode = bumpMap(height.mul(0.4));
`),
  sketch('metal', '7. Metal with a pattern', `
import { bumpMap, color, float, fract, mix, mx_noise_float, mx_worley_noise_float, positionLocal, smoothstep, time } from 'three/tsl';

export const shape = 'torus';

// Cells with thin seams between them.
const cells = mx_worley_noise_float(positionLocal.mul(5));
const seam = smoothstep(0.05, 0.45, cells);

// Fine lines, a little uneven, like brushed metal.
const uneven = mx_noise_float(positionLocal.mul(4)).mul(0.3);
const brushed = fract(positionLocal.y.mul(40).add(uneven)).sub(0.5).abs();

// Without saturate, some values are below zero, and a power of those is no number.
const sparks = cells.oneMinus().saturate().pow(6);
const glow = time.add(positionLocal.x).sin().mul(0.5).add(0.5);

export const colorNode = mix(color(0xb87333), color(0xf0d9b5), seam);
export const metalnessNode = float(1);
export const roughnessNode = mix(0.5, 0.16, seam).add(brushed.mul(0.12));
export const normalNode = bumpMap(seam.mul(0.05));
export const emissiveNode = color(0xff5a1f).mul(sparks).mul(glow).mul(0.8);
`),
];
export const FRESH = `import { uv, vec3 } from 'three/tsl';

export const colorNode = vec3(uv(), 0.5);
`;
