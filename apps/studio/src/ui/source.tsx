import type { JSX } from 'preact';
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { curve, heldBy, tidy } from '../code/graph.ts';
import { headline, type Subject } from '../code/subject.ts';
import { short as shortType } from '../code/wgsl.ts';
import { deskOf, type Desk } from './desk.ts';
import { useSession } from './parts.tsx';
import type { Session } from './session.ts';

function useDesk(session: Session): Desk {
  const s = useSession(session), d = deskOf(s), [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => d.listen(() => redraw(undefined as never)), [d]);
  useEffect(() => { if (d.files.length && s.sourceFor) { const path = d.fileOf(s.sourceFor); s.sourceFor = null; if (path) void d.go(path); } });
  return d;
}
const GROUPS: readonly (readonly [string, string])[] = [['scenes/', 'Scenes'], ['packages/library/src/', 'Library'], ['packages/simulation/src/', 'Simulation'], ['packages/', 'Engine, read only']];
const groupOf = (path: string): string => GROUPS.find(([p]) => path.startsWith(p))![1], short = (path: string): string => path.replace(/^(scenes|packages\/(library|simulation)\/src|packages)\//, '').replace('/src/', '/');

/** The text of the open files, with everything that happens to it. */
export function Code({ session }: { session: Session }): JSX.Element {
  const d = useDesk(session), box = useRef<HTMLDivElement>(null), x = d.now, first = d.problems.find((p) => p.severity === 'error') ?? d.problems[0];
  // An editor belongs to the window it was made in.
  const [move, setMove] = useState(0);
  useEffect(() => d.mount(box.current!), [d, move]);
  useEffect(() => { let home = box.current!.ownerDocument; return session.onTick(() => { const now = box.current?.ownerDocument; if (now && now !== home) { home = now; setMove((n) => n + 1); } }); }, [session]);
  return <div class="code-view">
    <div class="files-open" role="tablist" aria-label="Open files">{d.tabs.map((path) => { const edited = d.sheets.get(path)?.dirty ?? false; return <span key={path} class={path === x?.path ? 'on' : ''}><button role="tab" aria-selected={path === x?.path} title={path} onClick={() => void d.go(path)}>{path.split('/').pop()}{edited && <i aria-label="edited" />}</button><button class="close" aria-label={`Close ${short(path)}`} onClick={() => void d.close(path)}>×</button></span>; })}</div>
    <div class="code-tools">
      <button class="main" disabled={!x?.dirty} title="Ctrl+S" onClick={() => void d.save()}>Save</button><button disabled={!x?.dirty} onClick={() => d.revert()}>Revert</button><span class="gap" />
      <label class="inline"><input type="checkbox" class="switch" checked={d.live} onChange={(e) => d.setLive(e.currentTarget.checked)} />Show shader drafts in the picture</label>
      <label class="inline"><input type="checkbox" class="switch" checked={d.teach} onChange={(e) => d.setTeach(e.currentTarget.checked)} />Explanations</label>
    </div>
    {d.ask && <Ask d={d} />}
    <div class="code" key={move} ref={box} />
    <div class={`code-foot ${first?.severity ?? ''}`} role="status">{first ? <><button class="say" onClick={() => d.jump(first)}><b>{first.line !== undefined && `Line ${first.line}: `}{(d.teach && first.say) || first.message}</b></button>{first.fix && x?.writable && <button onClick={() => d.apply(first.fix!)}>{first.fix.label}</button>}{d.problems.length > 1 && <button onClick={() => d.s.views.show('problems')}>All {d.problems.length}</button>}</> : <span>{d.busy ? 'Checking' : d.status || (x ? '' : 'Choose a file in the Files view.')}</span>}</div>
  </div>;
}
function Ask({ d }: { d: Desk }): JSX.Element {
  const not = (): void => { d.ask = null; d.redraw(); };
  if (d.ask === 'render') return <div class="ask"><p>A render is running from this window. Saving changes the code under it and stops it.</p><button onClick={() => void d.save(true)}>Save and stop the render</button><button onClick={not}>Not now</button></div>;
  if (d.ask === 'close') return <div class="ask"><p>{short(d.now!.path)} has edits that are not saved.</p><button onClick={() => void d.close(d.now!.path, true)}>Close and drop my edits</button><button onClick={not}>Keep it open</button></div>;
  return <div class="ask"><p>This file changed on disk after you opened it.</p><button onClick={() => void d.settle('theirs')}>Load it and drop my edits</button><button onClick={() => void d.settle('mine')}>Save mine over it</button></div>;
}

export function Files({ session }: { session: Session }): JSX.Element {
  const d = useDesk(session), [filter, setFilter] = useState('');
  useEffect(() => { void d.begin(); }, [d]);
  const live = new Set(d.inPicture()), used = new Set([...d.s.document.nodes.map((n) => d.fileOf(n.id)), ...live]), words = filter.toLowerCase().split(/\s+/).filter(Boolean), found = d.files.filter((f) => words.every((w) => f.path.toLowerCase().includes(w)));
  const row = (path: string): JSX.Element => <li key={path}><button class={path === d.now?.path ? 'on' : ''} title={path} onClick={() => { d.s.views.show('code'); void d.go(path); }}><span>{short(path)}</span><small>{[d.sheets.get(path)?.dirty ? 'edited' : '', d.withShader.has(path) ? 'WGSL' : ''].filter(Boolean).join(', ')}</small></button></li>;
  return <div class="files">
    <input type="search" placeholder="Find a file" aria-label="Find a file" value={filter} onInput={(e) => setFilter(e.currentTarget.value)} onKeyDown={(e) => e.stopPropagation()} />
    <div class="files-list">
      {!words.length && used.size > 0 && <details open><summary>In this scene</summary><ul>{d.files.filter((f) => used.has(f.path)).map((f) => row(f.path))}</ul></details>}
      {GROUPS.map(([, name]) => { const of = found.filter((f) => groupOf(f.path) === name); return of.length > 0 && <details key={`${name}${words.length > 0}`} open={words.length > 0 || name !== 'Engine, read only'}><summary>{name}</summary><ul>{of.map((f) => row(f.path))}</ul></details>; })}
      {words.length > 0 && !found.length && <p class="hint">No file has this name.</p>}
    </div>
  </div>;
}

export function Problems({ session }: { session: Session }): JSX.Element {
  const d = useDesk(session);
  if (!d.now) return <p class="hint opening">Problems of the open file appear here.</p>;
  if (!d.problems.length) return <p class="hint opening">{d.busy ? 'Checking' : `No problems in ${short(d.now.path)}.`}</p>;
  return <ul class="findings">{d.problems.map((p, i) => <li key={i} class={p.severity}>
    <button class="say" onClick={() => d.jump(p)}><b>{d.teach && p.say ? p.say : p.message}</b><small>{[p.line !== undefined ? `Line ${p.line}` : null, d.teach && p.say ? p.message : null, p.where, p.hint].filter(Boolean).join(', ')}</small></button>
    {p.fix && d.now?.writable && <button onClick={() => d.apply(p.fix!)}>{p.fix.label}</button>}
  </li>)}</ul>;
}

/** Says what the word under the cursor does. It follows the cursor, so it is part of writing and not a book beside it. */
export function Explain({ session }: { session: Session }): JSX.Element {
  const d = useDesk(session), s = d.subject;
  if (!d.teach) return <div class="explain"><p>Explanations are off.</p><p><button onClick={() => d.setTeach(true)}>Turn them on</button></p></div>;
  if (!s) {
    const live = d.inPicture().filter((p) => p !== d.now?.path);
    return <div class="explain"><p>Put the cursor on a word inside a shader. This view then says what it does, which type it has and how it behaves.</p>{live.length > 0 && <><h3>Shaders in this picture</h3><ul>{live.map((p) => <li key={p}><button class="link" onClick={() => { d.s.views.show('code'); void d.go(p); }}>{short(p)}</button></li>)}</ul></>}</div>;
  }
  return <div class="explain" key={`${s.name}${s.from}`}>
    <h2><code>{s.number !== null && d.turned !== null ? headline({ ...s, name: String(d.turned) }) : headline(s)}</code></h2>
    {s.say && <p>{s.say}</p>}
    {s.number !== null && <Dial key={s.from} d={d} at={s.from} />}
    {s.value && <Show d={d} v={s.value} />}
    {s.plot && <Graph s={s} />}
    {s.note && <p class="note">{s.note}</p>}
    {s.forms.length > 0 && !s.forms.includes(headline(s)) && <p class="hint">Written as {s.forms.map((f, i) => <>{i > 0 && ' or '}<code key={f}>{f}</code></>)}</p>}
    {s.type && s.forms.length > 0 && <p class="hint">Here it gives <code>{shortType(s.type)}</code>.</p>}
  </div>;
}
/** Colours the picture with the value under the cursor. */
function Show({ d, v }: { d: Desk; v: NonNullable<Subject['value']> }): JSX.Element {
  const on = d.shown?.sheet === d.now && d.shown?.name === v.text;
  return <div class="show-value"><button onClick={() => (on ? d.hide() : void d.show(v))}>{on ? 'Back to the picture' : 'Show in the picture'}</button>{d.shownWhy ? <p class="hint" role="status">{d.shownWhy}</p> : <p class="hint">{on ? d.preparing ? 'Preparing the picture of' : 'The picture shows' : 'Colours every point with'} <code>{v.text.length > 40 ? `${v.text.slice(0, 38)}…` : v.text}</code></p>}</div>;
}
/** Turns a number of the code. The text changes with it, and the picture follows. */
function Dial({ d, at }: { d: Desk; at: number }): JSX.Element | null {
  const n = useMemo(() => d.numberAt(at), [d, at]), [v, setV] = useState(n?.value ?? 0), held = useRef(false), now = d.turned ?? v;
  if (!n) return null;
  const most = n.value > 0 ? n.value * 2 : 1, step = n.whole ? 1 : most / 400, done = (): void => { if (held.current) { held.current = false; d.release(); } };
  return <div class="dial">
    <label><span>Turn it</span><input type="range" min="0" max={n.whole ? Math.max(4, most) : most} step={step} value={now} style={{ '--at': `${Math.min(1, now / (n.whole ? Math.max(4, most) : most)) * 100}%` }} onInput={(e) => { const x = Number(e.currentTarget.value); held.current ||= d.grab({ ...n, to: d.numberAt(at)?.to ?? n.to }); if (held.current) { d.drag(x); setV(x); } }} onChange={done} onBlur={done} /><output>{tidy(now)}</output></label>
    <p class="hint">Or hold Alt and drag the number in the code.</p>
  </div>;
}
const W = 300, H = 130;
/** The function as a curve. The other arguments start with the numbers from the code and can be moved to see what they do. */
function Graph({ s }: { s: Subject }): JSX.Element {
  const plot = s.plot!, at = plot.at ?? 0, start = useMemo(() => heldBy(plot, s.args.map((a) => a.value)), [s]), [k, setK] = useState(start), [x, setX] = useState<number | null>(null);
  useEffect(() => setK(start), [start]);
  const c = curve(plot, k, W, H), names = (/\((.*?)\)(?: ->|$)/.exec(s.forms[0])?.[1] ?? '').split(/,\s*/).map((p) => p.split(':')[0]), held = names.filter((_, i) => i !== at), here = x ?? (c.range.x[0] + c.range.x[1]) / 2, y = plot.f(here, k), zero = c.y(0), left = c.x(0);
  const reach = (i: number): [number, number] => { const [a, b] = plot.same ? plot.x ?? [0, 1] : [0, Math.max(2, 2 * Math.abs(start[i]))]; return [Math.min(a, start[i]), Math.max(b, start[i])]; };
  return <figure class="graph">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Graph of ${s.name}`} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setX(c.back(((e.clientX - r.left) / r.width) * W)); }}>
      {zero > 0 && zero < H && <path class="axis" d={`M0 ${zero}H${W}`} />}{left > 0 && left < W && <path class="axis" d={`M${left} 0V${H}`} />}
      <path class="curve" d={c.path} />{Number.isFinite(y) && <><path class="probe" d={`M${c.x(here)} ${H}V${c.y(y)}H0`} /><circle cx={c.x(here)} cy={c.y(y)} r="3.5" /></>}
    </svg>
    <figcaption><code>{plot.of ? plot.of.replace(/\bx\b/, tidy(here)) : `${s.name}(${names.map((_, i) => tidy(i === at ? here : k[i < at ? i : i - 1] ?? 0)).join(', ')})`} = {Number.isFinite(y) ? tidy(y) : 'nothing'}</code></figcaption>
    {held.slice(0, k.length).map((name, i) => { const [a, b] = reach(i), v = k[i]; return <label key={name}><span>{name}</span><input type="range" min={a} max={b} step={(b - a) / 200} value={v} style={{ '--at': `${((v - a) / (b - a)) * 100}%` }} onInput={(e) => setK(k.map((o, j) => (j === i ? Number(e.currentTarget.value) : o)))} /><output>{tidy(v)}</output></label>; })}
  </figure>;
}
