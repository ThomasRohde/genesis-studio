/** What the editor can say about WGSL. Sentences are short, because they appear beside the code while a person works. */

export interface Plot {
  /** The curve. `x` takes the place of one argument, `k` holds the others. */
  readonly f: (x: number, k: readonly number[]) => number;
  /** Values for the other arguments when the code does not give numbers. */
  readonly k?: readonly number[];
  /** Which argument moves along the axis. */
  readonly at?: number;
  readonly x?: readonly [number, number];
  readonly y?: readonly [number, number];
  /** The other arguments are places on the same axis as `x`. */
  readonly same?: boolean;
  /** What the graph shows, with x for the place on the axis, when a call with plain numbers would say too little. */
  readonly of?: string;
}
export interface Word {
  readonly name: string;
  readonly kind: 'function' | 'type' | 'keyword' | 'attribute' | 'field';
  /** Forms of a call, or the way it is written. T stands for f32, vec2f, vec3f or vec4f unless a note says otherwise. */
  readonly forms: readonly string[];
  readonly say: string;
  /** What people trip over, or a good use of it. */
  readonly note?: string;
  readonly plot?: Plot;
}

const words = new Map<string, Word>();
const fn = (name: string, forms: string | readonly string[], say: string, note?: string, plot?: Plot): void => { words.set(name, { name, kind: 'function', forms: [forms].flat(), say, ...(note ? { note } : {}), ...(plot ? { plot } : {}) }); };
const one = (name: string, say: string, f: (x: number) => number, x: readonly [number, number], y: readonly [number, number], note?: string): void => fn(name, `${name}(x: T) -> T`, say, note, { f, x, y });
const PI = Math.PI;

// ---------------------------------------------------------------- shape of a number
one('abs', 'Distance from zero: a minus sign disappears.', Math.abs, [-2, 2], [-0.5, 2], 'abs(x) mirrors a pattern, so one half of a shape draws both.');
one('sign', 'Minus one, zero or one, depending on which side of zero the number is.', Math.sign, [-2, 2], [-1.4, 1.4]);
one('floor', 'The whole number below. floor(2.7) is 2 and floor(-0.2) is -1.', Math.floor, [-2, 3], [-2.2, 3], 'floor(p * n) names the cell of a grid. Use fract(p * n) for the place inside that cell.');
one('ceil', 'The whole number above.', Math.ceil, [-2, 3], [-2, 3.2]);
one('round', 'The nearest whole number. A half goes to the even one.', (x) => { const r = Math.round(x); return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r; }, [-2, 3], [-2.2, 3.2]);
one('trunc', 'Cuts off the part behind the point, towards zero.', Math.trunc, [-2, 3], [-2.2, 3.2]);
one('fract', 'Only the part behind the point: x - floor(x). It climbs from 0 to 1 and starts again.', (x) => x - Math.floor(x), [-2, 3], [-0.2, 1.2], 'This is how a shader repeats: fract(x * 5.0) gives five copies of 0 to 1.');
one('saturate', 'Holds a value between 0 and 1.', (x) => Math.min(1, Math.max(0, x)), [-1, 2], [-0.3, 1.3], 'The same as clamp(x, 0.0, 1.0), and usually free on a GPU.');
fn('clamp', 'clamp(x: T, low: T, high: T) -> T', 'Holds a value between two limits.', 'low must not be greater than high.', { f: (x, [a, b]) => Math.min(b, Math.max(a, x)), same: true, k: [0.2, 0.8], x: [-0.5, 1.5], y: [-0.2, 1.2] });
fn('min', 'min(a: T, b: T) -> T', 'The smaller of two values.', 'For distances to shapes, min joins two shapes into one.', { f: (x, [b]) => Math.min(x, b), same: true, k: [0.5], x: [-0.5, 1.5], y: [-0.5, 1.5] });
fn('max', 'max(a: T, b: T) -> T', 'The larger of two values.', 'For distances to shapes, max keeps only what both shapes share. max(x, 0.0) removes negative light.', { f: (x, [b]) => Math.max(x, b), same: true, k: [0.5], x: [-0.5, 1.5], y: [-0.5, 1.5] });
fn('mix', ['mix(a: T, b: T, t: T) -> T', 'mix(a: vecN, b: vecN, t: f32) -> vecN'], 'Blends from a to b. At t = 0 it is a, at t = 1 it is b, and between them a straight line.', 't is not held between 0 and 1. A larger t goes past b.', { f: (t, [a, b]) => a + (b - a) * t, k: [0.2, 0.9], at: 2, x: [-0.2, 1.2], y: [0, 1.1] });
fn('step', 'step(edge: T, x: T) -> T', 'A hard switch: 0 below the edge, 1 from the edge on.', 'The edge comes first. A hard switch gives jagged borders, smoothstep gives soft ones.', { f: (x, [e]) => (x < e ? 0 : 1), same: true, k: [0.5], at: 1, x: [0, 1], y: [-0.2, 1.2] });
fn('smoothstep', 'smoothstep(low: T, high: T, x: T) -> T', 'A soft switch: 0 below low, 1 above high, and an S-shaped slope between.', 'Useful for soft borders. Make the slope about as wide as a pixel and the border looks clean at every size.', { f: (x, [a, b]) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, same: true, k: [0.2, 0.8], at: 2, x: [0, 1], y: [-0.2, 1.2] });
fn('select', ['select(ifFalse: T, ifTrue: T, condition: bool) -> T', 'select(ifFalse: vecN, ifTrue: vecN, condition: vecN<bool>) -> vecN'], 'Picks one of two values. The value for false comes first.', 'Both values are worked out, whichever is picked. WGSL has no a ? b : c, this takes its place.');
fn('fma', 'fma(a: T, b: T, c: T) -> T', 'a * b + c in one step.', 'It may be rounded once instead of twice.');
fn('modf', 'modf(x: T) -> { fract: T, whole: T }', 'Splits a number into the part behind the point and the whole part.', 'Read the results with .fract and .whole.');
fn('frexp', 'frexp(x: T) -> { fract: T, exp: i32 }', 'Splits a number into a fraction and a power of two.');
fn('ldexp', 'ldexp(x: T, exponent: i32) -> T', 'x times two to the power of exponent.');
fn('quantizeToF16', 'quantizeToF16(x: T) -> T', 'Rounds to the precision of a 16-bit float, about three digits.');

