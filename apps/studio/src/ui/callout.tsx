import type { JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Picture } from '@genesis/agent/work';
import { toDiagnostics } from '@genesis/sdk';
import { giveTask } from './agent-start.tsx';
import { draw, isSlip, type Dot, type Ink } from './ink.ts';
import { useSession } from './parts.tsx';
import { nextNumber, pinsOf, sameView, spotIn, stillThere, type Pin } from './pins.ts';
import { Says } from './says.tsx';
import type { Session } from './session.ts';
import { showingOf } from './showing.ts';
import { dotOf, stroke } from './showing.tsx';
import { freeFrom } from './view.ts';
import { workOf } from './work.ts';
import './callout.css';

const TOOLS = [['pen', 'Pen'], ['arrow', 'Arrow'], ['box', 'Box']] as const;
type Size = { readonly w: number; readonly h: number };
const WIDE = 272;
/** Beside the place, on the side that has room, so that the bubble never hides what it is about. */
function besides([x, y]: Dot, { w, h }: Size, /** Left end of the box that the pin belongs to. */ from = x): Record<string, string> {
  const right = x * w + 22 + WIDE <= w || x < 0.5;
  if (!right && from < x && from * w >= WIDE + 12) return { right: `${(1 - from) * w + 12}px`, ...(y < 0.55 ? { top: `${Math.max(4, y * h - 18)}px` } : { bottom: `${Math.max(4, (1 - y) * h - 18)}px` }) };
  return { ...(right ? { left: `${Math.min(x * w + 22, Math.max(0, w - WIDE))}px` } : { right: `${Math.min((1 - x) * w + 22, Math.max(0, w - WIDE))}px` }), ...(y < 0.55 ? { top: `${Math.max(4, y * h - 18)}px` } : { bottom: `${Math.max(4, (1 - y) * h - 18)}px` }) };
}
const at = ([x, y]: Dot): Record<string, string> => ({ left: `${x * 100}%`, top: `${y * 100}%` });

/** Comments of a person on the picture, each at its place. One press on the button, one on the picture, and the words go to the agent. */
export function Callouts({ session, w, h }: { session: Session } & Size): JSX.Element | null {
  const s = useSession(session), d = showingOf(s);
  if (!s.token || s.presenting || s.waiting || s.comparing) return null;
  if (d.callout) return <Write key="write" s={s} w={w} h={h} />;
  return <>
    {d.aiming ? <Aim s={s} w={w} h={h} /> : <Pins s={s} w={w} h={h} />}
    <button type="button" class="callout-start" aria-pressed={d.aiming} title="Say something to the agent about one place in the picture. Key: C" onClick={() => d.aim(!d.aiming)}>Comment</button>
  </>;
}

function Aim({ s, w, h }: { s: Session } & Size): JSX.Element {
  const d = showingOf(s), layer = useRef<HTMLDivElement>(null), [box, setBox] = useState<readonly [Dot, Dot] | null>(null), busy = useRef(false);
  useEffect(() => {
    const doc = layer.current!.ownerDocument, keys = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.aim(false); } };
    doc.addEventListener('keydown', keys, true); return () => doc.removeEventListener('keydown', keys, true);
  }, [d]);
  const down = (e: PointerEvent): void => {
    if (e.button !== 0 || busy.current) return;
    e.preventDefault(); busy.current = true;
    const el = layer.current!, first = dotOf(e, el), place = d.hold(); let last = first;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent): void => { last = dotOf(m, el); setBox([first, last]); };
    const up = (): void => {
      el.removeEventListener('pointermove', move); for (const x of ['pointerup', 'pointercancel'] as const) el.removeEventListener(x, up);
      // A drag is a box with its pin on the corner. A hand that shakes a little still clicks.
      const slip = isSlip({ kind: 'box', dots: [first, last] }) || Math.hypot((last[0] - first[0]) * w, (last[1] - first[1]) * h) < 8;
      void place(slip ? first : [Math.max(first[0], last[0]), Math.min(first[1], last[1])], slip ? null : [first, last]);
    };
    el.addEventListener('pointermove', move); for (const x of ['pointerup', 'pointercancel'] as const) el.addEventListener(x, up);
  };
  return <div class="callouts aim" ref={layer} style={{ width: `${w}px`, height: `${h}px` }} onPointerDown={down}>
    {box ? <i class="callout-box" style={{ left: `${Math.min(box[0][0], box[1][0]) * 100}%`, top: `${Math.min(box[0][1], box[1][1]) * 100}%`, width: `${Math.abs(box[0][0] - box[1][0]) * 100}%`, height: `${Math.abs(box[0][1] - box[1][1]) * 100}%` }} /> : <p role="status">Click a place, or drag a box round a part</p>}
  </div>;
}

