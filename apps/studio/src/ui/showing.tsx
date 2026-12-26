import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Picture } from '@genesis/agent/work';
import { draw, isSlip, LETTERS, type Dot, type Ink, type Tool } from './ink.ts';
import { Dialog, useSession } from './parts.tsx';
import type { Session } from './session.ts';
import { isPictureLink, picturesIn, showingOf, type Sheet } from './showing.ts';
import './showing.css';

const TOOLS: readonly (readonly [Tool, string, string])[] = [['pen', 'Pen', 'Draw round a thing or along it'], ['arrow', 'Arrow', 'Drag towards the thing that you mean'], ['box', 'Box', 'Drag a frame round a part'], ['words', 'Words', 'Click where the words begin']];

/** A picture under the pen, with the tools above it. `most` is the room in pixels. */
function Drawing({ s, sheet, most, done }: { s: Session; sheet: Sheet; most: { w: number; h: number }; done: string }): JSX.Element {
  const d = showingOf(s), { width, height } = sheet.image, k = Math.min(most.w / width, most.h / height), w = Math.round(width * k), h = Math.round(height * k);
  const box = useRef<HTMLDivElement>(null), base = useRef<HTMLCanvasElement>(null), top = useRef<HTMLCanvasElement>(null), now = useRef<Ink | null>(null);
  const [tool, pick] = useState<Tool>('pen'), [ink, setInk] = useState<readonly Ink[]>([]), [typing, type] = useState<{ at: Dot; text: string } | null>(null), field = useRef<HTMLInputElement>(null);
  const paint = (): void => {
    const c = top.current?.getContext('2d');
    if (!c) return;
    c.clearRect(0, 0, c.canvas.width, c.canvas.height); draw(c, now.current ? [...ink, now.current] : ink, c.canvas.width, c.canvas.height);
  };
  const fine = Math.min(2, box.current?.ownerDocument.defaultView?.devicePixelRatio ?? devicePixelRatio);
  useLayoutEffect(() => { const c = base.current!; c.width = width; c.height = height; c.getContext('2d')!.drawImage(sheet.image, 0, 0); }, [sheet.image]);
  useLayoutEffect(() => { const c = top.current!; c.width = w * fine; c.height = h * fine; paint(); }, [w, h, fine]);
  useLayoutEffect(paint, [ink]);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => { if (typing) field.current?.focus({ preventScroll: true }); }, [typing === null]);
  const written = (): readonly Ink[] => (typing?.text.trim() ? [...ink, { kind: 'words', dots: [typing.at], text: typing.text.trim() }] : ink);
  const write = (): void => { setInk(written()); type(null); };
  const down = (e: PointerEvent): void => {
    if (e.button !== 0 || d.busy) return;
    const el = e.currentTarget as HTMLElement, r = el.getBoundingClientRect(), at = (m: PointerEvent): Dot => [Math.min(1, Math.max(0, (m.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (m.clientY - r.top) / r.height))], first = at(e);
    e.preventDefault(); e.stopPropagation();
    if (typing) { write(); if (tool === 'words') return; }
    if (tool === 'words') { type({ at: first, text: '' }); return; }
    box.current?.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId); now.current = { kind: tool, dots: [first, first] }; box.current?.classList.add('busy');
    const move = (m: PointerEvent): void => {
      const one = now.current!, all = tool === 'pen' && m.getCoalescedEvents?.().length ? m.getCoalescedEvents() : [m];
      now.current = { kind: tool, dots: tool === 'pen' ? [...one.dots, ...all.map(at)] : [first, at(m)] }; paint();
    };
    const up = (): void => {
      el.removeEventListener('pointermove', move); for (const x of ['pointerup', 'pointercancel'] as const) el.removeEventListener(x, up);
      const one = now.current!; now.current = null; box.current?.classList.remove('busy');
      if (isSlip(one)) paint(); else setInk((all) => [...all, one]);
    };
    el.addEventListener('pointermove', move); for (const x of ['pointerup', 'pointercancel'] as const) el.addEventListener(x, up);
  };
  // The keys belong to the drawing, and not to the scene behind it.
  const keys = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); if (typing) type(null); else d.cancel(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); setInk((all) => all.slice(0, -1)); }
  };
  return <div class="drawing" ref={box} tabIndex={-1} onKeyDown={keys} role="group" aria-label="Draw on the picture">
    <div class="drawing-bar">
      <span class="drawing-tools" role="group" aria-label="Tool">{TOOLS.map(([id, name, title]) => <button key={id} type="button" aria-pressed={tool === id} title={title} onClick={() => { if (typing) write(); pick(id); }}>{name}</button>)}</span>
      <button type="button" disabled={ink.length === 0} title="Ctrl+Z" onClick={() => setInk(ink.slice(0, -1))}>Undo</button>
      <span class="drawing-end"><button type="button" onClick={() => d.cancel()}>Cancel</button><button type="button" class="main" disabled={d.busy} onClick={() => { const all = written(); setInk(all); type(null); void d.finish(all); }}>{done}</button></span>
    </div>
    <div class="drawing-paper" style={{ width: `${w}px`, height: `${h}px` }}>
      <canvas ref={base} style={{ width: `${w}px`, height: `${h}px` }} aria-hidden="true" />
      <canvas ref={top} class={`ink ${tool}`} style={{ width: `${w}px`, height: `${h}px` }} onPointerDown={down} onMouseDown={(e) => e.preventDefault()} aria-label="Picture to draw on" />
      {typing && <input ref={field} class="drawing-words" aria-label="Words on the picture" maxLength={120} placeholder="Type here" value={typing.text} style={{ left: `${typing.at[0] * w}px`, top: `${typing.at[1] * h}px`, fontSize: `${Math.max(13, Math.max(w, h) * LETTERS)}px`, maxWidth: `${w - typing.at[0] * w}px` }}
        onInput={(e) => type({ ...typing, text: e.currentTarget.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); write(); box.current?.focus(); } }} />}
    </div>
    {d.wrong && <p class="error" role="alert">{d.wrong}</p>}
  </div>;
}

