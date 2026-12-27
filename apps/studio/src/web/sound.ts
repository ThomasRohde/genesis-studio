import { audible } from '@genesis/library';
import type { Engine } from '@genesis/runtime';
import type { SceneDocument } from '@genesis/sdk';
import { planOf, stageOf, type Soundtrack } from '@genesis/sound';
import { Player } from '../sound/player.ts';
import { Silence } from '../sound/silence.ts';
import type { Answer, Asked, Rendered } from '../sound/render.worker.ts';
// A page that somebody opens from a folder may only start a worker that it holds itself.
import SoundWorker from '../sound/render.worker.ts?worker&inline';

/** The sound of the page. It is computed when somebody asks for it the first time, because a browser plays nothing before that. */
export class Sound {
  on = false;
  private made: Promise<Rendered> | null = null;
  private pcm: Rendered | null = null;
  private heard: number | null = null;
  private readonly player = new Player();
  private readonly silence = new Silence();
  private readonly make: () => Promise<Rendered>;
  constructor(engine: Engine, scene: SceneDocument, track: Soundtrack) {
    this.make = async () => {
      const plan = planOf(track, stageOf(await engine.exclusive(() => engine.cookAside(audible(scene, engine.registry), 0)), scene)), worker = new SoundWorker();
      try {
        return await new Promise<Rendered>((yes, no) => {
          worker.onmessage = ({ data }: MessageEvent<Answer>) => { if (data.ok) yes(data.sound); else no(new Error(data.message)); };
          worker.onerror = (e) => no(new Error(e.message || 'the sound did not start'));
          worker.postMessage({ id: 1, plan, only: null } satisfies Asked);
        });
      } finally { worker.terminate(); }
    };
  }
  /** Somebody wants to hear it, but the scene plays too slowly. */
  get silent(): boolean { return this.on && this.pcm !== null && this.silence.on; }
  prepare(): Promise<Rendered> { return this.made ??= this.make(); }
  async turn(on: boolean): Promise<void> {
    this.on = on;
    if (on) this.pcm = await this.prepare();
    else this.lead(0, false, false);
  }
  /** Follows the picture, and leads it while it sounds: an ear notices a jump that an eye forgives. A scene that plays too slowly is silent. Null when the picture keeps its own time. */
  lead(time: number, playing: boolean, slow: boolean): number | null {
    const silent = this.silence.tick(performance.now(), playing, playing && slow);
    if (!playing || silent || !this.on || !this.pcm) { if (this.player.playing) this.player.stop(); this.heard = null; return null; }
    // Somebody moved the time in the meantime.
    if (!this.player.playing || (this.heard !== null && Math.abs(time - this.heard) > 1e-6)) { this.player.play(this.pcm, time); this.heard = null; return null; }
    return (this.heard = this.player.time());
  }
}