// ---------------------------------------------------------------- powers
fn('pow', 'pow(x: T, power: T) -> T', 'x to a power. Between 0 and 1, a power above 1 pushes values down and a power below 1 lifts them.', 'x must not be negative. pow(colour, vec3f(1.0 / 2.2)) turns linear light into screen brightness.', { f: (x, [p]) => (x < 0 ? NaN : x ** p), k: [2.2], x: [0, 1], y: [0, 1.05] });
one('sqrt', 'Square root.', Math.sqrt, [0, 2], [0, 1.6], 'x must not be negative. max(x, 0.0) inside protects against tiny rounding errors.');
one('inverseSqrt', 'One divided by the square root.', (x) => 1 / Math.sqrt(x), [0.05, 3], [0, 4]);
one('exp', 'e to the power of x. It grows faster and faster, and for negative x it fades towards 0.', Math.exp, [-3, 1.5], [0, 4.5], 'exp(-d * k) is the natural fade of light in fog, with k as the density.');
one('exp2', 'Two to the power of x. Each step of 1 doubles it, like one stop on a camera.', (x) => 2 ** x, [-3, 2], [0, 4]);
one('log', 'The natural logarithm, the reverse of exp.', Math.log, [0.02, 4], [-3, 1.6], 'x must be greater than 0.');
one('log2', 'How often 2 must be multiplied to reach x. The reverse of exp2.', Math.log2, [0.02, 4], [-3, 2.2], 'x must be greater than 0. floor(log2(size)) finds the level in a structure that repeats at every doubling.');

