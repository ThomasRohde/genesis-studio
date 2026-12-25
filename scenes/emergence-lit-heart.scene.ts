import { defineScene, ref, type Ease, type ParamTrack, type SceneNode, type Shot } from '@genesis/sdk';

type Keys = readonly (readonly [seconds: number, value: number])[];
const track = (node: string, param: string, keys: Keys, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/** One shot: a camera that drifts evenly from its first pose to its last. */
interface Pose { azimuth: number; elevation: number; distance: number; focusOffset: number; targetX?: number; targetY?: number; targetZ?: number }
const cut = (id: string, label: string, start: number, end: number, lens: { focalLength: number; fStop: number }, from: Pose, to: Pose): { node: SceneNode; shot: Shot; tracks: ParamTrack[] } => ({
  node: { id: `cam-${id}`, label: `${label} camera`, generator: 'camera.orbit@1', params: { targetY: 0, ...from, ...lens } },
  shot: { id, label, start, end, camera: ref(`cam-${id}`, 'camera') },
  tracks: (Object.keys(from) as (keyof Pose)[]).filter((k) => from[k] !== to[k] && !(id === 'dust' && k === 'distance') && !(id === 'light' && (k === 'distance' || k === 'azimuth'))).map((k) => track(`cam-${id}`, k, [[start, from[k]!], [end, to[k]!]], 'linear')),
});
const cuts = [
  cut('dust', 'Dust', 0, 5, { focalLength: 85, fStop: 4 }, { azimuth: 134, elevation: 4, distance: 150, focusOffset: -94 }, { azimuth: 116, elevation: 10, distance: 560, focusOffset: -84 }),
  cut('flock', 'Murmuration', 5, 9.5, { focalLength: 60, fStop: 8 }, { azimuth: -78, elevation: -19, distance: 660, focusOffset: -70, targetY: 2 }, { azimuth: -24, elevation: -10, distance: 490, focusOffset: -60, targetY: 3 }),
  cut('veins', 'Veins', 9.5, 12.5, { focalLength: 100, fStop: 11 }, { azimuth: -74, elevation: 2, distance: 480, focusOffset: -65, targetX: 26, targetY: 12, targetZ: -12 }, { azimuth: -56, elevation: 8, distance: 420, focusOffset: -65, targetX: 26, targetY: 12, targetZ: -12 }),
  cut('claim', 'Growth', 12.5, 17.5, { focalLength: 60, fStop: 8 }, { azimuth: -36, elevation: 30, distance: 650, focusOffset: -65, targetX: 29, targetY: 1, targetZ: -40 }, { azimuth: -90, elevation: 16, distance: 590, focusOffset: -65, targetX: 50, targetY: 1, targetZ: 0 }),
  cut('light', 'Light', 17.5, 38, { focalLength: 100, fStop: 7 }, { azimuth: -52, elevation: 4, distance: 420, focusOffset: -80, targetY: 14 }, { azimuth: -99, elevation: 13, distance: 560, focusOffset: -80, targetY: 3 }),
];

/** The last camera goes close, moves back without a cut, so that the parts become a whole in view, and at the end comes near again to find the heart. */
const ease = (from: number, to: number, t: number): number => { const x = Math.min(1, Math.max(0, (t - from) / (to - from))); return x * x * x * (x * (6 * x - 15) + 10); };
const last = Array.from({ length: 165 }, (_, i) => 17.5 + i / 8);
const retreat = last.map((t) => [t, 420 * (330 / 420) ** ease(17.5, 21, t) * (980 / 330) ** ease(20.5, 25, t) * (610 / 980) ** ease(25.2, 30.8, t) * (1130 / 610) ** ease(30.4, 36, t)] as const);
/** The turn slows down, so that the window to the heart faces us at the end. Farther round, two holes and a gap in the shell look like a face. */
const turn = last.map((t) => [t, -52 - 52 * (1 - Math.exp((17.5 - t) / 7))] as const);

/** Units are millimetres. The rules never change, only how much each of them counts. */
export default defineScene({
  name: 'emergence-lit-heart',
  title: 'Emergence, the lit heart',
  description: '1.4 million blind bodies follow a handful of local rules. Dust becomes a murmuration, the murmuration lays down veins, the veins grow a chemical coral around a dark heart, and light runs through all of it. A later cut than the finished film: 38 seconds, and at the end the heart stays lit.',
  seed: 11, duration: 38, fps: 24, loop: false, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'colony', label: 'Colony', generator: 'simulation.colony@1', params: { bodies: 1_400_000, body: 0.33, shells: 1, shellWidth: 11.5, coarseness: 1.45, kill: 0.0653, level: 0.3, hold: 5, iridescence: 420, glow: 9.5, torchX: 25, torchY: 72, torchZ: -30 } },
    { id: 'light', label: 'Light', generator: 'lighting.void@1', params: { size: 95, key: 26, keyAzimuth: 172, keyElevation: 40, rim: 75, rimAzimuth: 25, fill: 0.25, ambient: 0.008 } },
    ...cuts.map((c) => c.node),
  ],
  output: [ref('colony', 'scene'), ref('light', 'scene')],
  // "Light" and "Whole" share one camera, so nobody sees a cut here. They stay two shots because other versions of the film give them cameras of their own.
  shots: cuts.flatMap(({ shot }): Shot[] => (shot.id === 'light' ? [{ ...shot, end: 22.5 }, { ...shot, id: 'whole', label: 'Whole', start: 22.5 }] : [shot])),
  tracks: [
    // Seen from the surface, which lies 95 mm from the centre, the first camera moves away by a steady factor. A steady speed would tear the first pictures apart.
    track('cam-dust', 'distance', Array.from({ length: 41 }, (_, i) => [i / 8, 95 + 55 * (465 / 55) ** (i / 40)] as const), 'linear'),
    track('cam-light', 'distance', retreat, 'linear'), track('cam-light', 'azimuth', turn, 'linear'),
    track('cam-light', 'focusOffset', [[17.5, -80], [27.3, -80], [29.9, -34], [31.3, -34], [33.3, -80], [38, -80]]),
    track('cam-dust', 'fStop', [[0, 22], [3, 5], [5, 4]], 'linear'),
    track('colony', 'align', [[0, 0.2], [2, 2.4], [6, 2.4], [9, 0.25], [32, 0.25]]),
    track('colony', 'trail', [[0, 0], [4.5, 0], [7.5, 2.2], [12.5, 2.2], [15.5, 0.3], [32, 0.3]]),
    track('colony', 'wander', [[0, 0.5], [6, 0.7], [9, 0.08], [32, 0.08]]),
    track('colony', 'speed', [[0, 14], [3, 34], [7, 30], [10, 18], [12, 18], [15.5, 28], [22, 16], [32, 14]]),
    track('colony', 'inoculate', [[0, 0], [8.5, 0], [9.5, 0.02], [12, 0.02], [13, 0], [32, 0]]),
    track('colony', 'chemistry', [[0, 0], [11.5, 0], [15.5, 4], [32, 4]]),
    track('colony', 'shine', [[0, 0], [7, 0], [10, 0.52], [16, 0.52], [21, 0.72], [23, 0.72], [23.4, 0.6], [29.3, 0.6], [29.5, 0.5], [35.1, 0.5], [35.4, 0.6], [38, 0.6]]),
    // The ending: the fronts die out, the coral is dark for a breath, and then one narrow wave rolls
    // down the shell from its crown. When it has gone, the heart inside wakes from its centre
    // outwards and still glows at the end. For that, the time to recover and the fading first shrink by the same factor. The glow
    // looks the same, but every body is at rest by 31.4 s.
    // The time to recover changes only when every body is at rest. Otherwise bodies that are still cooling would light up again.
    track('colony', 'spark', [[0, 0], [8, 0], [8.2, 0.0008], [12.5, 0.0008], [13.5, 0.0003], [21.5, 0.0004], [21.7, 0], [32, 0]], 'linear'),
    track('colony', 'torch', [[0, 0], [23.45, 0], [23.5, 26], [23.6, 26], [23.65, 0], [29.5, 0], [30.8, 44], [30.85, 0], [31.3, 0], [31.35, 58], [31.45, 58], [31.5, 0], [35.4, 0], [36.4, 44], [36.45, 0], [38, 0]], 'linear'),
    ...([['torchX', 25, -14], ['torchY', 72, 6], ['torchZ', -30, 38]] as const).map(([axis, crown, opening]) => track('colony', axis, [[0, crown], [28.5, crown], [28.6, 0], [31, 0], [31.1, opening], [33, opening], [33.1, 0], [38, 0]], 'linear')),
    track('colony', 'threshold', [[0, 0.12], [21.6, 0.12], [22, 0.9], [23.35, 0.9], [23.4, 0.08], [27.6, 0.08], [27.8, 0.9], [31.3, 0.9], [31.35, 0.08], [33.7, 0.08], [33.8, 0.9], [38, 0.9]], 'linear'),
    track('colony', 'period', [[0, 1.4], [23.36, 1.4], [23.4, 5], [28.4, 5], [28.5, 1.7], [29.4, 1.7], [29.45, 1.6], [35.35, 1.6], [35.4, 6], [38, 6]], 'linear'),
    track('colony', 'flash', [[0, 4], [13, 4], [17, 7], [23.36, 7], [23.4, 8], [28.4, 8], [28.5, 2.72], [29.4, 2.72], [29.45, 2.05], [30.9, 2.05], [31.7, 4.2], [35.35, 4.2], [35.4, 2.4], [38, 2.4]], 'linear'),
    track('colony', 'pressure', [[0, 1.2], [13.5, 1.2], [17, 1.6], [32, 1.6]]),
    track('colony', 'packing', [[0, 8], [13.5, 8], [17, 4.5], [32, 4.5]]),
    track('light', 'key', [[0, 5], [1, 6], [4.5, 26], [21.5, 26], [24, 6], [32, 3]]),
    track('light', 'rim', [[0, 75], [21.5, 75], [24, 105], [35, 105]]),
    ...cuts.flatMap((c) => c.tracks),
  ],
  grade: { exposure: 0, contrast: 1.15, saturation: 1.1, bloom: 0.07, vignette: 0.35, grain: 0.01 },
});
