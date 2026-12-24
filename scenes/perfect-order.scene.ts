import { defineScene, ref, type Ease, type ParamTrack, type SceneNode, type Shot, type Vec3 } from '@genesis/sdk';

type Keys<V = number> = readonly (readonly [seconds: number, value: V, ease?: Ease])[];
const track = (node: string, param: string, keys: Keys<number | Vec3>, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value, own]) => ({ t, value, ease: own ?? ease })) });

/** 120 beats per minute, so a beat is half a second and every event starts on a frame. */
const DURATION = 30;
/** Seconds that each stage of the network takes. Distances halve, and so does the time, until everything is in place. */
const SORT = [2, 1.75, 1.25, 1, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25, 0.25];
const DISTURB = [0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.375, 0.375, 0.5, 0.5, 0.625, 0.625];
const stages = (from: number, first: number, lengths: readonly number[]): Keys => { let t = from; return [[t, first], ...lengths.map((d, i) => [(t += d), first + i + 1] as const)]; };

/** One camera per shot, with its keys. */
type Pose = Partial<Record<'azimuth' | 'elevation' | 'distance' | 'targetX' | 'targetY' | 'targetZ' | 'focalLength' | 'fStop' | 'focusOffset', Keys | number>>;
const cut = (id: string, label: string, start: number, end: number, pose: Pose): { node: SceneNode; shot: Shot; tracks: ParamTrack[] } => {
  const all = Object.entries(pose);
  return {
    node: { id: `cam-${id}`, label: `${label} camera`, generator: 'camera.orbit@1', params: Object.fromEntries(all.map(([k, v]) => [k, typeof v === 'number' ? v : v![0][1]])) },
    shot: { id, label, start, end, camera: ref(`cam-${id}`, 'camera') },
    tracks: all.flatMap(([k, v]) => (typeof v === 'number' ? [] : [track(`cam-${id}`, k, v!)])),
  };
};
/** Where the piece lies that jumps alone. The film ends and begins close to it. */
const SOLO = { x: (16 - 31.5) * 10, y: 212, z: (59 - 31.5) * 10 };
/**
 * A zoom looks even when the distance grows by equal factors, so the camera leaves slowly while it is close and brakes when
 * it comes close. It turns to another point only while it is far away, where that hardly moves the picture.
 */
const PULL: Ease = [0.55, 0.02, 0.75, 1], PUSH: Ease = [0.25, 0, 0.45, 0.98], LATE: Ease = [0.65, 0, 0.75, 1], EARLY: Ease = [0.25, 0, 0.35, 1];
const cuts = [
  cut('storm', 'Storm', 0, 3.75, { azimuth: [[0, -112, 'linear'], [3.75, -124]], elevation: [[0, 27], [3.75, 22]], distance: [[0, 125, PULL], [3.75, 690]], targetX: [[0, SOLO.x, LATE], [3.75, 0]], targetY: [[0, SOLO.y], [3.75, 215]], targetZ: [[0, SOLO.z, LATE], [3.75, 60]], focalLength: 32, fStop: 13 }),
  cut('breakers', 'Breakers', 3.75, 6, { azimuth: [[3.75, -97, 'linear'], [6, -86]], elevation: [[3.75, 15, 'linear'], [6, 18]], distance: [[3.75, 470, 'linear'], [6, 430]], targetY: 212, focalLength: 30, fStop: 13 }),
  cut('settle', 'Settling', 6, 8, { azimuth: [[6, -64, 'linear'], [8, -70]], elevation: [[6, 50, 'linear'], [8, 44]], distance: [[6, 760, 'linear'], [8, 600]], targetY: 205, focalLength: 40, fStop: 16 }),
  cut('glide', 'Glide', 8, 10.5, { azimuth: [[8, -128, 'linear'], [10.5, -106]], elevation: [[8, 17, 'linear'], [10.5, 22]], distance: [[8, 215, 'linear'], [10.5, 330]], targetX: [[8, -20, 'linear'], [10.5, 30]], targetZ: 40, targetY: 208, focalLength: 45, fStop: 13 }),
  cut('close', 'Closing', 10.5, 14, { azimuth: [[10.5, -40, 'linear'], [14, -72]], elevation: [[10.5, 17], [14, 26]], distance: [[10.5, 1240], [14, 1230]], targetY: [[10.5, 190], [14, 165]], focalLength: 45, fStop: 16 }),
  cut('ring', 'Ring', 14, 18, { azimuth: [[14, -100, 'linear'], [18, -70]], elevation: [[14, 22], [17.5, 36], [18, 36]], distance: [[14, 1240], [17.5, 1230], [18, 1230]], targetY: [[14, 155], [17.5, 135], [18, 135]], focalLength: 45, fStop: 16 }),
  cut('bloom', 'Bloom', 18, 23.5, { azimuth: [[18, -100, 'linear'], [23.5, -82]], elevation: [[18, 30], [20, 40], [22, 40], [23.5, 52]], distance: [[18, 1350], [20.75, 2300], [21.75, 2300], [22.7, 2700], [23.5, 2250]], targetY: [[18, 160], [20.75, -10], [21.75, -10], [22.75, 260], [23.5, 180]], focalLength: 45, fStop: 22 }),
  cut('unrest', 'Unrest', 23.5, DURATION, { azimuth: [[23.5, -84, 'linear'], [30, -112]], elevation: [[23.5, 52], [24.75, 52], [29.25, 27]], distance: [[23.5, 860], [24.75, 860, PUSH], [29.25, 125]], targetX: [[24.75, 0, EARLY], [29.25, SOLO.x]], targetY: [[23.5, 200], [24.75, 205], [29.25, SOLO.y]], targetZ: [[24.75, 40, EARLY], [29.25, SOLO.z]], focalLength: 32, fStop: 13 }),
];