// ---------------------------------------------------------------- angles
one('sin', 'A wave between -1 and 1. One full wave is 2 pi long, about 6.283.', Math.sin, [-PI, 3 * PI], [-1.3, 1.3], 'Angles are in radians. 0.5 + 0.5 * sin(x) moves the wave into 0 to 1.');
one('cos', 'The same wave as sin, a quarter turn earlier. It starts at 1.', Math.cos, [-PI, 3 * PI], [-1.3, 1.3], 'vec2f(cos(a), sin(a)) is the point at angle a on a circle.');
one('tan', 'sin divided by cos. It runs off to infinity at every quarter turn.', (x) => (Math.abs(Math.cos(x)) < 0.02 ? NaN : Math.tan(x)), [-PI / 2, PI / 2], [-4, 4]);
one('asin', 'The angle whose sine is x, from -1.57 to 1.57.', Math.asin, [-1, 1], [-1.7, 1.7], 'x must lie between -1 and 1.');
one('acos', 'The angle whose cosine is x, from 0 to 3.14.', Math.acos, [-1, 1], [-0.2, 3.3], 'x must lie between -1 and 1. acos(dot(a, b)) is the angle between two unit vectors.');
one('atan', 'The angle whose tangent is x.', Math.atan, [-6, 6], [-1.7, 1.7], 'It cannot tell opposite directions apart. atan2(y, x) can.');
fn('atan2', 'atan2(y: T, x: T) -> T', 'The angle of the point (x, y) seen from the centre, from -3.14 to 3.14.', 'y comes first. The angle jumps on the left side, where 3.14 meets -3.14. GLSL calls this atan(y, x).', { f: (y, [x]) => Math.atan2(y, x), k: [1], x: [-6, 6], y: [-1.7, 1.7] });
one('sinh', 'Hyperbolic sine.', Math.sinh, [-2, 2], [-4, 4]); one('cosh', 'Hyperbolic cosine, the curve of a hanging chain.', Math.cosh, [-2, 2], [0, 4]);
one('tanh', 'An S curve that flattens at -1 and 1.', Math.tanh, [-3, 3], [-1.3, 1.3], 'A soft limit: large values approach 1 and never pass it.');
one('asinh', 'The reverse of sinh.', Math.asinh, [-3, 3], [-2, 2]); one('acosh', 'The reverse of cosh, for x from 1.', Math.acosh, [1, 5], [-0.2, 2.5]); one('atanh', 'The reverse of tanh, for x between -1 and 1.', Math.atanh, [-0.99, 0.99], [-3, 3]);
one('radians', 'Turns degrees into radians.', (x) => (x * PI) / 180, [0, 360], [0, 6.5]); one('degrees', 'Turns radians into degrees.', (x) => (x * 180) / PI, [0, 6.3], [0, 370]);

// ---------------------------------------------------------------- vectors
fn('length', 'length(v: vecN) -> f32', 'How long a vector is.', 'length(p) - r is the distance to a ball of radius r. Every circle in a shader starts here.', { f: (x) => Math.hypot(x, 0.4), of: 'length(vec2f(x, 0.4))', x: [-1, 1], y: [0, 1.2] });
fn('distance', 'distance(a: vecN, b: vecN) -> f32', 'How far two points are apart: length(a - b).');
fn('dot', 'dot(a: vecN, b: vecN) -> f32', 'Multiplies part by part and adds up. For unit vectors: 1 in the same direction, 0 at a right angle, -1 opposite.', 'max(dot(normal, light), 0.0) is the brightness of a matt surface. dot(v, v) is the length squared, without a square root.', { f: Math.cos, of: 'dot of two unit vectors, x radians apart', x: [0, PI], y: [-1.2, 1.2] });
fn('cross', 'cross(a: vec3f, b: vec3f) -> vec3f', 'A vector at a right angle to both. Its length is the area that they span.', 'The order matters: cross(b, a) points the other way.');
fn('normalize', 'normalize(v: vecN) -> vecN', 'The same direction with length 1.', 'A vector of length 0 has no direction, and the result is then not a number.');
fn('reflect', 'reflect(ray: vecN, normal: vecN) -> vecN', 'The direction after a mirror. ray points towards the surface.', 'The normal must have length 1.');
fn('refract', 'refract(ray: vecN, normal: vecN, ratio: f32) -> vecN', 'The direction inside glass or water. ratio is the index outside divided by the index inside, 1.0 / 1.5 for glass.', 'It gives a zero vector when all light is reflected.');
fn('faceForward', 'faceForward(n: vecN, ray: vecN, reference: vecN) -> vecN', 'Turns a normal so that it points against the ray.');
fn('all', 'all(v: vecN<bool>) -> bool', 'True when every part is true.', 'Comparing vectors gives one answer per part: all(p < limit).');
fn('any', 'any(v: vecN<bool>) -> bool', 'True when at least one part is true.');
fn('transpose', 'transpose(m: matCxR) -> matRxC', 'Swaps rows and columns. For a pure rotation this is the reverse rotation.');
fn('determinant', 'determinant(m: matNxN) -> f32', 'How much a matrix enlarges a volume. 0 means that it flattens it, negative means that it mirrors it.');

