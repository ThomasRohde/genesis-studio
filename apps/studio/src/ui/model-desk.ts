import type { ModelEntry, ModelList } from '@genesis/agent/models';
import { packFiles } from '@genesis/agent/model-files';
import { MODEL_BESIDE, MODEL_ENDINGS, MODEL_LIMITS } from '@genesis/geometry/model';
import { clamp, GenesisError, length, sub, toDiagnostics, type CameraPose, type Diagnostic, type ParamValue, type SceneEdit, type Vec3 } from '@genesis/sdk';
import type { Session } from './session.ts';
import { poseOf } from './view.ts';
import { adding } from './wiring.ts';

export const MODEL = 'model.imported';
export const PICKED = [...MODEL_ENDINGS, ...MODEL_BESIDE].join(',');
const inWords = (e: unknown): string => toDiagnostics(e).map((d) => `${d.message.replace(/^./, (x) => x.toUpperCase())}.${d.hint ? ` ${d.hint.replace(/^./, (x) => x.toUpperCase())}.` : ''}`).join(' ');
const endsWith = (name: string, all: readonly string[]): boolean => all.some((x) => name.toLowerCase().endsWith(x));
/** One import for each model among the files. Data and material files go with every one of them, and the reader takes what it needs. */
export function groupsOf<T extends { readonly name: string }>(files: readonly T[]): T[][] { const beside = files.filter((f) => endsWith(f.name, MODEL_BESIDE)); return files.filter((f) => endsWith(f.name, MODEL_ENDINGS)).map((f) => [f, ...beside]); }

const tidy = (x: number): number => +x.toPrecision(3);
/** So large that it takes about a quarter of the picture, and where the camera looks. It stands on the floor, unless the camera looks far away from it. */
export function fitting(m: Pick<ModelEntry, 'max'>, pose: CameraPose | null): Record<string, ParamValue> {
  if (!pose) return {};
  const wide = (36 / pose.focalLength) * length(sub(pose.target, pose.position)), size = tidy(clamp(wide * 0.28, 0.1, 5000)), [x, y, z] = pose.target.map((v) => clamp(v, -2000, 2000)) as unknown as Vec3;
  return { size, x: tidy(x), z: tidy(z), ...(Math.abs(y) > wide ? { y: tidy(clamp(y - (m.max[1] * size) / 2, -2000, 2000)) } : {}) };
}
/** The model as one step in the history, connected and chosen. */
export function putIn(s: Session, m: ModelEntry): boolean {
  const { edits, id } = adding(s.document, s.engine.registry, s.engine.registry.resolve(MODEL), null, s.activeShot.id), pose = s.free ? poseOf(s.free) : (s.cooked?.pose(s.activeShot, s.time) ?? null);
  const own = edits.map((e): SceneEdit => (e.op === 'add-node' && e.value.id === id ? { ...e, value: { ...e.value, label: m.title, params: { model: m.id, ...fitting(m, pose) } } } : e));
  if (!s.edit(own, `Add ${m.title}`)) return false;
  s.set({ selected: id });
  return true;
}

/** The models of the project, as every panel of one window sees them. */
export class ModelDesk {
  list: ModelList | null = null;
  /** Name of the file that is being read. */
  reading: string | null = null;
  error = '';
  private readonly s: Session;
  private readonly hear = new Set<() => void>();
  constructor(s: Session) { this.s = s; s.onHost((event) => { if (event === 'models' || event === 'ready') void this.load(); }); if (s.token) void this.load(); }
  subscribe(f: () => void): () => void { this.hear.add(f); return () => { this.hear.delete(f); }; }
  private set(x: Partial<Pick<ModelDesk, 'list' | 'reading' | 'error'>>): void { Object.assign(this, x); for (const f of this.hear) f(); }
  private said: Session['notice'] = null;
  private say(notice: Session['notice']): void { this.said = notice; this.s.tell(notice); }
  /** Takes back what this desk said last, and nothing that somebody else said. */
  private quiet(): void { if (this.said && this.s.notice === this.said) this.s.tell(null); }
  add(m: ModelEntry): void { if (putIn(this.s, m)) this.quiet(); }
  async load(): Promise<void> { try { this.set({ list: await this.s.call<ModelList>('model.list', {}) }); } catch (e) { if (!this.list) this.set({ error: inWords(e) }); } }

  /** Gives the files to the host, which reads them in a process of their own. With `add` each model also goes into the scene. */
  async bringIn(files: readonly File[], add: boolean): Promise<void> {
    const { s } = this, groups = groupsOf(files);
    // The Library shows its own errors. A file that fell on the picture needs its answer there.
    const no = (text: string): void => { this.set({ error: text }); if (add) this.say({ text, action: { label: 'Open the Library', run: () => s.views.show('library') } }); else this.quiet(); };
    if (this.reading) { s.tell({ text: `The studio still reads ${this.reading}. Try again in a moment.` }); return; }
    if (groups.length === 0) { no(files.length ? `The studio cannot read ${files[0].name}. It takes .glb, .gltf, .obj and .stl files.` : 'A folder cannot come in. Choose the file of the model.'); return; }
    this.set({ error: '' });
    for (const g of groups) {
      const [{ name }] = g;
      if (g.reduce((n, f) => n + f.size, 0) > MODEL_LIMITS.bytes) { no(`${name} is too large. The studio takes up to ${MODEL_LIMITS.bytes >> 20} MB. Export it with smaller images, or with fewer triangles.`); continue; }
      this.set({ reading: name }); this.say({ text: `Reading ${name}` });
      try {
        const m = await this.send(await Promise.all(g.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })))), added = add && putIn(s, m), said = m.notes.length ? ` ${m.notes.join(' ')}` : '';
        this.say(added ? { text: `${m.title} is in the scene.${said}`, action: { label: 'Open the Library', run: () => s.views.show('library') } } : { text: `${m.title} is in the project.${said}`, action: { label: 'Add to scene', run: () => this.add(m) } });
      } catch (e) { no(`${name} did not come in. ${inWords(e)}`); }
    }
    this.set({ reading: null });
    await this.load();
  }
  private async send(files: { name: string; bytes: Uint8Array }[]): Promise<ModelEntry> {
    const r = await fetch('/genesis/models', { method: 'POST', headers: { 'content-type': 'application/octet-stream', authorization: `Bearer ${this.s.token}` }, body: packFiles(files) });
    const answer = (await r.json()) as { ok?: boolean; result: ModelEntry; diagnostics?: Diagnostic[] };
    if (!answer.ok) throw new GenesisError(answer.diagnostics ?? { severity: 'error', code: 'model.upload', message: 'the host refused the file' });
    return answer.result;
  }
  async remove(m: ModelEntry): Promise<void> {
    if (JSON.stringify(this.s.document).includes(m.id)) { this.s.tell({ text: `The open scene shows ${m.title}. Take it out of the scene first.` }); return; }
    try { const r = await this.s.call<{ movedTo: string }>('model.remove', { id: m.id }); this.s.tell({ text: `${m.title} is no longer in the project. Its file is kept in ${r.movedTo}.` }); } catch (e) { this.s.tell({ stays: true, text: inWords(e) }); }
    await this.load();
  }
}
const desks = new WeakMap<Session, ModelDesk>();
export const modelsIn = (s: Session): ModelDesk => { let d = desks.get(s); if (!d) desks.set(s, (d = new ModelDesk(s))); return d; };
