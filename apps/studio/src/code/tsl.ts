import { word, type Plot, type Word } from './words.ts';

/** What the editor can say about TSL, the shader language inside of three.js. What a function shares with WGSL is told once, in `words.ts`. */
const words = new Map<string, Word>();
const add = (kind: Word['kind']) => (name: string, forms: string | readonly string[], say: string, note?: string, plot?: Plot): void => { words.set(name, { name, kind, forms: [forms].flat(), say, ...(note ? { note } : {}), ...(plot ? { plot } : {}) }); };
const fn = add('function'), value = add('field'), type = add('type'), slot = add('attribute');

// ---------------------------------------------------------------- functions and flow
fn('Fn', 'Fn(([a, b]) => { …; return result; })', 'Makes a function for the shader. JavaScript runs its body once, while the shader is being built, and TSL writes down what it did.', 'Call the result like any function. Use Fn as soon as you need variables, If or Loop, because these need a place where statements can stand.');
fn('If', 'If(condition, () => { … }).ElseIf(condition, () => { … }).Else(() => { … })', 'Decides for each point while the shader runs.', 'A JavaScript if decides only once, while the shader is being built. That is useful for options and wrong for anything that differs from point to point.');
fn('Loop', ['Loop(count, ({ i }) => { … })', "Loop({ start: 0, end: 8, type: 'int', condition: '<' }, ({ i }) => { … })"], 'Repeats its body in the shader. i is a whole number and a node, so write float(i) before you compute with fractions.', 'A JavaScript for loop also works. It writes the body several times into the shader, which suits a small fixed count.');
fn('Break', 'Break()', 'Leaves the loop around it.'); fn('Continue', 'Continue()', 'Goes on with the next turn of the loop.'); fn('Return', 'Return()', 'Leaves the function.');
fn('Discard', 'Discard(condition)', 'Draws nothing at this point, so what lies behind it shows.');
fn('Switch', 'Switch(value).Case(0, () => { … }).Default(() => { … })', 'Chooses one of several blocks by a whole number.');
fn('select', ['select(condition, a, b)', 'condition.select(a, b)'], 'Takes a where the condition holds, and b elsewhere. It is the ? : of a shader.', 'The order differs from WGSL. There select(b, a, condition) has the condition last.');
fn('toVar', 'x.toVar()', 'Puts the value into a variable of the shader, so that you can change it later with assign or addAssign.', "It needs a place for statements, so use it inside of Fn. toVar('name') gives the variable a name that you find again in the WGSL.");
fn('toConst', 'x.toConst()', 'Computes the value once and gives it a name in the shader. In WGSL it becomes a let.');
fn('assign', 'variable.assign(x)', 'Gives a variable a new value.', 'The = of JavaScript only changes which node the name stands for. The shader never sees it.');
fn('toVarying', 'x.toVarying()', 'Computes the value at each corner of the surface and blends it between them.', 'This is much cheaper than computing for each point, and good enough for everything that changes slowly.');
fn('varying', 'varying(x)', 'Computes the value at each corner of the surface and blends it between them.');
fn('uniform', 'uniform(1.5)', 'A number that comes from JavaScript. You can change its .value for each picture without building the shader again.');
fn('attribute', "attribute('name', 'vec3')", 'A value that is stored with each corner of the geometry.');
fn('wgslFn', 'wgslFn(`fn name(a: f32) -> f32 { … }`)', 'Uses a function that is written in WGSL.', 'Call it with the names of its parameters: f({ a: x }).');
fn('property', "property('float', 'name')", 'A variable of the whole shader that several functions can use.');

