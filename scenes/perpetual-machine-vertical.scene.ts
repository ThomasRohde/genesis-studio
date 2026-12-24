import { recut, type Ease, type ParamTrack } from '@genesis/sdk';
import machine from './perpetual-machine.scene.ts';

type Keys = readonly (readonly [seconds: number, value: number])[];
const track = (node: string, param: string, keys: Keys, ease: Ease = 'smooth'): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/** The camera rises late and falls early, so that it hangs above the disc for a moment only, where the film begins again. */
const RISE: Ease = [0.45, 0, 0.68, 1], FALL: Ease = [0.2, 0, 0.45, 1];
/**
 * The light of the scene, with a faster dawn and a later dusk, because a Short is judged by its first second. Between them
 * its keys stay as they are, so the ray still finds the ruby in the quiet of the middle shot.
 */
const DAWN = 1.5, DUSK = 22.4;
const light = machine.tracks!.filter((t) => t.node === 'light').map((t): ParamTrack => {
  const day = t.keys.filter((k) => k.t > 1.6 && k.t <= 20), night = t.keys[0].value, smooth = (at: number, value: ParamTrack['keys'][number]['value']) => ({ t: at, value, ease: 'smooth' as const });
  return { ...t, keys: [smooth(0, night), smooth(t.param === 'keyAzimuth' ? 2.4 : DAWN, day[0].value), ...day.slice(1), smooth(DUSK, day.at(-1)!.value), smooth(machine.duration, night)] };
});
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
  tracks: light,
  shots: {
    hero: (a, b) => ({
      nodes: [{ id: 'cam-hero', label: 'Hero camera', generator: 'camera.framing@1', params: { subject: [0, 80, 0], size: SIZE, focalLength: 100, fStop: 16, focus: above.focus } }],
      tracks: [
        track('cam-hero', 'azimuth', [[a, above.azimuth], [b, -72]], FALL), track('cam-hero', 'elevation', [[a, above.elevation], [b, 30]], FALL),
        track('cam-hero', 'fill', [[a, above.fill], [b, 1.8]], FALL), track('cam-hero', 'above', [[a, above.above], [b, 0.12]], FALL),
      ],
    }),
    // The speed is that of the wide film, where the pins do not strobe. The angle brings the ruby in as the room grows quiet, and to the middle when the ray finds it.
    cradle: (a, b) => ({
      nodes: [{ id: 'cam-cradle', label: 'Cradle camera', generator: 'camera.orbit@1', params: { elevation: 18, distance: 275, targetRadius: 112, targetY: 74, focalLength: 90, fStop: 18 } }],
      tracks: [track('cam-cradle', 'azimuth', [[a, 12], [b, 61.5]], 'linear')],
    }),
    heart: (a, b) => ({
      nodes: [{ id: 'cam-heart', label: 'Heart camera', generator: 'camera.framing@1', params: { subject: [0, 80, 0], size: HEART, focalLength: 100, fStop: 16 } }],
      tracks: [
        // It begins at the open face of the balance and keeps the gold wheel beside or behind it. In one movement it rises to the start of the film.
        track('cam-heart', 'azimuth', [[a, above.azimuth + 70], [b, above.azimuth]]), track('cam-heart', 'elevation', [[a, 27], [b, above.elevation]], RISE),
        track('cam-heart', 'fill', [[a, 0.94], [b, (above.fill * HEART) / SIZE]], RISE), track('cam-heart', 'above', [[a, 0.08], [b, above.above]]),
        track('cam-heart', 'focus', [[a, -0.1], [b, (above.focus * SIZE) / HEART]]),
      ],
    }),
  },
});
