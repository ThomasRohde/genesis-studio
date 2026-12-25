import { RATE } from '@genesis/sound';

export interface Pcm { readonly left: Float32Array<ArrayBuffer>; readonly right: Float32Array<ArrayBuffer> }
const FADE = 0.03;
/** Where a loop stands that started at `from` and has sounded for `since` seconds. */
export const placeIn = (from: number, since: number, duration: number): number => { const t = (from + since) % duration; return t < 0 ? t + duration : t; };

/** Plays one loop, and changes to another at the same place without a click. While it sounds, it is the clock of the picture. */
export class Player {
  private context: AudioContext | null = null;
  private now: { source: AudioBufferSourceNode; gain: GainNode; pcm: Pcm; from: number; at: number; duration: number } | null = null;
  private readonly buffers = new WeakMap<Pcm, AudioBuffer>();
  get playing(): Pcm | null { return this.now?.pcm ?? null; }

  play(pcm: Pcm, from: number): void {
    const c = (this.context ??= new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }));
    if (c.state === 'suspended') void c.resume();
    let buffer = this.buffers.get(pcm);
    if (!buffer) { buffer = c.createBuffer(2, pcm.left.length, RATE); buffer.copyToChannel(pcm.left, 0); buffer.copyToChannel(pcm.right, 1); this.buffers.set(pcm, buffer); }
    const source = c.createBufferSource(), gain = c.createGain(), at = c.currentTime + 0.005, duration = pcm.left.length / RATE;
    source.buffer = buffer; source.loop = true; source.connect(gain).connect(c.destination);
    // The value before the first event counts for one sample, because no sample lies exactly at `at`. That one would be a click.
    gain.gain.value = 0;
    gain.gain.setValueAtTime(0, at); gain.gain.linearRampToValueAtTime(1, at + FADE);
    source.start(at, placeIn(from, 0, duration));
    this.stop();
    this.now = { source, gain, pcm, from, at, duration };
  }
  stop(): void {
    const n = this.now, c = this.context;
    this.now = null;
    if (!n || !c) return;
    const t = Math.max(c.currentTime, n.at);
    n.gain.gain.cancelScheduledValues(t); n.gain.gain.setValueAtTime(c.currentTime < n.at ? 0 : Math.min(1, (c.currentTime - n.at) / FADE), t); n.gain.gain.linearRampToValueAtTime(0, t + FADE);
    n.source.stop(t + FADE + 0.01);
  }
  /** Time in the loop that reaches the ear now, or null while nothing sounds or the browser still waits for a click. */
  time(): number | null {
    const n = this.now, c = this.context;
    if (!n || !c || c.state !== 'running') return null;
    return placeIn(n.from, Math.max(0, c.currentTime - n.at - (c.outputLatency || 0)), n.duration);
  }
}
