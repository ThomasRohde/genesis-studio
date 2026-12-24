import { defineScene, ref, type ParamTrack } from '@genesis/sdk';

/** Keys as [seconds, value]. */
const track = (node: string, param: string, ease: 'smooth' | 'linear', ...keys: readonly (readonly [number, number])[]): ParamTrack => ({ node, param, keys: keys.map(([t, value]) => ({ t, value, ease })) });

/**
 * Units are millimetres. Every five seconds a pulse of white light is at the prism (0.6 s), at the mirrors (2.9 s) and in the
 * crystal (4.3 s). The mirrors swing while no pulse is near them. The last pulse is the brightest, and the loop closes on it.
 */
export default defineScene({
  name: 'light-laboratory',
  title: 'The Light Laboratory',
  description: 'White light falls apart in a prism, crosses the table as a rainbow, and 48 moving mirrors bring every colour back to one crystal at the same instant.',
  seed: 11, duration: 20, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'engine', label: 'Spectrum engine', generator: 'optics.spectrum-engine@1' },
    { id: 'light', label: 'Dark laboratory', generator: 'lighting.optics-lab@1' },
    { id: 'room', label: 'Instrument racks', generator: 'optics.instrument-racks@1' },
    { id: 'cam-ride', label: 'Ride with the pulse', generator: 'camera.orbit@1', params: { focalLength: 38, fStop: 8 } },
    { id: 'cam-film', label: 'Soap film and grating', generator: 'camera.orbit@1', params: { targetY: 74, targetZ: -255, focalLength: 50, fStop: 8 } },
    { id: 'cam-crystal', label: 'Caustics from above', generator: 'camera.orbit@1', params: { targetY: 24, focalLength: 60, fStop: 9 } },
    { id: 'cam-mirrors', label: 'Along the mirrors', generator: 'camera.orbit@1', params: { targetX: 312, targetY: 56, targetZ: -14, focalLength: 60, fStop: 7 } },
    { id: 'cam-wide', label: 'Whole table', generator: 'camera.orbit@1', params: { focalLength: 42, fStop: 10 } },
  ],
  tracks: [
    track('light', 'drift', 'linear', [0, 0], [20, 1]),
    // This lamp would shine into the lens from the table when the camera looks along the mirrors.
    track('light', 'film', 'linear', [10.78, 10], [10.8, 1.2], [13.18, 1.2], [13.2, 10]),
    // The light gathers for the last pulse and is back at its usual strength when the loop starts again.
    track('engine', 'power', 'smooth', [0, 110000], [17.9, 110000], [19.3, 420000], [19.6, 420000], [20, 110000]),
    // The target keeps pace with the light: prism, mirrors, crystal.
    track('cam-ride', 'targetX', 'smooth', [0, -214], [0.9, -196], [2.85, 268], [4.4, 48], [5.6, 36]),
    track('cam-ride', 'targetZ', 'smooth', [0, 34], [0.9, 38], [2.85, 0], [4.4, 180], [5.6, 188]),
    track('cam-ride', 'targetY', 'smooth', [0, 58], [2.85, 50], [5.6, 34]),
    track('cam-ride', 'distance', 'smooth', [0, 250], [1.1, 290], [2.85, 400], [4.4, 330], [5.6, 300]),
    track('cam-ride', 'azimuth', 'smooth', [0, -78], [2.85, -118], [5.6, -112]),
    track('cam-ride', 'elevation', 'smooth', [0, 21], [2.85, 25], [5.6, 27]),
    track('cam-film', 'targetX', 'smooth', [5.6, -84], [7.2, 285], [8, 300]),
    track('cam-film', 'azimuth', 'smooth', [5.6, -98], [7.2, -134], [8, -138]),
    track('cam-film', 'elevation', 'smooth', [5.6, 13], [8, 19]),
    track('cam-film', 'distance', 'smooth', [5.6, 300], [7.2, 400], [8, 380]),
    track('cam-crystal', 'azimuth', 'linear', [8, -150], [10.8, -118]),
    track('cam-crystal', 'elevation', 'linear', [8, 66], [10.8, 56]),
    track('cam-crystal', 'distance', 'linear', [8, 375], [10.8, 400]),
    track('cam-crystal', 'targetX', 'linear', [8, 28], [10.8, 34]),
    track('cam-crystal', 'targetZ', 'linear', [8, 212], [10.8, 206]),
    track('cam-mirrors', 'azimuth', 'linear', [10.8, 150], [13.2, 163]),
    track('cam-mirrors', 'elevation', 'linear', [10.8, 10], [13.2, 15]),
    track('cam-mirrors', 'distance', 'linear', [10.8, 270], [13.2, 320]),
    // From above the whole table down to the crystal, which the last pulse reaches at 19.3 s.
    track('cam-wide', 'azimuth', 'smooth', [13.2, -92], [19.4, -124], [20, -125]),
    track('cam-wide', 'elevation', 'smooth', [13.2, 47], [19.4, 26], [20, 25.5]),
    track('cam-wide', 'distance', 'smooth', [13.2, 920], [19.4, 330], [20, 322]),
    track('cam-wide', 'targetX', 'smooth', [13.2, 20], [19.4, 34], [20, 34]),
    track('cam-wide', 'targetY', 'smooth', [13.2, 10], [19.4, 32], [20, 32]),
    track('cam-wide', 'targetZ', 'smooth', [13.2, -30], [19.4, 192], [20, 192]),
  ],
  output: [ref('engine', 'scene'), ref('light', 'scene'), ref('room', 'scene')],
  shots: [
    { id: 'ride', label: 'Ride', start: 0, end: 5.6, camera: ref('cam-ride', 'camera') },
    { id: 'film', label: 'Film', start: 5.6, end: 8, camera: ref('cam-film', 'camera') },
    { id: 'crystal', label: 'Caustics', start: 8, end: 10.8, camera: ref('cam-crystal', 'camera') },
    { id: 'mirrors', label: 'Mirrors', start: 10.8, end: 13.2, camera: ref('cam-mirrors', 'camera') },
    { id: 'wide', label: 'Whole table', start: 13.2, end: 20, camera: ref('cam-wide', 'camera') },
  ],
  grade: { exposure: 0.1, contrast: 1.18, saturation: 1.08, bloom: 0.08, vignette: 0.35, grain: 0.012 },
});
