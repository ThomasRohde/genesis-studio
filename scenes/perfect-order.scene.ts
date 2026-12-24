import { defineScene, ref, type Ease, type ParamTrack, type SceneNode, type Shot } from '@genesis/sdk';

type Keys = readonly (readonly [seconds: number, value: number, ease?: Ease])[];
const track = (node: string, param: string, keys: Keys, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value, own]) => ({ t, value, ease: own ?? ease })) });

/** 120 beats per minute, so a beat is half a second and every event starts on a frame. */
const DURATION = 30;
/** Seconds that each stage of the network takes. Distances halve, and so does the time, until everything is in place. */
const SORT = [1.5, 1.5, 1, 1, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25, 0.25];
const DISTURB = [0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.375, 0.375, 0.625, 0.625, 1, 1];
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
const cuts = [
  cut('storm', 'Storm', 0, 5, { azimuth: [[0, -122, 'linear'], [5, -106]], elevation: [[0, 31], [2.75, 18], [5, 25]], distance: [[0, 460], [2.75, 690], [5, 740]], targetY: [[0, 205], [2.75, 230], [5, 205]], focalLength: 30, fStop: 16 }),
  cut('settle', 'Settling', 5, 7, { azimuth: [[5, -64, 'linear'], [7, -70]], elevation: [[5, 50, 'linear'], [7, 40]], distance: [[5, 760, 'linear'], [7, 560]], targetY: 205, focalLength: 40, fStop: 16 }),
  cut('click', 'Click', 7, 9.5, { azimuth: [[7, -118, 'linear'], [9.5, -106]], elevation: [[7, 24, 'linear'], [9.5, 20]], distance: [[7, 250, 'linear'], [9.5, 330]], targetX: 20, targetZ: 40, targetY: 208, focalLength: 45, fStop: 11 }),
  cut('close', 'Closing', 9.5, 13.5, { azimuth: [[9.5, -38, 'linear'], [13.5, -72]], elevation: [[9.5, 17], [13.5, 26]], distance: [[9.5, 1150], [13.5, 1080]], targetY: [[9.5, 185], [13.5, 165]], focalLength: 45, fStop: 16 }),
  cut('ring', 'Ring', 13.5, 19, { azimuth: [[13.5, -100, 'linear'], [19, -66]], elevation: [[13.5, 22], [18.5, 38], [19, 38]], distance: [[13.5, 1060], [18.5, 980], [19, 980]], targetY: 162, focalLength: 45, fStop: 16 }),
  cut('bloom', 'Bloom', 19, 24.5, { azimuth: [[19, -100, 'linear'], [24.5, -84]], elevation: [[19, 14], [19.5, 14], [22, 82], [22.75, 82], [24.5, 52]], distance: [[19, 1050], [21.75, 1750], [23.25, 1750], [24.5, 1150]], targetY: [[19, 172], [21.75, 95], [22.75, 95], [24.5, 200]], focalLength: 45, fStop: 22 }),
  cut('unrest', 'Unrest', 24.5, DURATION, { azimuth: [[24.5, -146, 'linear'], [30, -122]], elevation: [[24.5, 30], [27.25, 18], [30, 31]], distance: [[24.5, 460], [27.25, 690], [30, 460]], targetY: [[24.5, 205], [27.25, 230], [30, 205]], focalLength: 30, fStop: 16 }),
];

/**
 * Units are millimetres. 4096 pieces, and every one of them has a place. The first act sorts them, the second closes the sheet
 * twice, the third lets the rings run apart and meet again, turns all of them to gold and opens them into a sun. Then the
 * disorder grows again from the smallest exchange to the largest, which is the one that the film begins with.
 */
export default defineScene({
  name: 'perfect-order',
  title: 'Perfect Order',
  description: '4096 glazed and gilded pieces are sorted by a real sorting network, close into a ring without a gap, bloom into a sun and lose their order again. No piece ever touches another.',
  seed: 5, duration: DURATION, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'pieces', label: 'Pieces', generator: 'choreography.perfect-order@1' },
    { id: 'light', label: 'Daylight', generator: 'lighting.daylight-studio@1' },
    ...cuts.map((c) => c.node),
  ],
  output: [ref('pieces', 'scene'), ref('light', 'scene')],
  shots: cuts.map((c) => c.shot),
  tracks: [
    track('pieces', 'order', [...stages(0, 0, SORT), ...stages(24.5, 12, DISTURB)], 'linear'),
    track('pieces', 'ripple', [[8.5, 0], [10, 1]], 'linear'),
    track('pieces', 'form', [[9, 0], [11, 1], [11.5, 1], [13.5, 2], [19, 2], [21.5, 3], [23, 3], [24.5, 4], [30, 4]], 'linear'),
    // The fastest ring moves about a third of a spacing per frame. At half a spacing its pieces would seem to flicker or run backwards.
    track('pieces', 'wave', [[13.5, 0, [0.3, 0, 0.7, 1]], [15.75, 0.19, [0.3, 0, 0.7, 1]], [18, 0]]),
    track('pieces', 'drift', [[14, 0], [17.5, 0.08]]),
    track('pieces', 'flip', [[17, 0], [18.5, 1], [21, 1], [23, 2]], 'linear'),
    ...cuts.flatMap((c) => c.tracks),
  ],
  grade: { exposure: 0, contrast: 1.12, saturation: 1.05, bloom: 0.03, vignette: 0.22, grain: 0.008 },
});