/**
 * Units are millimetres. 4096 pieces, and every one of them has a place. The first act sorts them, the second closes the sheet
 * twice, the third lets the rings run apart and meet again, turns all of them to gold and opens them into a sun, in which the colours come back and one swell runs outwards. Then the
 * disorder grows again from the smallest exchange to the largest, until a single piece moves in a still field and wakes the others.
 */
export default defineScene({
  name: 'perfect-order',
  title: 'Perfect Order',
  description: '4096 glazed and gilded pieces are sorted by a real sorting network, close into a ring without a gap, bloom into a sun and lose their order again. No piece ever touches another.',
  seed: 5, duration: DURATION, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.3,
  nodes: [
    { id: 'pieces', label: 'Pieces', generator: 'choreography.perfect-order@1', params: { disorder: 'weave' } },
    { id: 'light', label: 'Daylight', generator: 'lighting.daylight-studio@1' },
    ...cuts.map((c) => c.node),
  ],
  output: [ref('pieces', 'scene'), ref('light', 'scene')],
  shots: cuts.map((c) => c.shot),
  tracks: [
    track('pieces', 'order', [...stages(0, 0, SORT), ...stages(23.5, 12, DISTURB)], 'linear'),
    track('pieces', 'ripple', [[9.5, 0], [11, 1]], 'linear'),
    track('pieces', 'form', [[10, 0], [12, 1], [14, 2], [18, 2], [20.75, 3], [22, 3], [23.5, 4], [30, 4]], 'linear'),
    // The fastest ring moves about a third of a spacing per frame. At half a spacing its pieces would seem to flicker or run backwards.
    track('pieces', 'wave', [[14, 0, [0.3, 0, 0.7, 1]], [15.75, 0.15, [0.3, 0, 0.7, 1]], [17.5, 0]]),
    // All gold is the held breath. The colour comes back while the sun opens.
    track('pieces', 'flip', [[15.75, 0], [17.5, 1], [18, 1], [20.5, 2]], 'linear'),
    // The answer to the opening: one swell runs out through all rays at once.
    track('pieces', 'pulse', [[20.6, 0], [22, 1]], 'linear'),
    // Everything rests. One piece turns over and lands, a breath passes, and with its row the first exchange begins.
    track('pieces', 'solo', [[28.4, 0], [29.65, 1]], 'linear'),
    // Every act has its light: low and raking for the sorting, a dark stage with a hard rim for the ring, and a warm swell for
    // the opening. All of it is back where it was at the end.
    track('light', 'sun', [[0, 1700], [10, 1700], [12, 750], [18, 600], [20.6, 2400], [22, 2300], [24.5, 1700], [30, 1700]]),
    track('light', 'sunElevation', [[0, 27], [10, 27], [18, 30], [20.6, 46], [22, 46], [24.5, 27], [30, 27]]),
    track('light', 'sunAzimuth', [[0, -168], [9, -142], [18, -196], [23.5, -150], [30, -168]]),
    track('light', 'sunTemperature', [[0, 4700], [9.5, 5000], [17.5, 3700], [20.5, 3500], [24.5, 4700], [30, 4700]]),
    track('light', 'window', [[0, 4], [10, 4], [12, 1], [18, 1], [20.6, 3], [24.5, 4], [30, 4]]),
    track('light', 'strip', [[0, 12], [10, 12], [12, 28], [18, 38], [20.6, 12], [24.5, 12], [30, 12]]),
    track('light', 'sky', [[0, 0.17], [10, 0.17], [12, 0.06], [18, 0.05], [20.6, 0.22], [22, 0.22], [24.5, 0.17], [30, 0.17]]),
    // The line of reflections travels over the sheet, round the ring and out through the sun.
    track('light', 'stripElevation', [[0, 40], [8, 22], [10.5, 48], [14, 20], [18, 62], [20.6, 30], [22, 58], [30, 40]]),
    // The floor sinks into the dark under the open sun, so that the rays are the brightest thing in the film.
    track('light', 'floor', [[0, [0.008, 0.013, 0.023]], [18, [0.008, 0.013, 0.023]], [20.4, [0.002, 0.0035, 0.008]], [22.25, [0.002, 0.0035, 0.008]], [24.5, [0.008, 0.013, 0.023]], [30, [0.008, 0.013, 0.023]]]),
    track('light', 'plan', [[0, 0.5], [12, 0.5], [18, 0.4], [20, 0.15], [22, 0.15], [24, 0.5], [30, 0.5]]),
    ...cuts.flatMap((c) => c.tracks),
  ],
  grade: { exposure: 0, contrast: 1.12, saturation: 1.05, bloom: 0.03, vignette: 0.22, grain: 0.008 },
});
