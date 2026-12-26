import { RATE, type Stereo } from './render.ts';

/** 24-bit stereo WAV. Samples above full scale are cut, so measure the peak first. */
export function encodeWav(s: Stereo): Uint8Array<ArrayBuffer> {
  const n = s.left.length, out = new Uint8Array(44 + n * 6);
  out.set(waveHeader(n));
  out.set(pcm24(s), 44);
  return out;
}

export function waveHeader(n: number, extra = 0): Uint8Array<ArrayBuffer> {
  const bytes = n * 6, out = new Uint8Array(44), v = new DataView(out.buffer), text = (at: number, t: string): void => { for (let i = 0; i < t.length; i++) out[at + i] = t.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, 36 + bytes + extra, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 6, true); v.setUint16(32, 6, true); v.setUint16(34, 24, true); text(36, 'data'); v.setUint32(40, bytes, true);
  return out;
}

export function pcm24(s: Stereo): Uint8Array<ArrayBuffer> {
  const n = s.left.length, out = new Uint8Array(n * 6);
  for (let i = 0, at = 0; i < n; i++) for (const c of [s.left, s.right]) { const x = Math.round(Math.min(1, Math.max(-1, c[i])) * 8388607); out[at++] = x & 255; out[at++] = (x >> 8) & 255; out[at++] = (x >> 16) & 255; }
  return out;
}
/** Native float samples between the sound worker and the host. Keep headroom until the master is measured. */
export function interleave(s: Stereo): Uint8Array<ArrayBuffer> {
  const data = new Float32Array(s.left.length * 2);
  for (let i = 0; i < s.left.length; i++) { data[i * 2] = s.left[i]; data[i * 2 + 1] = s.right[i]; }
  return new Uint8Array(data.buffer);
}
