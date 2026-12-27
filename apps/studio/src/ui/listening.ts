import type { Lane, MixEdit } from '@genesis/agent/mix';
import type { MixReport } from '@genesis/agent/mix-output';
import type { Cutting } from './cut.ts';
import { trouble } from './direction.ts';

interface Print extends MixReport { path: string; address: string; base: string; solo?: string; title: string; player: HTMLAudioElement }

/** Two local auditions. Swap them at the same film time. Never modify a mix just to solo a track. */
export class Listening {
  private readonly c: Cutting;
  private running?: AbortController;
  private rAF = 0;
  active?: Print;
  last?: Print;
  prior?: Print;
  saved?: string;
  selected = '';
  error = '';
  constructor(c: Cutting) { this.c = c; }
  get busy() { return !!this.running; }
  get track(): Lane | undefined {
    const { lanes } = this.c.film;
    return lanes.find((v) => v.id === this.selected) ?? lanes.find((v) => v.id === this.c.current?.clip.id) ?? lanes[0];
  }
  open(track?: string): void {
    this.selected = track ?? this.track?.id ?? '';
    if (window.innerWidth >= 900) this.c.s.views.show('monitor');
    this.c.s.views.show('mixer'); this.c.tick();
  }
  cancel(): void { this.running?.abort(); }
  pause(): void {
    cancelAnimationFrame(this.rAF);
    if (!this.active) return;
    this.active.player.pause(); this.active = undefined;
    if (this.c.video?.muted) { this.c.video.pause(); this.c.video.muted = false; }
    this.c.tick();
  }
  async change(...changes: MixEdit[]): Promise<boolean> {
    const c = this.c;
    if (c.blocked) return false;
    c.pause(); this.error = ''; this.saved = undefined;
    if (await c.d.modify('mix.edit', { changes }) && c.live) {
      if (changes.some((e) => e.op === 'add')) this.selected = c.film.mix.tracks.at(-1)?.id ?? '';
      c.tick(); return true;
    }
    return false;
  }
  hear(which: Print): void {
    const { c } = this;
    if (!c.live) return;
    if (this.active === which) { this.pause(); return; }
    const position = this.active?.player.currentTime ?? c.frame / c.film.fps;
    c.pause(); c.s.set({ playing: false }); this.error = '';
    this.active = which;
    const { player } = which;
    player.currentTime = position * which.fps >= which.frames - 1 ? 0 : position;
    const step = () => {
      if (!c.live || this.active !== which || player.ended) { this.pause(); return; }
      c.clock(Math.min(player.currentTime, (c.film.timing.total - 1) / c.film.fps));
      const video = c.video;
      if (video && video.readyState && player.currentTime < video.duration) {
        video.muted = true;
        if (Math.abs(video.currentTime - player.currentTime) > 0.075) video.currentTime = player.currentTime;
        if (video.paused && !video.ended) void video.play().catch(() => undefined);
      }
      this.rAF = requestAnimationFrame(step);
    };
    void player.play().then(() => { if (this.active === which) step(); }).catch(() => {
      if (this.active === which) { this.error = 'Could not play this mix. Make another audition.'; this.pause(); }
    });
    c.tick();
  }
  async draw(play: boolean, solo?: string, save = false): Promise<void> {
    const { c } = this;
    if (c.blocked || this.running) return;
    if (!save && play && this.last?.base === c.film.content && this.last.solo === solo) { this.hear(this.last); return; }
    c.pause(); this.error = ''; this.saved = undefined;
    const ctrl = this.running = new AbortController(), { base, id, content } = c.film;
    const title = solo ? c.film.lanes.find((x) => x.id === solo)?.title ?? 'Solo' : 'Full mix';
    c.tick();
    try {
      const result = await c.s.call<MixReport & { path: string; address: string }>('mix.render', { id, base, solo, save }, ctrl.signal);
      if (!c.live || ctrl.signal.aborted) return;
      if (this.last?.base !== content || this.last?.solo !== solo) this.prior = this.last;
      this.last = { ...result, base: content, solo, title, player: new Audio(result.address) };
      if (save) this.saved = result.path;
      if (content === c.film.content && play) this.hear(this.last);
    } catch (e) { if (!ctrl.signal.aborted) this.error = trouble(e); }
    finally { this.running = undefined; c.tick(); }
  }
}