// ---------------------------------------------------------------- arithmetic
const op = (name: string, sign: string, say: string, note?: string): void => fn(name, `a.${name}(b)`, say, note ?? `In WGSL this is a ${sign} b. JavaScript has no way to give ${sign} a new meaning, so TSL uses a method.`);
op('add', '+', 'Adds.'); op('sub', '-', 'Subtracts b from a.'); op('mul', '*', 'Multiplies. Two vectors are multiplied part by part.'); op('div', '/', 'Divides a by b.');
fn('mod', ['a.mod(b)', 'mod(a, b)'], 'What is left after dividing: a - b * floor(a / b). It counts from 0 up to b and starts again.', 'It also works below zero. The % of WGSL does not: there, the result takes the sign of a.', { f: (x, [b]) => x - b * Math.floor(x / b), k: [1], x: [-2, 3], y: [-0.2, 1.2] });
for (const [name, sign, say] of [['addAssign', '+=', 'Adds to a variable.'], ['subAssign', '-=', 'Subtracts from a variable.'], ['mulAssign', '*=', 'Multiplies a variable.'], ['divAssign', '/=', 'Divides a variable.']] as const) op(name, sign, say, `In WGSL this is a ${sign} b. The left side has to be a variable that toVar() made.`);
op('equal', '==', 'True where both are equal.'); op('notEqual', '!=', 'True where they differ.'); op('lessThan', '<', 'True where a is smaller than b.'); op('greaterThan', '>', 'True where a is larger than b.'); op('lessThanEqual', '<=', 'True where a is not larger than b.'); op('greaterThanEqual', '>=', 'True where a is not smaller than b.');
op('and', '&&', 'True where both are true.'); op('or', '||', 'True where at least one is true.'); fn('not', 'a.not()', 'Turns true into false and false into true.');
fn('negate', 'x.negate()', 'Changes the sign.', 'In WGSL this is -x.', { f: (x) => -x, x: [-1, 1], y: [-1, 1] });
fn('oneMinus', 'x.oneMinus()', 'One minus the value. It turns a mask around.', undefined, { f: (x) => 1 - x, x: [-0.2, 1.2], y: [-0.2, 1.2] });
fn('reciprocal', 'x.reciprocal()', 'One divided by the value.', undefined, { f: (x) => 1 / x, x: [0.1, 4], y: [0, 5] });
fn('saturate', ['x.saturate()', 'saturate(x)'], 'Keeps the value between 0 and 1.', undefined, { f: (x) => Math.min(1, Math.max(0, x)), x: [-1, 2], y: [-0.2, 1.2] });
fn('pow2', 'x.pow2()', 'The value times itself.', undefined, { f: (x) => x * x, x: [-2, 2], y: [-0.2, 4] });
fn('pow3', 'x.pow3()', 'The value times itself twice.', undefined, { f: (x) => x ** 3, x: [-1.5, 1.5], y: [-3, 3] });
fn('remap', ['remap(x, from, to, low, high)', 'x.remap(from, to, low, high)'], 'Moves a range onto another one. from becomes low, and to becomes high.', 'Without the last two arguments the new range is 0 to 1. Values outside go on beyond it. remapClamp stops them.', { f: (x, [a, b, c, d]) => c + ((x - a) / (b - a)) * (d - c), k: [-1, 1, 0, 1], x: [-1.5, 1.5], y: [-0.4, 1.4] });
fn('remapClamp', ['remapClamp(x, from, to, low, high)', 'x.remapClamp(from, to, low, high)'], 'Moves a range onto another one and stops at its ends.', undefined, { f: (x, [a, b, c, d]) => c + Math.min(1, Math.max(0, (x - a) / (b - a))) * (d - c), k: [-1, 1, 0, 1], x: [-1.5, 1.5], y: [-0.4, 1.4] });
/** Called on a value, these take that value last. People trip over it, so it is said each time. */
const TURNED: Readonly<Record<string, string>> = { mix: 't.mix(a, b)', step: 'x.step(edge)', smoothstep: 'x.smoothstep(low, high)' };

// ---------------------------------------------------------------- waves, curves and chance
const wave = (name: string, say: string, f: (t: number) => number, note?: string): void => fn(name, `${name}(t)`, say, note ?? 'One turn takes one second when t is time. Without an argument it uses time.', { f, x: [0, 2.5], y: [-0.15, 1.15] });
wave('oscSine', 'Swings softly between 0 and 1.', (t) => Math.sin((t + 0.75) * Math.PI * 2) * 0.5 + 0.5); wave('oscTriangle', 'Goes evenly from 0 to 1 and back.', (t) => Math.abs(((((t + 0.5) % 1) + 1) % 1) * 2 - 1)); wave('oscSawtooth', 'Climbs from 0 to 1 and starts again.', (t) => t - Math.floor(t)); wave('oscSquare', 'Jumps between 0 and 1.', (t) => ((t % 1) + 1) % 1 > 0.5 ? 1 : 0);
fn('gain', 'gain(x, k)', 'Bends the way from 0 to 1. A k above 1 gives an s, a k below 1 lingers in the middle, and 1 changes nothing.', undefined, { f: (x, [k]) => (x < 0.5 ? 0.5 * (2 * x) ** k : 1 - 0.5 * (2 - 2 * x) ** k), k: [3], x: [0, 1], y: [-0.1, 1.1] });
fn('parabola', 'parabola(x, k)', 'Zero at both ends and 1 in the middle. A larger k makes the hill thinner.', undefined, { f: (x, [k]) => (4 * x * (1 - x)) ** k, k: [1], x: [0, 1], y: [-0.1, 1.1] });
fn('hash', 'hash(seed)', 'A random number between 0 and 1 that is always the same for the same seed.', 'It cuts the fraction off the seed. Use it with a number such as instanceIndex, or with floor(…).');
fn('rand', 'rand(uv)', 'A random number between 0 and 1 for a place on the surface.');
const PLACE = 'Multiply the place to get finer grains, and add time to let the pattern flow.';
fn('mx_noise_float', 'mx_noise_float(place)', 'Soft random hills. The value moves roughly between -1 and 1 and is 0 on average.', PLACE);
fn('mx_noise_vec3', 'mx_noise_vec3(place)', 'Three soft random values at once, each roughly between -1 and 1.', 'Add a little of it to a place before you use that place. Straight lines then start to wander.');
fn('mx_fractal_noise_float', 'mx_fractal_noise_float(place, octaves, lacunarity, diminish)', 'Several layers of noise on top of each other. Each layer is finer and weaker than the last.', 'Without the other arguments it uses 3 layers, each twice as fine and half as strong.');
fn('mx_fractal_noise_vec3', 'mx_fractal_noise_vec3(place, octaves, lacunarity, diminish)', 'Three values, each from several layers of noise.');
fn('mx_worley_noise_float', 'mx_worley_noise_float(place)', 'The distance to the nearest of many scattered points. It looks like cells, pebbles or scales.', PLACE);
fn('mx_cell_noise_float', 'mx_cell_noise_float(place)', 'One random number for each cell of a grid whose cells are 1 wide.');
fn('triNoise3D', 'triNoise3D(place, speed, time)', 'Noise made of folded lines, which moves by itself. It suits fog and smoke.');
fn('checker', 'checker(uv)', 'A board of two by two squares with the values 0 and 1.', 'Multiply the uv for more squares.');

