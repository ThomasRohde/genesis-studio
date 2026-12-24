import { recut, type Ease, type ParamTrack } from '@genesis/sdk';
import machine from './perpetual-machine.scene.ts';

type Keys = readonly (readonly [seconds: number, value: number])[];
const track = (node: string, param: string, keys: Keys, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/** Straight above the centre, with the whole disc in the picture. The film starts here and comes back here, so it closes without a cut. */
const SIZE = 390, HEART = 110, above = { azimuth: -110, elevation: 84, fill: 0.98, above: 0.1, focus: -0.1 };

/**
 * The machine is wide and flat, so a tall picture needs height from the camera: down on the disc, close along the ring with
 * the balance above it, and round the tower of the balance. What matters stays clear of the buttons and the title of a Short.
 */
export default recut(machine, {
  name: 'perpetual-machine-vertical',
  title: 'Perpetual Machine, vertical',
  description: 'The Perpetual Machine for a tall screen, with cameras of its own.',
  aspect: [9, 16],
  shots: {
    hero: (a, b) => ({
      nodes: [{ id: 'cam-hero', label: 'Hero camera', generator: 'camera.framing@1', params: { subject: [0, 80, 0], size: SIZE, focalLength: 100, fStop: 16, focus: above.focus } }],
      tracks: [
        track('cam-hero', 'azimuth', [[a, above.azimuth], [b, -72]]), track('cam-hero', 'elevation', [[a, above.elevation], [b, 30]]),
        track('cam-hero', 'fill', [[a, above.fill], [b, 1.8]]), track('cam-hero', 'above', [[a, above.above], [b, 0.12]]),
      ],
    }),
    // The azimuth is that of the wide film: at this speed the pins do not strobe.
    cradle: (a, b) => ({
      nodes: [{ id: 'cam-cradle', label: 'Cradle camera', generator: 'camera.orbit@1', params: { elevation: 24, distance: 275, targetRadius: 112, targetY: 74, focalLength: 90, fStop: 18 } }],
      tracks: [track('cam-cradle', 'azimuth', [[a, -1], [b, 48.5]], 'linear')],
    }),
    heart: (a, b) => ({
      nodes: [{ id: 'cam-heart', label: 'Heart camera', generator: 'camera.framing@1', params: { subject: [0, 80, 0], size: HEART, focalLength: 100, fStop: 16 } }],
      tracks: [
        // It stays with the balance for the first half and then rises, in one movement.
        track('cam-heart', 'azimuth', [[a, above.azimuth - 100], [b, above.azimuth]]), track('cam-heart', 'elevation', [[a, 27], [b, above.elevation]], [0.42, 0, 0.5, 1]),
        track('cam-heart', 'fill', [[a, 0.94], [b, (above.fill * HEART) / SIZE]], [0.42, 0, 0.5, 1]), track('cam-heart', 'above', [[a, 0.08], [b, above.above]]),
        track('cam-heart', 'focus', [[a, -0.1], [b, (above.focus * SIZE) / HEART]]),
      ],
    }),
  },
});
