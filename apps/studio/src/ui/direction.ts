import { ownerOf } from '@genesis/agent/film-keys';
import type { ProductionInfo, ProductionView } from '@genesis/agent/production';
import { toDiagnostics } from '@genesis/sdk';
import { showFilm } from './editing.ts';
import { bringing } from './bring-desk.ts';
import type { Session } from './session.ts';
import type { ScoreDraft } from './notes.ts';

const desks = new WeakMap<Session, Direction>();
export function direction(s: Session): Direction {
  let d = desks.get(s);
  if (!d) { d = new Direction(s); desks.set(s, d); }
  return d;
}
export const trouble = (e: unknown): string => toDiagnostics(e).map((d) => [d.message, d.hint].filter(Boolean).join(' ')).join(' ');

/** One film per window. The production, its future timeline and the transport share the selection. */
export class Direction {
  readonly s: Session;
  films: ProductionInfo[] = [];
  /** Unsaved notes set aside in this window while a person attends to another edit. */
  readonly drafts = new Map<string, ScoreDraft>();
  omitted?: { id: string; titles: string[] };
  film: ProductionView | null = null;
  packing: string | null = null;
  pack(open: boolean): void {
    this.packing = open && this.film ? this.film.id : null;
    if (open) this.s.views.show('production');
    this.s.changed();
  }
  reviewing: { take?: string | undefined; note: boolean; at: number } | null = null;
  review(at: number, take?: string, note = false): void {
    this.reviewing = { take, note, at };
    this.s.views.show('production'); this.s.changed();
  }
  busy = '';
  error = '';
  private refreshes = 0;
  private first = true;
  private again = false;
  constructor(s: Session) {
    this.s = s;
    s.onHost((what, value) => {
      if (what === 'production' || what === 'models' || (what === 'sound' && this.film?.scenes.some((c) => c.name === value))) {
        if (this.busy) this.again = true;
        else void this.refresh(this.film?.id ?? (what === 'production' ? String(value) : undefined));
      }
    });
  }
  get here() { return this.film?.scenes.find((x) => x.name === this.s.document.name); }
  get pending(): boolean { return !!this.here && this.s.unsaved; }
  async sync(): Promise<void> {
    if (!this.s.token) return;
    const owner = ownerOf(this.s.document.name);
    if (this.busy) return;
    if (this.first || owner && owner !== this.film?.id || this.here && !this.s.unsaved) await this.refresh(owner ?? this.film?.id);
    this.first = false;
  }
  async refresh(id?: string): Promise<void> {
    if (!this.s.token) return;
    const n = ++this.refreshes, previous = this.here;
    try {
      const films = await this.s.call<ProductionInfo[]>('production.list', {});
      if (n !== this.refreshes) return;
      this.films = films;
      const result = id ? await this.s.call<ProductionView>('production.read', { id }) : null;
      if (n !== this.refreshes) return;
      this.film = result; this.error = '';
      if (previous && result?.id === ownerOf(this.s.document.name) && previous.name === this.s.document.name && !this.here)
        this.s.tell({ text: 'The film now uses a different scene version. Your picture stays open. Use File → Save a copy or open the current version in Films.', stays: true });
    } catch (e) { if (n === this.refreshes) this.error = trouble(e); }
    this.s.changed();
  }
  async run(label: string, go: () => Promise<void>): Promise<boolean> {
    if (this.busy) return false;
    this.refreshes++;
    this.error = ''; this.busy = label; this.s.changed();
    try { await go(); return true; }
    catch (e) { this.error = trouble(e); return false; }
    finally {
      this.busy = ''; this.s.changed();
      if (this.again && !this.error) { this.again = false; void this.refresh(this.film?.id); }
    }
  }
  async modify(method: string, params: object, reveal?: 'first' | 'last'): Promise<boolean> {
    const { s, film } = this, before = s.document, whole = method === 'production.create', useOpen = (whole || method === 'production.add') && !('scene' in params || 'scenes' in params);
    const here = this.here, switchFiles = method === 'production.history' || method === 'production.adopt';
    if (switchFiles && this.pending) { this.error = 'Save this scene before changing its version.'; s.changed(); return false; }
    return this.run('Saving the film…', async () => {
      const data = await s.call<ProductionView>(method, { ...(!whole && film ? { id: film.id, base: film.base } : {}), ...params });
      this.film = data;
      if (switchFiles && here && s.document === before && !s.unsaved) {
        const next = data.scenes.find((x) => x.id === here.id);
        if (next && next.name !== before.name) await this.openScene(next.name);
      }
      if (data.skipped?.length) this.omitted = { id: data.id, titles: data.skipped };
      if (reveal) {
        const name = data.scenes[reveal === 'first' ? 0 : data.scenes.length - 1].name;
        if (useOpen && s.document === before) await this.openScene(name);
        else this.open(name);
      }
    });
  }
  async choose(id: string): Promise<void> {
    if (this.busy) return;
    if (!id) { await this.refresh(); return; }
    bringing(this.s).leave(() => void this.run('Opening…', async () => {
      const data = await this.s.call<ProductionView>('production.read', { id });
      this.film = data;
      // A film that is new here, such as the copy of an exported cut, still has to come into the list.
      if (!this.films.some((f) => f.id === id)) this.again = true;
      const first = data.scenes.find((c) => c.picture);
      if (first) await this.openScene(first.name);
      if (this.s.views.layout === 'cut') showFilm(this);
    }));
  }
  open(name: string): void {
    if (name === this.s.document.name) { this.s.views.show('picture'); return; }
    bringing(this.s).leave(() => void this.openScene(name).catch((e: unknown) => { this.error = trouble(e); this.s.changed(); }));
  }
  private async openScene(name: string): Promise<void> {
    if (!await this.s.open(name)) throw new Error(this.s.problems[0]?.message ?? 'This scene does not open.');
    this.s.views.show('picture');
  }
  async saveScene(): Promise<void> {
    await this.run('Saving the scene…', async () => { await this.s.save(); await this.refresh(this.film?.id); });
  }
}
