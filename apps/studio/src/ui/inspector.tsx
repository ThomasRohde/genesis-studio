import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { DEFAULT_GRADE, resolveParams, type Grade, type NodeRef, type ParamDef, type ParamValue, type SceneNode } from '@genesis/sdk';
import { removal } from './handles.ts';
import { Control, NumberField, useSession } from './parts.tsx';
import './inspector.css';
import { labelOf, type Session } from './session.ts';
import { workOf } from './work.ts';
import { connect, film, isShown, listOf, mayBeEmpty, nameOf, readyMaterial, retime, settingFor, show, sourcesFor, type Source } from './wiring.ts';

const GRADE: Record<keyof Grade, { label: string; min: number; max: number }> = {
  exposure: { label: 'Exposure', min: -4, max: 4 }, contrast: { label: 'Contrast', min: 0.6, max: 1.8 }, saturation: { label: 'Saturation', min: 0, max: 2 }, temperature: { label: 'Warmth', min: -1, max: 1 },
  bloom: { label: 'Bloom', min: 0, max: 0.4 }, vignette: { label: 'Vignette', min: 0, max: 1.5 }, grain: { label: 'Grain', min: 0, max: 0.08 }, paint: { label: 'Painted', min: 0, max: 1 }, brush: { label: 'Brush size', min: 0.3, max: 3 },
};
/** What the picture does when a scene says nothing about a value. */
const PLAIN: Record<keyof Grade, number> = { paint: 0, brush: 1, ...DEFAULT_GRADE };
const RATES = [24, 25, 30, 50, 60];
/** Length, frame rate and loop of the scene. */
function Time({ s }: { s: Session }): JSX.Element {
  const d = s.document, [stretch, setStretch] = useState(false), rates = RATES.includes(d.fps) ? RATES : [...RATES, d.fps].sort((a, b) => a - b);
  const lost = (duration: number): string => { const n = stretch ? 0 : d.shots.filter((x) => x.start >= duration).length; return n ? `Set length, ${n} ${n === 1 ? 'shot goes' : 'shots go'}` : 'Set length'; };
  return <section><h3>Time</h3>
    <div class="row"><span>Length<small> s</small></span><NumberField label="Length in seconds" value={d.duration} min={1 / d.fps} max={3600} onChange={(v) => s.edit(retime(d, { duration: v, stretch }), lost(v))} /></div>
    <div class="row" title="When you change the length, shots and keys move with it. Otherwise they stay at their time, and the last shot becomes longer or shorter."><span>Stretch shots</span><input type="checkbox" class="switch" aria-label="Stretch shots and keys with the length" checked={stretch} onChange={(e) => setStretch(e.currentTarget.checked)} /></div>
    <div class="row"><span>Frame rate</span><select aria-label="Frames per second" value={String(d.fps)} onChange={(e) => s.edit(retime(d, { fps: Number(e.currentTarget.value) }), 'Set frame rate')}>{rates.map((r) => <option key={r} value={String(r)}>{r} per second</option>)}</select></div>
    <div class="row" title="The end meets the start. Generators that can repeat then do so."><span>Loop</span><input type="checkbox" class="switch" aria-label="Loop" checked={d.loop} onChange={(e) => s.edit([{ op: 'set-scene', value: { loop: e.currentTarget.checked } }], e.currentTarget.checked ? 'Loop the scene' : 'Do not loop the scene')} /></div>
    <div class="row"><span>Shutter</span><Control def={{ type: 'float', default: 0.5, min: 0, max: 1 }} value={d.shutter} label="Shutter" onChange={(v) => s.edit([{ op: 'set-scene', value: { shutter: v as number } }])} /></div>
    <div class="row"><span>Scene seed</span><Control def={{ type: 'int', default: 1, min: 0, max: 9999 }} value={d.seed} label="Scene seed" onChange={(v) => s.edit([{ op: 'set-scene', value: { seed: v as number } }])} /></div></section>;
}