/** The bubble with the words, over the picture that stood there at the press. */
function Write({ s, w, h }: { s: Session } & Size): JSX.Element {
  const d = showingOf(s), { sheet, spot, box } = d.callout!, field = useRef<HTMLTextAreaElement>(null), base = useRef<HTMLCanvasElement>(null), top = useRef<HTMLCanvasElement>(null), now = useRef<Ink | null>(null);
  const [text, setText] = useState(''), [tool, pick] = useState<'pen' | 'arrow' | 'box' | null>(null), [ink, setInk] = useState<readonly Ink[]>([]), [busy, setBusy] = useState(false), [wrong, setWrong] = useState('');
  const work = workOf(s), number = nextNumber(pinsOf(work.view)), marks: readonly Ink[] = [...(box ? [{ kind: 'box' as const, dots: box }] : []), ...ink];
  const paint = (): void => { const c = top.current!.getContext('2d')!; c.clearRect(0, 0, c.canvas.width, c.canvas.height); draw(c, now.current ? [...marks, now.current] : marks, c.canvas.width, c.canvas.height); };
  const fine = Math.min(2, base.current?.ownerDocument.defaultView?.devicePixelRatio ?? devicePixelRatio);
  useLayoutEffect(() => { const c = base.current!; c.width = sheet.image.width; c.height = sheet.image.height; c.getContext('2d')!.drawImage(sheet.image, 0, 0); }, [sheet]);
  useLayoutEffect(() => { const c = top.current!; c.width = w * fine; c.height = h * fine; paint(); }, [w, h, fine, ink, box]);
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }); }, [spot]);
  const send = async (): Promise<void> => {
    const words = text.trim();
    if (!words || busy) return;
    setBusy(true); setWrong('');
    try {
      const p = await d.make(sheet, [...marks, { kind: 'spot', dots: [spot], text: number, ...(box ? { beside: true as const } : {}) }]), node = p.marks?.find((m) => m.on?.length)?.on?.[0].node, { scene, time, shot } = p;
      // A round takes notes. Without one the words are a task, and an agent starts with it.
      const no = work.round ? (await work.act('work.note', { text: words, about: { scene: scene!, time: time!, shot: shot!, ...(node ? { node } : {}) }, pictures: [p] }) ? null : work.message ?? 'The studio did not take the note.') : await giveTask(s, words, 'open', [p]);
      // An agent that does not start leaves the task in the list, and the Agent view says why.
      if (no !== null && !pinsOf(work.view).some((x) => x.picture.id === p.id)) { setWrong(no); setBusy(false); return; }
      d.endCallout();
    } catch (e) { setWrong(toDiagnostics(e)[0].message); setBusy(false); }
  };
  // The keys belong to the bubble, and not to the scene behind it.
  const keys = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); d.endCallout(); }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target === field.current) { e.preventDefault(); void send(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && e.target !== field.current) { e.preventDefault(); setInk((all) => all.slice(0, -1)); }
  };
  const down = (e: PointerEvent): void => {
    if (e.button !== 0 || busy) return;
    e.preventDefault();
    if (tool) stroke(e, tool, now, paint, (one) => setInk((all) => [...all, one])); else d.move(dotOf(e));
  };
  return <div class="callouts write" style={{ width: `${w}px`, height: `${h}px` }} onKeyDown={keys} role="group" aria-label="Comment on the picture">
    <canvas ref={base} aria-hidden="true" /><canvas ref={top} class={tool ? 'draws' : ''} onPointerDown={down} onMouseDown={(e) => e.preventDefault()} aria-label="Picture to comment on" />
    <i class="pin" style={at(spot)}>{number}</i>
    <div class="callout" style={besides(spot, { w, h }, box ? Math.min(box[0][0], box[1][0]) : spot[0])}>
      <textarea ref={field} rows={2} maxLength={2000} aria-label="Words for the agent" placeholder={work.round ? 'Tell the agent about this place' : 'What should change here?'} value={text} onInput={(e) => { const t = e.currentTarget; setText(t.value); t.style.height = 'auto'; t.style.height = `${Math.min(160, t.scrollHeight + 2)}px`; }} />
      {tool && <p class="callout-tools" role="group" aria-label="Draw">{TOOLS.map(([id, name]) => <button key={id} type="button" aria-pressed={tool === id} onClick={() => pick(id)}>{name}</button>)}<button type="button" disabled={!ink.length} title="Ctrl+Z" onClick={() => setInk(ink.slice(0, -1))}>Undo</button></p>}
      {wrong && <p class="error" role="alert">{wrong}</p>}
      <p class="callout-end"><button type="button" class="link" aria-expanded={tool !== null} title="Draw on the picture" onClick={() => pick(tool ? null : 'pen')}>Draw</button><span /><button type="button" onClick={() => d.endCallout()}>Cancel</button><button type="button" class="main" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? 'Sending' : 'Send'}</button></p>
    </div>
  </div>;
}