// ---------------------------------------------------------------- places and colours
fn('uv', 'uv()', 'The place on the surface. x goes from 0 at the left to 1 at the right, y from 0 at the bottom to 1 at the top.', 'uv().sub(0.5) puts zero in the middle.');
fn('rotateUV', 'rotateUV(uv, angle, centre)', 'Turns a place around a centre. The angle is in radians, and the centre is the middle when you leave it out.');
fn('spherizeUV', 'spherizeUV(uv, strength, centre)', 'Bends the place as if a glass ball lay on it.');
fn('rotate', 'rotate(place, angle)', 'Turns a place around zero. A vec2 takes one angle in radians, a vec3 takes three.');
fn('texture', 'texture(map, uv)', 'Reads a picture. Genesis makes everything from code, so sketches here compute their patterns instead.');
fn('luminance', 'luminance(colour)', 'How bright a colour looks, as one number.'); fn('grayscale', 'grayscale(colour)', 'The colour as one grey value.'); fn('saturation', 'saturation(colour, amount)', 'Makes a colour stronger above 1 and paler below 1. At 0 only grey is left.'); fn('hue', 'hue(colour, angle)', 'Moves a colour around the colour wheel. The angle is in radians.'); fn('posterize', 'posterize(x, steps)', 'Leaves only a few steps of a smooth value.');
value('time', 'time', 'Seconds since the sketch started. Multiply it to go faster or slower.', 'It becomes a uniform, which is a number that JavaScript hands to the shader for each picture.');
value('deltaTime', 'deltaTime', 'Seconds since the last picture.');
value('positionLocal', 'positionLocal', 'The point of the shape, in the space of the shape itself. It does not change when the shape turns.', 'In positionNode, start from this value and move it.'); value('positionGeometry', 'positionGeometry', 'The point of the shape as it was before positionNode moved it.');
value('positionWorld', 'positionWorld', 'The point in the space of the whole scene.'); value('positionView', 'positionView', 'The point as the camera sees it. The camera is at zero and looks along -z.'); value('positionViewDirection', 'positionViewDirection', 'The direction from the point to the camera, 1 long.');
value('normalLocal', 'normalLocal', 'The direction that the surface faces, in the space of the shape.', 'positionLocal.add(normalLocal.mul(h)) raises the surface by h.'); value('normalWorld', 'normalWorld', 'The direction that the surface faces, in the space of the scene.'); value('normalView', 'normalView', 'The direction that the surface faces, as the camera sees it. Its z is near 1 where the surface faces you and near 0 at the rim.');
value('cameraPosition', 'cameraPosition', 'Where the camera is.'); value('screenUV', 'screenUV', 'The place in the picture, from 0 to 1. y goes down.'); value('screenSize', 'screenSize', 'Width and height of the picture in pixels.', 'screenSize.x.div(screenSize.y) says how much wider than high the picture is.'); value('screenCoordinate', 'screenCoordinate', 'The pixel that is being drawn.');
value('vertexIndex', 'vertexIndex', 'Number of the corner that is being placed.'); value('instanceIndex', 'instanceIndex', 'Number of the copy that is being drawn.'); value('frontFacing', 'frontFacing', 'True on the front of a surface.');
value('PI', 'PI', 'Half a turn in radians: 3.14159.'); value('TWO_PI', 'TWO_PI', 'A full turn in radians: 6.28318.'); value('PI2', 'PI2', 'The old name of TWO_PI.'); value('HALF_PI', 'HALF_PI', 'A quarter turn in radians: 1.5708.');