// ---------------------------------------------------------------- change across the picture
const slope = 'Works only in fragment shaders, and not inside branches that differ from pixel to pixel.';
fn('dpdx', 'dpdx(v: T) -> T', 'How much a value changes from this pixel to the one beside it.', slope); fn('dpdy', 'dpdy(v: T) -> T', 'How much a value changes from this pixel to the one below it.', slope);
fn('fwidth', 'fwidth(v: T) -> T', 'How much a value changes across one pixel, in both directions together.', `smoothstep(-w, w, d) with w = fwidth(d) draws a border one pixel soft. ${slope}`);
for (const [name, more] of [['dpdxCoarse', 'x'], ['dpdyCoarse', 'y'], ['dpdxFine', 'x'], ['dpdyFine', 'y'], ['fwidthCoarse', ''], ['fwidthFine', '']]) fn(name, `${name}(v: T) -> T`, more ? `Like dpd${more}, with a stated precision.` : 'Like fwidth, with a stated precision.', slope);

// ---------------------------------------------------------------- textures
fn('textureSample', ['textureSample(t: texture_2d<f32>, s: sampler, uv: vec2f) -> vec4f', 'textureSample(t: texture_3d<f32>, s: sampler, uvw: vec3f) -> vec4f'], 'Reads a colour from a texture, smoothed between its pixels. uv runs from 0 to 1.', `${slope} Elsewhere use textureSampleLevel.`);
fn('textureSampleLevel', 'textureSampleLevel(t, s: sampler, uv, level: f32) -> vec4f', 'Reads a colour from a chosen level of detail. 0 is the full size.', 'It works in every kind of shader.');
fn('textureSampleBias', 'textureSampleBias(t, s: sampler, uv, bias: f32) -> vec4f', 'Like textureSample, but sharper or softer by some levels.', slope);
fn('textureSampleGrad', 'textureSampleGrad(t, s: sampler, uv, ddx, ddy) -> vec4f', 'Like textureSample, with the size of the pixel given by you.');
fn('textureSampleCompare', 'textureSampleCompare(t: texture_depth_2d, s: sampler_comparison, uv: vec2f, depth: f32) -> f32', 'Compares a depth with a shadow map. 1 is lit, 0 is in shadow.', slope);
fn('textureSampleCompareLevel', 'textureSampleCompareLevel(t: texture_depth_2d, s: sampler_comparison, uv: vec2f, depth: f32) -> f32', 'Like textureSampleCompare at level 0, in every kind of shader.');
fn('textureSampleBaseClampToEdge', 'textureSampleBaseClampToEdge(t, s: sampler, uv: vec2f) -> vec4f', 'Reads level 0 and never past the border.');
fn('textureLoad', ['textureLoad(t: texture_2d<f32>, pixel: vec2i, level: i32) -> vec4f', 'textureLoad(t: texture_storage_2d, pixel: vec2i) -> vec4f'], 'Reads exactly one pixel. Coordinates are whole numbers and count from 0.');
fn('textureStore', 'textureStore(t: texture_storage_2d<format, write>, pixel: vec2i, value: vec4f)', 'Writes one pixel of a storage texture.', 'The value always has four parts, even when the format has fewer.');
fn('textureDimensions', 'textureDimensions(t) -> vec2u or vec3u', 'The size of a texture in pixels.', 'The result is a vector of u32. Write vec2f(textureDimensions(t)) to calculate with it.');
fn('textureGather', 'textureGather(part: i32, t, s: sampler, uv: vec2f) -> vec4f', 'One part, such as red, of the four pixels around a point.'); fn('textureGatherCompare', 'textureGatherCompare(t: texture_depth_2d, s: sampler_comparison, uv: vec2f, depth: f32) -> vec4f', 'Four shadow comparisons at once.');
fn('textureNumLevels', 'textureNumLevels(t) -> u32', 'How many levels of detail a texture has.'); fn('textureNumLayers', 'textureNumLayers(t) -> u32', 'How many layers an array texture has.'); fn('textureNumSamples', 'textureNumSamples(t) -> u32', 'How many samples each pixel of a multisampled texture has.');

