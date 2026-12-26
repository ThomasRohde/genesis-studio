import { toDiagnostics, type SceneDocument } from '@genesis/sdk';
import type { About, Focus, WorkView } from '@genesis/agent/work';
import { changesOf, changeText, placeName, type Change } from '@genesis/agent/work-changes';
import type { Session } from './session.ts';

/** After this long without a click or a key, the studio may go where the agent works. */
const REST_MS = 15_000, SETTLE_MS = 500;
const said = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message.split('\n')[0].replace(/^./, (c) => c.toUpperCase())}.${d.hint ? ` ${d.hint.replace(/^./, (c) => c.toUpperCase())}.` : ''}`).join(' ');

/** What the Agent view and the rest of the window share about the work. The host decides what is allowed. This only asks and shows. */
export class Work {
  private readonly s: Session;
  view: WorkView | null = null;
  /** Why the host cannot say anything. */
  offline: string | null = null;
  message: string | null = null;
  busy = false;
  /** Goes where the agent works. */
  follow = localStorage.getItem('genesis.follow') !== 'off';
  /** Places that differ from the scene before the round, for the marks in Settings. */
  private marked: { of: SceneDocument; round: number; places: ReadonlyMap<string, string> } | null = null;
  private start: { round: number; document: SceneDocument } | null = null;
  private readonly looks = new Map<string, Promise<string>>();
  private reading = false; private again = false;
  private touched = 0; private focused = 0; private stepped = 0;
  private readonly mine = new Map<string, { place: string; name: string; now: string }>();
  private settling = 0;

  constructor(s: Session) {
    this.s = s;
    for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, (x) => { if (!(x.target instanceof Element && x.target.closest('.agent-view'))) this.touched = performance.now(); }, { capture: true, passive: true });
    s.onHost((event) => { if (event === 'ready' || event === 'work') void this.read(); });
    s.onHost((event, data) => {
      const a = data as { id: string; title: string };
      if (event === 'aside') s.tell({ text: `The agent opened another scene. Your changes to ${a.title} are kept.`, action: { label: 'Bring them back', run: () => void this.act('work.swap', { id: a.id }).then((ok) => { if (!ok) s.tell({ text: this.message ?? 'The changes could not be brought back.' }); }) } });
    });
    s.onEdit = (before, after) => this.changedByPerson(before, after);
    void this.read();
  }
  get round(): WorkView['round'] { return this.view?.round ?? null; }

  private async read(): Promise<void> {
    if (this.reading) { this.again = true; return; }
    this.reading = true;
    try {
      const old = this.view;
      this.view = await this.s.call<WorkView>('work.state', {}); this.offline = null;
      const round = this.view.round?.at ?? 0;
      if (round !== (old?.round?.at ?? 0)) { this.compare(false); this.start = null; this.marked = null; this.looks.clear(); }
      // The first answer after the window opened is no news.
      if (!old) { this.focused = this.view.focus?.at ?? 0; this.stepped = this.view.steps.at(-1)?.at ?? 0; } else this.went();
      if (old && old.status !== 'review' && this.view.status === 'review' && !this.s.views.shown.has('agent')) this.s.tell({ text: 'The agent asks you to look at its work.', action: { label: 'Open the Agent view', run: () => this.s.views.show('agent') } });
      if (round && this.start?.round !== round) this.start = { round, document: await this.s.call<SceneDocument>('work.before', {}) };
    } catch (e) { if (!this.view) this.offline = said(e); } finally {
      this.reading = false; this.s.changed();
      if (this.again) { this.again = false; void this.read(); }
    }
  }
  /** Goes to what the agent names or changed last, unless the person is busy with something. */
  private went(): void {
    const v = this.view!, last = v.steps.at(-1), at: Focus | null = v.focus && v.focus.at > this.focused ? v.focus : null, node = last && last.at > this.stepped && last.kind === 'edit' ? last.changes.map((c) => c.place.split('.')[0]).find((id) => this.s.document.nodes.some((n) => n.id === id)) : undefined;
    this.focused = v.focus?.at ?? 0; this.stepped = last?.at ?? 0;
    // A number that somebody types belongs to the selected node, so the selection must not move away under it.
    if (!this.follow || this.s.presenting || performance.now() - this.touched < REST_MS || document.activeElement?.matches('.inspector input:not([type])')) return;
    if (at) this.go(at, 'agent'); else if (node) this.s.set({ selected: node });
  }
  /** Shows what words are about. */
  go(at: Omit<Focus, 'at'> | About, by: 'person' | 'agent'): void {
    const { s } = this, d = s.document;
    if (at.shot !== undefined && d.shots.some((x) => x.id === at.shot)) { s.set({ shot: null }); if (at.time === undefined) s.seek(d.shots.find((x) => x.id === at.shot)!.start); }
    if (at.time !== undefined && (by === 'person' || !s.playing)) { s.set({ playing: false }); s.seek(at.time); }
    if (at.node !== undefined && d.nodes.some((n) => n.id === at.node)) s.set({ selected: at.node });
    if (at.file !== undefined) s.reveal({ file: at.file, by, focus: by === 'person' });
  }
  setFollow(on: boolean): void { this.follow = on; localStorage.setItem('genesis.follow', on ? 'on' : 'off'); this.s.changed(); }

  /** Asks the host for something that only a person may do. */
  async act(method: string, params: object): Promise<boolean> {
    this.busy = true; this.message = null; this.s.changed();
    try {
      const r = await this.s.call<{ left?: string[] }>(method, params);
      if (r?.left?.some((path) => path.startsWith('out/sound/versions/'))) this.message = 'Undo could not safely remove everything. The mix stays. ' + r.left.join(', ');
      else if (r?.left?.length) this.message = `These files stay, because they changed again or the scene needs them: ${r.left.join(', ')}.`;
      await this.read(); return true;
    } catch (e) { this.message = said(e); return false; } finally { this.busy = false; this.s.changed(); }
  }

  // ---------------------------------------------------------------- what the person changes
  labels = (id: string): string | undefined => (this.s.document.nodes.find((n) => n.id === id) ?? this.start?.document.nodes.find((n) => n.id === id))?.label;
  /** The value that a setting has while nobody sets it. */
  usual = (place: string): unknown => {
    const at = place.indexOf('.'), id = place.slice(0, at), n = this.s.document.nodes.find((x) => x.id === id) ?? this.start?.document.nodes.find((x) => x.id === id);
    try { return n && this.s.generatorOf(n).params[place.slice(at + 1)]?.default; } catch { return undefined; }
  };
  nameOf(place: string): string { return placeName(place, this.labels); }
  private changedByPerson(before: SceneDocument, after: SceneDocument): void {
    if (this.s.comparing) this.compare(false);
    if (!this.round) return;
    if (this.mineIn !== after.name) { void this.send(true); this.mineIn = after.name; }
    const changes = changesOf(before, after), fresh = changes.some((c) => !this.view!.held[c.place] && !this.mine.has(c.place));
    // Before the round counts as "was", so that a long drag reads as one change.
    const start = new Map(this.start ? changesOf(this.start.document, after).map((c) => [c.place, c]) : []);
    for (const c of changes) this.mine.set(c.place, { place: c.place, name: this.nameOf(c.place), now: changeText(start.get(c.place) ?? c, this.usual) });
    // The host hears at once that a place is taken, and in words once the hand rests.
    if (fresh) void this.send(false);
    clearTimeout(this.settling); this.settling = window.setTimeout(() => { void this.send(true); }, SETTLE_MS);
  }
  /** The scene of these changes. An agent may open another one before the words go out. */
  private mineIn = '';
  private async send(settled: boolean): Promise<void> {
    const scene = this.mineIn;
    const places = [...this.mine.values()].slice(0, 500);
    if (!places.length) return;
    if (settled) this.mine.clear();
    try { await this.s.call('work.mine', { places, settled, scene }); } catch (e) { this.message = `The agent does not know yet that this is yours: ${said(e)}`; this.s.changed(); }
  }

  // ---------------------------------------------------------------- before and now
  get canCompare(): boolean { return this.start !== null && this.start.document.name === this.s.document.name; }
  compare(on: boolean): void {
    const { s } = this;
    if (on === (s.comparing !== null) || (on && !this.canCompare)) return;
    s.compare(on ? this.start!.document : null);
  }
  /** What differs from the scene before the round, by place. */
  get changed(): ReadonlyMap<string, string> {
    const d = this.s.document, { start } = this;
    if (!start || !this.canCompare) return NONE;
    if (this.marked?.of !== d || this.marked.round !== start.round) this.marked = { of: d, round: start.round, places: new Map(changesOf(start.document, d).map((c: Change) => [c.place, changeText(c, this.usual)])) };
    return this.marked.places;
  }
  /** Address of the copy of a picture that the agent looked at. */
  look(step: number): Promise<string> {
    const key = `${this.round?.at}/${step}`;
    let p = this.looks.get(key);
    if (!p) { p = this.s.call<{ png: string }>('work.look', { step }).then((r) => `data:image/png;base64,${r.png}`); p.catch(() => this.looks.delete(key)); this.looks.set(key, p); }
    return p;
  }
}
const NONE: ReadonlyMap<string, string> = new Map();
const all = new WeakMap<Session, Work>();
/** One for each window. */
export function workOf(s: Session): Work { let w = all.get(s); if (!w) { w = new Work(s); all.set(s, w); } return w; }
