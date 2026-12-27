import type { Soundtrack } from '@genesis/sound';
import type { SceneDocument } from '@genesis/sdk';
import type { Rendered } from '../../sound/render.worker.ts';
import { Sound } from '../sound.ts';
import type { Session } from '../../ui/session.ts';

// Only the scores compiled with the public scene library can run.
const tracks = import.meta.glob<Soundtrack>('../../../../../scenes/sound/*/index.ts', { import: 'default' });

export class Score {
  private readonly s: Session;
  private source: SceneDocument;
  private sound?: Promise<Sound>;
  private playing?: Sound;
  private ticket = 0;
  loading = false;
  slow = false;

  constructor(s: Session) {
    this.s = s;
    this.source = s.document;
    s.subscribe(() => {
      if (s.document !== this.source) {
        this.source = s.document;
        this.sound = undefined;
        this.off();
      } else if (!s.playing) this.playing?.lead(s.time, false, false);
    });
    s.onTick(() => {
      const silent = !!this.playing?.silent;
      if (silent !== this.slow) { this.slow = silent; s.changed(); }
    });
  }
  get available(): boolean { return this.load !== undefined; }
  private get load() { return tracks['../../../../../scenes/sound/' + this.source.name + '/index.ts']; }
  get on(): boolean { return !!this.playing; }
  private async get(): Promise<Sound> {
    const load = this.load, d = this.source;
    if (!load || d.duration > 120) throw new Error('Choose a scene with a built-in score of at most two minutes.');
    return this.sound ??= load().then((track) => new Sound(this.s.engine, d, track));
  }
  async prepare(): Promise<Rendered> { return (await this.get()).prepare(); }
  off(): void {
    this.ticket++;
    this.loading = false;
    this.s.clock = null;
    void this.playing?.turn(false);
    this.playing = undefined;
    this.slow = false;
  }
  async toggle(): Promise<void> {
    const s = this.s;
    if (this.on || this.loading) { this.off(); s.changed(); return; }
    const ticket = ++this.ticket;
    this.loading = true; s.changed();
    try {
      const sound = await this.get();
      await sound.turn(true);
      if (ticket !== this.ticket) return;
      this.playing = sound;
      s.clock = () => sound.lead(s.time, true, s.behind);
      s.set({ playing: true });
    } catch (e) {
      if (ticket === this.ticket) s.tell({ text: e instanceof Error ? e.message : 'The soundtrack could not play.' });
    } finally { if (ticket === this.ticket) { this.loading = false; s.changed(); } }
  }
}
