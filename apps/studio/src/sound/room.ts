import type { SoundView, Step } from '@genesis/agent/sound';
import { audible } from '@genesis/library';
import { GenesisError, refsOf, toDiagnostics, type EventStream, type SceneDocument } from '@genesis/sdk';
import { networkOf, partsOf, planOf, stageOf, type AnyPart, type Network, type NetworkBox, type NetworkValue, type Plan, type Soundtrack, type Stage } from '@genesis/sound';
import type { Session } from '../ui/session.ts';
import { Player } from './player.ts';
import type { Answer, Asked, Rendered } from './render.worker.ts';
import { Silence } from './silence.ts';
import { brokenTrack, onTracks, trackOf } from './tracks.ts';
import { digits } from './words.ts';

export type Side = 'before' | 'now';
/** Null stands for all sounds together. */
export const keyOf = (side: Side, only: string | null): string => `${side}/${only ?? ''}`;
export interface Kept { readonly of: Plan; readonly sound: Rendered }
/** What to compute next: what a person hears first, then what the panels draw. What is up to date is left out. */
export function nextRender(plans: Readonly<Record<Side, Plan | null>>, have: ReadonlyMap<string, Kept>, heard: { side: Side; only: string | null }, sound: string | null): { side: Side; only: string | null; plan: Plan } | null {
  const wanted = [heard, { side: 'now' as const, only: sound }, { side: 'now' as const, only: null }, { side: 'before' as const, only: sound }, { side: 'before' as const, only: null }];
  for (const w of wanted) { const plan = plans[w.side]; if (plan && (w.only === null || plan.voices.some((v) => v.id === w.only)) && have.get(keyOf(w.side, w.only))?.of !== plan) return { ...w, plan }; }
  return null;
}
const said = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message.split('\n')[0].replace(/^./, (c) => c.toUpperCase())}.${d.hint ? ` ${d.hint.replace(/^./, (c) => c.toUpperCase())}.` : ''}`).join(' ');
const flag = (name: string, usual: boolean): boolean => (localStorage.getItem(name) ?? (usual ? 'on' : 'off')) === 'on';
const LISTEN = 'genesis.sound.each', HEARD = 'genesis.sound.heard', SETTLE_MS = 350, TRIAL_MS = 5000;

let heardOf = audible;
// Without this line, a change of the library reloads the whole studio window, and the person loses the undo history.
if (import.meta.hot) import.meta.hot.accept('@genesis/library', (next) => { if (next) heardOf = (next as unknown as typeof import('@genesis/library')).audible; });

/**
 * What the sound panels share: the state of the work from the host, the network of the code that runs here, one selection,
 * and the sound that plays. The host decides what is allowed. This only asks and shows.
 */
export class Room {
  readonly s: Session;
  /** The state of the work, or null while there is none. */
  view: SoundView | null = null;
  /** The host cannot say anything about this scene, and why. */
  offline: string | null = null;
  track: Soundtrack | null = null;
  network: Network | null = null;
  stage: Stage | null = null;
  /** The code is there and does not run. The last sound that ran stays. */
  problem: string | null = null;
  readonly plans: Record<Side, Plan | null> = { before: null, now: null };
  readonly renders = new Map<string, Kept>();
  /** A box of the network or one of its values. */
  picked: string | null = null;
  sound: string | null = null;
  follow = true;
  side: Side = 'now';
  solo = false;
  heard = flag(HEARD, true);
  each = flag(LISTEN, false);
  drag: { readonly id: string; readonly from: number; readonly to: number } | null = null;
  /** The last number that this person set, for "saved" and its undo. */
  saved: { readonly id: string; readonly text: string } | null = null;
  message: { readonly text: string; readonly bad: boolean } | null = null;
  /** An answer of the host is on its way. */
  busy = false;
  private readonly player = new Player();
  private readonly silence = new Silence();
  /** The scene has drawn a picture since it began to play. Before that nobody knows whether it is quick enough. */
  private seen = false;
  private worker: Worker | null = null;
  private asked: { id: number; key: string; plan: Plan } | null = null;
  private count = 0;
  private scene = '';
  private read = false; private again = false;
  private staged: { doc: SceneDocument; events: readonly unknown[] } | null = null;
  private moving: { doc: SceneDocument; events: readonly unknown[]; at: number } | null = null;
  private staging = false;
  private beforeOf: number | null = null;
  private line: unknown = null;
  private led: number | null = null;
  private trial: number | null = null;
  private fresh = false;
  private readonly listeners = new Set<() => void>();

  constructor(s: Session) {
    this.s = s;
    s.onHost((event, data) => { if (event === 'ready' || (event === 'sound' && data === this.scene)) void this.refresh(); });
    s.subscribe(() => this.look());
    s.onTick(() => this.tick());
    onTracks(() => this.recode());
    this.look();
  }
  listen(f: () => void): () => void { this.listeners.add(f); return () => { this.listeners.delete(f); }; }
  tell(): void { for (const f of this.listeners) f(); }
  /** The sound view is somewhere in the window. Without it the studio stays silent and nothing is computed. */
  get open(): boolean { const o = this.s.views.open; return o.has('network') || o.has('score') || o.has('agent'); }

  // ---------------------------------------------------------------- scene and code
  private look(): void {
    const { s } = this, name = s.document.name;
    if (name !== this.scene) {
      for (const f of s.changes.keys()) if (f.startsWith(`scenes/sound/${this.scene}/`)) s.mark(f, []);
      Object.assign(this, { scene: name, view: null, offline: null, track: null, network: null, stage: null, staged: null, moving: null, problem: null, picked: null, sound: null, follow: true, side: 'now', solo: false, drag: null, saved: null, message: null, beforeOf: null, trial: null, fresh: false });
      this.plans.before = this.plans.now = null; this.renders.clear(); this.silence.forget(); this.seen = false;
      this.recode(); void this.refresh();
    }
    if (s.codeAt !== this.line) { this.line = s.codeAt; if (s.codeAt) this.fromCode(s.codeAt.file, s.codeAt.line); }
    this.sync();
  }
  /** The nodes that decide when something sounds, with everything that feeds them. */
  private sources(doc: SceneDocument): { nodes: string[]; animated: boolean } {
    const { registry } = this.s.engine, nodes = doc.nodes.filter((n) => n.enabled !== false && Object.hasOwn(registry.resolve(n.generator).outputs, 'events')).map((n) => n.id), all = new Set<string>();
    const add = (id: string): void => { const n = doc.nodes.find((x) => x.id === id); if (!n || all.has(id)) return; all.add(id); for (const r of refsOf(n)) add(r.node); };
    nodes.forEach(add);
    return { nodes, animated: (doc.tracks ?? []).some((t) => { const n = doc.nodes.find((x) => x.id === t.node); return n !== undefined && all.has(t.node) && !registry.resolve(n.generator).params[t.param]?.live; }) };
  }
  /** Notices that the scene moved on. While somebody drags a parameter it waits, because planning takes a moment. */
  private watch(): void {
    const c = this.s.cooked, doc = this.s.document;
    if (!c || c.document !== doc || this.staging || !this.track) return;
    const { nodes, animated } = this.sources(doc), events = animated ? [] : nodes.map((n) => { try { return c.outputOf({ node: n, output: 'events' }); } catch { return null; } });
    const same = (x: { doc: SceneDocument; events: readonly unknown[] } | null): boolean => x?.doc === doc && x.events.length === events.length && x.events.every((e, i) => e === events[i]);
    if (same(this.staged)) { this.moving = null; return; }
    if (!same(this.moving)) this.moving = { doc, events, at: performance.now() };
    if (this.staged && performance.now() - this.moving!.at < SETTLE_MS) return;
    this.staged = { doc, events }; this.moving = null; this.staging = true;
    // Events of an animated part come from its state at the start, as in the finished file. The picture of a simulation tells none, so another part speaks for it.
    const heard = heardOf(doc, this.s.engine.registry), other = heard.nodes.some((n) => doc.nodes.find((x) => x.id === n.id)?.generator !== n.generator);
    void (animated || other ? this.s.engine.cookAside(heard, 0) : Promise.resolve(c)).then((cooked) => { if (this.s.document === doc) { this.stage = stageOf(cooked, doc); this.replan(); } }, (e) => { this.problem = said(e); this.tell(); }).finally(() => { this.staging = false; });
  }
  /** The sound code on disk changed, or another scene is open. */
  private recode(): void {
    const next = trackOf(this.scene), broken = brokenTrack(this.scene);
    if (broken) { this.problem = broken; this.tell(); return; }
    if (next === this.track && !this.problem) return;
    this.track = next;
    if (!next) { this.network = null; this.plans.now = null; this.problem = null; this.tell(); return; }
    this.replan();
  }
  private replan(): void {
    const { track, stage } = this;
    if (!track) return;
    this.network = networkOf(track, (n) => stage?.stream(n) as EventStream | undefined, (n) => stage?.value?.(n));
    if (stage) try { this.plans.now = planOf(track, stage); this.problem = null; } catch (e) { this.problem = said(e); }
    const boxes = this.network.boxes;
    if (!this.sound || !track.sounds.some((x) => x.id === this.sound)) this.sound = track.sounds[0]?.id ?? null;
    if (!this.picked || !boxes.some((b) => b.id === this.picked || b.values.some((v) => v.id === this.picked))) this.picked = this.sound;
    this.pump(); this.sync(); this.tell();
  }

  // ---------------------------------------------------------------- the host
  async refresh(): Promise<void> {
    if (!this.s.token) { this.offline = 'This window was opened without its host, so no agent can work with it and nothing is saved. Open the studio with: pnpm genesis studio.open'; this.tell(); return; }
    if (this.read) { this.again = true; return; }
    this.read = true;
    do {
      this.again = false;
      const scene = this.scene;
      try { const v = await this.s.call<SoundView>('sound.state', { scene }); if (scene === this.scene) { this.offline = null; this.take(v); } else this.again = true; } catch (e) {
        if (scene !== this.scene) this.again = true; else { this.view = null; this.offline = e instanceof GenesisError && e.diagnostics[0].code === 'sound.scene' ? null : said(e); }
      }
      this.tell();
    } while (this.again);
    this.read = false;
  }
  private take(v: SoundView): void {
    const old = this.view, done = (x: SoundView | null): number => x?.steps.filter((y: Step) => y.state === 'done').length ?? 0;
    this.view = v;
    if (old && old.began === v.began && done(v) > done(old)) this.fresh = true;
    if (v.began === null) { this.beforeOf = null; this.plans.before = null; for (const only of [null, ...(this.plans.now?.voices.map((x) => x.id) ?? [])]) this.renders.delete(keyOf('before', only)); this.side = 'now'; } else if (this.beforeOf !== v.began) void this.readBefore(v.began);
    this.markCode(v);
    if (this.saved && !v.held[this.saved.id]) this.saved = null;
    if (!old && v.began === null && this.picked && this.s.views.layout === 'sound') this.reveal(this.picked, 'agent');
    if (this.follow && v.part && (v.part !== old?.part || v.says !== old.says)) this.pick(v.part, 'agent');
    this.sync();
  }
  private async readBefore(began: number): Promise<void> {
    this.beforeOf = began;
    const scene = this.scene;
    // Without its ticket the window is refused. The host says when it has one, and then this runs again.
    try { const plan = await this.s.call<Plan>('sound.before', { scene }); if (scene === this.scene && this.beforeOf === began) { this.plans.before = plan; this.pump(); this.tell(); } } catch { if (this.beforeOf === began) this.beforeOf = null; }
  }
  /** Old and new numbers of the round, for the shared editor. */
  private markCode(v: SoundView): void {
    const at = new Map(v.values.map((x) => [x.id, x]));
    for (const { path } of v.files) {
      const next = v.was.flatMap((w) => { const p = at.get(w.id); return p?.path === path ? [{ line: p.line, from: p.column, to: p.endColumn, was: w.text, now: p.text }] : []; }), old = this.s.changes.get(path) ?? [];
      if (JSON.stringify(next) !== JSON.stringify(old)) this.s.mark(path, next);
    }
  }
  /** Asks the host for something that only a person may do. */
  async act(method: string, params: Record<string, unknown>, done?: string): Promise<boolean> {
    this.busy = true; this.message = null; this.tell();
    let ok = true;
    try { await this.s.call(method, { scene: this.scene, ...params }); if (done) this.message = { text: done, bad: false }; } catch (e) { ok = false; this.message = { text: said(e), bad: true }; }
    this.busy = false;
    await this.refresh(); this.tell();
    return ok;
  }

  // ---------------------------------------------------------------- selection
  get boxes(): readonly NetworkBox[] { return this.network?.boxes ?? []; }
  boxOf(id: string | null): NetworkBox | null { return id === null ? null : this.boxes.find((b) => b.id === id) ?? this.boxes.find((b) => b.values.some((v) => v.id === id)) ?? null; }
  partOf(id: string): AnyPart | null { return this.track ? partsOf(this.track).find((p) => p.id === id) ?? null : null; }
  /** One selection for the network, the code and the score. `code` means that the person is in the editor already. */
  pick(id: string, by: 'person' | 'agent' | 'code'): void {
    const box = this.boxOf(id);
    this.picked = id;
    if (by !== 'agent') this.follow = false;
    if (box && !(this.sound && box.sounds.includes(this.sound))) this.sound = box.sounds[0] ?? this.sound;
    if (by !== 'code') this.reveal(id, by);
    this.pump(); this.sync(); this.tell();
  }
  private reveal(id: string, by: 'person' | 'agent'): void {
    const v = this.view, at = v?.values.find((x) => x.id === id) ?? v?.parts.find((x) => x.id === id);
    if (at) this.s.reveal({ file: at.path, line: at.line, by }); else if (this.boxOf(id)?.column === 'event') this.s.reveal({ node: id.split('.')[0], by });
  }
  private fromCode(file: string, line: number): void {
    const v = this.view, value = v?.values.find((x) => x.path === file && x.line === line);
    const part = value ? null : v?.parts.filter((x) => x.path === file && x.line <= line).sort((a, b) => b.line - a.line)[0];
    if (value ?? part) this.pick((value ?? part)!.id, 'code');
  }
  setFollow(on: boolean): void { this.follow = on; if (on && this.view?.part) this.pick(this.view.part, 'agent'); else this.tell(); }

  // ---------------------------------------------------------------- numbers
  /** The number as it stands in the code, or under the mouse while it is dragged. */
  now(v: NetworkValue): number { return this.drag?.id === v.id ? this.drag.to : this.view?.values.find((x) => x.id === v.id)?.value ?? v.value; }
  was(id: string): number | null { return this.view?.was.find((x) => x.id === id)?.value ?? null; }
  /** Moves a number in this window only. Nothing is written until `commit`. */
  turn(v: NetworkValue, to: number): void { this.drag = { id: v.id, from: this.drag?.id === v.id ? this.drag.from : this.now(v), to }; this.tell(); }
  cancel(): void { this.drag = null; this.tell(); }
  async commit(): Promise<void> {
    const d = this.drag, box = this.boxOf(d?.id ?? null), spec = box?.values.find((v) => v.id === d?.id);
    if (!d || !spec) return;
    if (d.from === d.to) { this.cancel(); return; }
    if (await this.act('sound.hold', { id: d.id, from: d.from, to: d.to })) this.saved = { id: d.id, text: `Saved: ${digits(d.from, spec)} is now ${digits(d.to, spec)}. The agent keeps your value.` };
    if (this.drag === d) this.drag = null;
    this.tell();
  }

  // ---------------------------------------------------------------- sound
  private pump(): void {
    if (this.asked || !this.open) return;
    const w = nextRender(this.plans, this.renders, { side: this.side, only: this.solo ? this.sound : null }, this.sound);
    if (!w) return;
    this.worker ??= this.start();
    this.asked = { id: ++this.count, key: keyOf(w.side, w.only), plan: w.plan };
    this.worker.postMessage({ id: this.count, plan: w.plan, only: w.only } satisfies Asked);
  }
  private start(): Worker {
    const w = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module', name: 'sound' });
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      const a = this.asked;
      if (a?.id !== data.id) return;
      this.asked = null;
      // Another scene can be open by now.
      if (a.plan === this.plans.now || a.plan === this.plans.before) {
        if (data.ok) this.renders.set(a.key, { of: a.plan, sound: data.sound }); else { this.problem = data.message; this.tell(); return; }
        if (this.fresh && a.key === this.key && a.plan === this.plans.now) this.tryOut();
      }
      this.pump(); this.sync(); this.tell();
    };
    w.onerror = (e) => { this.asked = null; this.worker = null; w.terminate(); this.problem = `The sound could not be made: ${e.message || 'its worker did not start'}`; this.tell(); };
    return w;
  }
  private get key(): string { return keyOf(this.side, this.solo ? this.sound : null); }
  get playing(): Rendered | null { return this.renders.get(this.key)?.sound ?? null; }
  /** What a person would hear is not computed yet, or belongs to older code. */
  get making(): boolean { const plan = this.plans[this.side]; return plan !== null && this.renders.get(this.key)?.of !== plan; }
  measured(side: Side, only: string | null): Rendered | null { return this.renders.get(keyOf(side, only))?.sound ?? null; }
  /** Changes what is heard. The place in the film stays, so that both sides can be compared at once. */
  hear(o: { side?: Side; solo?: boolean; sound?: string; play?: boolean }): void {
    if (o.side && (o.side === 'now' || this.plans.before)) this.side = o.side;
    if (o.sound) this.sound = o.sound;
    if (o.solo !== undefined) this.solo = o.solo;
    this.trial = null;
    if (o.play) { this.setHeard(true); if (!this.s.playing) this.s.set({ playing: true }); }
    this.pump(); this.sync(); this.tell();
  }
  setHeard(on: boolean): void { this.heard = on; localStorage.setItem(HEARD, on ? 'on' : 'off'); this.sync(); this.tell(); }
  setEach(on: boolean): void { this.each = on; localStorage.setItem(LISTEN, on ? 'on' : 'off'); this.tell(); }
  /** Plays a few seconds of the change that the agent just made. A film that plays anyway goes on with the new sound. */
  private tryOut(): void {
    this.fresh = false;
    if (!this.each || this.s.playing) return;
    this.trial = performance.now() + TRIAL_MS; this.s.set({ playing: true });
  }
  private sync(): void {
    const { s, player } = this, want = s.playing && this.seen && !this.silent && this.heard && this.open ? this.playing : null;
    if (!want) { player.stop(); if (s.clock === this.lead) s.clock = null; return; }
    if (player.playing !== want) { player.play(want, s.time); this.led = null; }
    s.clock = this.lead;
  }
  /** The sound leads and the picture follows, because an ear notices a jump that an eye forgives. */
  private readonly lead = (dt: number): number | null => {
    const t = this.player.time();
    if (t === null) { this.led = null; return null; }
    // Somebody moved the time in the meantime.
    if (this.led !== null && Math.abs(this.s.time - this.led) > 1e-6 && this.player.playing) { this.player.play(this.player.playing, this.s.time); this.led = null; return this.s.time + dt; }
    return (this.led = t);
  };
  /** A scene that plays slower than real time is silent. Led by the sound, it would have to leap further with every picture. */
  get silent(): boolean { return this.silence.on; }
  private tick(): void {
    const { playing } = this.s, was = this.silent, now = this.silence.tick(performance.now(), playing, this.s.behind);
    if (playing !== this.seen || now !== was) { this.seen = playing; this.sync(); this.tell(); }
    if (!this.open) { this.sync(); return; }
    this.watch();
    if (this.trial !== null && !this.s.playing) this.trial = null;
    if (this.trial !== null && performance.now() > this.trial) { this.trial = null; this.s.set({ playing: false }); }
    if (!this.asked) this.pump();
  }
}
const rooms = new WeakMap<Session, Room>();
export function roomOf(s: Session): Room { let r = rooms.get(s); if (!r) rooms.set(s, (r = new Room(s))); return r; }
