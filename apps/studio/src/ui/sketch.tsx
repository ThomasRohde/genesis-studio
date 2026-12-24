import type { JSX } from 'preact';
import { useEffect, useReducer, useRef, useState } from 'preact/hooks';
import { tidy } from '../code/graph.ts';
import { neat, tslHeadline, TYPES } from '../code/tsl-language.ts';
import { easelOf, type Easel } from './easel.ts';
import { EXAMPLES } from '../sketch/examples.ts';
import { useSession } from './parts.tsx';
import type { Session } from './session.ts';
import { Dial, Graph, useWindow } from './teach.tsx';

function useEasel(session: Session): Easel {
  const e = easelOf(useSession(session)), [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => e.listen(() => redraw(undefined as never)), [e]);
  return e;
}

/** The text of a sketch. It runs by itself while somebody types. */
export function Sketch({ session }: { session: Session }): JSX.Element {
  const e = useEasel(session), box = useRef<HTMLDivElement>(null), move = useWindow(session, box), first = e.notes.find((n) => n.severity === 'error') ?? e.notes[0], [naming, setNaming] = useState(false);
  useEffect(() => e.mount(box.current!), [e, move]);
  // Only once, because the view is drawn again while somebody types the name.
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => { if (naming) field.current?.select(); }, [naming]);
  return <div class="code-view">
    <div class="code-tools">
      {naming ? <input class="name" aria-label="Name of the sketch" value={e.now.name} ref={field} onKeyDown={(k) => { k.stopPropagation(); if (k.key === 'Enter') k.currentTarget.blur(); if (k.key === 'Escape') { k.currentTarget.value = e.now.name; k.currentTarget.blur(); } }} onBlur={(x) => { e.rename(x.currentTarget.value); setNaming(false); }} />
        : <select aria-label="Sketch" value={e.now.id} onChange={(x) => e.go(x.currentTarget.value)}><optgroup label="Examples">{EXAMPLES.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>{e.mine.length > 0 && <optgroup label="My sketches">{e.mine.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}</select>}
      <button onClick={() => e.add()}>New</button>{e.own && <><button onClick={() => setNaming(true)}>Rename</button><Remove e={e} key={e.now.id} /></>}{e.edited && <button onClick={() => e.reset()}>Back to the original</button>}<span class="gap" />
      <label class="inline"><input type="checkbox" class="switch" checked={e.teach} onChange={(x) => e.setTeach(x.currentTarget.checked)} />Explanations</label>
    </div>
    <div class="code" key={move} ref={box} />
    <div class={`code-foot ${first?.severity ?? ''}`} role="status">{first ? <><button class="say" onClick={() => e.jump(first)}><b>{first.line !== undefined && `Line ${first.line}: `}{(e.teach && first.say) || first.message}</b></button>{first.fix && <button onClick={() => e.apply(first.fix!)}>{first.fix.label}</button>}</> : <span>{e.state === 'closed' ? 'Open the sketch picture to run this.' : e.state === 'stopped' ? e.why : e.busy || e.state === 'starting' ? 'Building the shader' : 'Running. This browser keeps the sketch.'}</span>}</div>
  </div>;
}
function Remove({ e }: { e: Easel }): JSX.Element {
  const [sure, setSure] = useState(false);
  return sure ? <><button onClick={() => e.remove()}>Delete it for good</button><button onClick={() => setSure(false)}>Keep it</button></> : <button onClick={() => setSure(true)}>Delete</button>;
}

/** The frame in which the sketch runs, with a way to stop it. */
export function SketchPicture({ session }: { session: Session }): JSX.Element {
  const e = useEasel(session), box = useRef<HTMLDivElement>(null), time = useRef<HTMLSpanElement>(null), v = e.showing, on = e.state === 'running' || e.state === 'starting', parts = v?.here?.length ?? 1;
  useEffect(() => e.mountFrame(box.current!), [e]);
  useEffect(() => { const f = (): void => { if (time.current) time.current.textContent = e.ms ? `${e.share < 1 ? 'Heavy, so drawn coarser. ' : ''}${e.ms.toFixed(1)} ms` : ''; }; e.ticks.add(f); return () => { e.ticks.delete(f); }; }, [e]);
  return <div class="sketch-view">
    {e.shown && <div class="value-key">
      <p><code>{e.shown.name}</code>{v?.here ? <output>{v.here.map(tidy).join('  ')}</output> : <span>{v && !v.found ? 'No point of the picture computes this value' : 'Point at the picture to read it'}</span>}</p>
      {v?.found && (parts > 1 || /[234]$|color/.test(v.type) ? <p>Red is x, green is y, blue is z. Black is {tidy(v.low)}, full is {tidy(v.high)}.</p> : <p class="scale">{tidy(v.low)}<i />{tidy(v.high)}</p>)}
      <button onClick={() => e.hide()}>Back to the picture</button>
    </div>}
    <div class="frame" ref={box}>{!on && <div class="halted"><p>{e.why || 'Stopped.'}</p><button class="main" onClick={() => e.start()}>Run</button></div>}</div>
    <div class="frame-foot">{on && <><button onClick={() => e.stop()}>Stop</button><button onClick={() => e.play(!e.playing)}>{e.playing ? 'Pause' : 'Play'}</button></>}<span ref={time} /></div>
  </div>;
}

/** What three.js made of the sketch. The numbers in the margin are the lines of the sketch. */
export function SketchWgsl({ session }: { session: Session }): JSX.Element {
  const e = useEasel(session), box = useRef<HTMLDivElement>(null), move = useWindow(session, box);
  useEffect(() => e.mountReader(box.current!), [e, move]);
  return <div class="code-view">
    <div class="code-tools"><span class="hint">{e.whole ? 'Everything that the graphics card gets' : 'The number in front is the line of the sketch'}</span><span class="gap" /><label class="inline"><input type="checkbox" class="switch" checked={e.whole} onChange={(x) => e.setWhole(x.currentTarget.checked)} />Whole shader</label></div>
    <div class="code" key={move} ref={box} />
  </div>;
}

export function ExplainSketch({ session }: { session: Session }): JSX.Element {
  const e = useEasel(session), s = e.subject, w = s?.word;
  if (!e.teach) return <div class="explain"><p>Explanations are off.</p><p><button onClick={() => e.setTeach(true)}>Turn them on</button></p></div>;
  if (!s) return <div class="explain"><p>Put the cursor on a word of the sketch. This view then says what it does and which WGSL it becomes.</p></div>;
  const on = e.shown !== null && s.name === e.shown.name;
  return <div class="explain" key={`${s.name}${s.from}`}>
    <h2><code>{s.number !== null && e.turned !== null ? String(e.turned) : tslHeadline(s)}</code></h2>
    {w ? <p>{w.say}</p> : s.number === null && <p>A name for a piece of the shader. The cursor on its definition shows how it is made.</p>}
    {s.number !== null && <><p>A number. TSL writes it into the shader as a constant.</p><Dial key={s.from} d={e} at={s.from} /></>}
    {s.made && s.made.type !== 'void' && (s.made.stage === 'fragment'
      ? <div class="show-value"><button onClick={() => (on ? e.hide() : e.show(s))}>{on ? 'Back to the picture' : 'Show in the picture'}</button><p class="hint">{on ? 'The picture shows' : 'Colours every point with'} <code>{s.name}</code></p></div>
      : <p class="hint">This is computed for each corner of the shape, so the picture cannot show it point by point.</p>)}
    {s.made && <><h3>As WGSL{TYPES[s.made.type] ? <>, <code>{TYPES[s.made.type]}</code></> : ''}</h3><pre><code>{neat(s.made.wgsl)}</code></pre></>}
    {w?.plot && <Graph s={{ name: w.name, plot: w.plot, args: s.args.map((value) => ({ value })), forms: [w.forms.find((f) => f.startsWith(`${w.name}(`)) ?? w.forms[0]] }} />}
    {w?.note && <p class="note">{w.note}</p>}
    {w && w.forms.length > 1 && <p class="hint">Written as {w.forms.map((f, i) => <>{i > 0 && ' or '}<code key={f}>{f}</code></>)}</p>}
  </div>;
}
