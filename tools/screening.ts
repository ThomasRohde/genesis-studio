import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

interface Stream {
  readonly codec_type: string; readonly codec_name: string; readonly duration: string;
  readonly width?: number; readonly height?: number; readonly nb_read_frames?: string;
  readonly channels?: number; readonly sample_rate?: string;
}

/** Check the specific 72-frame Calibration exercise in desktop-smoke, independently of Studio's manifest. */
export function checkScreening(streams: Stream[], picture: Buffer, audio: Buffer): void {
  const film = streams.find((s) => s.codec_type === 'video'), mix = streams.find((s) => s.codec_type === 'audio');
  assert(film && mix, 'Expected one picture and a stereo soundtrack.');
  assert.deepEqual([film.codec_name, film.width, film.height, Number(film.nb_read_frames)], ['h264', 480, 270, 72]);
  assert.deepEqual([mix.codec_name, mix.channels, Number(mix.sample_rate)], ['aac', 2, 48000]);
  assert(Math.abs(Number(film.duration) - 3) < 0.001 && Math.abs(Number(mix.duration) - 3) < 0.03, 'Expected three seconds.');
  assert.equal(picture.length, 72 * 64 * 36);
  let dark = 0, light = 0;
  for (const byte of picture) { if (byte < 60) dark++; if (byte > 80) light++; }
  assert(dark > picture.length / 100 && light > picture.length / 100, 'The calibration picture looks blank.');
  // AAC can round the decoded end up to a complete 1024-sample block.
  assert(audio.length % 4 === 0 && Math.abs(audio.length / 4 - 144000) < 1200, 'Wrong decoded sound length.');
  for (const channel of [0, 2]) {
    let energy = 0;
    for (let i = channel; i < audio.length; i += 4) energy += audio.readInt16LE(i) ** 2;
    assert(Math.sqrt(energy / (audio.length / 4)) > 32, 'A channel of the piano is silent.');
  }
}

export function inspectMovie(folder: string, file: string): void {
  const options = { windowsHide: true, timeout: 60000, maxBuffer: 8 << 20 };
  const report: { streams: Stream[] } = JSON.parse(execFileSync(join(folder, 'ffprobe.exe'), [
    '-v', 'error', '-count_frames', '-show_streams', '-of', 'json', file,
  ], { ...options, encoding: 'utf8' }));
  const decode = (...args: string[]) => execFileSync(join(folder, 'ffmpeg.exe'), [
    '-v', 'error', '-xerror', '-nostdin', '-i', file, ...args, 'pipe:1',
  ], options);
  checkScreening(report.streams,
    decode('-map', '0:v:0', '-vf', 'scale=64:36,format=gray', '-fps_mode', 'passthrough', '-f', 'rawvideo'),
    decode('-map', '0:a:0', '-f', 's16le'));
}
