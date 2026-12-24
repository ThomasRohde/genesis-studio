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
    let live = true;
    props.load().then((px) => { if (live) canvas.current?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), props.w, props.h), 0, 0); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, props.deps);
  return failed ? <span class="picture-missing">No picture</span> : <canvas ref={canvas} width={props.w} height={props.h} class={props.class ?? ''} role="img" aria-label={props.alt} />;
}

const toSrgb = (x: number): number => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), toLinear = (x: number): number => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const toHex = (c: readonly number[]): string => `#${c.map((x) => Math.round(255 * Math.min(1, Math.max(0, toSrgb(x)))).toString(16).padStart(2, '0')).join('')}`;
const fromHex = (h: string): [number, number, number] => [1, 3, 5].map((i) => toLinear(parseInt(h.slice(i, i + 2), 16) / 255)) as [number, number, number];
const tidy = (v: number): string => String(+v.toPrecision(5));

export function NumberField(props: { value: number; min: number; max: number; int?: boolean; onChange: (v: number) => void; label: string }): JSX.Element {
  const commit = (e: Event): void => {
    const input = e.currentTarget as HTMLInputElement, v = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(v)) { input.value = tidy(props.value); return; }
    const next = Math.min(props.max, Math.max(props.min, props.int ? Math.round(v) : v));
    input.value = tidy(next);
    if (next !== props.value) props.onChange(next);
  };
  return <input class="number" inputMode="decimal" aria-label={props.label} title={`${tidy(props.min)} to ${tidy(props.max)}`} value={tidy(props.value)} onChange={commit} onKeyDown={(e) => { if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur(); e.stopPropagation(); }} />;
}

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
    case 'text': return <input class="text" aria-label={label} value={v as string} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => onChange(e.currentTarget.value)} />;
  }
}

export function Dialog(props: { title: string; onClose: () => void; children: ComponentChildren }): JSX.Element {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return <dialog ref={box} onClose={props.onClose} onKeyDown={(e) => e.stopPropagation()}><header><h2>{props.title}</h2><button onClick={() => box.current?.close()}>Close</button></header>{props.children}</dialog>;
}
