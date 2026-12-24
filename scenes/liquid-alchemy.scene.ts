import { defineScene, ref, type Ease, type ParamTrack, type SceneNode, type Shot } from '@genesis/sdk';

type Keys = readonly (readonly [seconds: number, value: number])[];
const track = (node: string, param: string, keys: Keys, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/** One shot: a camera that drifts evenly from its first pose to its last. */
interface Pose { azimuth: number; elevation: number; distance: number; focusOffset: number; targetY?: number }
const cut = (id: string, label: string, start: number, end: number, lens: { focalLength: number; fStop: number }, from: Pose, to: Pose): { node: SceneNode; shot: Shot; tracks: ParamTrack[] } => ({
  node: { id: `cam-${id}`, label: `${label} camera`, generator: 'camera.orbit@1', params: { targetY: 0, ...from, ...lens } },
  shot: { id, label, start, end, camera: ref(`cam-${id}`, 'camera') },
  tracks: (Object.keys(from) as (keyof Pose)[]).filter((k) => from[k] !== to[k]).map((k) => track(`cam-${id}`, k, [[start, from[k]!], [end, to[k]!]], 'linear')),
});
const cuts = [
  cut('rest', 'Rest', 0, 5, { focalLength: 85, fStop: 8 }, { azimuth: -104, elevation: 4, distance: 400, focusOffset: -56 }, { azimuth: -84, elevation: 9, distance: 560, focusOffset: -56 }),
  cut('stir', 'Unrest', 5, 11, { focalLength: 60, fStop: 8 }, { azimuth: -70, elevation: 16, distance: 470, focusOffset: -50 }, { azimuth: -100, elevation: 6, distance: 500, focusOffset: -50 }),
  cut('knot', 'Knot', 11, 18, { focalLength: 60, fStop: 8 }, { azimuth: -112, elevation: 14, distance: 660, focusOffset: -20 }, { azimuth: -72, elevation: 4, distance: 590, focusOffset: -20 }),
  cut('dance', 'Dance', 18, 24, { focalLength: 60, fStop: 8 }, { azimuth: -60, elevation: 10, distance: 580, focusOffset: -40 }, { azimuth: -95, elevation: 18, distance: 560, focusOffset: -40 }),
  cut('one', 'One', 24, 30, { focalLength: 85, fStop: 8 }, { azimuth: -78, elevation: 3, distance: 620, focusOffset: -55 }, { azimuth: -94, elevation: 8, distance: 640, focusOffset: -55 }),
];

/** Units are millimetres. The forces only push the liquids; surface tension draws every shape. */
export default defineScene({
  name: 'liquid-alchemy',
  title: 'Liquid Alchemy',
  description: 'A drop of liquid metal sleeps inside a clear one. It wakes, tears itself into sheets and threads, ties itself into a knot, dances as three, and becomes one again. The two liquids are simulated together and never mix.',
  seed: 3, duration: 30, fps: 24, loop: false, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'liquid', label: 'Liquids', generator: 'simulation.liquid@1', params: { metal: 0.5, knotRadius: 92, knotTilt: 66, film: 330, filmBands: 0.5, sparks: 3000, glow: 9, orbitRadius: 56 } },
    { id: 'light', label: 'Light', generator: 'lighting.mirror-room@1', params: { panels: 4.4, top: 5.5 } },
    ...cuts.map((c) => c.node),
  ],
  output: [ref('liquid', 'scene'), ref('light', 'scene')],
  shots: cuts.map((c) => c.shot),
  tracks: [
    track('liquid', 'pulse', [[0, 0], [0.8, 0], [2.4, 600], [3.4, 600], [4.6, 0], [30, 0]]),
    track('liquid', 'stir', [[0, 0], [1.2, 0], [3, 45], [6, 210], [9.5, 280], [11.5, 20], [18, 20], [20, 60], [24, 0], [30, 0]]),
    track('liquid', 'gather', [[0, 3], [4, 3], [6, 7], [10, 7], [12, 0], [18, 0], [20, 1], [23.6, 1], [24.6, 34], [25.4, 34], [26, 4], [27, 8], [30, 8]]),
    track('liquid', 'weight', [[0, 1], [25.5, 1], [27, 4], [30, 4]]),
    track('liquid', 'drag', [[0, 0.4], [26, 0.4], [28, 2], [30, 2]]),
    track('liquid', 'knot', [[0, 0], [9.8, 0], [11.6, 110], [17.6, 110], [18.6, 0], [30, 0]]),
    track('liquid', 'knotTurn', [[0, 0], [10, 0], [19, 150], [30, 150]], 'linear'),
    track('liquid', 'orbit', [[0, 0], [17.5, 0], [19.5, 40], [23, 40], [24.5, 0], [30, 0]]),
    track('liquid', 'orbitAngle', [[0, 0], [17, 0], [25, 430], [30, 700]], 'linear'),
    ...cuts.flatMap((c) => c.tracks),
  ],
  grade: { exposure: 0, contrast: 1.1, saturation: 1.05, bloom: 0.06, vignette: 0.35, grain: 0.01 },
});
