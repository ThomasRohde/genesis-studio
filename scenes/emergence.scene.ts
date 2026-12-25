import { defineScene, ref, type Ease, type ParamTrack, type SceneNode, type Shot } from '@genesis/sdk';

type Keys = readonly (readonly [seconds: number, value: number])[];
const track = (node: string, param: string, keys: Keys, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/** One shot: a camera that drifts evenly from its first pose to its last. */
interface Pose { azimuth: number; elevation: number; distance: number; focusOffset: number; targetX?: number; targetY?: number; targetZ?: number }
const cut = (id: string, label: string, start: number, end: number, lens: { focalLength: number; fStop: number }, from: Pose, to: Pose): { node: SceneNode; shot: Shot; tracks: ParamTrack[] } => ({
  node: { id: `cam-${id}`, label: `${label} camera`, generator: 'camera.orbit@1', params: { targetY: 0, ...from, ...lens } },
  shot: { id, label, start, end, camera: ref(`cam-${id}`, 'camera') },
  tracks: (Object.keys(from) as (keyof Pose)[]).filter((k) => from[k] !== to[k]).map((k) => track(`cam-${id}`, k, [[start, from[k]!], [end, to[k]!]], 'linear')),
});
const cuts = [
  cut('dust', 'Dust', 0, 5, { focalLength: 85, fStop: 4 }, { azimuth: -40, elevation: 4, distance: 290, focusOffset: -94 }, { azimuth: -62, elevation: 10, distance: 560, focusOffset: -84 }),
  cut('flock', 'Murmuration', 5, 9.5, { focalLength: 60, fStop: 8 }, { azimuth: -118, elevation: -19, distance: 420, focusOffset: -60 }, { azimuth: -92, elevation: -12, distance: 400, focusOffset: -60 }),
  cut('veins', 'Veins', 9.5, 14, { focalLength: 100, fStop: 8 }, { azimuth: -110, elevation: -4, distance: 600, focusOffset: -60 }, { azimuth: -86, elevation: 6, distance: 480, focusOffset: -60 }),
  cut('claim', 'Growth', 14, 19.5, { focalLength: 60, fStop: 8 }, { azimuth: -40, elevation: 34, distance: 400, focusOffset: -60 }, { azimuth: -72, elevation: 24, distance: 430, focusOffset: -65 }),
  cut('light', 'Light', 19.5, 24.5, { focalLength: 100, fStop: 7 }, { azimuth: -52, elevation: 4, distance: 420, focusOffset: -80, targetY: 14 }, { azimuth: -78, elevation: 10, distance: 340, focusOffset: -80, targetY: 6 }),
  cut('whole', 'Whole', 24.5, 32, { focalLength: 85, fStop: 4 }, { azimuth: -96, elevation: 2, distance: 470, focusOffset: -78 }, { azimuth: -128, elevation: 14, distance: 860, focusOffset: -78 }),
];

/**
 * The scene of the finished film. `attack` and `sparkSize` keep the light as it was then: the colony has softer values since.
 * `emergence-lit-heart` is a later cut of the same world.
 *
 * Units are millimetres. The rules never change, only how much each of them counts. */
export default defineScene({
  name: 'emergence',
  title: 'Emergence',
  description: '1.4 million blind bodies follow a handful of local rules. Dust becomes a murmuration, the murmuration lays down veins, the veins grow a chemical coral around a dark heart, and light runs through all of it.',
  seed: 11, duration: 32, fps: 24, loop: false, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'colony', label: 'Colony', generator: 'simulation.colony@1', params: { bodies: 1_400_000, body: 0.33, shells: 1, shellWidth: 11.5, coarseness: 1.45, kill: 0.0653, level: 0.3, hold: 5, iridescence: 420, glow: 9.5, attack: 0.05, sparkSize: 6 } },
    { id: 'light', label: 'Light', generator: 'lighting.void@1', params: { size: 95, key: 26, keyAzimuth: 172, keyElevation: 40, rim: 75, rimAzimuth: 25, fill: 0.25, ambient: 0.008 } },
    ...cuts.map((c) => c.node),
  ],
  output: [ref('colony', 'scene'), ref('light', 'scene')],
  shots: cuts.map((c) => c.shot),
  tracks: [
    track('colony', 'align', [[0, 0.2], [2, 2.4], [6, 2.4], [9, 0.25], [32, 0.25]]),
    track('colony', 'trail', [[0, 0], [4.5, 0], [7.5, 2.2], [14, 2.2], [17, 0.3], [32, 0.3]]),
    track('colony', 'wander', [[0, 0.5], [6, 0.7], [9, 0.08], [32, 0.08]]),
    track('colony', 'speed', [[0, 14], [3, 34], [7, 30], [10, 18], [13.5, 18], [17, 28], [24, 16], [32, 14]]),
    track('colony', 'inoculate', [[0, 0], [9.5, 0], [10.5, 0.02], [13, 0.02], [14, 0], [32, 0]]),
    track('colony', 'chemistry', [[0, 0], [13, 0], [17, 4], [32, 4]]),
    track('colony', 'shine', [[0, 0], [7, 0], [10, 0.52], [18, 0.52], [23, 0.72], [27, 0.72], [29, 0.85], [30.2, 0.62], [32, 0.1]]),
    // The ending: the fronts run ever faster until the whole coral burns at once, and then nothing lights them again.
    track('colony', 'threshold', [[0, 0.12], [26.5, 0.12], [28.8, 0.04], [32, 0.04]]),
    track('colony', 'period', [[0, 1.4], [26.5, 1.4], [28.8, 0.6], [29.8, 0.6], [30.6, 6], [32, 6]]),
    track('colony', 'spark', [[0, 0.0004], [26.5, 0.0004], [28.8, 0.003], [29.8, 0.003], [30.3, 0], [32, 0]]),
    track('colony', 'pressure', [[0, 1.2], [15, 1.2], [19, 1.6], [32, 1.6]]),
    track('colony', 'packing', [[0, 8], [15, 8], [19, 4.5], [32, 4.5]]),
    track('light', 'key', [[0, 2], [1, 3], [4.5, 26], [23.5, 26], [28, 4], [32, 1.5]]),
    ...cuts.flatMap((c) => c.tracks),
  ],
  grade: { exposure: 0, contrast: 1.15, saturation: 1.1, bloom: 0.07, vignette: 0.35, grain: 0.01 },
});
