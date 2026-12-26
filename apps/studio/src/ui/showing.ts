import { toDiagnostics } from '@genesis/sdk';
import type { Picture } from '@genesis/agent/work';
import { aimsOf, draw, placeOf, type Dot, type Ink } from './ink.ts';
import type { Session } from './session.ts';
import { under, type Scenery } from './under.ts';
import { poseOf } from './view.ts';

export type About = Omit<Picture, 'id' | 'marks'>;
/** A picture to draw on. */
export interface Sheet { readonly image: ImageBitmap; readonly about: About; readonly marks?: Picture['marks']; /** What was in front of the camera at that moment. */ readonly scenery?: Scenery; /** The one that the drawn one replaces. */ readonly instead?: string }
const KEPT = 'genesis.shown', CLOSED = 'genesis.pins-closed', MOST = 6;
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
  /** The picture under the pen, in a dialog. */
  sheet: Sheet | null = null;
  /** The next press on the picture says where a callout goes. */
  aiming = false;
  /** A callout that is being written. The picture stands still behind it. */
  callout: { readonly sheet: Sheet; readonly spot: Dot; readonly box: readonly [Dot, Dot] | null; /** The scene played, and goes on after it. */ readonly on: boolean } | null = null;
  /** The pin whose words are open, and the pins that the person closed, by the ids of their pictures. */
  pin: string | null = null; closed: readonly string[];
  busy = false; wrong: string | null = null;
  private readonly addresses = new Map<string, Promise<string>>();
  constructor(s: Session) { this.s = s; try { this.list = JSON.parse(sessionStorage.getItem(KEPT) ?? '[]') as Picture[]; } catch { this.list = []; } try { this.closed = JSON.parse(sessionStorage.getItem(CLOSED) ?? '[]') as string[]; } catch { this.closed = []; } }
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
  async make({ image, about, marks, scenery }: Sheet, ink: readonly Ink[] = []): Promise<Picture> {
    const k = Math.min(1, LONGEST / Math.max(image.width, image.height)), w = Math.max(1, Math.round(image.width * k)), h = Math.max(1, Math.round(image.height * k)), canvas = new OffscreenCanvas(w, h), c = canvas.getContext('2d')!;
    c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = 'high'; c.drawImage(image, 0, 0, w, h); draw(c, ink, w, h);
    let file = await canvas.convertToBlob({ type: 'image/png' });
    if (file.size > HEAVY) file = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
    const told = ink.map((one) => { const aims = aimsOf(one); let below: readonly { node: string; label: string }[] = []; try { below = scenery && aims.length ? under(scenery, aims) : []; } catch { /* Words that miss a name are better than no picture. */ } return { kind: one.kind, at: placeOf(one), ...(one.text ? { text: one.text } : {}), ...(below.length ? { on: [...below] } : {}) }; });
    const { result } = (await (await this.s.bytes('/genesis/shown', file)).json()) as { result: { id: string } }, all = [...(marks ?? []), ...told];
    const p: Picture = { ...about, id: result.id, ...(all.length ? { marks: all } : {}) };
    this.addresses.set(p.id, Promise.resolve(URL.createObjectURL(file)));
    return p;
  }
  private async put(sheet: Sheet, ink: readonly Ink[] = []): Promise<void> {
    const { instead } = sheet;
    if (this.list.length >= MOST && !instead) throw new Error(`An agent takes up to ${MOST} pictures at once`);
    const p = await this.make(sheet, ink);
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
  /** The next press on the picture opens a callout there. */
  aim(on: boolean): void { if (this.callout) return; this.aiming = on; this.pin = null; this.wrong = null; if (on) this.s.views.show('picture'); this.s.changed(); }
  /** What a line from the camera meets at this moment. Null while the scene is not ready. */
  scenery(ratio: number): Scenery | null {
    const { s } = this, { cooked, document: d } = s, time = s.playing ? s.time : s.snapped, pose = s.free ? poseOf(s.free) : cooked?.pose(s.activeShot, time);
    return cooked && pose ? { document: d, pose, time, ratio, outputOf: (r) => cooked.outputOf(r), titleOf: (id) => { const node = d.nodes.find((x) => x.id === id); try { return node?.label ?? (node && s.generatorOf(node).title) ?? id; } catch { return id; } } } : null;
  }
  /** The picture on the stage as it is now, with what a person can see in it. */
  private async still(): Promise<Sheet | null> {
    const { s } = this, { document: d, activeShot: shot } = s, size = s.pictureSize, scenery = this.scenery(size ? size.width / size.height : s.ratio), p = scenery && await s.snapshot();
    if (!p || !scenery) return null;
    const { pose, time } = scenery, n = (v: readonly number[]): [number, number, number] => [+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3)];
    return { image: await createImageBitmap(new ImageData(new Uint8ClampedArray(p.pixels.buffer, p.pixels.byteOffset, p.pixels.length), p.width, p.height)), about: { from: 'studio', scene: d.name, time: +time.toFixed(4), shot: shot.id, camera: { position: n(pose.position), target: n(pose.target), focalLength: +pose.focalLength.toFixed(2) } }, scenery };
  }
  /** Takes the picture when the hand goes down, because the scene may play. The answer opens the callout once the hand is up. */
  hold(): (spot: Dot, box: readonly [Dot, Dot] | null) => Promise<void> {
    const { s } = this, on = s.playing;
    // At rest the picture stands on a whole frame, and so must the pin.
    if (on) { s.set({ playing: false }); s.seek(s.snapped); }
    const got = this.still().catch(() => null);
    return async (spot, box) => {
      const sheet = await got;
      this.aiming = false;
      if (sheet) this.callout = { sheet, spot, box, on }; else { if (on) s.set({ playing: true }); s.tell({ text: 'The picture is not ready yet. Try it again in a moment.', brief: true }); }
      s.changed();
    };
  }
  /** Moves the callout that is being written to another place of the same picture. */
  move(spot: Dot): void { if (this.callout) { this.callout = { ...this.callout, spot, box: null }; this.s.changed(); } }
  /** Closes the callout, and lets the scene play on if it did. */
  endCallout(): void { const on = this.callout?.on; this.callout = null; this.aiming = false; this.wrong = null; if (on) this.s.set({ playing: true }); this.s.changed(); }
  openPin(id: string | null): void { this.pin = id; if (id !== null && this.closed.includes(id)) this.setClosed(this.closed.filter((x) => x !== id)); this.s.changed(); }
  closePin(id: string): void { this.pin = null; this.setClosed([...this.closed, id].slice(-100)); this.s.changed(); }
  private setClosed(ids: readonly string[]): void { this.closed = ids; sessionStorage.setItem(CLOSED, JSON.stringify(ids)); }
  /** Draws on a picture that waits already. */
  async edit(p: Picture): Promise<void> {
    await this.attempt(async () => { const { id, marks, ...about } = p, image = await createImageBitmap(await (await fetch(await this.address(id))).blob()); this.sheet = { image, about, ...(marks ? { marks } : {}), instead: id }; });
  }
  async finish(ink: readonly Ink[]): Promise<void> {
    const { sheet } = this;
    if (!sheet) return;
    if (await this.attempt(() => this.put(sheet, ink))) { this.sheet = null; this.s.changed(); }
  }
  cancel(): void { this.sheet = null; this.wrong = null; this.s.changed(); }
  /** Goes to the words that belong to the pictures. */
  open(): void { this.s.views.show('agent'); setTimeout(() => window.dispatchEvent(new Event('genesis-audition')), 80); }
}
const all = new WeakMap<Session, Showing>();
/** One for each window, whatever view the person writes in. */
export const showingOf = (s: Session): Showing => { let x = all.get(s); if (!x) all.set(s, (x = new Showing(s))); return x; };
