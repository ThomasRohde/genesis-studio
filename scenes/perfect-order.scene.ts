import { defineScene, ref, type Ease, type ParamTrack, type SceneNode, type Shot } from '@genesis/sdk';

type Keys = readonly (readonly [seconds: number, value: number, ease?: Ease])[];
const track = (node: string, param: string, keys: Keys, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value, own]) => ({ t, value, ease: own ?? ease })) });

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
const SOLO = { x: (21 - 31.5) * 10, y: 212, z: (59 - 31.5) * 10 };
/**
 * A zoom looks even when the distance grows by equal factors, so the camera leaves slowly while it is close and brakes when
 * it comes close. It turns to another point only while it is far away, where that hardly moves the picture.
 */
const PULL: Ease = [0.55, 0.02, 0.75, 1], PUSH: Ease = [0.25, 0, 0.45, 0.98], LATE: Ease = [0.65, 0, 0.75, 1], EARLY: Ease = [0.25, 0, 0.35, 1];
const cuts = [
  cut('storm', 'Storm', 0, 3.75, { azimuth: [[0, -112, 'linear'], [3.75, -124]], elevation: [[0, 27], [3.75, 22]], distance: [[0, 105, PULL], [3.75, 780]], targetX: [[0, SOLO.x, LATE], [3.75, 0]], targetY: [[0, SOLO.y], [3.75, 215]], targetZ: [[0, SOLO.z, LATE], [3.75, 60]], focalLength: 32, fStop: 13 }),
  cut('breakers', 'Breakers', 3.75, 6, { azimuth: [[3.75, -97, 'linear'], [6, -86]], elevation: [[3.75, 15, 'linear'], [6, 18]], distance: [[3.75, 470, 'linear'], [6, 430]], targetY: 212, focalLength: 30, fStop: 13 }),
  cut('settle', 'Settling', 6, 8, { azimuth: [[6, -64, 'linear'], [8, -70]], elevation: [[6, 50, 'linear'], [8, 44]], distance: [[6, 760, 'linear'], [8, 600]], targetY: 205, focalLength: 40, fStop: 16 }),
  cut('perfect', 'Perfect', 8, 9.5, { azimuth: [[8, -91, 'linear'], [9.5, -90]], elevation: 88, distance: [[8, 1640, 'linear'], [9.5, 1560]], targetY: 205, focalLength: 45, fStop: 16 }),
  cut('swell', 'Swell', 9.5, 10.75, { azimuth: [[9.5, -114, 'linear'], [10.75, -107]], elevation: [[9.5, 23, 'linear'], [10.75, 20]], distance: [[9.5, 270, 'linear'], [10.75, 330]], targetX: 20, targetZ: 40, targetY: 208, focalLength: 45, fStop: 13 }),
  cut('close', 'Closing', 10.75, 14, { azimuth: [[10.75, -40, 'linear'], [14, -72]], elevation: [[10.75, 17], [14, 26]], distance: [[10.75, 1240], [14, 1230]], targetY: [[10.75, 190], [14, 165]], focalLength: 45, fStop: 16 }),
  cut('ring', 'Ring', 14, 18, { azimuth: [[14, -100, 'linear'], [18, -70]], elevation: [[14, 22], [17.5, 36], [18, 36]], distance: [[14, 1220], [17.5, 1130], [18, 1130]], targetY: 158, focalLength: 45, fStop: 16 }),
  cut('bloom', 'Bloom', 18, 23.5, { azimuth: [[18, -96, 'linear'], [23.5, -86]], elevation: [[18, 27], [18.5, 27], [21, 80], [22, 80], [23.5, 52]], distance: [[18, 1350], [20.5, 1950], [22.5, 1900], [23.5, 1250]], targetY: [[18, 165], [20.75, 95], [22, 95], [23.5, 200]], focalLength: 45, fStop: 22 }),
  cut('unrest', 'Unrest', 23.5, DURATION, { azimuth: [[23.5, -84, 'linear'], [30, -112]], elevation: [[23.5, 52], [25.5, 52], [29.25, 27]], distance: [[23.5, 900], [25.5, 1080, PUSH], [29.25, 105]], targetX: [[25.5, 0, EARLY], [29.25, SOLO.x]], targetY: [[23.5, 200], [25.5, 205], [29.25, SOLO.y]], targetZ: [[25.5, 40, EARLY], [29.25, SOLO.z]], focalLength: 32, fStop: 13 }),
];

/**
 * Units are millimetres. 4096 pieces, and every one of them has a place. The first act sorts them, the second closes the sheet
 * twice, the third lets the rings run apart and meet again, turns all of them to gold and opens them into a sun, in which the colours come back. Then the
 * disorder grows again from the smallest exchange to the largest, until a single piece moves in a still field and wakes the others.
 */
export default defineScene({
  name: 'perfect-order',
  title: 'Perfect Order',
  description: '4096 glazed and gilded pieces are sorted by a real sorting network, close into a ring without a gap, bloom into a sun and lose their order again. No piece ever touches another.',
  seed: 5, duration: DURATION, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.3,
  nodes: [
    { id: 'pieces', label: 'Pieces', generator: 'choreography.perfect-order@1' },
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
    // Everything rests. One piece turns over and lands, a breath passes, and with its row the first exchange begins.
    track('pieces', 'solo', [[28.4, 0], [29.65, 1]], 'linear'),
    // The sun wanders and grows warm until the rings open, and is back where it was at the end.
    track('light', 'sun', [[0, 1300], [9.5, 1300], [16.5, 800], [18, 800], [20.5, 2100], [22, 2100], [24.5, 1300], [30, 1300]]),
    track('light', 'sunAzimuth', [[0, -168], [9, -142], [18, -196], [23.5, -150], [30, -168]]),
    track('light', 'sunTemperature', [[0, 4700], [9.5, 5000], [17.5, 3700], [20.5, 3500], [24.5, 4700], [30, 4700]]),
    ...cuts.flatMap((c) => c.tracks),
  ],
  grade: { exposure: 0, contrast: 1.12, saturation: 1.05, bloom: 0.03, vignette: 0.22, grain: 0.008 },
});
