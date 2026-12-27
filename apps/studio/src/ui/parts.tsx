import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import type { ParamDef, ParamValue } from '@genesis/sdk';
import type { Session } from './session.ts';

export function useSession(session: Session): Session {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => session.subscribe(() => tick(undefined as never)), [session]);
  return session;
}

/** Paints RGBA pixels that arrive later. `deps` say when to ask again. */
export function Picture(props: { w: number; h: number; load: () => Promise<Uint8Array<ArrayBuffer>>; deps: unknown[]; class?: string; alt: string }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    // Docking can mount a whole shelf behind another tab. Small pictures share a rendering queue
    // with the film monitor. Only draw the cards the person can actually see.
    const surface = canvas.current!;
    setFailed(false);
    let live = true;
    const observer = new IntersectionObserver(([entry]) => {
      if (!live || !entry.isIntersecting) return;
      observer.disconnect();
      void props.load().then((px) => {
        if (live) surface.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), props.w, props.h), 0, 0);
      }, () => { if (live) setFailed(true); });
    });
    observer.observe(surface);
    return () => { live = false; observer.disconnect(); };
  }, props.deps);
  return <>{failed && <span class="picture-missing">No picture</span>}<canvas hidden={failed} ref={canvas} width={props.w} height={props.h} class={props.class ?? ''} role="img" aria-label={props.alt} /></>;
}

const toSrgb = (x: number): number => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), toLinear = (x: number): number => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const toHex = (c: readonly number[]): string => `#${c.map((x) => Math.round(255 * Math.min(1, Math.max(0, toSrgb(x)))).toString(16).padStart(2, '0')).join('')}`;
const fromHex = (h: string): [number, number, number] => [1, 3, 5].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255)) as [number, number, number];
const tidy = (v: number): string => String(+v.toPrecision(5));

type Field = { currentTarget: HTMLInputElement };
interface Typed { value: string; onInput: (e: Field) => void; onBlur: () => void; onKeyDown: (e: KeyboardEvent & Field) => void }
/**
 * Properties of a text field that keeps what a person types until they press Enter or leave it. The panels draw again at any
 * moment, for example when an agent works, and that must not put the old value back. Escape does.
 */
export function useTyped(shown: string, commit: (text: string) => void): Typed {
  const [typed, setTyped] = useState<string | null>(null), now = useRef<string | null>(null), put = (t: string | null): void => { now.current = t; setTyped(t); };
  return {
    value: typed ?? shown,
    onInput: (e) => put(e.currentTarget.value),
    onBlur: () => { const text = now.current; if (text === null) return; put(null); if (text !== shown) commit(text); },
    onKeyDown: (e) => { e.stopPropagation(); if (e.key === 'Escape') put(null); if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); },
  };
}
/** The number that a person typed, inside its limits. Null when it is no number. */
export function numberFrom(text: string, min: number, max: number, whole = false): number | null {
  const v = Number(text);
  return text.trim() === '' || !Number.isFinite(v) ? null : Math.min(max, Math.max(min, whole ? Math.round(v) : v));
}
export function NumberField(props: { value: number; min: number; max: number; int?: boolean; onChange: (v: number) => void; label: string }): JSX.Element {
  const typed = useTyped(tidy(props.value), (text) => { const v = numberFrom(text, props.min, props.max, props.int); if (v !== null && v !== props.value) props.onChange(v); });
  return <input class="number" inputMode="decimal" aria-label={props.label} title={`${tidy(props.min)} to ${tidy(props.max)}`} {...typed} />;
}
function TextField(props: { value: string; onChange: (v: string) => void; label: string }): JSX.Element { return <input class="text" aria-label={props.label} {...useTyped(props.value, props.onChange)} />; }

export function Control(props: { def: ParamDef; value: ParamValue; label: string; onChange: (v: ParamValue) => void }): JSX.Element {
  const { def: d, value: v, label, onChange } = props;
  switch (d.type) {
    case 'float': case 'int': {
      const log = d.scale === 'log' && d.min > 0, f = log ? Math.log : (x: number) => x, g = log ? Math.exp : (x: number) => x;
      const lo = f(d.min), hi = f(d.max), at = (f(v as number) - lo) / (hi - lo);
      return <>
        <input type="range" aria-label={label} min={0} max={1} step={d.type === 'int' ? 1 / Math.max(1, d.max - d.min) : 0.001} value={at} style={{ '--at': `${at * 100}%` }}
          onInput={(e) => { const x = g(lo + Number(e.currentTarget.value) * (hi - lo)); onChange(d.type === 'int' ? Math.round(x) : Math.min(d.max, Math.max(d.min, +x.toPrecision(4)))); }} />
        <NumberField label={`${label} value`} value={v as number} min={d.min} max={d.max} int={d.type === 'int'} onChange={onChange} />
      </>;
    }
    case 'bool': return <input type="checkbox" class="switch" aria-label={label} checked={v as boolean} onChange={(e) => onChange(e.currentTarget.checked)} />;
    case 'enum': return <select aria-label={label} value={v as string} onChange={(e) => onChange(e.currentTarget.value)}>{d.options.map((o) => <option key={o} value={o}>{o}</option>)}</select>;
    case 'color': return <input type="color" aria-label={label} value={toHex(v as readonly number[])} onInput={(e) => onChange(fromHex(e.currentTarget.value))} />;
    case 'vec3': return <span class="triple">{(v as readonly number[]).map((x, i) => <NumberField key={i} label={`${label} ${'xyz'[i]}`} value={x} min={d.min} max={d.max} onChange={(n) => onChange((v as readonly number[]).map((o, j) => (j === i ? n : o)) as unknown as ParamValue)} />)}</span>;
    case 'text': return <TextField label={label} value={v as string} onChange={onChange} />;
  }
}

export function Dialog(props: { title: string; onClose: () => void; children: ComponentChildren }): JSX.Element {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return <dialog ref={box} onClose={props.onClose} onKeyDown={(e) => e.stopPropagation()}><header><h2>{props.title}</h2><button onClick={() => box.current?.close()}>Close</button></header>{props.children}</dialog>;
}
/** What the studio has to say. It stands over all views once, and in the picture only while that fills the screen. */
export function Notice({ session: s }: { session: Session }): JSX.Element {
  const n = s.notice;
  return <div class={`notices${s.comparing ? ' lower' : ''}`} role="status">{n && <div class="notice"><p>{n.text}</p>{n.action && <button onClick={() => { s.tell(null); n.action!.run(); }}>{n.action.label}</button>}<button onClick={() => s.tell(null)}>Close</button></div>}</div>;
}
