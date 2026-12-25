import { defineGenerator, p, smoothstep, type AreaLight, type FourNumbers, type Vec3 } from '@genesis/sdk';
import { airOf, skylight, sunlight, type Air } from './atmosphere.ts';
import { pack3, packAngles, packDrift, skyWgsl } from './sky.wgsl.ts';

const DEG = Math.PI / 180;
/** Lamps of the sky stand so far away that their light is parallel in any scene. */
const FAR = 50000;
/** 0° is +x and −90° is +z, where the usual camera stands. */
const towards = (elevation: number, azimuth: number): Vec3 => [Math.cos(azimuth * DEG) * Math.cos(elevation * DEG), Math.sin(elevation * DEG), -Math.sin(azimuth * DEG) * Math.cos(elevation * DEG)];
const times = (c: Vec3, k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];
const lum = (c: Vec3): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/** Eyes and cameras open up when the sun sinks. So an evening is dark, but never as dark as it is in truth. */
export function gainOf(air: Air, elevation: number, other = 0): number {
  const e = Math.max(elevation, -16) * DEG, sun: Vec3 = [Math.cos(e), Math.sin(e), 0], ground = lum(sunlight(air, e)) * Math.max(Math.sin(e), 0) + Math.PI * lum(skylight(air, [0, 1, 0], sun, 12)) + 0.8 * lum(skylight(air, [0.5, 0.3, 0.81], sun, 12)) + other;
  return 6.2 * (0.95 / Math.max(ground, 1e-5)) ** (0.5 - 0.115 * smoothstep(20, 0, elevation));
}

