import { ModelBuilder, PLAIN } from './build.ts';
import { damaged } from './limits.ts';

/** STL has triangles and nothing else. Its programs count upwards along z, the studio along y. Edges below this angle are taken as round. */
export const CREASE = (32 * Math.PI) / 180;
const upright = (p: Float64Array): Float64Array => { for (let i = 0; i < p.length; i += 3) { const y = p[i + 1]; p[i + 1] = p[i + 2]; p[i + 2] = -y; } return p; };

export function readStl(b: ModelBuilder, bytes: Uint8Array): void {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.length >= 84 ? v.getUint32(80, true) : 0;
  const words = /^\s*solid\b/.test(new TextDecoder('latin1').decode(bytes.subarray(0, 200)));
  let points: Float64Array;
  if (bytes.length >= 84 && (bytes.length === 84 + n * 50 || (!words && bytes.length > 84 + n * 50 && n > 0))) {
    b.reserve(n);
    points = new Float64Array(n * 9);
    for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) points[t * 9 + k] = v.getFloat32(84 + t * 50 + 12 + k * 4, true);
  } else if (words) {
    const text = new TextDecoder('latin1').decode(bytes), found: number[] = [];
    for (const m of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) { found.push(Number(m[1]), Number(m[2]), Number(m[3])); if (found.length % 9 === 0) b.reserve(1); }
    if (found.length === 0 || found.length % 9 !== 0) throw damaged('it holds no complete triangles');
    points = new Float64Array(found);
  } else throw damaged('its length does not fit the number of its triangles');
  if (points.length) b.addSoup('plain', PLAIN, upright(points), CREASE);
}