/** Lies over the stage. The picture stands still under it until the person is done. */
export function DrawOnStage({ session, w, h }: { session: Session; w: number; h: number }): JSX.Element | null {
  const s = useSession(session), d = showingOf(s);
  if (d.sheet?.at === 'stage') return <div class="draw-on-stage"><Drawing key={d.sheet.about.time} s={s} sheet={d.sheet} most={{ w, h }} done="Show it to the agent" /></div>;
  if (!s.token || s.presenting || s.waiting || s.comparing) return null;
  return <button type="button" class="draw-start" title="Stops the picture, so that you can draw on it and show the agent what you mean" onClick={() => void d.freeze()}>Draw for the agent</button>;
}

function Small({ s, p, onClick }: { s: Session; p: Picture; onClick?: () => void }): JSX.Element {
  const [src, set] = useState<string | null>(null), [gone, lose] = useState(false), name = p.name ?? (p.from === 'studio' ? 'The picture of the scene' : 'Your picture');
  useEffect(() => { let live = true; showingOf(s).address(p.id).then((a) => { if (live) set(a); }, () => { if (live) lose(true); }); return () => { live = false; }; }, [s, p.id]);
  return <button type="button" class="shown-picture" title={onClick ? `${name}. Show it larger` : name} onClick={onClick}>{src ? <img src={src} alt={name} /> : <small>{gone ? 'Gone' : 'Loading'}</small>}</button>;
}
/** Pictures that went to the agent with some words. */
export function ShownPictures({ session: s, pictures }: { session: Session; pictures: readonly Picture[] | undefined }): JSX.Element | null {
  const [large, show] = useState<Picture | null>(null);
  if (!pictures?.length) return null;
  return <div class="shown-list">{pictures.map((p) => <Small key={p.id} s={s} p={p} onClick={() => show(p)} />)}{large && <Large s={s} p={large} close={() => show(null)} />}</div>;
}
function Large({ s, p, close }: { s: Session; p: Picture; close: () => void }): JSX.Element {
  const [src, set] = useState('');
  useEffect(() => { void showingOf(s).address(p.id).then(set, () => undefined); }, [p.id]);
  return <Dialog title="What the agent sees" onClose={close}>{src && <img class="agent-large" src={src} alt={p.name ?? 'Your picture'} />}</Dialog>;
}

