import { onFilm } from './editing.ts';
import { Listening } from './listening.ts';
import { currentAt, type CutEdit, type Placed } from '@genesis/agent/sequence';
import type { ProductionView, SceneCard } from '@genesis/agent/production';
import type { SceneDocument } from '@genesis/sdk';
import { bringing } from './bring-desk.ts';
import { direction, trouble, type Direction } from './direction.ts';
import type { Session } from './session.ts';
import { showRender, followPreview } from './renders.tsx';

interface Preview { path: string; width: number; height: number }
interface Status { preview?: Preview; outputFrames: number; ready: number; total: number; clips: { id: string; frames: number; ready: number }[] }
interface Job { phase?: string; id: string; state: string; out: string; done: number; total: number; secondsLeft: number; error?: { message: string }[] }
const wait = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const desks = new WeakMap<Session, Cutting>();

/** One film clock per window. Moving through a cut never discards changes to the open source. */
export function cutting(s: Session): Cutting {
  const d = direction(s);
  let c = desks.get(s);
  if (!c || d.film && c.id !== d.film.id) {
    c?.pause(); c?.ears.cancel();
    c = new Cutting(d); desks.set(s, c);
  }
  return c;
}

export class Cutting {
  readonly d: Direction;
  readonly id: string;
  readonly ears: Listening;
  private now = 0;
  video: HTMLVideoElement | null = null;
  private file?: { picture: string; content: string; url: string; path: string; width?: number };
  private invalid = new Set<string>();
  checking = false;
  private waiting = false;
  private plan = 0;
  private readonly listen = new Set<() => void>();
  status?: Status;
  job?: Job;
  error = '';
  playing = false;
  playWhenReady = false;
  constructor(d: Direction) { this.d = d; this.ears = new Listening(this); this.id = d.film?.id ?? ''; }
  get s() { return this.d.s; }
  get film(): ProductionView { return this.d.film!; }
  get live(): boolean { return !!this.id && this.id === this.d.film?.id; }
  get preview() { return this.live && this.file?.picture === this.film.picture ? this.file : undefined; }
  /** The pictures of the preview are right, but its sound is from before the last sound edit. */
  get oldSound() { return !!this.preview && this.preview.content !== this.film.content; }
  get frame(): number { return this.live ? Math.max(0, Math.min(this.now, this.film.timing.total - 1)) : 0; }
  get current() { return this.live ? currentAt(this.film.timing, this.frame) : undefined; }
  get busy() { return this.waiting || !!this.job; }
  get blocked() { return !!this.d.busy || this.d.pending || !this.live; }
  subscribe(f: () => void): () => void { this.listen.add(f); return () => { this.listen.delete(f); }; }
  tick(): void { for (const f of this.listen) f(); }
  clock(t: number): void {
    if (!this.live) return;
    const frame = Math.floor(t * this.film.fps + 1e-5);
    if (frame !== this.now) { this.now = frame; this.tick(); }
  }
  pause(): void { this.ears.pause(); this.playWhenReady = false; this.video?.pause(); this.playing = false; }
  seek(n: number, monitor = true): void {
    if (!this.live) return;
    this.pause(); this.now = Math.min(this.film.timing.total - 1, Math.max(0, Math.round(n)));
    if (monitor) { this.s.set({ playing: false }); this.s.views.show('monitor'); }
    if (this.video && this.preview) this.video.currentTime = this.frame / this.film.fps;
    this.tick();
  }
  async change(changes: CutEdit[], focus?: 'last' | 'new' | string): Promise<void> {
    if (this.blocked) return;
    this.pause(); this.error = '';
    const before = this.film.timing.clips;
    if (await this.d.modify('sequence.edit', { changes }) && this.live) {
      this.status = undefined;
      const clips = this.film.timing.clips, next = focus === 'last' ? clips.at(-1) :
        focus === 'new' ? clips.find((x) => before.every((v) => v.id !== x.id)) : clips.find((x) => x.id === focus);
      this.seek(next?.at ?? this.frame, !!next);
    }
    this.tick();
  }
  async inspect(): Promise<void> {
    const n = ++this.plan;
    const ready = this.live && this.film.timing.total && !this.film.problems.length;
    this.checking = !!ready && !this.busy && !this.preview;
    this.status = undefined; this.tick();
    if (!ready) return;
    try {
      const { base, picture, content } = this.film;
      const findPreview = this.checking;
      const fresh = () => n === this.plan && this.live && this.film.base === base;
      const result = await this.s.call<Status>('sequence.plan', { id: this.id, base, findPreview });
      if (!fresh()) return;
      this.status = result;
      const preview = result.preview;
      if (preview && !this.busy && !this.preview && !this.invalid.has(preview.path)) {
        // A preview can disappear between checking the movie and opening it. The cut remains editable.
        const media = await this.s.call<{ address: string }>('renders.open', { path: preview.path }).catch(() => undefined);
        if (media && fresh() && !this.busy && !this.preview) {
          this.file = { picture, content, url: media.address, path: preview.path, width: preview.width };
        }
      }
    } catch (e) { if (n === this.plan) this.error = trouble(e); }
    finally { if (n === this.plan) { this.checking = false; this.tick(); } }
  }
  unavailable(url: string): void {
    if (this.file?.url !== url) return;
    this.invalid.add(this.file.path);
    this.pause(); this.file = undefined;
    this.error = 'This preview cannot be opened. Make a new one or check Renders.'; this.tick();
  }
  toggle(): void {
    if (this.ears.active) { this.ears.pause(); return; }
    this.toggleFilm();
  }
  toggleFilm(): void {
    if (this.checking && !this.preview) return;
    const mixed = !!this.ears.active && this.oldSound;
    this.ears.pause();
    if (!this.current || mixed) return;
    if (this.playing) { this.pause(); this.tick(); return; }
    if (!this.preview) { void this.make(true); return; }
    if (this.frame === this.film.timing.total - 1) this.seek(0, false);
    if (this.oldSound && this.film.lanes.some((v) => !v.mute && v.at < this.film.timing.total)) {
      // The new mix plays with the pictures that are there.
      this.error = ''; this.s.set({ playing: false }); this.s.views.show('monitor');
      void this.ears.draw(true).then(() => { if (this.ears.error) { this.error = this.ears.error; this.tick(); } });
      return;
    }
    this.playWhenReady = true; this.s.set({ playing: false }); this.s.views.show('monitor');
    if (this.video) this.play(); this.tick();
  }
  play(): void {
    const v = this.video;
    if (!v || !this.live || !this.playWhenReady) return;
    this.playWhenReady = false; v.muted = this.oldSound;
    void v.play().catch(() => { if (this.video === v) { this.error = 'Press Play film to start the preview.'; this.tick(); } });
  }
  async make(play: boolean, options: object = {}): Promise<void> {
    if (this.busy || !this.current || this.blocked) return;
    this.pause(); this.error = ''; this.waiting = true; this.tick();
    const { s, film } = this;
    try {
      let job = this.job = await s.call<Job>('sequence.render', { id: this.id, base: film.base, ...options });
      followPreview(s, job.id);
      while (job.state === 'running') {
        this.tick(); await wait(450);
        job = this.job = await s.call<Job>('job.status', { id: job.id });
      }
      if (job.state === 'failed') throw new Error(job.error?.[0]?.message ?? 'Look in Renders for the reason this cut stopped.');
      if (job.state === 'paused') {
        s.tell({ text: 'Preview paused. Continue in Renders.', action: { label: 'Queue', run: () => showRender(s) } }); return;
      }
      if (job.state === 'cancelled') {
        s.tell({ text: 'Stopped. Continue in Renders or use the finished frames in another cut.', brief: true }); return;
      }
      if (job.state !== 'done') return;
      const present = () => this.live && film.picture === this.film.picture && !this.d.pending &&
        onFilm(s.views) && s.views.shown.has('sequence');
      if (!play || !present()) {
        s.tell({ text: `${film.title} is in Renders.`, action: { label: 'Watch', run: () => showRender(s, job.out) } }); return;
      }
      const media = await s.call<{ address: string }>('renders.open', { path: job.out });
      if (!present()) return;
      this.file = { picture: film.picture, content: film.content, url: media.address, path: job.out };
      this.now = 0; this.toggleFilm();
    } catch (e) { this.error = trouble(e); }
    finally { this.waiting = false; this.job = undefined; void this.inspect(); this.tick(); }
  }
  async stop(): Promise<void> {
    if (!this.job) return;
    try { await this.s.call('job.cancel', { id: this.job.id }); }
    catch (e) { this.error = trouble(e); this.tick(); }
  }
  /** Switch to the actual camera, at the same instant, for keys, curves and direct manipulation. */
  camera(clip: Placed): void {
    const scene = this.film.scenes.find((s) => s.id === clip.scene);
    if (!scene) return;
    const at = this.current?.clip.id === clip.id ? this.current.frame : clip.from, fps = this.film.fps;
    this.pause();
    const open = async (): Promise<void> => {
      const { s } = this;
      if (s.document.name !== scene.name && !await s.open(scene.name)) { this.error = 'This scene did not open. Check its files in Production.'; this.tick(); return; }
      const shot = s.document.shots.find((v) => v.id === clip.shot);
      if (!shot) { this.error = 'Choose a camera for this shot.'; this.tick(); return; }
      s.set({ free: null, playing: false, shot: shot.id, selected: shot.camera.node }); s.seek(at / fps);
      s.views.show('picture'); s.views.show('settings'); s.views.show('film');
    };
    if (scene.name !== this.s.document.name) bringing(this.s).leave(() => void open()); else void open();
  }
}