export const sky = defineGenerator({
  id: 'surroundings.sky', version: '1.0.0', category: 'surroundings',
  title: 'Sky',
  summary: 'Sky, sun, clouds, moon and stars around any scene, from noon over golden hour and dusk to night and storm. It is also the light: the sun and the moon throw real shadows.',
  notes: 'Needs no other lamp. The sun height alone changes the time of day: 50 is noon, 6 golden hour, 0 sunset, −5 dusk, −20 night. The camera adapts on its own, so leave the exposure at 0. It fits a scene of any size and hangs infinitely far away, so there is nothing to place. Angles: 0° is +x, −90° is +z behind the usual camera, 90° is behind the subject, which gives glowing edges and long shadows towards the viewer. For a time-lapse, put tracks on sunHeight. Clouds drift with `wind` and close the loop by themselves.',
  tags: ['sky', 'sun', 'daylight', 'sunset', 'golden hour', 'dusk', 'night', 'moon', 'stars', 'clouds', 'storm', 'overcast', 'outdoor', 'light', 'environment', 'background', 'planet'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    sunHeight: p.float(24, { min: -30, max: 90, unit: '°', group: 'Sun', description: '50 noon, 24 afternoon, 6 golden hour, 0 sunset, −5 dusk, −20 night.' }),
    sunDirection: p.float(-140, { min: -360, max: 360, unit: '°', group: 'Sun', description: 'Where it stands: −90 behind the usual camera, 90 behind the subject, 0 on the right, 180 on the left.' }),
    sunStrength: p.float(1, { min: 0, max: 5, group: 'Sun', description: 'Sunlight on things. The sky itself keeps its brightness.' }),
    sunSize: p.float(1, { min: 0.3, max: 20, unit: '°', group: 'Sun', description: 'Width. The real one has 0.53. Larger gives softer shadows, and a giant star over an alien world.' }),
    skyStrength: p.float(1, { min: 0, max: 5, group: 'Sky', description: 'Brightness of the sky and its light.' }),
    skyColor: p.color([0.15, 0.37, 1], { group: 'Sky', description: 'Colour of clear air at noon. A low sun takes the opposite colour, as on a real planet.' }),
    haze: p.float(0.12, { min: 0, max: 1, group: 'Sky', description: '0 mountain air, 0.12 a clear day, 0.5 milky, 1 dust or thick damp air.' }),
    clouds: p.float(0.42, { min: 0, max: 1, group: 'Clouds', description: '0 none, 0.4 scattered, 0.7 broken, 1 closed. A closed cover hides the sun and its shadows.' }),
    wisps: p.float(0.35, { min: 0, max: 1, group: 'Clouds', description: 'Thin threads of ice, high up.' }),
    storm: p.float(0, { min: 0, max: 1, group: 'Clouds', description: 'Turns the clouds into a dark, towering cover.' }),
    wind: p.float(0.35, { min: 0, max: 20, unit: 'km', group: 'Clouds', description: 'Way of the clouds in one round of the scene. 0 stands still, 5 is a time-lapse.' }),
    stars: p.float(0.7, { min: 0, max: 1, group: 'Night' }),
    moon: p.float(1, { min: 0, max: 2, group: 'Night', description: 'Light of the moon. 0 takes it away.' }),
    moonHeight: p.float(32, { min: -10, max: 90, unit: '°', group: 'Night' }), moonDirection: p.float(62, { min: -360, max: 360, unit: '°', group: 'Night' }),
    moonSize: p.float(2.2, { min: 0.3, max: 40, unit: '°', group: 'Night', description: 'The real one has 0.5. Pictures usually show it larger.' }),
    secondSun: p.float(0, { min: 0, max: 2, group: 'Second sun', description: 'Strength of a second sun, for a world with two. 0 = none.' }),
    secondAway: p.float(28, { min: -180, max: 180, unit: '°', group: 'Second sun', description: 'How far to the side of the first.' }), secondHeight: p.float(12, { min: -5, max: 90, unit: '°', group: 'Second sun' }), secondColor: p.color([1, 0.42, 0.2], { group: 'Second sun' }),
    ground: p.color([0.16, 0.145, 0.12], { group: 'Below', description: 'Colour of the land below the horizon, where the scene has no ground of its own.' }),
  },
  examples: {
    noon: { sunHeight: 58, clouds: 0.36 }, 'golden hour': { sunHeight: 6, sunDirection: 60, haze: 0.3, clouds: 0.4 }, sunset: { sunHeight: 0.8, sunDirection: 100, clouds: 0.5, wisps: 0.8 }, dusk: { sunHeight: -5, sunDirection: 80, clouds: 0.25, wisps: 0.7 },
    night: { sunHeight: -20, clouds: 0.2 }, 'starry night': { sunHeight: -25, clouds: 0, wisps: 0, moon: 0, stars: 1, haze: 0.05 }, overcast: { sunHeight: 35, clouds: 1, haze: 0.35 }, storm: { sunHeight: 14, storm: 1, clouds: 0.95, haze: 0.3, wind: 2 },
    'two suns': { sunHeight: 17, sunDirection: 75, sunSize: 3, secondSun: 0.8, secondAway: 24, secondHeight: 7, skyColor: [0.3, 0.36, 0.85], clouds: 0.25, haze: 0.3 }, 'red planet': { skyColor: [0.8, 0.45, 0.25], sunHeight: 18, haze: 0.55, clouds: 0, wisps: 0.2, ground: [0.32, 0.12, 0.05] },
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q, context }) {
    const air = airOf(q.skyColor, q.haze), high = q.secondHeight * DEG, gain = gainOf(air, q.sunHeight, q.secondSun > 0 && high > 0 ? 1.4 * q.secondSun * lum(q.secondColor) * (lum(sunlight(air, high)) * Math.sin(high) + 0.5) : 0) * (1 - 0.4 * q.storm), closed = smoothstep(0.68, 1, q.clouds + 0.45 * q.storm), night = 1 - smoothstep(-0.2, -0.05, Math.sin(q.sunHeight * DEG));
    const lights: AreaLight[] = [];
    const pale = 0.85 * Math.max(closed, q.storm), grey = (c: Vec3): Vec3 => c.map((x) => x + (lum(c) - x) * pale) as unknown as Vec3;
    const lamp = (name: string, dir: Vec3, light: Vec3, size: number): void => { if (Math.max(...light) > 1e-4) { const r = Math.tan((size * DEG) / 2); lights.push({ name, shape: 'disc', position: times(dir, FAR), target: [0, 0, 0], size: [2 * r * FAR, 2 * r * FAR], radiance: times(light, 1 / (Math.PI * r * r)), falloff: 0, visible: false }); } };
    // Behind a closed cover the sun is a wide, weak spot of light.
    const wide = q.sunSize + 34 * closed, sunShare = q.sunStrength * (1 - 0.86 * closed) * (1 - 0.6 * q.storm);
    lamp('sun', towards(q.sunHeight, q.sunDirection), times(grey(sunlight(air, q.sunHeight * DEG)), gain * sunShare), wide);
    const second = q.secondSun > 0 && q.secondHeight > -1 ? { dir: towards(q.secondHeight, q.sunDirection + q.secondAway), light: times(q.secondColor, q.secondSun), size: q.sunSize * 0.62 } : null;
    if (second) { const l = sunlight(air, q.secondHeight * DEG); lamp('second sun', second.dir, [0, 1, 2].map((i) => l[i] * second.light[i] * gain * sunShare) as unknown as Vec3, wide * 0.62); }
    const up = smoothstep(-1, 3, q.moonHeight), moon = q.moon * up;
    lamp('moon', towards(q.moonHeight, q.moonDirection), times([0.5, 0.68, 1], 0.95 * moon * night * (1 - 0.8 * closed)), Math.max(q.moonSize, 1.2) + 20 * closed);
    const r = context.random, offset = [Math.round(r.range(0, 60) * 100) / 100, Math.round(r.range(0, 60) * 100) / 100] as const, way = q.wind, long = context.duration;
    const numbers = (t: number): FourNumbers => [q.sunHeight * DEG, q.sunDirection * DEG, gain * q.skyStrength, way === 0 ? 0 : packDrift(way, (((t / long) % 1) + 1) % 1)];
    const environment = { wgsl: skyWgsl({ sunSize: q.sunSize, ground: q.ground, offset, moonSize: q.moonSize, second }), a: way === 0 ? numbers(0) : numbers, b: [pack3(q.haze, q.clouds, q.storm), pack3(q.stars, q.wisps, moon / 2), packAngles(q.moonHeight, q.moonDirection), pack3(...q.skyColor.map((x) => x / Math.max(...q.skyColor, 1e-3)) as unknown as Vec3)] as FourNumbers };
    return { outputs: { scene: { kind: 'scene', instances: [], lights, environment } } };
  },
});
