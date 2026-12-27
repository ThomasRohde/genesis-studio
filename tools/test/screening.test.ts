import { describe, expect, it } from 'vitest';
import { checkScreening } from '../screening.ts';

const film = { codec_type: 'video', codec_name: 'h264', duration: '3.0', width: 480, height: 270, nb_read_frames: '72' };
const sound = { codec_type: 'audio', codec_name: 'aac', duration: '3.0', channels: 2, sample_rate: '48000' };
const frames = Buffer.alloc(64 * 36 * 72, Buffer.from([8, 24, 156, 80]));
const samples = Buffer.alloc(48000 * 3 * 4, Buffer.from([0, 3, 0, 2, 0, 253, 0, 254]));

describe('independent screening of the packaged exercise', () => {
  it('accepts 72 real frames and one rounded AAC block', () => {
    checkScreening([film, sound], frames, Buffer.concat([samples, Buffer.alloc(1536)]));
  });
  it('rejects a missing stream, a cropped picture, an incorrect frame count or duration', () => {
    for (const streams of [[film], [film, { ...sound, duration: '2' }], [{ ...film, width: 400 }, sound], [{ ...film, nb_read_frames: '71' }, sound]])
      expect(() => checkScreening(streams, frames, samples)).toThrow();
  });
  it('rejects truncated output even with the expected headers', () => {
    expect(() => checkScreening([film, sound], frames.subarray(128), samples)).toThrow();
    expect(() => checkScreening([film, sound], frames, samples.subarray(24000))).toThrow(/length/);
  });
  it('catches blank pictures and silence in either channel', () => {
    expect(() => checkScreening([film, sound], Buffer.alloc(frames.length), samples)).toThrow(/blank/);
    for (const channel of [0, 2]) {
      const bad = Buffer.from(samples);
      for (let i = channel; i < bad.length; i += 4) bad.writeInt16LE(0, i);
      expect(() => checkScreening([film, sound], frames, bad)).toThrow(/silent/);
    }
  });
});
