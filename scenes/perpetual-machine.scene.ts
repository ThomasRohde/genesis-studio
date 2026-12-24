import { defineScene, ref } from '@genesis/sdk';

/** Units are millimetres. Everything turns from one shaft, and the loop closes exactly after 24 seconds. */
export default defineScene({
  name: 'perpetual-machine',
  title: 'Perpetual Machine',
  description: 'A horological sculpture. A cam raises 144 tappets in a travelling wave, nine spheres roll in its troughs for ever, and a balance beats at its heart while it turns about two axes.',
  seed: 7, duration: 24, fps: 24, loop: true, metresPerUnit: 0.001, shutter: 0.5,
  nodes: [
    { id: 'wave', label: 'Wave and spheres', generator: 'mechanics.wave-cam@1' },
    { id: 'train', label: 'Planetary train', generator: 'mechanics.epicyclic-train@1', params: { bore: 2.8 } },
    // The phase keeps the gold wheel behind or beside the cage for the whole of the last shot.
    { id: 'tourbillon', label: 'Flying tourbillon', generator: 'mechanics.tourbillon@1', params: { phase: -86 } },
    { id: 'frame', label: 'Plates and bezel', generator: 'mechanics.movement-frame@1' },
    { id: 'light', label: 'Studio light', generator: 'lighting.product-studio@1', params: { keyDepth: 340, wellTemperature: 3900, well: 34 } },
    { id: 'cam-hero', label: 'Hero camera', generator: 'camera.orbit@1', params: { azimuth: -84, elevation: 25, distance: 1200, focalLength: 85, fStop: 8, targetY: 38, focusOffset: -110 } },
    { id: 'cam-cradle', label: 'Cradle camera', generator: 'camera.orbit@1', params: { azimuth: -1, elevation: 19, distance: 400, targetRadius: 120, targetY: 62, focalLength: 100, fStop: 11 } },
    { id: 'cam-heart', label: 'Heart camera', generator: 'camera.orbit@1', params: { azimuth: -165, elevation: 30, distance: 700, targetY: 88, focalLength: 100, fStop: 8 } },
  ],
  tracks: [
    // One slow push towards the opening, where the ruby passes at five seconds.
    { node: 'cam-hero', param: 'azimuth', keys: [{ t: 0, value: -84, ease: 'smooth' }, { t: 9, value: -62 }] },
    { node: 'cam-hero', param: 'elevation', keys: [{ t: 0, value: 25, ease: 'smooth' }, { t: 9, value: 19 }] },
    { node: 'cam-hero', param: 'distance', keys: [{ t: 0, value: 1200, ease: 'smooth' }, { t: 9, value: 985 }] },
    // Half the speed of the wave: the pins advance a quarter of their pitch per frame. At the full speed it is half a pitch, and they strobe.
    { node: 'cam-cradle', param: 'azimuth', keys: [{ t: 9, value: -1, ease: 'linear' }, { t: 15.5, value: 48.5 }] },
    { node: 'cam-heart', param: 'azimuth', keys: [{ t: 15.5, value: -165, ease: 'smooth' }, { t: 24, value: -28 }] },
    { node: 'cam-heart', param: 'distance', keys: [{ t: 15.5, value: 720, ease: 'smooth' }, { t: 24, value: 470 }] },
    { node: 'cam-heart', param: 'targetY', keys: [{ t: 15.5, value: 84, ease: 'smooth' }, { t: 24, value: 94 }] },
  ],
  output: [ref('wave', 'scene'), ref('train', 'scene'), ref('tourbillon', 'scene'), ref('frame', 'scene'), ref('light', 'scene')],
  shots: [
    { id: 'hero', label: 'Hero', start: 0, end: 9, camera: ref('cam-hero', 'camera') },
    { id: 'cradle', label: 'Cradle', start: 9, end: 15.5, camera: ref('cam-cradle', 'camera') },
    { id: 'heart', label: 'Heart', start: 15.5, end: 24, camera: ref('cam-heart', 'camera') },
  ],
  grade: { exposure: 0, contrast: 1.18, saturation: 1.1, bloom: 0.05, vignette: 0.45, grain: 0.012 },
});
