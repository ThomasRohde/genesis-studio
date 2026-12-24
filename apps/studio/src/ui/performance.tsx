import type { JSX } from 'preact';
import { useEffect, useReducer, useRef } from 'preact/hooks';
import type { PathTracerStats } from '@genesis/render';
import { useSession } from './parts.tsx';
import type { Session } from './session.ts';

const mega = (b: number): string => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e5 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} kB`), many = (n: number): string => n.toLocaleString('en-GB');
const NAMES: Record<string, string> = { pathtracer: 'Path tracing', photons: 'Light beams', 'photon merge': 'Light beams: gather', guides: 'Denoise: guides', resolve: 'Denoise: resolve', atrous: 'Denoise: filter', 'to-texture': 'Denoise: copy', 'bloom down': 'Bloom, down', 'bloom up': 'Bloom, up', grade: 'Tone and grade', 'guide look': 'Data look', present: 'Copy to the window' };
const nameOf = (n: string): string => NAMES[n] ?? (/^renderPipeline|^renderContext|^NodeMaterial/i.test(n) ? 'Preview drawing' : n);

export function Performance({ session }: { session: Session }): JSX.Element {
  const s = useSession(session), p = s.profiler, [, tick] = useReducer((n: number) => n + 1, 0), graph = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const t = setInterval(() => tick(undefined as never), 250); return () => clearInterval(t); }, []);
  const budget = 1000 / s.document.fps, frames = p.frames;
  useEffect(() => {
    const c = graph.current, g = c?.getContext('2d');
    if (!c || !g) return;
    const k = devicePixelRatio, w = (c.width = Math.round(c.clientWidth * k)), h = (c.height = Math.round(c.clientHeight * k)), n = 180, step = w / n, recent = frames.slice(-n);
    // The scale follows the slowest recent frame in whole budgets, so that it does not jump about.
    const top = budget * Math.max(2, Math.ceil(Math.max(0, ...recent.map((f) => f.cook + f.simulate + f.draw)) / budget)), y = (ms: number): number => (ms / top) * h;
    recent.forEach((f, i) => {
      const x = Math.round((n - recent.length + i) * step), bw = Math.max(1, Math.floor(step) - 1), all = f.cook + f.simulate + f.draw;
      g.fillStyle = '#5a5a5a'; g.fillRect(x, h - y(all), bw, y(all));
      if (f.gpu !== null) { g.fillStyle = '#d6d6d6'; g.fillRect(x, h - y(Math.min(f.gpu, all)), bw, y(Math.min(f.gpu, all))); }
    });
    g.fillStyle = '#ececec'; g.fillRect(0, Math.round(h - y(budget)), w, k);
  });
  const last = frames.slice(-24), mean = (f: (x: (typeof frames)[number]) => number): number => (last.length ? last.reduce((a, x) => a + f(x), 0) / last.length : 0);
  const merged = new Map<string, { ms: number; calls: number }>();
  for (const x of p.ranking) { const n = nameOf(x.name), m = merged.get(n) ?? { ms: 0, calls: 0 }; m.ms += x.ms; m.calls += x.calls; merged.set(n, m); }
  const passes = [...merged].sort((a, b) => b[1].ms - a[1].ms), most = passes[0]?.[1].ms || 1;
  const stats = (s.engine.stats() as { tracer: PathTracerStats }).tracer, memory = s.engine.gpu.memory, scene = s.cooked?.scene;
  const built = [...(s.cooked?.nodes ?? [])].filter((n) => n.ms >= 1).sort((a, b) => b.ms - a.ms);
  let triangles = 0, instances = 0;
  for (const i of scene?.instances ?? []) { instances += i.count; if (i.shape.kind === 'mesh') triangles += (i.shape.indices.length / 3) * i.count; }
  return <div class="performance">
    <section><h3>Time per frame</h3>
      <canvas ref={graph} class="frames" role="img" aria-label="Time of the latest frames" />
      <p class="hint">The line marks {budget.toFixed(1)} ms, the budget at {s.document.fps} frames per second. Light bars are GPU work, dark bars are everything else, waiting for other programs included.</p>
      <dl><dt>Whole frame</dt><dd>{(mean((f) => f.cook + f.simulate + f.draw)).toFixed(1)} ms</dd><dt>Evaluate nodes</dt><dd>{mean((f) => f.cook).toFixed(1)} ms</dd><dt>Step simulations</dt><dd>{mean((f) => f.simulate).toFixed(1)} ms</dd>{passes.some(([n]) => n === NAMES.pathtracer) && <><dt>Place parts for tracing</dt><dd>{stats.topLevelMs.toFixed(1)} ms</dd></>}</dl>
    </section>
    <section><h3>GPU passes</h3>
      {!p.supported ? <p class="hint">This GPU driver does not offer timestamps, so single passes cannot be measured.</p> : passes.length === 0 ? <p class="hint">Nothing is being drawn. Press play or change something.</p> :
        <table><tbody>{passes.slice(0, 14).map(([name, x]) => <tr key={name}><th scope="row">{name}</th><td class="bar-cell"><i style={{ width: `${(x.ms / most) * 100}%` }} /></td><td>{x.ms.toFixed(2)} ms</td><td>{x.calls > 1 ? `${x.calls} ×` : ''}</td></tr>)}</tbody></table>}
      {p.supported && p.coarse && passes.length > 0 && <p class="hint">This browser rounds GPU times to 0.1 ms, so trust the averages, not the last digit.</p>}
    </section>
    <section><h3>Scene</h3>
      <dl><dt>Parts</dt><dd>{many(instances)}</dd><dt>Triangles drawn</dt><dd>{many(triangles)}</dd><dt>Lights</dt><dd>{scene?.lights.length ?? 0}</dd><dt>Memory for tracing and finishing</dt><dd>{mega(memory.bytes)}</dd></dl>
      <table><tbody>{s.engine.gpu.allocations.slice(0, 6).map((a) => <tr key={a.label}><th scope="row">{a.label.replace(/^pt /, 'tracer ')}</th><td class="bar-cell"><i style={{ width: `${(a.bytes / Math.max(1, memory.bytes)) * 100}%` }} /></td><td>{mega(a.bytes)}</td></tr>)}</tbody></table>
      {built.length > 0 && <><h3>Last build</h3><table><tbody>{built.slice(0, 5).map((n) => <tr key={n.id}><th scope="row">{s.document.nodes.find((x) => x.id === n.id)?.label ?? n.id}</th><td class="bar-cell"><i style={{ width: `${(n.ms / built[0].ms) * 100}%` }} /></td><td>{n.ms.toFixed(0)} ms</td></tr>)}</tbody></table></>}
    </section>
  </div>;
}