// ---------------------------------------------------------------- types
type('float', 'float(1.5)', 'One number with a fraction. It turns a JavaScript number or a whole number into a node.', 'In WGSL this type is f32.'); type('int', 'int(3)', 'One whole number.', 'In WGSL this type is i32.'); type('uint', 'uint(3)', 'One whole number that is never below zero.', 'In WGSL this type is u32.'); type('bool', 'bool(true)', 'True or false.');
type('vec2', 'vec2(x, y)', 'Two numbers, such as a place on a surface.', 'One number fills both parts: vec2(0.5).'); type('vec3', ['vec3(x, y, z)', 'vec3(xy, z)'], 'Three numbers, such as a colour or a point.', 'One number fills all parts. Read parts with .x, .xy or .rgb.'); type('vec4', ['vec4(x, y, z, w)', 'vec4(xyz, w)'], 'Four numbers, such as a colour with opacity.');
type('color', ["color(0xff8800)", "color('orange')", 'color(r, g, b)'], 'A colour. It is turned into the values that light has, because a shader computes with light.', 'That is why the numbers in the WGSL differ from those you wrote. vec3(…) keeps numbers as they are.');
type('mat3', 'mat3(a, b, c)', 'Nine numbers that turn, stretch or skew a vec3.'); type('mat4', 'mat4(…)', 'Sixteen numbers that can also move a point.');

// ---------------------------------------------------------------- what a sketch exports
const EXPORT = 'It has the name of the property of a three.js material, so you can use it in any three.js program.';
slot('colorNode', 'export const colorNode = …', 'The colour of the surface at each point.', EXPORT); slot('positionNode', 'export const positionNode = …', 'Where each corner of the shape goes. It runs once for each corner, not for each point of the picture.', EXPORT);
slot('normalNode', 'export const normalNode = …', 'The direction that the surface faces, as the camera sees it. Light follows it, so small bumps need no real geometry.', EXPORT); slot('roughnessNode', 'export const roughnessNode = …', 'How rough the surface is. 0 is a mirror and 1 is chalk.', EXPORT); slot('metalnessNode', 'export const metalnessNode = …', '1 for metal and 0 for everything else.', EXPORT);
slot('emissiveNode', 'export const emissiveNode = …', 'Light that the surface gives off by itself.', EXPORT); slot('opacityNode', 'export const opacityNode = …', 'How much of the surface you see. 1 is solid.', EXPORT); slot('iridescenceNode', 'export const iridescenceNode = …', 'How strongly a thin film shimmers on the surface, from 0 to 1.', EXPORT); slot('clearcoatNode', 'export const clearcoatNode = …', 'A clear layer of lacquer on top, from 0 to 1.', EXPORT); slot('sheenNode', 'export const sheenNode = …', 'The soft glow of cloth at its rim.', EXPORT); slot('fragmentNode', 'export const fragmentNode = …', 'The final colour of the pixel. It takes the place of everything else that the material does.', EXPORT);
slot('shape', "export const shape = 'sphere'", "What the sketch is drawn on: 'screen', 'plane', 'sphere', 'box' or 'torus'. Without it the sketch fills the screen, without light.", 'This one belongs to the studio and not to TSL.');

const plainForm = (form: string): string => form.replace(/ ->.*$/, '').replace(/: [^,)]+/g, '');
/** What the editor knows about a name of TSL. A method such as `.sin()` is the same function with its first argument in front of the dot. */
export function tslWord(name: string, method = false): Word | null {
  const own = words.get(name);
  if (own) return own;
  const w = word(name);
  if (!w || w.kind !== 'function' || w.name.startsWith('texture')) return null;
  const forms = w.forms.map(plainForm), [, first = 'x', rest = ''] = /^\w+\((\w+)(?:, ?(.*))?\)$/.exec(forms[0]) ?? [], chained = TURNED[name] ?? `${first}.${name}(${rest})`;
  return { ...w, forms: method ? [chained, forms[0]] : [forms[0], chained], ...(TURNED[name] ? { note: `The order changes with the way you write it: ${forms[0]} is the same as ${TURNED[name]}.${w.note ? ` ${w.note}` : ''}` } : {}) };
}
/** For a graph of `x.step(edge)`, the numbers have to be in the order of `step(edge, x)`. */
export const inOrder = (name: string, method: boolean, args: readonly (number | null)[]): readonly (number | null)[] => (!method ? args : name in TURNED ? [...args, null] : [null, ...args]);
export const tslNames = (): readonly string[] => [...words.keys()];
export const SLOTS: readonly string[] = [...words.values()].filter((w) => w.kind === 'attribute').map((w) => w.name);
