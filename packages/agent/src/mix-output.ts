import { closeSync, existsSync, openSync, readSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import { addToMix, frameSample, gainAt, interleave, Meter, pcm24, waveHeader, type Stereo } from '@genesis/sound';
import { filmError } from './production.ts';
import type { Lane } from './mix.ts';

export interface MixReport {
  samples: number; frames: number; fps: number; peak: number; loudness: number; clipped: number; attenuation: number;
  recording?: string; tracks: { id: string; peak: number; wave: number[] }[]; warnings: string[];
}
export interface Input { lane: Lane; file: string }
interface Join { file: string; from: number; length: number; ratio: number }
const db = (x: number) => x > 1e-6 ? Math.round(200 * Math.log10(x)) / 10 : -120;
const stereo = (length: number): Stereo => ({ left: new Float32Array(length), right: new Float32Array(length) });
const block = 24_000, safe = 10 ** (-1 / 20);
function floats(file: number, offset: number, length: number, gain = 1): Stereo {
  const data = new Float32Array(length * 2), bytes = new Uint8Array(data.buffer), s = stereo(length);
  for (let pos = 0; pos < bytes.length;) {
    const n = readSync(file, bytes, pos, bytes.length - pos, offset * 8 + pos);
    if (!n) throw filmError('mix', 'The sound source ended unexpectedly.');
    pos += n;
  }
  for (let i = 0; i < length; i++) {
    s.left[i] = data[2 * i] * gain; s.right[i] = data[2 * i + 1] * gain;
    if (!Number.isFinite(s.left[i]) || !Number.isFinite(s.right[i])) throw filmError('samples', 'The sound source has invalid samples.');
  }
  return s;
}
function write(file: number, data: Uint8Array): void {
  for (let n = 0; n < data.length;) {
    const added = writeSync(file, data, n, data.length - n);
    if (!added) throw filmError('disk', 'The soundtrack could not be written. Check free disk space.');
    n += added;
  }
}
function comment(text: string | undefined): Buffer {
  if (!text) return Buffer.alloc(0);
  const bytes = Buffer.from(text + '\0'), part = Buffer.alloc(20 + bytes.length + (bytes.length & 1));
  part.write('LIST'); part.writeUInt32LE(part.length - 8, 4); part.write('INFOICMT', 8); part.writeUInt32LE(bytes.length, 16);
  bytes.copy(part, 20); return part;
}
function sources(input: Input[], fps: number, frames: number, warnings: string[]) {
  const index = (f: number) => frameSample(f, fps);
  const lanes = input.map(({ file, lane }) => {
    const first = index(lane.at), from = index(lane.from), size = Math.floor(statSync(file).size / 8);
    const length = Math.min(size - from, index(Math.min(frames, lane.at + lane.frames)) - first);
    if (length <= 0) throw filmError('mix', `${lane.title} starts outside its sound or the cut. Move, trim or mute this track.`);
    if (lane.role !== 'scene' && first + length + 1 < index(lane.at + lane.frames)) warnings.push(`${lane.title} ends at the edge of its source or the film.`);
    return { file, lane, first, from, length, size, blend: undefined as Join | undefined, head: true, tail: true, peak: 0, wave: new Array<number>(Math.min(512, lane.frames * 4)).fill(0) };
  });
  // Hard cuts between views of the same instant share the source clock. Cross over
  // from the previous ear over 4 ms. A simple split needs no filtering at all.
  for (const a of lanes) if (a.lane.role === 'scene' && (!a.lane.fadeOut || a.lane.after)) {
    const source = a.lane.source;
    if (!('scene' in source)) continue;
    const b = lanes.find((b) => b.lane.role === 'scene' && 'scene' in b.lane.source && source.scene === b.lane.source.scene
      && (!b.lane.fadeIn || b.lane.before) && a.first + a.length === b.first && a.lane.from + a.lane.frames === b.lane.from);
    if (!b) continue;
    const from = a.from + a.length;
    const length = Math.min(b.size - from, index(Math.min(frames, b.lane.at + b.lane.frames)) - b.first);
    const ratio = gainAt(a.lane, a.lane.frames - 1e-6) / gainAt(b.lane, 0);
    if (a.file !== b.file || Math.abs(ratio - 1) > 1e-4) {
      const samples = Math.min(192, a.size - from, Math.floor(length / 2));
      if (samples < 2) continue;
      b.blend = { file: a.file, from, length: samples, ratio };
    }
    a.tail = b.head = false; b.from = from; b.length = length;
  }
  return lanes;
}
/** Two passes, in half-second blocks. One constant gain protects the peaks. No compression, pumping or unreported clipping. */
export async function writeMaster(out: string, frames: number, fps: number, master: number, input: Input[], signal: AbortSignal): Promise<MixReport> {
  signal.throwIfAborted();
  const samples = frameSample(frames, fps), warnings: string[] = [];
  if (samples * 6 > 0xfffffe00) throw filmError('length', 'This soundtrack exceeds the 4 GB limit of a WAV file.');
  const tracks = sources(input, fps, frames, warnings), multiplier = 10 ** (master / 20), meter = new Meter();
  const kinds = new Set(tracks.flatMap(({ lane }) => 'kind' in lane.source ? [lane.source.kind] : []));
  const recording = kinds.size === 2 ? 'Imported and generated audio' : kinds.size ? [...kinds][0] + ' audio' : undefined;
  const note = comment(recording), part = out + '.' + randomBytes(8).toString('hex') + '.part', spool = part + '.f32';
  const files = new Map<string, number>();
  let highest = 0, clipped = 0;
  try {
    const raw = openSync(spool, 'wx+'); files.set(spool, raw);
    for (const { file } of tracks) if (!files.has(file)) files.set(file, openSync(file, 'r'));
    for (let at = 0; at < samples; at += block) {
      signal.throwIfAborted();
      const last = Math.min(samples, at + block), output = stereo(last - at);
      for (const t of tracks) {
        const a = Math.max(at, t.first), b = Math.min(last, t.first + t.length);
        if (a >= b) continue;
        const pos = a - t.first, s = floats(files.get(t.file)!, t.from + pos, b - a);
        const edge = t.blend;
        if (edge && pos < edge.length) {
          const n = Math.min(edge.length - pos, b - a);
          const old = floats(files.get(edge.file)!, edge.from + pos, n, edge.ratio);
          for (let k = 0; k < n; k++) {
            const u = (pos + k) / (edge.length - 1);
            s.left[k] = (1 - u) * old.left[k] + u * s.left[k];
            s.right[k] = (1 - u) * old.right[k] + u * s.right[k];
          }
        }
        for (let i = 0; i < b - a; i++) {
          const value = Math.max(Math.abs(s.left[i]), Math.abs(s.right[i]));
          const bin = Math.floor(t.wave.length * (pos + i) / t.length);
          t.wave[bin] = Math.max(t.wave[bin], value);
          t.peak = Math.max(t.peak, value);
        }
        addToMix(output, a - at, s, pos, t.length, fps, t.lane, t);
      }
      for (const channel of [output.left, output.right]) for (let i = 0; i < channel.length; i++) {
        const v = Math.abs(channel[i] *= multiplier);
        if (!Number.isFinite(v)) throw filmError('level', 'A level in this mix is out of range.');
        if (v > 1) clipped++;
        highest = Math.max(highest, v);
      }
      write(raw, interleave(output));
      await setImmediate();
    }
    const factor = highest > safe ? safe / highest : 1, bytes = openSync(part, 'wx');
    try {
      write(bytes, waveHeader(samples, note.length));
      for (let at = 0; at < samples; at += block) {
        signal.throwIfAborted();
        const data = floats(raw, at, Math.min(block, samples - at), factor);
        meter.push(data); write(bytes, pcm24(data));
        await setImmediate();
      }
      write(bytes, note);
    } finally { closeSync(bytes); }
    signal.throwIfAborted();
    if (existsSync(out)) throw filmError('destination', 'Choose another output file.');
    renameSync(part, out);
    return { samples, frames, fps, peak: db(highest * factor), loudness: meter.value(), clipped, attenuation: Math.round(-200 * Math.log10(factor)) / 10,
      ...(recording ? { recording } : {}), warnings, tracks: tracks.map((t) => ({
        id: t.lane.id, peak: db(t.peak), wave: t.wave.map((v) => t.peak ? Math.round(v / t.peak * 255) : 0),
      })) };
  } finally {
    for (const f of files.values()) closeSync(f);
    rmSync(spool, { force: true }); rmSync(part, { force: true });
  }
}
