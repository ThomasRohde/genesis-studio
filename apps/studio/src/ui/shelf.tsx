import type { JSX } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { defineScene, ref, type AnyGenerator, type SceneDocument, type SceneNode } from '@genesis/sdk';
import { MODEL } from './model-desk.ts';
import { MadeCode } from './made.tsx';
import { Models } from './models.tsx';
import { Control, Picture, useSession } from './parts.tsx';
import type { Session } from './session.ts';
import { shelved } from './shelf-order.ts';

type Props = { session: Session };

const KINDS: Record<string, string> = { mechanism: 'Mechanism', geometry: 'Geometry', implicit: 'Implicit form', simulation: 'Simulation', lighting: 'Light', camera: 'Camera', material: 'Material' };
const kindOf = (c: string): string => KINDS[c] ?? c.replace(/^./, (x) => x.toUpperCase());

export function Tree({ session }: Props): JSX.Element {
  const s = useSession(session);
  const d = s.document, report = new Map(s.cooked?.nodes.map((n) => [n.id, n]));
  return <>
    <ul class="tree">
      <li class={s.selected === null ? 'on' : ''}><button onClick={() => s.set({ selected: null })}><b>{d.title}</b><small>{d.duration} s at {d.fps} frames per second</small></button></li>
      {d.nodes.map((n) => {
        const g = s.generatorOf(n), shown = g.category === 'camera' || d.output.some((o) => o.node === n.id) || d.nodes.some((x) => Object.values(x.inputs ?? {}).flat().some((r) => r.node === n.id)), ms = report.get(n.id)?.ms;
        return <li key={n.id} class={`${s.selected === n.id ? 'on' : ''}${n.enabled === false ? ' off' : ''}`}>
          <button onClick={() => s.set({ selected: n.id })}><b>{n.label ?? n.id}</b><small>{kindOf(g.category)}{!shown && ', not in the picture'}{ms !== undefined && ms >= 20 && `, ${Math.round(ms)} ms to build`}</small></button>
          <input type="checkbox" class="switch" aria-label={`Show ${n.label ?? n.id}`} title="Show or hide" checked={n.enabled !== false} onChange={(e) => s.edit([{ op: 'update-node', node: n.id, value: { enabled: e.currentTarget.checked } }], `${e.currentTarget.checked ? 'Show' : 'Hide'} ${n.label ?? n.id}`)} />
        </li>;
      })}
    </ul>
  </>;
}

/** Portrait of a single generator: its default form under the product studio light. */
async function portrait(s: Session, g: AnyGenerator, w: number, h: number, params: SceneNode['params'] = {}, away = 5.2): Promise<Uint8Array<ArrayBuffer>> {
  const output = Object.entries(g.outputs).find(([, o]) => o.type === 'scene')![0];
  const alone = (extra: SceneNode[], outputs: SceneDocument['output']): SceneDocument => defineScene({ name: 'portrait', title: g.title, seed: 1, duration: 8, fps: 24, loop: false, metresPerUnit: 0.001, nodes: [{ id: 'it', generator: g.id, params }, ...extra], output: [ref('it', output), ...outputs], shots: [{ id: 'a', start: 0, end: 8, camera: ref('cam', 'camera') }] });
  const measured = await s.engine.exclusive(() => s.engine.cookAside(alone([{ id: 'cam', generator: 'camera.orbit' }], [])), true);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const set of measured.scene.instances) {
    const m = new Float32Array(set.count * 12); set.sample(0, m, 0);
    const box = set.shape.kind === 'mesh' ? meshBox(set.shape.positions) : set.shape.kind === 'sphere' ? [[-1, -1, -1], [1, 1, 1]] : [set.shape.min, set.shape.max];
    for (let i = 0; i < set.count; i++) for (let c = 0; c < 8; c++) { const p = [0, 1, 2].map((k) => box[(c >> k) & 1][k]); for (let r = 0; r < 3; r++) { const o = i * 12 + r * 4, v = m[o] * p[0] + m[o + 1] * p[1] + m[o + 2] * p[2] + m[o + 3]; lo[r] = Math.min(lo[r], v); hi[r] = Math.max(hi[r], v); } }
  }
  const size = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 || 1, mid = lo.map((x, i) => (x + hi[i]) / 2);
  const fit = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
  return s.engine.thumbnail({ time: 0, width: w, height: h }, alone([
    { id: 'light', generator: 'lighting.product-studio', params: { scale: fit(size / 190, 0.1, 10), floor: false } },
    { id: 'cam', generator: 'camera.orbit', params: { azimuth: -70, elevation: 32, distance: fit(size * away, 5, 20000), focalLength: 85, targetX: fit(mid[0], -2000, 2000), targetY: fit(mid[1], -2000, 2000), targetZ: fit(mid[2], -2000, 2000) } },
  ], [ref('light', 'scene')]));
}
function meshBox(p: Float32Array): number[][] { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < p.length; i++) { const k = i % 3; if (p[i] < lo[k]) lo[k] = p[i]; if (p[i] > hi[k]) hi[k] = p[i]; } return [lo, hi]; }
const portraits = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
const kept = (key: string, make: () => Promise<Uint8Array<ArrayBuffer>>): Promise<Uint8Array<ArrayBuffer>> => { let x = portraits.get(key); if (!x) portraits.set(key, (x = make())); return x; };

