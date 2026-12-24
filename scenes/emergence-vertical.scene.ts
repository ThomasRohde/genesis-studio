import { recut, type Ease, type ParamTrack, type ShotCameras } from '@genesis/sdk';
import emergence from './emergence.scene.ts';

/** The colony is a ball round the centre, 190 mm across. `fill` is its width as a share of the width of the picture. */
interface View { azimuth: number; elevation: number; fill: number; above: number; focus: number }
const SIZE = 190;
/** The picture widens by the same factor in every second. An even speed would rush at first and then crawl. */
const AWAY: Ease = [0.333, 0.62, 0.667, 0.847];
/** One shot that drifts evenly from its first view to its last. `height` is the point it looks at. */
const drift = (id: string, label: string, lens: { focalLength: number; fStop: number }, height: number, from: View, to: View, ease: Ease = 'linear') => (start: number, end: number): ShotCameras => ({
  nodes: [{ id: `cam-${id}`, label: `${label} camera`, generator: 'camera.framing@1', params: { subject: [0, height, 0], size: SIZE, ...lens, ...from } }],
  tracks: (Object.keys(from) as (keyof View)[]).filter((k) => from[k] !== to[k]).map((k): ParamTrack => ({ node: `cam-${id}`, param: k, keys: [{ t: start, value: from[k], ease }, { t: end, value: to[k] }] })),
});

/**
 * Emergence for a tall screen. The ball leaves a third of a tall picture empty, so the middle of the film goes closer than
 * the wide one and lets strands and branches run from edge to edge. The first and the last shot show the whole.
 */
export default recut(emergence, {
  name: 'emergence-vertical',
  title: 'Emergence, vertical',
  description: 'Emergence for a tall screen, with cameras of its own.',
  aspect: [9, 16],
  shots: {
    dust: (start, end) => {
      const shot = drift('dust', 'Dust', { focalLength: 85, fStop: 4 }, 0, { azimuth: -40, elevation: 4, fill: 3.5, above: 0, focus: -0.5 }, { azimuth: -62, elevation: 10, fill: 0.86, above: 0.1, focus: -0.44 }, AWAY)(start, end);
      // The first bodies are sharp one by one, as in the wide film. The iris opens as the camera leaves.
      return { ...shot, tracks: [...shot.tracks!, { node: 'cam-dust', param: 'fStop', keys: [{ t: start, value: 22, ease: 'linear' }, { t: start + 3, value: 5, ease: 'linear' }, { t: end, value: 4 }] }] };
    },
    flock: drift('flock', 'Murmuration', { focalLength: 60, fStop: 8 }, 0, { azimuth: -118, elevation: -19, fill: 1.1, above: 0.06, focus: -0.32 }, { azimuth: -92, elevation: -12, fill: 1.24, above: 0.06, focus: -0.32 }),
    veins: drift('veins', 'Veins', { focalLength: 135, fStop: 8 }, 20, { azimuth: -70, elevation: 2, fill: 2, above: 0.05, focus: -0.37 }, { azimuth: -56, elevation: 6, fill: 2.4, above: 0.05, focus: -0.37 }),
    claim: drift('claim', 'Growth', { focalLength: 60, fStop: 8 }, 0, { azimuth: -40, elevation: 34, fill: 1.12, above: 0.08, focus: -0.32 }, { azimuth: -72, elevation: 24, fill: 0.98, above: 0.08, focus: -0.34 }),
    light: drift('light', 'Light', { focalLength: 100, fStop: 7 }, 10, { azimuth: -52, elevation: 4, fill: 1.9, above: 0.05, focus: -0.42 }, { azimuth: -78, elevation: 10, fill: 2.25, above: 0.05, focus: -0.42 }),
    whole: drift('whole', 'Whole', { focalLength: 85, fStop: 4 }, 0, { azimuth: -96, elevation: 2, fill: 1.15, above: 0.08, focus: -0.41 }, { azimuth: -132, elevation: 14, fill: 0.84, above: 0.1, focus: -0.41 }),
  },
});
