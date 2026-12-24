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
  cut('dust', 'Dust', 0, 5, { focalLength: 85, fStop: 4 }, { azimuth: -40, elevation: 4, distance: 150, focusOffset: -94 }, { azimuth: -62, elevation: 10, distance: 560, focusOffset: -84 }),
  cut('flock', 'Murmuration', 5, 9.5, { focalLength: 60, fStop: 8 }, { azimuth: -118, elevation: -19, distance: 420, focusOffset: -60 }, { azimuth: -92, elevation: -12, distance: 400, focusOffset: -60 }),
  cut('veins', 'Veins', 9.5, 12.5, { focalLength: 100, fStop: 11 }, { azimuth: -74, elevation: 2, distance: 470, focusOffset: -65, targetY: 6 }, { azimuth: -56, elevation: 8, distance: 400, focusOffset: -65, targetY: 6 }),
  cut('claim', 'Growth', 12.5, 17.5, { focalLength: 60, fStop: 8 }, { azimuth: -40, elevation: 34, distance: 400, focusOffset: -60 }, { azimuth: -72, elevation: 24, distance: 460, focusOffset: -65 }),
  cut('light', 'Light', 17.5, 22.5, { focalLength: 100, fStop: 7 }, { azimuth: -52, elevation: 4, distance: 420, focusOffset: -80, targetY: 14 }, { azimuth: -78, elevation: 10, distance: 340, focusOffset: -80, targetY: 6 }),
  cut('whole', 'Whole', 22.5, 32, { focalLength: 85, fStop: 4 }, { azimuth: -96, elevation: 2, distance: 720, focusOffset: -78, targetY: 3 }, { azimuth: -132, elevation: 14, distance: 900, focusOffset: -78, targetY: 3 }),
];

/** Units are millimetres. The rules never change, only how much each of them counts. */
export default defineScene({
  name: 'emergence',
  title: 'Emergence',
  description: '1.4 million blind bodies follow a handful of local rules. Dust becomes a murmuration, the murmuration lays down veins, the veins grow a chemical coral around a dark heart, and light runs through all of it.',
  seed: 11, duration: 32, fps: 24, loop: false, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'colony', label: 'Colony', generator: 'simulation.colony@1', params: { bodies: 1_400_000, body: 0.33, shells: 1, shellWidth: 11.5, coarseness: 1.45, kill: 0.0653, level: 0.3, hold: 5, iridescence: 420, glow: 9.5, torchX: -52, torchY: -20, torchZ: 30 } },
    { id: 'light', label: 'Light', generator: 'lighting.void@1', params: { size: 95, key: 26, keyAzimuth: 172, keyElevation: 40, rim: 75, rimAzimuth: 25, fill: 0.25, ambient: 0.008 } },
    ...cuts.map((c) => c.node),
  ],
  output: [ref('colony', 'scene'), ref('light', 'scene')],
  shots: cuts.map((c) => c.shot),
  tracks: [
    track('cam-dust', 'fStop', [[0, 22], [3, 5], [5, 4]], 'linear'),
    track('colony', 'align', [[0, 0.2], [2, 2.4], [6, 2.4], [9, 0.25], [32, 0.25]]),
    track('colony', 'trail', [[0, 0], [4.5, 0], [7.5, 2.2], [12.5, 2.2], [15.5, 0.3], [32, 0.3]]),
    track('colony', 'wander', [[0, 0.5], [6, 0.7], [9, 0.08], [32, 0.08]]),
    track('colony', 'speed', [[0, 14], [3, 34], [7, 30], [10, 18], [12, 18], [15.5, 28], [22, 16], [32, 14]]),
    track('colony', 'inoculate', [[0, 0], [8.5, 0], [9.5, 0.02], [12, 0.02], [13, 0], [32, 0]]),
    track('colony', 'chemistry', [[0, 0], [11.5, 0], [15.5, 4], [32, 4]]),
    track('colony', 'shine', [[0, 0], [7, 0], [10, 0.52], [16, 0.52], [21, 0.72], [23, 0.72], [25, 0.56], [32, 0.56]]),
    // The ending: the fronts die out, the coral is dark for a breath, and then one last wave crosses it and leaves it burning.
    track('colony', 'spark', [[0, 0], [8, 0], [8.2, 0.0003], [22.8, 0.0004], [23, 0], [32, 0]], 'linear'),
    track('colony', 'torch', [[0, 0], [25.7, 0], [25.75, 30], [25.85, 30], [25.9, 0], [32, 0]], 'linear'),
    track('colony', 'threshold', [[0, 0.12], [22.8, 0.12], [23.6, 0.9], [25.2, 0.9], [25.5, 0.08], [32, 0.08]], 'linear'),
    track('colony', 'period', [[0, 1.4], [25.6, 1.4], [25.7, 12], [32, 12]], 'linear'),
    track('colony', 'flash', [[0, 7], [25.6, 7], [25.7, 2.6], [29.4, 2.6], [31.2, 10], [32, 16]], 'linear'),
    track('colony', 'pressure', [[0, 1.2], [13.5, 1.2], [17, 1.6], [32, 1.6]]),
    track('colony', 'packing', [[0, 8], [13.5, 8], [17, 4.5], [32, 4.5]]),
    track('light', 'key', [[0, 5], [1, 6], [4.5, 26], [22, 26], [25, 5], [32, 1.5]]),
    ...cuts.flatMap((c) => c.tracks),
  ],
  grade: { exposure: 0, contrast: 1.15, saturation: 1.1, bloom: 0.07, vignette: 0.35, grain: 0.01 },
});