/** Thumbnails use the same camera and a separate cooker. The live simulation never seeks for a card. */
const cards = new WeakMap<Session, Map<string, Promise<Uint8Array<ArrayBuffer>>>>();
let drawing = Promise.resolve();
export function thumbnail(s: Session, scene: Pick<SceneCard, 'name' | 'picture'> & { document?: SceneDocument }, shot: string, time: number, width: number, height: number, wanted: () => boolean): Promise<Uint8Array<ArrayBuffer>> {
  let cache = cards.get(s);
  if (!cache) { cache = new Map(); cards.set(s, cache); }
  const key = [scene.picture, shot, time, width, height].join(':'), found = cache.get(key);
  if (found) return found.catch((e: unknown) => {
    if (!wanted() || !(e instanceof Error && e.message === 'View closed')) throw e;
    return thumbnail(s, scene, shot, time, width, height, wanted);
  });
  const draw = async () => {
    if (!wanted()) throw new Error('View closed');
    const document = scene.document ?? (await s.call<{ document: SceneDocument }>('project.read', { name: scene.name })).document;
    const cook = s.engine.newCooker();
    try {
      if (document.nodes.some((n) => s.generatorOf(n).temporal === 'stateful')) {
        for (let t = 0; t < time; t += 0.25) {
          if (!wanted()) throw new Error('View closed');
          const at = Math.min(time, t + 0.25);
          await s.engine.exclusive(async () => { await cook.cook(document, at); await cook.advance(at, undefined, true); }, true);
        }
      }
      if (!wanted()) throw new Error('View closed');
      return await s.engine.thumbnail({ shot, time, width, height }, document, cook);
    } finally { cook.dispose(); }
  };
  // Two views may ask for the same frame and one may close before it is drawn.
  const make = drawing.then(draw);
  drawing = make.then(() => undefined, () => { cache.delete(key); });
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  cache.set(key, make);
  return make;
}
