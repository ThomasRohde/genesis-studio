#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { decodePng, type Picture } from './image.ts';
import { describeLattice, findLattice } from './lattice.ts';

const USAGE = `Usage: node tools/frames.ts <film, folder of PNG frames, or PNG> … [--count 60]

Looks for a fine grid that the noise filter can leave at every second pixel. It needs no GPU.
--count   frames to look at in each film or folder, evenly spread. 0 looks at all of them.
Use the lossless film. Compression for the web hides the grid or adds patterns of its own.
Exit code 0 means no grid, 1 that a frame shows one, 2 that something could not be read.`;

/** Evenly spread numbers below n, the first and the last among them. */
export const spread = (n: number, count: number): number[] => (count <= 0 || count >= n ? Array.from({ length: n }, (_, i) => i) : count === 1 ? [n >> 1] : Array.from({ length: count }, (_, i) => Math.round((i * (n - 1)) / (count - 1))));

type Frame = readonly [name: string, picture: Picture];
function* folder(path: string, count: number): Generator<Frame> {
  const all = readdirSync(path).filter((f) => f.toLowerCase().endsWith('.png')).sort();
  if (!all.length) throw new Error('no PNG frames in this folder');
  for (const i of spread(all.length, count)) yield [all[i], decodePng(readFileSync(join(path, all[i])))];
}
async function* film(path: string, count: number): AsyncGenerator<Frame> {
  const asked = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-count_packets', '-show_entries', 'stream=width,height,nb_read_packets,avg_frame_rate', '-of', 'json', path], { encoding: 'utf8' });
  if (asked.error || asked.status !== 0) throw new Error(asked.error ? `ffprobe does not start: ${asked.error.message}` : asked.stderr.trim());
  const s = (JSON.parse(asked.stdout) as { streams: { width: number; height: number; nb_read_packets: string; avg_frame_rate: string }[] }).streams[0];
  if (!s) throw new Error('there is no picture in this file');
  const total = Number(s.nb_read_packets), [a, b] = s.avg_frame_rate.split('/').map(Number), wanted = spread(total, count), size = s.width * s.height * 4;
  // One number per frame in a filter would make a long command, so the steps between the wanted frames are written as a rule.
  const rule = wanted.length === total ? '1' : `eq(n,round(selected_n*${total - 1}/${Math.max(1, wanted.length - 1)}))`;
  const p = spawn('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v:0', '-vf', `select='${wanted.length === 1 ? `eq(n,${wanted[0]})` : rule}'`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let errors = ''; p.stderr.on('data', (d: Buffer) => { errors += d.toString(); });
  const closed = new Promise<number | null>((ok) => { p.on('close', ok); p.on('error', (e) => { errors += e.message; ok(-1); }); });
  let seen = 0, parts: Buffer[] = [], have = 0;
  try {
    for await (const chunk of p.stdout as AsyncIterable<Buffer>) {
      parts.push(chunk); have += chunk.length;
      if (have < size) continue;
      let all = Buffer.concat(parts);
      for (; all.length >= size; all = all.subarray(size)) { const n = wanted[seen++]; yield [`${(n / (a / b)).toFixed(2)} s, frame ${n}`, { width: s.width, height: s.height, rgba: Uint8Array.from(all.subarray(0, size)), text: {} }]; }
      parts = [all]; have = all.length;
    }
  } finally { p.kill(); }
  if ((await closed) !== 0) throw new Error(errors.trim() || 'ffmpeg stopped early');
  if (seen !== wanted.length) throw new Error(`only ${seen} of ${wanted.length} frames could be read`);
}

async function main(args: string[]): Promise<number> {
  let count = 60, code = 0; const paths: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--help') { console.log(USAGE); return 0; }
    if (args[i] === '--count') { count = Number(args[++i]); if (!Number.isInteger(count) || count < 0) { console.error('--count needs a whole number'); return 2; } }
    else if (args[i].startsWith('--')) { console.error(`unknown option ${args[i]}\n\n${USAGE}`); return 2; } else paths.push(args[i]);
  }
  if (!paths.length) { console.error(USAGE); return 2; }
  for (const path of paths) {
    let seen = 0, bad = 0;
    try {
      const frames = statSync(path).isDirectory() ? folder(path, count) : path.toLowerCase().endsWith('.png') ? [[path, decodePng(readFileSync(path))] as const] : film(path, count);
      for await (const [name, picture] of frames) { const l = findLattice(picture); seen++; if (!l.ok) { bad++; console.log(`  ✗ ${name}: ${describeLattice(l)}`); } }
      console.log(`${bad ? 'GRID' : 'ok  '} ${path}: ${bad} of ${seen} frames show a grid`);
      if (bad) code = Math.max(code, 1);
    } catch (e) { console.error(`     ${path}: ${e instanceof Error ? e.message : String(e)}`); code = 2; }
  }
  return code;
}
if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