// ---------------------------------------------------------------- memory shared between threads
const atomic = 'Many threads run at once. An atomic step cannot be interrupted, so no change gets lost.';
fn('atomicLoad', 'atomicLoad(p: ptr<storage, atomic<u32>, read_write>) -> u32', 'Reads an atomic value.', atomic); fn('atomicStore', 'atomicStore(p, value: u32)', 'Writes an atomic value.', atomic);
fn('atomicAdd', 'atomicAdd(p, value: u32) -> u32', 'Adds, and gives back the value from before.', `atomicAdd(&count, 1u) hands every thread its own free place in a list. ${atomic}`);
for (const [n, say] of [['Sub', 'Subtracts'], ['Max', 'Keeps the larger value'], ['Min', 'Keeps the smaller value'], ['And', 'Combines the bits with and'], ['Or', 'Combines the bits with or'], ['Xor', 'Combines the bits with exclusive or'], ['Exchange', 'Puts a new value in']]) fn(`atomic${n}`, `atomic${n}(p, value: u32) -> u32`, `${say}, and gives back the value from before.`, atomic);
fn('atomicCompareExchangeWeak', 'atomicCompareExchangeWeak(p, expected: u32, value: u32) -> { old_value, exchanged }', 'Writes only if the old value is the expected one.', 'It may fail without a reason, so it belongs in a loop.');
fn('workgroupBarrier', 'workgroupBarrier()', 'Every thread of the workgroup waits here until all have arrived. Shared workgroup memory is then up to date.'); fn('storageBarrier', 'storageBarrier()', 'Like workgroupBarrier, for storage buffers.'); fn('textureBarrier', 'textureBarrier()', 'Like workgroupBarrier, for storage textures.');
fn('workgroupUniformLoad', 'workgroupUniformLoad(p: ptr<workgroup, T>) -> T', 'Waits for the whole workgroup and gives every thread the same value.');
fn('arrayLength', 'arrayLength(p: ptr<storage, array<T>>) -> u32', 'How many elements a storage buffer holds.', 'Give it the address: arrayLength(&items).');

// ---------------------------------------------------------------- bits
fn('bitcast', 'bitcast<T>(x) -> T', 'Reads the same 32 bits as another type. Nothing is converted.', 'bitcast<u32>(1.0) is 1065353216. For a normal conversion write u32(x).');
fn('countOneBits', 'countOneBits(x: u32) -> u32', 'How many bits are 1.'); fn('countLeadingZeros', 'countLeadingZeros(x: u32) -> u32', 'How many zeros stand before the first 1 bit.'); fn('countTrailingZeros', 'countTrailingZeros(x: u32) -> u32', 'How many zeros stand behind the last 1 bit.');
fn('firstLeadingBit', 'firstLeadingBit(x: u32) -> u32', 'Position of the highest 1 bit.', 'For a whole number this is floor(log2(x)).'); fn('firstTrailingBit', 'firstTrailingBit(x: u32) -> u32', 'Position of the lowest 1 bit.'); fn('reverseBits', 'reverseBits(x: u32) -> u32', 'Turns the order of all 32 bits around.', 'f32(reverseBits(i)) / 4294967296.0 is an evenly spread series of points.');
fn('extractBits', 'extractBits(x: u32, offset: u32, count: u32) -> u32', 'Reads some bits out of the middle.'); fn('insertBits', 'insertBits(x: u32, bits: u32, offset: u32, count: u32) -> u32', 'Replaces some bits in the middle.');
for (const [n, say] of [['4x8unorm', 'four numbers from 0 to 1 with 8 bits each'], ['4x8snorm', 'four numbers from -1 to 1 with 8 bits each'], ['2x16unorm', 'two numbers from 0 to 1 with 16 bits each'], ['2x16snorm', 'two numbers from -1 to 1 with 16 bits each'], ['2x16float', 'two 16-bit floats']]) { const v = n.startsWith('4') ? 'vec4f' : 'vec2f'; fn(`pack${n}`, `pack${n}(v: ${v}) -> u32`, `Packs ${say} into one u32.`, 'It makes buffers smaller.'); fn(`unpack${n}`, `unpack${n}(x: u32) -> ${v}`, `Unpacks ${say} from one u32.`); }