/** Brings a setting of the same node into sight and puts the keyboard on it. */
function goTo(from: HTMLElement, param: string): void {
  const row = from.closest('.inspector')?.querySelector<HTMLElement>(`[data-param="${param}"]`);
  row?.scrollIntoView({ block: 'center' }); row?.querySelector<HTMLElement>('select, input, button')?.focus({ preventScroll: true });
}
const keyOf = (r: NodeRef): string => `${r.node}.${r.output}`;
/** What a node takes from others, and where its own result goes. */
function Wiring({ s, n }: { s: Session; n: SceneNode }): JSX.Element | null {
  const d = s.document, { registry } = s.engine, g = s.generatorOf(n), ports = Object.entries(g.inputs), me = nameOf(n, g);
  const films = Object.entries(g.outputs).find(([, o]) => o.type === 'camera')?.[0], draws = Object.values(g.outputs).some((o) => o.type === 'scene'), direct = d.output.some((o) => o.node === n.id), through = !direct && isShown(d, n.id);
  const users = d.nodes.filter((x) => Object.values(x.inputs ?? {}).some((v) => listOf(v).some((r) => r.node === n.id))), shot = s.activeShot, here = films !== undefined && shot?.camera.node === n.id;
  if (!ports.length && !draws && films === undefined && !users.length) return null;
  const link = (x: SceneNode): JSX.Element => <button key={x.id} class="link" onClick={() => s.set({ selected: x.id })}>{nameOf(x, s.generatorOf(x))}</button>;
  return <section class="wiring"><h3>Connections</h3>
    {ports.map(([port, p]) => {
      const now = listOf(n.inputs?.[port]), from = sourcesFor(d, registry, n.id, p.type), label = labelOf(port, { type: 'bool', default: false }), free = from.filter((x) => !now.some((r) => keyOf(r) === keyOf(x.ref))), setting = settingFor(g, port);
      const to = (refs: readonly NodeRef[]): void => { s.edit(connect(d, registry, n.id, port, p.many ? refs : refs[0] ?? null), `Connect ${me}`); };
      const options = (list: readonly Source[]): JSX.Element[] => list.map((x) => <option key={keyOf(x.ref)} value={keyOf(x.ref)}>{x.name}</option>), pick = (k: string): NodeRef[] => from.filter((x) => keyOf(x.ref) === k).map((x) => x.ref);
      if (p.many) return <div class="row many" key={port} title={p.description}><span>{label}</span><div>
        {now.map((r) => <p key={keyOf(r)}>{link(d.nodes.find((x) => x.id === r.node)!)}<button aria-label={`Disconnect ${r.node}`} onClick={() => to(now.filter((x) => x !== r))}>Remove</button></p>)}
        {free.length > 0 && <select aria-label={`Add to ${label}`} value="" onChange={(e) => to([...now, ...pick(e.currentTarget.value)])}><option value="">Add</option>{options(free)}</select>}
        {!now.length && !free.length && <small>Nothing in the scene fits.</small>}</div></div>;
      return <div class="row" key={port} title={p.description ?? `Takes the ${p.type} of another node.`}><span>{label}</span>
        {from.length || now.length ? <select aria-label={`${label} from`} value={now[0] ? keyOf(now[0]) : ''} onChange={(e) => to(pick(e.currentTarget.value))}>{(mayBeEmpty(p) || !now[0]) && <option value="">{setting ? 'As in the settings' : 'Nothing'}</option>}{options(from)}</select>
          : setting ? <button class="link wide" title="Go to this setting. A material from another node would take its place." onClick={(e) => goTo(e.currentTarget, setting)}>{String(s.valueOf(n, setting))}, choose another</button>
          : p.type === 'material' ? <button class="wide" title="Adds a ready material, such as oak, linen or marble, and connects it here." onClick={() => { const a = readyMaterial(d, registry, n.id, port); if (s.edit(a.edits, `Ready material for ${me}`)) s.set({ selected: a.id }); }}>Add a ready material</button>
          : <small class="wide">Nothing in the scene fits.</small>}</div>;
    })}
    {users.length > 0 && <div class="row"><span>Used by</span><p class="wide">{users.map(link)}</p></div>}
    {draws && <div class="row" title={through ? 'It is in the picture through a node that uses it.' : direct && d.output.length === 1 ? 'It is the only thing in the picture.' : undefined}><span>In the picture</span><input type="checkbox" class="switch" aria-label="In the picture" checked={direct || through} disabled={through || (direct && d.output.length === 1)} onChange={(e) => { const edits = show(d, registry, n.id, e.currentTarget.checked); if (edits) s.edit(edits, `${direct ? 'Take' : 'Put'} ${me} ${direct ? 'out of' : 'into'} the picture`); }} /></div>}
    {films !== undefined && shot && <div class="row"><span>Films</span>{here ? <span class="wide">{d.shots.filter((x) => x.camera.node === n.id).map((x) => x.label ?? x.id).join(', ')}</span> : <button class="wide" onClick={() => s.edit(film(d, shot.id, { node: n.id, output: films }), `Film ${shot.label ?? shot.id} with ${me}`)}>Use it for {shot.label ?? shot.id}</button>}</div>}
  </section>;
}