/** The pins that point at the right place now. Looking after them waits until the picture rests. */
function Pins({ s, w, h }: { s: Session } & Size): JSX.Element | null {
  const d = showingOf(s), all = pinsOf(workOf(s).view), pins = all.filter((p) => !d.closed.includes(p.picture.id)), [there, setThere] = useState<{ of: string; ids: readonly string[] }>({ of: '', ids: [] }), seen = useRef<Map<string, boolean> | null>(null);
  const doc = useRef({ of: s.document, n: 0 }); if (doc.current.of !== s.document) doc.current = { of: s.document, n: doc.current.n + 1 };
  const now = `${s.snapped}|${s.activeShot.id}|${s.free ? JSON.stringify(s.free) : ''}|${doc.current.n}|${s.cooked?.revision}|${pins.map((p) => p.picture.id).join()}`;
  useEffect(() => {
    if (s.playing || !pins.length) return;
    const t = setTimeout(() => { const view = d.scenery(w / h); setThere({ of: now, ids: view ? pins.filter((p) => stillThere(p.picture, view)).map((p) => p.picture.id) : [] }); }, 120);
    return () => clearTimeout(t);
  }, [now, s.playing]);
  // An answer opens by itself once, unless the person reads something else.
  useEffect(() => {
    const before = seen.current; seen.current = new Map(all.map((p) => [p.picture.id, p.answer !== null]));
    const fresh = before && all.findLast((p) => p.answer !== null && before.get(p.picture.id) === false);
    if (fresh && d.pin === null && !d.closed.includes(fresh.picture.id)) d.openPin(fresh.picture.id);
  });
  if (!pins.length) return null;
  const shown = s.playing || there.of !== now ? [] : pins.filter((p) => there.ids.includes(p.picture.id)), open = shown.find((p) => p.picture.id === d.pin);
  return <div class="callouts" style={{ width: `${w}px`, height: `${h}px` }}>
    {shown.map((p) => <button key={p.picture.id} type="button" class={`pin${p.answer !== null ? ' answered' : ''}`} style={at(p.spot)} aria-expanded={p === open} title={p.text} onClick={() => d.openPin(p === open ? null : p.picture.id)}>{p.number}</button>)}
    {open && <Read key={open.picture.id} s={s} p={open} w={w} h={h} />}
  </div>;
}
function Read({ s, p, w, h }: { s: Session; p: Pin } & Size): JSX.Element {
  const d = showingOf(s);
  return <div class="callout" style={besides(p.spot, { w, h }, p.picture.marks?.find((m) => m.kind === 'box')?.at[0])} role="dialog" aria-label={`Comment ${p.number}`} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); d.openPin(null); } }}>
    <p>{p.text}</p>{p.answer !== null ? <blockquote><Says text={p.answer} title={p.text} /></blockquote> : <small>{p.waits}</small>}
    <p class="callout-end"><button type="button" class="link" title="The comment stays in the Agent view" onClick={() => d.closePin(p.picture.id)}>Remove the pin</button><span /><button type="button" onClick={() => d.openPin(null)}>Close</button></p>
  </div>;
}

/** The number of a comment beside its words. It leads back to the place, the moment and the view. */
export function PinOf({ session: s, pictures }: { session: Session; pictures: readonly Picture[] | undefined }): JSX.Element | null {
  const p = pictures?.find((x) => spotIn(x));
  if (!p) return null;
  const go = (): void => {
    if (p.scene !== s.document.name) { s.tell({ text: 'This comment belongs to another scene.' }); return; }
    s.views.show('picture'); s.set({ playing: false, free: null });
    workOf(s).go({ ...(p.time === undefined ? {} : { time: p.time }), ...(p.shot ? { shot: p.shot } : {}) }, 'person');
    const d = showingOf(s), view = d.scenery(s.ratio);
    if (view && p.camera && !sameView(p, view)) s.set({ free: freeFrom({ ...view.pose, ...p.camera }) });
    d.openPin(p.id);
  };
  return <button type="button" class="pin small" title="Show the place in the picture" onClick={go}>{spotIn(p)!.text}</button>;
}
