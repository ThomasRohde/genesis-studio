import { defineGenerator, p, type AreaLight, type Vec3 } from '@genesis/sdk';

/** Three soft sources around the origin in an almost black room. */
export const voidStage = defineGenerator({
  id: 'lighting.void', version: '1.0.0', category: 'lighting',
  title: 'Void with three soft lights', summary: 'A large key above, a cold rim behind and a weak warm fill from below, in an almost black room. Made for subjects that float.',
  tags: ['light', 'dark'], temporal: 'static', cost: { cookMs: 1 },
  params: {
    size: p.float(100, { min: 1, max: 5000, scale: 'log', group: 'Setup', locked: true, description: 'Radius of the subject.' }),
    key: p.float(9, { min: 0, max: 200, group: 'Key' }), keyColor: p.color([1, 0.93, 0.84], { group: 'Key' }), keyAzimuth: p.float(-140, { min: -360, max: 360, unit: '°', group: 'Key' }), keyElevation: p.float(52, { min: -90, max: 90, unit: '°', group: 'Key' }),
    rim: p.float(14, { min: 0, max: 200, group: 'Rim' }), rimColor: p.color([0.5, 0.74, 1], { group: 'Rim' }), rimAzimuth: p.float(48, { min: -360, max: 360, unit: '°', group: 'Rim' }), rimElevation: p.float(12, { min: -90, max: 90, unit: '°', group: 'Rim' }),
    fill: p.float(0.5, { min: 0, max: 50, group: 'Fill' }), fillColor: p.color([1, 0.62, 0.42], { group: 'Fill' }),
    ambient: p.float(0.012, { min: 0, max: 1, group: 'Fill' }),
  },
  inputs: {}, outputs: { scene: { type: 'scene' } },
  cook({ params: q }) {
    const rad = Math.PI / 180, R = q.size;
    const light = (name: string, az: number, el: number, distance: number, w: number, h: number, colour: Vec3, power: number): AreaLight => ({
      name, shape: 'rect', target: [0, 0, 0], size: [w * R, h * R], radiance: [colour[0] * power, colour[1] * power, colour[2] * power], falloff: 0.7,
      position: [Math.cos(az * rad) * Math.cos(el * rad) * distance * R, Math.sin(el * rad) * distance * R, -Math.sin(az * rad) * Math.cos(el * rad) * distance * R],
    });
    const a = q.ambient.toFixed(5);
    return { outputs: { scene: { kind: 'scene', instances: [], environment: { wgsl: `fn environment(d: vec3f) -> vec3f { return ${a} * mix(vec3f(0.35, 0.42, 0.6), vec3f(1.0, 0.95, 0.9), smoothstep(-0.6, 1.0, d.y)); }` }, lights: [
      light('key', q.keyAzimuth, q.keyElevation, 4, 3, 2, q.keyColor, q.key), light('rim', q.rimAzimuth, q.rimElevation, 4, 0.8, 3.4, q.rimColor, q.rim), light('fill', -90, -55, 4, 3, 3, q.fillColor, q.fill),
    ].filter((l) => Math.max(...l.radiance) > 0) } } };
  },
});