// ---------------------------------------------------------------- types
const type = (name: string, form: string, say: string, note?: string): void => { words.set(name, { name, kind: 'type', forms: [form], say, ...(note ? { note } : {}) }); };
type('f32', 'f32(x)', 'A number with a point, 32 bits, about seven digits.', 'WGSL never converts between number types by itself. f32(i) turns a whole number into one with a point.');
type('f16', 'f16(x)', 'A number with a point in 16 bits. Smaller and faster, about three digits.', 'Needs enable f16; at the top and hardware that has it.');
type('i32', 'i32(x)', 'A whole number, also negative. i32(2.9) is 2.', 'Division cuts off: 5 / 2 is 2.'); type('u32', 'u32(x)', 'A whole number from 0. Written with a u: 3u.', '0u - 1u does not give -1 but the largest number, 4294967295.'); type('bool', 'bool(x)', 'true or false.', 'Conditions need a bool. if (count) is not allowed, if (count > 0) is.');
for (const n of [2, 3, 4]) {
  const parts = 'xyzw'.slice(0, n).split(''), use = { 2: 'a point in the picture or a size', 3: 'a point in space, a direction or a colour', 4: 'a colour with opacity, or four values at once' }[n];
  type(`vec${n}f`, `vec${n}f(${parts.join(', ')})`, `${n} numbers together: ${use}. Read them with ${parts.map((p) => `.${p}`).join(' ')}${n > 2 ? ` or ${'rgba'.slice(0, n).split('').map((p) => `.${p}`).join(' ')}` : ''}.`, `vec${n}f(0.5) fills every part with 0.5. .${n === 2 ? 'yx' : 'zyx'} reads the parts in another order. Calculations work on every part at once.`);
  type(`vec${n}i`, `vec${n}i(${parts.join(', ')})`, `${n} whole numbers together.`); type(`vec${n}u`, `vec${n}u(${parts.join(', ')})`, `${n} whole numbers from 0 together.`); type(`vec${n}`, `vec${n}<T>`, `${n} values of one type together.`, `vec${n}f is the short form of vec${n}<f32>.`);
  for (const r of [2, 3, 4]) type(`mat${n}x${r}f`, `mat${n}x${r}f(${Array.from({ length: n }, (_, i) => `column${i + 1}`).join(', ')})`, `A matrix with ${n} columns and ${r} rows. matrix * vector rotates, scales or skews.`, 'It is filled column by column, not row by row.');
}
type('array', 'array<T, count>', 'A row of values of one type. items[0] is the first.', 'Without a count it takes the whole buffer, and only as the last thing in a storage buffer.');
type('atomic', 'atomic<u32>', 'A number that many threads can change at the same time without losing a change.', 'Only the atomic functions can read and write it.');
type('ptr', 'ptr<space, T>', 'The address of a value instead of a copy. The function can change what it points to.', '&x takes the address of x, and *p is the value behind the pointer p. In (*s).base the brackets are needed.');
type('sampler', 'sampler', 'How a texture is read: smooth or hard, repeated or held at the border.'); type('sampler_comparison', 'sampler_comparison', 'A sampler that compares depths, for shadows.');
type('texture_2d', 'texture_2d<f32>', 'A picture on the GPU. Read it with textureSample or textureLoad.'); type('texture_3d', 'texture_3d<f32>', 'A block of values in three dimensions.'); type('texture_storage_2d', 'texture_storage_2d<format, access>', 'A picture that a compute shader can write.'); type('texture_storage_3d', 'texture_storage_3d<format, access>', 'A block that a compute shader can write.'); type('texture_depth_2d', 'texture_depth_2d', 'A picture of depths, for shadows.');

