import type { ProductionView } from '@genesis/agent/production';
import type { Session } from './session.ts';
import { followPreview } from './renders.tsx';
import { trouble } from './direction.ts';

interface Job { id: string; state: string; out: string; done: number; total: number; error?: { message: string }[] }
const wait = () => new Promise<void>((ok) => setTimeout(ok, 320));

/** One picture can supply the time and one the sound. A version that ends early stays on its last frame. */
export class ReviewClock {
  readonly videos = new Map<string, HTMLVideoElement>();
  readonly urls = new Map<string, string>();
  private raf = 0;
  private generation = 0;
  private job?: string;
  playing = false;
  busy = '';
  error = '';
  frame: number;
  fps: number;
  length = 1;
  audio = '';
  readonly session: Session;
  readonly tick: () => void;
  constructor(session: Session, at: number, fps: number, tick: () => void) {
    this.session = session; this.tick = tick;
    this.frame = at; this.fps = fps;
  }
  bind(key: string, v: HTMLVideoElement | null): void {
    if (v) this.videos.set(key, v); else this.videos.delete(key);
  }
  listen(key: string): void {
    this.audio = key;
    for (const [k, v] of this.videos) v.muted = k !== key;
    this.tick();
  }
  pause(): void {
    const snap = this.playing;
    this.playing = false;
    cancelAnimationFrame(this.raf);
    for (const v of this.videos.values()) {
      v.pause();
      if (snap) this.align(v);
    }
  }
  seek(n: number): void {
    this.pause(); this.frame = Math.max(0, Math.min(this.length - 1, n));
    for (const v of this.videos.values()) this.align(v);
    this.tick();
  }
  align(v: HTMLVideoElement): void {
    if (v.readyState) v.currentTime = Math.max(0, Math.min(this.frame / this.fps, v.duration - 1 / this.fps));
  }
  async toggle(): Promise<void> {
    if (this.playing) { this.pause(); this.tick(); return; }
    const all = [...this.videos.values()].filter((v) => v.readyState);
    const first = all.sort((a, b) => b.duration - a.duration)[0];
    if (!first || all.length !== this.videos.size) { this.error = 'Wait for all the previews to load.'; this.tick(); return; }
    if (this.frame >= this.length - 1) this.seek(0);
    this.playing = true; this.error = ''; this.listen(this.audio);
    try {
      await Promise.all(all.map((v) => this.frame / this.fps < v.duration ? v.play() : Promise.resolve()));
      if (!this.playing) return;
      const follow = () => {
        if (!this.playing) return;
        const t = first.currentTime;
        if (first.ended) { this.seek(this.length - 1); return; }
        for (const v of all) if (v !== first && !v.seeking && t < v.duration && Math.abs(v.currentTime - t) > 1 / this.fps) v.currentTime = t;
        const n = Math.min(this.length - 1, Math.floor(t * this.fps + 1e-5));
        if (n !== this.frame) { this.frame = n; this.tick(); }
        this.raf = requestAnimationFrame(follow);
      };
      follow();
    } catch { if (this.playing) { this.pause(); this.error = 'One preview did not play. Try again.'; this.tick(); } }
  }
  cancel(): void {
    this.generation++; this.pause();
    const id = this.job;
    if (id) void this.session.call('job.cancel', { id }).catch(() => undefined);
    this.job = undefined; this.busy = '';
  }
  /** Use the export path so that dissolves, the score and recording disclosure agree with delivery. */
  async draw(f: ProductionView, keys: string[]): Promise<void> {
    this.cancel(); this.error = '';
    const n = this.generation, s = this.session;
    try {
      for (const [index, take] of keys.entries()) {
        if (this.urls.has(take)) continue;
        this.busy = `Preview ${index + 1} of ${keys.length}`; this.tick();
        const latest = await s.call<ProductionView>('production.read', { id: f.id });
        if (n !== this.generation) return;
        if (latest.content !== f.content) throw Error('The film changed. Refresh the comparison to preview the new cut.');
        let job = await s.call<Job>('sequence.render', { id: f.id, base: latest.base, take: take || undefined, width: 640 });
        followPreview(s, job.id);
        if (n !== this.generation) { if (job.state === 'running') await s.call('job.cancel', { id: job.id }); return; }
        this.job = job.id;
        while (job.state === 'running' && n === this.generation) {
          this.busy = `Preview ${index + 1} of ${keys.length} · ${job.done} / ${job.total} frames`; this.tick();
          await wait(); job = await s.call<Job>('job.status', { id: job.id });
        }
        if (n !== this.generation) return;
        this.job = undefined;
        if (job.state !== 'done') throw Error(job.error?.[0]?.message ?? 'Preview stopped. Completed frames can be reused.');
        const media = await s.call<{ address: string }>('renders.open', { path: job.out });
        if (n !== this.generation) return;
        this.urls.set(take, media.address); this.tick();
      }
    } catch (e) { if (n === this.generation) this.error = trouble(e); }
    finally { if (n === this.generation) { this.job = undefined; this.busy = ''; this.tick(); } }
  }
}