export function Inspector({ session }: { session: Session }): JSX.Element {
  const s = useSession(session);
  const n = s.document.nodes.find((x) => x.id === s.selected);
  if (!n) return <div class="inspector"><section><h2>{s.document.title}</h2>{s.document.description && <p class="summary">{s.document.description}</p>}</section>
    <section><h3>Picture grade</h3>{(Object.keys(GRADE) as (keyof Grade)[]).map((k) => { const g = GRADE[k]; return <div class={`row${(s.document.grade[k] ?? PLAIN[k]) !== PLAIN[k] ? ' changed' : ''}`} key={k}><span onDblClick={() => s.edit([{ op: 'set-grade', value: { [k]: PLAIN[k] } }])}>{g.label}</span><Control def={{ type: 'float', default: PLAIN[k], min: g.min, max: g.max }} value={s.document.grade[k] ?? PLAIN[k]} label={g.label} onChange={(v) => s.edit([{ op: 'set-grade', value: { [k]: v as number } }])} /></div>; })}</section>
    <Time s={s} /></div>;
  const g = s.generatorOf(n), values = resolveParams(g.params, n.params ?? {}).values as Record<string, unknown>;
  const groups = new Map<string, [string, ParamDef][]>();
  for (const [k, d] of Object.entries(g.params) as [string, ParamDef][]) { const name = d.group ?? 'Settings'; groups.set(name, [...(groups.get(name) ?? []), [k, d]]); }
  return <div class="inspector">
    <section><h2>{n.label ?? g.title}</h2><p class="summary">{g.summary}</p>{g.notes && <details><summary>How it works</summary><p>{g.notes}</p></details>}<p class="summary"><code>{g.id} {g.version}</code> {s.token && <button class="link" onClick={() => s.reveal({ node: n.id, by: 'person', focus: true })}>Source</button>}</p></section>
    <Wiring key={n.id} s={s} n={n} />
    {[...groups].map(([name, list]) => <section key={name}><h3>{name}</h3>{list.map(([k, d]) => {
      const changed = JSON.stringify(values[k]) !== JSON.stringify(d.default), label = labelOf(k, d), key = s.keyAt(n.id, k), work = s.token ? workOf(s).changed.get(`${n.id}.${k}`) : undefined;
      return <div class={`row${changed ? ' changed' : ''}`} key={k} data-param={k} title={d.description}>
        <span onDblClick={() => (key !== 'none' ? s.setParam(n, k, d.default as ParamValue) : changed && s.edit([{ op: 'reset-param', node: n.id, param: k }]))}>{label}{'unit' in d && d.unit ? <small> {d.unit}</small> : null}{key !== 'none' && <small class="animated" title="Keys on the timeline give this value. A change here adds a key at this moment, or moves the whole animation."> animated</small>}{work && <i class="work-mark" title={`Changed in this round of work: ${work}`} />}</span>
        <Control def={d} value={s.valueOf(n, k)} label={label} onChange={(v) => s.setParam(n, k, v)} />
        {d.live && d.type !== 'text' && <button class={`key ${key}`} aria-label={key === 'here' ? `Remove the key for ${label}` : `Set a key for ${label}`} title={key === 'here' ? 'Remove this key' : 'Set a key here'} onClick={() => s.toggleKey(n, k)} />}
      </div>;
    })}</section>)}
    <section class="actions"><button disabled={!Object.keys(n.params ?? {}).length} onClick={() => s.edit([{ op: 'update-node', node: n.id, value: { params: {} } }], `Reset ${n.label ?? n.id}`)}>Reset all</button>
      <button onClick={() => s.edit([...removal(s.document, n.id)], `Remove ${n.label ?? n.id}`)}>Remove</button></section>
  </div>;
}