// ---------------------------------------------------------------- language
const key = (name: string, form: string, say: string, note?: string): void => { words.set(name, { name, kind: 'keyword', forms: [form], say, ...(note ? { note } : {}) }); };
key('let', 'let name = value;', 'Names a value once. It cannot change afterwards.', 'This is the normal choice. The type comes from the value. Use var when it has to change.');
key('var', ['var name = value;'][0], 'A variable that can change, with += or a new value.', 'Outside of functions it needs a place: var<private> per thread, var<workgroup> shared by a workgroup, var<uniform> and var<storage> from outside.');
key('const', 'const name = value;', 'A value that is known before the shader runs.', 'The compiler puts it straight into the code. For a value that depends on the pixel use let.');
key('override', 'override name = value;', 'A constant that JavaScript can set when it builds the pipeline.'); key('alias', 'alias Name = type;', 'A second name for a type.');
key('fn', 'fn name(a: f32) -> f32 { return a; }', 'A function. The type behind the arrow is what it gives back.', 'A function cannot call itself, not even through another one.');
key('return', 'return value;', 'Ends the function and gives back a value.'); key('struct', 'struct Name { a: f32, b: vec3f }', 'Several named values as one type. Read them with a dot.', 'In buffers a vec3f takes the room of four numbers.');
key('if', 'if (condition) { … } else { … }', 'Runs the block only when the condition is true.', 'Braces are always needed. Neighbouring pixels that take different ways can cost the time of both.'); key('else', 'if (condition) { … } else { … }', 'Runs when the condition before it was false.');
key('for', 'for (var i = 0; i < 8; i++) { … }', 'Repeats a block and counts.', 'The number of steps is the price of a shader. Each pixel pays it.'); key('while', 'while (condition) { … }', 'Repeats a block as long as the condition is true.', 'Make sure that it ends. The GPU cannot be interrupted.'); key('loop', 'loop { … if (done) { break; } }', 'Repeats until a break.');
key('break', 'break;', 'Leaves the loop.'); key('continue', 'continue;', 'Goes on with the next round of the loop.'); key('continuing', 'continuing { … }', 'The part of a loop that runs after every round.');
key('switch', 'switch n { case 0: { … } default: { … } }', 'Picks a block by a whole number.', 'There is no fall-through, and default is required.'); key('case', 'case 1, 2: { … }', 'A block of a switch, for one or more numbers.'); key('default', 'default: { … }', 'The block of a switch for every other number.');
key('discard', 'discard;', 'Throws this pixel away. Fragment shaders only.'); key('true', 'true', 'The bool that says yes.'); key('false', 'false', 'The bool that says no.');
key('enable', 'enable f16;', 'Turns on an extension. It stands at the top.'); key('requires', 'requires name;', 'Says that the shader needs a language feature.'); key('diagnostic', 'diagnostic(off, rule);', 'Changes how strict the compiler is.'); key('const_assert', 'const_assert condition;', 'Stops the compiler when a condition does not hold.');
key('uniform', 'var<uniform> u: Settings;', 'Small settings from JavaScript, the same for every thread. They can only be read.'); key('storage', 'var<storage, read_write> items: array<T>;', 'A large buffer from JavaScript.', 'Without read_write it can only be read.');
key('private', 'var<private> x: f32;', 'A variable that every function can see. Each thread has its own.'); key('workgroup', 'var<workgroup> x: array<f32, 64>;', 'Fast memory that the threads of one workgroup share.'); key('function', 'ptr<function, T>', 'Memory inside a function.'); key('read_write', 'var<storage, read_write>', 'The buffer can be read and changed.'); key('read', 'var<storage, read>', 'The buffer can only be read.'); key('write', 'texture_storage_2d<format, write>', 'The texture can only be written.');
const attribute = (name: string, form: string, say: string, note?: string): void => { words.set(`@${name}`, { name: `@${name}`, kind: 'attribute', forms: [form], say, ...(note ? { note } : {}) }); };
attribute('compute', '@compute @workgroup_size(64) fn main(…)', 'The start of a compute shader. It runs for a number of threads and writes to buffers or textures.'); attribute('fragment', '@fragment fn main(…) -> @location(0) vec4f', 'The start of a fragment shader. It runs once per pixel and gives back a colour.'); attribute('vertex', '@vertex fn main(…) -> @builtin(position) vec4f', 'The start of a vertex shader. It runs once per corner and gives back its place on the screen.');
attribute('workgroup_size', '@workgroup_size(8, 8)', 'How many threads run together as one group.', 'The program starts groups, not threads. For 1024 things with a size of 64 it starts 16 groups.');
attribute('group', '@group(0) @binding(1)', 'Which bind group a buffer or texture comes from. JavaScript fills it.'); attribute('binding', '@group(0) @binding(1)', 'The number of the place inside the bind group. It must match the number in JavaScript.');
attribute('builtin', '@builtin(position)', 'A value that the GPU itself provides, such as the pixel, the corner or the number of the thread.'); attribute('location', '@location(0)', 'A numbered place that hands values from one stage to the next.'); attribute('interpolate', '@interpolate(flat)', 'How a value is spread between the corners of a triangle.');
attribute('align', '@align(16)', 'Where a member may start in memory.'); attribute('size', '@size(16)', 'How much room a member takes in memory.'); attribute('must_use', '@must_use', 'The result of this function must be used.'); attribute('invariant', '@invariant', 'The position is worked out the same way in every shader.'); attribute('id', '@id(1)', 'The number of an override.'); attribute('diagnostic', '@diagnostic(off, rule)', 'Changes how strict the compiler is for this function.'); attribute('blend_src', '@blend_src(0)', 'Which of two blend sources an output is.');
for (const [n, say] of [['position', 'In a vertex shader the place on the screen, in a fragment shader the pixel.'], ['vertex_index', 'The number of the corner.'], ['instance_index', 'The number of the copy.'], ['front_facing', 'Whether the front of the triangle is seen.'], ['frag_depth', 'The depth of this pixel.'], ['sample_index', 'The number of the sample inside the pixel.'], ['sample_mask', 'Which samples of the pixel are covered.'], ['global_invocation_id', 'The number of this thread among all threads, in up to three directions.'], ['local_invocation_id', 'The number of this thread inside its workgroup.'], ['local_invocation_index', 'The same as local_invocation_id, as one number.'], ['workgroup_id', 'The number of the workgroup.'], ['num_workgroups', 'How many workgroups were started.']]) words.set(n, { name: n, kind: 'keyword', forms: [`@builtin(${n})`], say });