/** Gives the chosen shape another material with one press. */
function Dress({ s }: { s: Session }): JSX.Element {
  const n = s.document.nodes.find((x) => x.id === s.selected), kinds = n && s.generatorOf(n).params['material'], choice = kinds?.type === 'enum' ? kinds : null;
  if (!n || !choice) return <p>Choose a shape in the Scene view. Then its materials stand here.</p>;
  if (n.inputs?.['material']) return <p>{n.label ?? n.id} takes its material from another part. Settings shows which one.</p>;
  const now = s.valueOf(n, 'material');
  return <><p>For {n.label ?? n.id}:</p><div class="dress">{choice.options.map((k) => <button key={k} class={k === now ? 'on' : ''} aria-pressed={k === now} onClick={() => s.setParams(n, { material: k }, `${n.label ?? n.id} in ${k}`)}>{k}</button>)}</div></>;
}

export function Library({ session }: Props): JSX.Element {
  const s = useSession(session);
  const [find, setFind] = useState('');
  const all = s.engine.registry.list().filter((g) => g.id !== MODEL && `${g.title} ${g.summary} ${g.id} ${(g.tags ?? []).join(' ')}`.toLowerCase().includes(find.toLowerCase()));
  const shelves = shelved(all), at = useRef(new Map<string, HTMLElement>());
  return <div class="library">
    <input type="search" class="text" placeholder="Find a generator" aria-label="Find a generator" value={find} onInput={(e) => setFind(e.currentTarget.value)} />
    {shelves.length > 1 && <nav aria-label="Parts of the Library">{shelves.map(({ name }) => <button key={name} class="link" onClick={() => at.current.get(name)?.scrollIntoView({ block: 'start' })}>{name}</button>)}</nav>}
    {s.token && <Models session={s} find={find} portrait={(id) => kept(id, () => portrait(s, s.engine.registry.resolve(MODEL), 272, 152, { model: id }, 7.5))} />}
    {s.token && <MadeCode session={s} find={find} />}
    {all.length === 0 && <p class="hint">Nothing matches “{find}”.</p>}
    {shelves.map(({ name, parts }) => <section key={name} class="shelf" ref={(e) => { if (e) at.current.set(name, e); else at.current.delete(name); }}><h2>{name}</h2>
    {name === 'Materials' && !find && <Dress s={s} />}
    {parts.map((g) => {
      const drawable = Object.values(g.outputs).some((o) => o.type === 'scene') && g.category !== 'lighting' && g.temporal !== 'stateful' && !Object.values(g.inputs).some((i) => !i.optional);
      const key = `${g.id}@${g.version}`;
      return <article key={g.id}>
        {drawable && <Picture w={272} h={152} alt={g.title} deps={[key]} load={() => kept(key, () => portrait(s, g, 272, 152))} />}
        <h3>{g.title}</h3><p>{g.summary}</p>
        <button onClick={() => s.addGenerator(g)}>Add to scene</button>
      </article>;
    })}</section>)}
  </div>;
}

export function Variations({ session }: Props): JSX.Element {
  const s = useSession(session);
  const [round, setRound] = useState(0), [amount, setAmount] = useState(0.12), [only, setOnly] = useState(true);
  const base = useRef<SceneDocument>(s.document);
  if (round === 0) base.current = s.document;
  const nodes = only && s.selected ? [s.selected] : undefined, name = s.document.nodes.find((n) => n.id === s.selected)?.label ?? s.selected;
  const width = 136, height = Math.round(width / s.ratio), shot = s.activeShot.id, time = s.snapped;
  const [frozen, setFrozen] = useState<{ seeds: number[]; amount: number; nodes: string[] | undefined; time: number; shot: string } | null>(null);
  return <div class="variations">
    <label class="row"><span>How far</span><Control def={{ type: 'float', default: 0.12, min: 0.01, max: 0.6 }} value={amount} label="How far" onChange={(v) => setAmount(v as number)} /></label>
    <label class="inline"><input type="checkbox" class="switch" checked={only} onChange={(e) => setOnly(e.currentTarget.checked)} />Vary only {name ?? 'the selection'}</label>
    <button class="main" onClick={() => { base.current = s.document; setRound(round + 1); setFrozen({ seeds: Array.from({ length: 8 }, (_, i) => round * 8 + i + 1), amount, nodes, time, shot }); }}>{round === 0 ? 'Show eight variations' : 'Show eight more'}</button>
    {!frozen && <p class="hint">Each variation moves the parameters a little from where they are now. Locked parameters stay put. Click one to use it. Undo brings you back.</p>}
    <div class="grid">{frozen?.seeds.map((seed) => {
      const doc = s.engine.variation(seed, frozen.amount, frozen.nodes, base.current);
      return <button key={seed} title={`Seed ${seed}`} onClick={() => s.edit(doc.nodes.map((n) => ({ op: 'update-node', node: n.id, value: { params: n.params ?? {} } })), `Variation ${seed}`)}>
        <Picture w={width} h={height} alt={`Variation ${seed}`} deps={[seed, frozen]} load={() => s.engine.thumbnail({ time: frozen.time, width, height, shot: frozen.shot }, doc)} />
      </button>;
    })}</div>
  </div>;
}

export function Steps({ session }: Props): JSX.Element {
  const s = useSession(session);
  const h = s.engine.timeline;
  const go = (i: number): void => { for (let k = s.engine.timeline.cursor; k > i; k--) s.undo(); for (let k = s.engine.timeline.cursor; k < i; k++) s.redo(); };
  return <ol class="tree">{h.entries.map((e, i) => <li key={i} class={`${i === h.cursor ? 'on' : ''}${i > h.cursor ? ' off' : ''}`}><button onClick={() => go(i)}><b>{e.label}</b><small>{e.author === 'you' ? 'You' : e.author === 'agent' ? 'Agent' : e.author === 'system' ? 'Start' : `Agent ${e.author}`}, {new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></button></li>)}</ol>;
}
