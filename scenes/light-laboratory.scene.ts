import { defineScene, ref } from '@genesis/sdk';

/**
 * Units are millimetres. A pulse of white light leaves the lamp every five seconds: it is at the prism after 1.5 s, at the
 * mirrors after 3.8 s and in the crystal after 5.2 s. The mirrors swing while no pulse is near them. The loop closes after twenty.
 */
export default defineScene({
  name: 'light-laboratory',
  title: 'The Light Laboratory',
  description: 'White light falls apart in a prism, crosses the table as a rainbow, and 36 moving mirrors bring every colour back to one crystal at the same instant.',
  seed: 11, duration: 20, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'engine', label: 'Spectrum engine', generator: 'optics.spectrum-engine@1' },
    { id: 'light', label: 'Dark laboratory', generator: 'lighting.optics-lab@1' },
    { id: 'cam-ride', label: 'Ride with the pulse', generator: 'camera.orbit@1', params: { focalLength: 38, fStop: 8 } },
    { id: 'cam-film', label: 'Soap film and grating', generator: 'camera.orbit@1', params: { targetY: 74, targetZ: -255, focalLength: 50, fStop: 8 } },
    { id: 'cam-crystal', label: 'Crystal', generator: 'camera.orbit@1', params: { targetX: 22, targetY: 27, targetZ: 200, focalLength: 60, fStop: 9 } },
    { id: 'cam-mirrors', label: 'Mirrors', generator: 'camera.orbit@1', params: { targetX: 285, targetY: 52, targetZ: -8, focalLength: 60, fStop: 9 } },
    { id: 'cam-wide', label: 'Whole table', generator: 'camera.orbit@1', params: { targetX: 45, targetY: 38, focalLength: 42, fStop: 11 } },
  ],
  tracks: [
    // The target keeps pace with the light: prism, mirrors, crystal.
    { node: 'cam-ride', param: 'targetX', keys: [{ t: 0, value: -222, ease: 'smooth' }, { t: 1.7, value: -196, ease: 'smooth' }, { t: 3.75, value: 268, ease: 'smooth' }, { t: 5.3, value: 48, ease: 'smooth' }, { t: 6.6, value: 36 }] },
    { node: 'cam-ride', param: 'targetZ', keys: [{ t: 0, value: 30, ease: 'smooth' }, { t: 1.7, value: 38, ease: 'smooth' }, { t: 3.75, value: 0, ease: 'smooth' }, { t: 5.3, value: 180, ease: 'smooth' }, { t: 6.6, value: 188 }] },
    { node: 'cam-ride', param: 'targetY', keys: [{ t: 0, value: 58, ease: 'smooth' }, { t: 3.75, value: 50, ease: 'smooth' }, { t: 6.6, value: 34 }] },
    { node: 'cam-ride', param: 'distance', keys: [{ t: 0, value: 250, ease: 'smooth' }, { t: 1.9, value: 300, ease: 'smooth' }, { t: 3.75, value: 400, ease: 'smooth' }, { t: 5.3, value: 330, ease: 'smooth' }, { t: 6.6, value: 300 }] },
    { node: 'cam-ride', param: 'azimuth', keys: [{ t: 0, value: -72, ease: 'smooth' }, { t: 3.75, value: -118, ease: 'smooth' }, { t: 6.6, value: -112 }] },
    { node: 'cam-ride', param: 'elevation', keys: [{ t: 0, value: 20, ease: 'smooth' }, { t: 3.75, value: 25, ease: 'smooth' }, { t: 6.6, value: 27 }] },
    { node: 'cam-film', param: 'targetX', keys: [{ t: 6.6, value: -78, ease: 'smooth' }, { t: 9.2, value: 300 }] },
    { node: 'cam-film', param: 'azimuth', keys: [{ t: 6.6, value: -98, ease: 'smooth' }, { t: 9.2, value: -138 }] },
    { node: 'cam-film', param: 'elevation', keys: [{ t: 6.6, value: 13, ease: 'smooth' }, { t: 9.2, value: 19 }] },
    { node: 'cam-film', param: 'distance', keys: [{ t: 6.6, value: 330, ease: 'smooth' }, { t: 9.2, value: 420 }] },
    { node: 'cam-crystal', param: 'azimuth', keys: [{ t: 9.2, value: -128, ease: 'linear' }, { t: 12, value: -112 }] },
    { node: 'cam-crystal', param: 'elevation', keys: [{ t: 9.2, value: 17, ease: 'linear' }, { t: 12, value: 24 }] },
    { node: 'cam-crystal', param: 'distance', keys: [{ t: 9.2, value: 300, ease: 'linear' }, { t: 12, value: 340 }] },
    { node: 'cam-mirrors', param: 'azimuth', keys: [{ t: 12, value: -168, ease: 'linear' }, { t: 14.4, value: -150 }] },
    { node: 'cam-mirrors', param: 'elevation', keys: [{ t: 12, value: 15, ease: 'linear' }, { t: 14.4, value: 21 }] },
    { node: 'cam-mirrors', param: 'distance', keys: [{ t: 12, value: 350, ease: 'linear' }, { t: 14.4, value: 390 }] },
    { node: 'cam-wide', param: 'azimuth', keys: [{ t: 14.4, value: -116, ease: 'smooth' }, { t: 20, value: -96 }] },
    { node: 'cam-wide', param: 'elevation', keys: [{ t: 14.4, value: 19, ease: 'smooth' }, { t: 20, value: 38 }] },
    { node: 'cam-wide', param: 'distance', keys: [{ t: 14.4, value: 640, ease: 'smooth' }, { t: 20, value: 960 }] },
    { node: 'cam-wide', param: 'targetZ', keys: [{ t: 14.4, value: 90, ease: 'smooth' }, { t: 20, value: 0 }] },
  ],
  output: [ref('engine', 'scene'), ref('light', 'scene')],
  shots: [
    { id: 'ride', label: 'Ride', start: 0, end: 6.6, camera: ref('cam-ride', 'camera') },
    { id: 'film', label: 'Film', start: 6.6, end: 9.2, camera: ref('cam-film', 'camera') },
    { id: 'crystal', label: 'Crystal', start: 9.2, end: 12, camera: ref('cam-crystal', 'camera') },
    { id: 'mirrors', label: 'Mirrors', start: 12, end: 14.4, camera: ref('cam-mirrors', 'camera') },
    { id: 'wide', label: 'Whole table', start: 14.4, end: 20, camera: ref('cam-wide', 'camera') },
  ],
  grade: { exposure: 0, contrast: 1.12, saturation: 1.08, bloom: 0.08, vignette: 0.35, grain: 0.012 },
});