// ---------------------------------------------------------------- the studio's own contract
/** Members of Surface, the one struct that a finish may change. */
export const SURFACE: Readonly<Record<string, string>> = {
  p: 'The point on the surface, in the space of the object. Patterns that use it stick to the object.', n: 'The normal of the shape itself, length 1. It tells flat tops from bevels and walls.',
  shade_n: 'The normal that light uses. Bend it a little and the surface looks engraved.', tangent: 'The direction of the brushing. Highlights stretch across it. It only matters when anisotropy is above 0.',
  base: 'The colour. For metals this is what they reflect.', roughness: 'From 0, a mirror, to 1, chalk.', anisotropy: 'How far highlights stretch, from 0 to 1. Brushed metal has a lot.',
  film: 'Thickness of an oxide or oil film in nanometres. It gives the colours of a soap bubble. 0 is none.', coat: 'A layer of clear lacquer on top, from 0 to 1.',
  footprint: 'The size of a pixel on the surface. Hide detail that is finer than this, or it flickers.', seed: 'A random number for each object, from 0 to 1.', data: 'Four values from the simulation or the traced shape.', emission: 'Light that the surface gives off by itself.',
  sky: 'How much of the sky shows through, from 0 to 1. Let it grow with the distance, and the ground dissolves into the horizon.',
};

export const word = (name: string): Word | undefined => words.get(name);
export const allWords = (): readonly Word[] => [...words.values()];
/** Names from GLSL and HLSL, and how WGSL writes them. */
export const FOREIGN: Readonly<Record<string, string>> = {
  float: 'f32', int: 'i32', uint: 'u32', double: 'f32', half: 'f16', float2: 'vec2f', float3: 'vec3f', float4: 'vec4f', int2: 'vec2i', int3: 'vec3i', int4: 'vec4i', uint2: 'vec2u', uint3: 'vec3u', uint4: 'vec4u',
  ivec2: 'vec2i', ivec3: 'vec3i', ivec4: 'vec4i', uvec2: 'vec2u', uvec3: 'vec3u', uvec4: 'vec4u', mat2: 'mat2x2f', mat3: 'mat3x3f', mat4: 'mat4x4f', float2x2: 'mat2x2f', float3x3: 'mat3x3f', float4x4: 'mat4x4f',
  frac: 'fract', lerp: 'mix', atan2f: 'atan2', rsqrt: 'inverseSqrt', inversesqrt: 'inverseSqrt', dFdx: 'dpdx', dFdy: 'dpdy', ddx: 'dpdx', ddy: 'dpdy', texture: 'textureSample', texture2D: 'textureSample', texelFetch: 'textureLoad', imageStore: 'textureStore', imageLoad: 'textureLoad', faceforward: 'faceForward', powf: 'pow', fabs: 'abs', fmin: 'min', fmax: 'max', floatBitsToUint: 'bitcast<u32>', asuint: 'bitcast<u32>', asfloat: 'bitcast<f32>', uintBitsToFloat: 'bitcast<f32>', roundEven: 'round',
};
