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
    { id: 'cam-crystal', label: 'Caustics from above', generator: 'camera.orbit@1', params: { targetX: 38, targetY: 24, targetZ: 204, distance: 380, focalLength: 60, fStop: 9 } },
    { id: 'cam-heart', label: 'Inside the crystal', generator: 'camera.orbit@1', params: { targetX: 53, targetY: 49, targetZ: 187, focalLength: 60, fStop: 11 } },
    { id: 'cam-mirrors', label: 'Moving mirrors', generator: 'camera.orbit@1', params: { targetX: 268, targetY: 48, targetZ: 14, focalLength: 50, fStop: 9 } },
    { id: 'cam-wide', label: 'Whole table', generator: 'camera.orbit@1', params: { focalLength: 42, fStop: 10 } },
  ],
  tracks: [
    track('light', 'drift', 'linear', [0, 0], [20, 1]),
    // A stronger edge light draws the mirrors while they move.
    track('light', 'rim', 'linear', [9.78, 1.6], [9.8, 5], [11.28, 5], [11.3, 1.6]),
    // The light gathers for the last pulse and is back at its usual strength when the loop starts again.
    track('engine', 'power', 'smooth', [0, 110000], [17.9, 110000], [19.3, 330000], [19.6, 330000], [20, 110000]),
    // The target keeps pace with the light: prism, mirrors, crystal.
    track('cam-ride', 'targetX', 'smooth', [0, -214], [0.9, -196], [2.85, 268], [4.4, 48], [5, 36]),
    track('cam-ride', 'targetZ', 'smooth', [0, 34], [0.9, 38], [2.85, 0], [4.4, 180], [5, 188]),
    track('cam-ride', 'targetY', 'smooth', [0, 58], [2.85, 50], [5, 34]),
    track('cam-ride', 'distance', 'smooth', [0, 250], [1.1, 290], [2.85, 400], [4.4, 330], [5, 300]),
    track('cam-ride', 'azimuth', 'smooth', [0, -78], [2.85, -118], [5, -112]),
    track('cam-ride', 'elevation', 'smooth', [0, 21], [2.85, 25], [5, 27]),
    track('cam-film', 'targetX', 'smooth', [5, -84], [6.9, 285], [7.7, 300]),
    track('cam-film', 'azimuth', 'smooth', [5, -98], [6.9, -134], [7.7, -138]),
    track('cam-film', 'elevation', 'smooth', [5, 13], [7.7, 19]),
    track('cam-film', 'distance', 'smooth', [5, 300], [6.9, 400], [7.7, 380]),
    // Inside the crystal when the pulse arrives. The full pattern on the disc is kept for the end.
    track('cam-heart', 'azimuth', 'linear', [7.7, -128], [9.8, -104]),
    track('cam-heart', 'elevation', 'linear', [7.7, 14], [9.8, 21]),
    track('cam-heart', 'distance', 'linear', [7.7, 150], [9.8, 128]),
    // The mirrors swing, and every ray follows its mirror.
    track('cam-mirrors', 'azimuth', 'linear', [9.8, -92], [11.3, -106]),
    track('cam-mirrors', 'elevation', 'linear', [9.8, 30], [11.3, 36]),
    track('cam-mirrors', 'distance', 'linear', [9.8, 330], [11.3, 390]),
    // Loose flecks of colour on the disc, from above.
    track('cam-crystal', 'azimuth', 'linear', [11.3, -150], [12.5, -126]),
    track('cam-crystal', 'elevation', 'linear', [11.3, 62], [12.5, 54]),
    // From above the whole table down to the crystal, which the last pulse reaches at 19.3 s.
    track('cam-wide', 'azimuth', 'smooth', [12.5, -92], [19.4, -124], [20, -125]),
    track('cam-wide', 'elevation', 'smooth', [12.5, 47], [19.4, 26], [20, 25.5]),
    track('cam-wide', 'distance', 'smooth', [12.5, 920], [19.4, 330], [20, 322]),
    track('cam-wide', 'targetX', 'smooth', [12.5, 20], [19.4, 34], [20, 34]),
    track('cam-wide', 'targetY', 'smooth', [12.5, 10], [19.4, 32], [20, 32]),
    track('cam-wide', 'targetZ', 'smooth', [12.5, -30], [19.4, 192], [20, 192]),
  ],
  output: [ref('engine', 'scene'), ref('light', 'scene'), ref('room', 'scene')],
  shots: [
    { id: 'ride', label: 'Ride', start: 0, end: 5, camera: ref('cam-ride', 'camera') },
    { id: 'film', label: 'Film', start: 5, end: 7.7, camera: ref('cam-film', 'camera') },
    { id: 'heart', label: 'Inside the crystal', start: 7.7, end: 9.8, camera: ref('cam-heart', 'camera') },
    { id: 'mirrors', label: 'Mirrors', start: 9.8, end: 11.3, camera: ref('cam-mirrors', 'camera') },
    { id: 'crystal', label: 'Flecks', start: 11.3, end: 12.5, camera: ref('cam-crystal', 'camera') },
    { id: 'wide', label: 'Whole table', start: 12.5, end: 20, camera: ref('cam-wide', 'camera') },
  ],
  grade: { exposure: 0.1, contrast: 1.18, saturation: 1.08, bloom: 0.05, vignette: 0.35, grain: 0.012 },
});
