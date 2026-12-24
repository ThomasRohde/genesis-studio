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
    // The phase turns the open face of the balance to the camera at three seconds, when the light arrives.
    { id: 'tourbillon', label: 'Flying tourbillon', generator: 'mechanics.tourbillon@1', params: { phase: 48 } },
    { id: 'frame', label: 'Plates and bezel', generator: 'mechanics.movement-frame@1' },
    { id: 'light', label: 'Studio light', generator: 'lighting.product-studio@1', params: { keyDepth: 340, wellTemperature: 3900, well: 34 } },
    { id: 'ray', label: 'Ray from the balance to the ruby', generator: 'lighting.ray-to-stone@1', params: { power: 0, gathered: 0.16 } },
    { id: 'cam-hero', label: 'Hero camera', generator: 'camera.framing@1', params: { subject: [0, 96.5, 0], size: 60, focalLength: 85, fStop: 11 } },
    { id: 'cam-cradle', label: 'Cradle camera', generator: 'camera.orbit@1', params: { azimuth: -1, elevation: 9, distance: 400, targetRadius: 120, targetY: 69, focalLength: 100, fStop: 11 } },
    { id: 'cam-heart', label: 'Heart camera', generator: 'camera.framing@1', params: { subject: [0, 96.5, 0], size: 60, focalLength: 85, fStop: 11 } },
  ],
  tracks: [
    // Night, a light that swings in and sets the metal on fire, and night again. The last picture is the first one.
    { node: 'light', param: 'keyAzimuth', keys: [{ t: 0, value: -70, ease: 'smooth' }, { t: 1.6, value: -70, ease: 'smooth' }, { t: 4.2, value: 0, ease: 'smooth' }, { t: 20, value: 0, ease: 'smooth' }, { t: 24, value: -70 }] },
    // In the middle shot the lamps are weaker, because the blurred cage would flash in them.
    // While the ruby crosses the picture the room grows quiet, so that its moment has the light to itself. The lamps come back with the balance.
    { node: 'light', param: 'key', keys: [{ t: 0, value: 0.25, ease: 'smooth' }, { t: 1.6, value: 0.25, ease: 'smooth' }, { t: 3.4, value: 14, ease: 'smooth' }, { t: 8.99, value: 14, ease: 'smooth' }, { t: 9, value: 7, ease: 'smooth' }, { t: 11.2, value: 7, ease: 'smooth' }, { t: 13, value: 1.2, ease: 'smooth' }, { t: 15.5, value: 1.2, ease: 'smooth' }, { t: 16.5, value: 14, ease: 'smooth' }, { t: 20, value: 14, ease: 'smooth' }, { t: 23.4, value: 0.25 }] },
    { node: 'light', param: 'strip', keys: [{ t: 0, value: 2.5, ease: 'smooth' }, { t: 1.6, value: 2.5, ease: 'smooth' }, { t: 3.4, value: 22, ease: 'smooth' }, { t: 8.99, value: 22, ease: 'smooth' }, { t: 9, value: 14, ease: 'smooth' }, { t: 11.2, value: 14, ease: 'smooth' }, { t: 13, value: 1.5, ease: 'smooth' }, { t: 15.5, value: 1.5, ease: 'smooth' }, { t: 16.5, value: 22, ease: 'smooth' }, { t: 20, value: 22, ease: 'smooth' }, { t: 23.4, value: 2.5 }] },
    { node: 'light', param: 'front', keys: [{ t: 0, value: 0.02, ease: 'smooth' }, { t: 1.6, value: 0.02, ease: 'smooth' }, { t: 3.4, value: 5, ease: 'smooth' }, { t: 11.2, value: 5, ease: 'smooth' }, { t: 13, value: 0.15, ease: 'smooth' }, { t: 15.5, value: 0.15, ease: 'smooth' }, { t: 16.5, value: 5, ease: 'smooth' }, { t: 20, value: 5, ease: 'smooth' }, { t: 23.4, value: 0.02 }] },
    { node: 'light', param: 'fill', keys: [{ t: 0, value: 0.05, ease: 'smooth' }, { t: 1.6, value: 0.05, ease: 'smooth' }, { t: 3.4, value: 1.2, ease: 'smooth' }, { t: 11.2, value: 1.2, ease: 'smooth' }, { t: 13, value: 0.15, ease: 'smooth' }, { t: 15.5, value: 0.15, ease: 'smooth' }, { t: 16.5, value: 1.2, ease: 'smooth' }, { t: 20, value: 1.2, ease: 'smooth' }, { t: 23.4, value: 0.05 }] },
    { node: 'light', param: 'kicker', keys: [{ t: 0, value: 24, ease: 'smooth' }, { t: 1.6, value: 24, ease: 'smooth' }, { t: 3.4, value: 48, ease: 'smooth' }, { t: 8.99, value: 48, ease: 'smooth' }, { t: 9, value: 20, ease: 'smooth' }, { t: 11.2, value: 20, ease: 'smooth' }, { t: 13, value: 4, ease: 'smooth' }, { t: 15.5, value: 4, ease: 'smooth' }, { t: 16.5, value: 48, ease: 'smooth' }, { t: 20, value: 48, ease: 'smooth' }, { t: 23.4, value: 24 }] },
    // Low in the dark, where the blades in front would outshine the balance, and high when the opening shows the cam.
    { node: 'light', param: 'well', keys: [{ t: 0, value: 4, ease: 'smooth' }, { t: 1.6, value: 4, ease: 'smooth' }, { t: 5, value: 34, ease: 'smooth' }, { t: 7, value: 55, ease: 'smooth' }, { t: 8.99, value: 55, ease: 'smooth' }, { t: 9, value: 9, ease: 'smooth' }, { t: 11.2, value: 9, ease: 'smooth' }, { t: 13, value: 3, ease: 'smooth' }, { t: 15.5, value: 3, ease: 'smooth' }, { t: 16.5, value: 34, ease: 'smooth' }, { t: 20, value: 34, ease: 'smooth' }, { t: 23.4, value: 4 }] },
    // The ruby turns 15° a second. The balance throws a ray at it, and the red light that it gathers runs over the pins.
    { node: 'ray', param: 'azimuth', keys: [{ t: 0, value: 200, ease: 'linear' }, { t: 24, value: 560 }] },
    { node: 'ray', param: 'power', keys: [{ t: 0, value: 0, ease: 'smooth' }, { t: 12.9, value: 0, ease: 'smooth' }, { t: 14.4, value: 3200, ease: 'smooth' }, { t: 15.6, value: 3200, ease: 'smooth' }, { t: 17.4, value: 0, ease: 'smooth' }, { t: 24, value: 0 }] },
    // Low and close in the dark, then up and back while the light shows the whole machine.
    { node: 'cam-hero', param: 'azimuth', keys: [{ t: 0, value: -76, ease: 'smooth' }, { t: 1.5, value: -76, ease: 'smooth' }, { t: 9, value: -50 }] },
    { node: 'cam-hero', param: 'elevation', keys: [{ t: 0, value: 5, ease: 'smooth' }, { t: 1.5, value: 5, ease: 'smooth' }, { t: 9, value: 21 }] },
    { node: 'cam-hero', param: 'fill', keys: [{ t: 0, value: 0.3, ease: 'smooth' }, { t: 1.5, value: 0.3, ease: 'smooth' }, { t: 9, value: 0.155 }] },
    { node: 'cam-hero', param: 'across', keys: [{ t: 0, value: 0.16, ease: 'smooth' }, { t: 1.5, value: 0.16, ease: 'smooth' }, { t: 9, value: 0 }] },
    { node: 'cam-hero', param: 'above', keys: [{ t: 0, value: 0.09, ease: 'smooth' }, { t: 1.5, value: 0.09, ease: 'smooth' }, { t: 9, value: 0.03 }] },
    // Half the speed of the wave: the pins advance a quarter of their pitch per frame. At the full speed it is half a pitch, and they strobe.
    { node: 'cam-cradle', param: 'azimuth', keys: [{ t: 9, value: -1, ease: 'linear' }, { t: 15.5, value: 48.5 }] },
    { node: 'cam-cradle', param: 'targetY', keys: [{ t: 9, value: 69, ease: 'smooth' }, { t: 12, value: 69, ease: 'smooth' }, { t: 14.4, value: 74 }] },
    // Cuts to the open face of the balance, from above, and withdraws to the exact pose of the opening, so the film has no visible seam.
    { node: 'cam-heart', param: 'azimuth', keys: [{ t: 15.5, value: -44, ease: 'smooth' }, { t: 24, value: -76 }] },
    { node: 'cam-heart', param: 'elevation', keys: [{ t: 15.5, value: 30, ease: 'smooth' }, { t: 24, value: 5 }] },
    { node: 'cam-heart', param: 'fill', keys: [{ t: 15.5, value: 0.5, ease: 'smooth' }, { t: 24, value: 0.3 }] },
    { node: 'cam-heart', param: 'across', keys: [{ t: 15.5, value: 0, ease: 'smooth' }, { t: 24, value: 0.16 }] },
    { node: 'cam-heart', param: 'above', keys: [{ t: 15.5, value: 0, ease: 'smooth' }, { t: 24, value: 0.09 }] },
  ],
  output: [ref('wave', 'scene'), ref('train', 'scene'), ref('tourbillon', 'scene'), ref('frame', 'scene'), ref('light', 'scene'), ref('ray', 'scene')],
  shots: [
    { id: 'hero', label: 'Hero', start: 0, end: 9, camera: ref('cam-hero', 'camera') },
    { id: 'cradle', label: 'Cradle', start: 9, end: 15.5, camera: ref('cam-cradle', 'camera') },
    { id: 'heart', label: 'Heart', start: 15.5, end: 24, camera: ref('cam-heart', 'camera') },
  ],
  grade: { exposure: 0, contrast: 1.18, saturation: 1.1, bloom: 0.05, vignette: 0.45, grain: 0.012 },
});