/** The pictures beside the words that a person is writing, and the ways to add one. */
export function AddPictures({ session }: { session: Session }): JSX.Element | null {
  const s = useSession(session), d = showingOf(s), file = useRef<HTMLInputElement>(null), [linking, setLinking] = useState(false), [address, setAddress] = useState(''), [large, show] = useState<Picture | null>(null);
  if (!s.token) return null;
  const load = (): void => { if (address.trim() && !d.busy) void d.link(address).then((ok) => { if (ok) { setAddress(''); setLinking(false); } }); };
  return <div class="shown-add">
    {d.list.length > 0 && <ul class="shown-list">{d.list.map((p) => <li key={p.id}><Small s={s} p={p} onClick={() => show(p)} /><span><button type="button" disabled={d.busy} onClick={() => void d.edit(p)}>Draw</button><button type="button" aria-label="Remove this picture" onClick={() => d.remove(p.id)}>Remove</button></span></li>)}</ul>}
    <p class="shown-ways"><button type="button" class="link" disabled={d.busy} title="You can also paste one with Ctrl+V, or drop it here" onClick={() => file.current?.click()}>{d.busy ? 'Adding the picture' : 'Add a picture'}</button><button type="button" class="link" aria-expanded={linking} disabled={d.busy} onClick={() => setLinking(!linking)}>From the web</button></p>
    {linking && <p class="shown-link"><input class="text" type="url" autofocus aria-label="Address of a picture on the web" placeholder="https://… address of a picture" value={address} onInput={(e) => setAddress(e.currentTarget.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); load(); } if (e.key === 'Escape') setLinking(false); }} /><button type="button" disabled={d.busy || !address.trim()} onClick={load}>Add</button></p>}
    <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" multiple hidden onChange={(e) => { const all = picturesIn(e.currentTarget.files); e.currentTarget.value = ''; if (all.length) void d.take(all, 'file'); }} />
    {d.wrong && !d.sheet && <p class="error" role="alert">{d.wrong}</p>}
    {large && <Large s={s} p={large} close={() => show(null)} />}
    {d.sheet?.at === 'dialog' && <Dialog title="Draw on the picture" onClose={() => d.cancel()}><Drawing s={s} sheet={d.sheet} most={{ w: Math.min(1200, innerWidth * 0.84), h: innerHeight * 0.66 }} done="Done" /></Dialog>}
  </div>;
}

const watched = new WeakSet<Document>();
/** A picture from the clipboard goes to the agent wherever the person pastes it. Text stays text, apart from the bare address of a picture beside the words for an agent. */
export function watchPaste(doc: Document, s: Session): void {
  if (watched.has(doc)) return;
  watched.add(doc);
  doc.addEventListener('paste', (e) => {
    const at = e.target as Element | null, ours = at?.closest?.('.agent-view, form.wish') ?? null, d = showingOf(s), files = picturesIn(e.clipboardData?.files);
    if (!s.token || (!ours && at?.closest?.('input, textarea, [contenteditable], .monaco-editor, dialog'))) return;
    if (files.length) { e.preventDefault(); e.stopPropagation(); void d.take(files, 'paste'); if (!ours) d.open(); return; }
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (ours && at!.matches('textarea') && isPictureLink(text)) { e.preventDefault(); e.stopPropagation(); void d.link(text); }
  }, true);
}
