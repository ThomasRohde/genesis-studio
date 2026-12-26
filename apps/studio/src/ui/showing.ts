import { toDiagnostics } from '@genesis/sdk';
import type { Picture } from '@genesis/agent/work';
import { aimsOf, draw, placeOf, type Ink } from './ink.ts';
import type { Session } from './session.ts';
import { under, type Scenery } from './under.ts';
import { poseOf } from './view.ts';

export type About = Omit<Picture, 'id' | 'marks'>;
/** A picture to draw on. */
export interface Sheet { readonly image: ImageBitmap; readonly about: About; readonly marks?: Picture['marks']; /** What was in front of the camera at that moment. */ readonly scenery?: Scenery; /** The one that the drawn one replaces. */ readonly instead?: string }
const KEPT = 'genesis.shown', MOST = 6;
/** An agent sees no more than this, and a larger picture only costs time. */
const LONGEST = 1568, HEAVY = 1_500_000;
const said = (e: unknown): string => { const d = toDiagnostics(e)[0], cap = (x: string): string => x.replace(/^./, (c) => c.toUpperCase()); return `${cap(d.message.split('\n')[0])}.${d.hint ? ` ${cap(d.hint)}.` : ''}`; };
const LINK = /^https?:\/\/\S+$/i, PICTURE = /\.(png|jpe?g|webp|gif|avif)([?#]\S*)?$/i;
/** Whether some text is nothing but the address of a picture. */
export const isPictureLink = (text: string): boolean => LINK.test(text.trim()) && PICTURE.test(text.trim());
export const picturesIn = (files: Iterable<File> | null | undefined): File[] => [...(files ?? [])].filter((f) => f.type.startsWith('image/') && f.type !== 'image/svg+xml');
/** Words for a person who sends only a picture. */
export const wordsFor = (text: string, all: readonly Picture[]): string => text.trim() || (all.length === 0 ? '' : all.some((p) => p.marks?.length) ? 'Look at what I marked in the picture.' : all.length === 1 ? 'Look at this picture.' : 'Look at these pictures.');

/** Pictures that wait beside the words of a person until both go to the agent. They are only for looking at: nothing here touches the scene. */
export class Showing {
  private readonly s: Session;
  list: readonly Picture[];
  /** The picture under the pen. `stage` draws in place over the picture of the scene. */
  sheet: (Sheet & { readonly at: 'stage' | 'dialog' }) | null = null;
  busy = false; wrong: string | null = null;
  private readonly addresses = new Map<string, Promise<string>>();
  constructor(s: Session) { this.s = s; try { this.list = JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as Picture[]; } catch { this.list = []; } }
  private set(list: readonly Picture[]): void { this.list = list; sessionStorage.setItem(KEPT, JSON.stringify(list)); this.s.changed(); }
  /** Where the page finds a picture that the host keeps. */
  address(id: string): Promise<string> {
    let a = this.addresses.get(id);
    if (!a) { a = this.s.bytes(`/genesis/shown/${id}`).then((r) => r.blob()).then((b) => URL.createObjectURL(b)); a.catch(() => this.addresses.delete(id)); this.addresses.set(id, a); }
    return a;
  }
  remove(id: string): void { this.wrong = null; this.set(this.list.filter((p) => p.id !== id)); }
  /** Takes those away that just went to the agent. One that came in meanwhile stays. */
  sent(gone: readonly Picture[]): void { this.wrong = null; this.set(this.list.filter((p) => !gone.includes(p))); }
  private async attempt(f: () => Promise<void>): Promise<boolean> {
    this.busy = true; this.wrong = null; this.s.changed();
    try { await f(); return true; } catch (e) { this.wrong = said(e); return false; } finally { this.busy = false; this.s.changed(); }
  }
  /** Writes the picture anew, small and with its marks. What a camera wrote into the file, such as a place, stays behind. */
  private async put({ image, about, marks, scenery, instead }: Sheet, ink: readonly Ink[] = []): Promise<void> {
    if (this.list.length >= MOST && !instead) throw new Error(`An agent takes up to ${MOST} pictures at once`);
    const k = Math.min(1, LONGEST / Math.max(image.width, image.height)), w = Math.max(1, Math.round(image.width * k)), h = Math.max(1, Math.round(image.height * k)), canvas = new OffscreenCanvas(w, h), c = canvas.getContext('2d')!;
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = 'high'; c.drawImage(image, 0, 0, w, h); draw(c, ink, w, h);
    let file = await canvas.convertToBlob({ type: 'image/png' });
    if (file.size > HEAVY) file = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    const told = ink.map((one) => { const aims = aimsOf(one); let below: readonly { node: string; label: string }[] = []; try { below = scenery && aims.length ? under(scenery, aims) : []; } catch { /* Words that miss a name are better than no picture. */ } return { kind: one.kind, at: placeOf(one), ...(one.text ? { text: one.text } : {}), ...(below.length ? { on: [...below] } : {}) }; });
    const { result } = (await (await this.s.bytes('/genesis/shown', file)).json()) as { result: { id: string } }, all = [...(marks ?? []), ...told];
    const p: Picture = { ...about, id: result.id, ...(all.length ? { marks: all } : {}) };
    this.addresses.set(p.id, Promise.resolve(URL.createObjectURL(file)));
    this.set(instead && this.list.some((x) => x.id === instead) ? this.list.map((x) => (x.id === instead ? p : x)) : [...this.list, p]);
  }
  /** Adds pictures from files or from the clipboard. */
  take(files: readonly File[], from: 'paste' | 'file'): Promise<boolean> {
    return this.attempt(async () => {
      for (const f of files) {
        let image: ImageBitmap;
        try { image = await createImageBitmap(f); } catch { throw new Error(`${f.name || 'This'} is not a picture that the studio can read`); }
        await this.put({ image, about: { from, ...(from === 'file' ? { name: f.name.slice(0, 300) } : {}) } });
      }
    });
  }
  link(address: string): Promise<boolean> {
    return this.attempt(async () => {
      const got = await (await this.s.bytes('/genesis/shown/link', new Blob([address.trim()]))).blob();
      let image: ImageBitmap;
      try { image = await createImageBitmap(got); } catch { throw new Error('The browser cannot read the picture at this address'); }
      await this.put({ image, about: { from: 'link', name: address.trim().slice(0, 300) } });
    });
  }
  /** A picture that the studio shows already, such as a render or one moment of a film. */
  async point(source: ImageBitmapSource, about: About): Promise<void> { this.open(); if (await this.attempt(async () => this.put({ image: await createImageBitmap(source), about }))) this.open(); else this.s.changed(); }
  /** Stops the picture on the stage, so that a person can draw on it. */
  async freeze(): Promise<void> {
    const { s } = this;
    s.set({ playing: false });
    const { cooked, document: d, activeShot: shot, time } = s, pose = s.free ? poseOf(s.free) : cooked?.pose(shot, time), p = await s.snapshot();
    if (!p || !cooked || !pose) { s.tell({ text: 'The picture is not ready yet. Try it again in a moment.', brief: true }); return; }
    const image = await createImageBitmap(new ImageData(new Uint8ClampedArray(p.pixels.buffer, p.pixels.byteOffset, p.pixels.length), p.width, p.height)), n = (v: readonly number[]): [number, number, number] => [+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3)];
    this.sheet = {
      at: 'stage', image, about: { from: 'studio', scene: d.name, time: +time.toFixed(4), shot: shot.id, camera: { position: n(pose.position), target: n(pose.target), focalLength: +pose.focalLength.toFixed(2) } },
      scenery: { document: d, pose, time, ratio: p.width / p.height, outputOf: (r) => cooked.outputOf(r), titleOf: (id) => { const node = d.nodes.find((x) => x.id === id); try { return node?.label ?? (node && s.generatorOf(node).title) ?? id; } catch { return id; } } },
    };
    s.changed();
  }
  /** Draws on a picture that waits already. */
  async edit(p: Picture): Promise<void> {
    await this.attempt(async () => { const { id, marks, ...about } = p, image = await createImageBitmap(await (await fetch(await this.address(id))).blob()); this.sheet = { at: 'dialog', image, about, ...(marks ? { marks } : {}), instead: id }; });
  }
  async finish(ink: readonly Ink[]): Promise<void> {
    const { sheet } = this;
    if (!sheet) return;
    if (await this.attempt(() => this.put(sheet, ink))) { this.sheet = null; this.s.changed(); if (sheet.at === 'stage') this.open(); }
  }
  cancel(): void { this.sheet = null; this.wrong = null; this.s.changed(); }
  /** Goes to the words that belong to the pictures. */
  open(): void { this.s.views.show('agent'); setTimeout(() => window.dispatchEvent(new Event('genesis-audition')), 80); }
}
const all = new WeakMap<Session, Showing>();
/** One for each window, whatever view the person writes in. */
export const showingOf = (s: Session): Showing => { let x = all.get(s); if (!x) all.set(s, (x = new Showing(s))); return x; };
