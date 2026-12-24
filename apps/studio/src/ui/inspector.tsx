import type { JSX } from 'preact';
import { DEFAULT_GRADE, resolveParams, type Grade, type ParamDef } from '@genesis/sdk';
import { Control, useSession } from './parts.tsx';
import { labelOf, type Session } from './session.ts';

const GRADE: Record<keyof Grade, { label: string; min: number; max: number }> = {
  exposure: { label: 'Exposure', min: -4, max: 4 }, contrast: { label: 'Contrast', min: 0.6, max: 1.8 }, saturation: { label: 'Saturation', min: 0, max: 2 }, temperature: { label: 'Warmth', min: -1, max: 1 },
  bloom: { label: 'Bloom', min: 0, max: 0.4 }, vignette: { label: 'Vignette', min: 0, max: 1.5 }, grain: { label: 'Grain', min: 0, max: 0.08 },
};
export function Inspector({ session }: { session: Session }): JSX.Element {
  const s = useSession(session);
  const n = s.document.nodes.find((x) => x.id === s.selected);
  if (!n) return <div class="inspector"><section><h2>{s.document.title}</h2>{s.document.description && <p class="summary">{s.document.description}</p>}</section>
    <section><h3>Picture grade</h3>{(Object.keys(GRADE) as (keyof Grade)[]).map((k) => { const g = GRADE[k]; return <div class={`row${s.document.grade[k] !== DEFAULT_GRADE[k] ? ' changed' : ''}`} key={k}><span onDblClick={() => s.edit([{ op: 'set-grade', value: { [k]: DEFAULT_GRADE[k] } }])}>{g.label}</span><Control def={{ type: 'float', default: DEFAULT_GRADE[k], min: g.min, max: g.max }} value={s.document.grade[k]} label={g.label} onChange={(v) => s.edit([{ op: 'set-grade', value: { [k]: v as number } }])} /></div>; })}</section>
    <section><h3>Time</h3>
      <div class="row"><span>Shutter</span><Control def={{ type: 'float', default: 0.5, min: 0, max: 1 }} value={s.document.shutter} label="Shutter" onChange={(v) => s.edit([{ op: 'set-scene', value: { shutter: v as number } }])} /></div>
      <div class="row"><span>Scene seed</span><Control def={{ type: 'int', default: 1, min: 0, max: 9999 }} value={s.document.seed} label="Scene seed" onChange={(v) => s.edit([{ op: 'set-scene', value: { seed: v as number } }])} /></div></section></div>;
  const g = s.generatorOf(n), values = resolveParams(g.params, n.params ?? {}).values as Record<string, unknown>;
  const groups = new Map<string, [string, ParamDef][]>();
  for (const [k, d] of Object.entries(g.params) as [string, ParamDef][]) { const name = d.group ?? 'Settings'; groups.set(name, [...(groups.get(name) ?? []), [k, d]]); }
  return <div class="inspector">
    <section><h2>{n.label ?? g.title}</h2><p class="summary">{g.summary}</p>{g.notes && <details><summary>How it works</summary><p>{g.notes}</p></details>}<p class="summary"><code>{g.id} {g.version}</code> <button class="link" onClick={() => s.reveal({ node: n.id, by: 'person', focus: true })}>Source</button></p></section>
    {[...groups].map(([name, list]) => <section key={name}><h3>{name}</h3>{list.map(([k, d]) => {
      const changed = JSON.stringify(values[k]) !== JSON.stringify(d.default), label = labelOf(k, d), key = s.keyAt(n.id, k);
      return <div class={`row${changed ? ' changed' : ''}`} key={k} title={d.description}>
        <span onDblClick={() => changed && s.edit([{ op: 'reset-param', node: n.id, param: k }])}>{label}{'unit' in d && d.unit ? <small> {d.unit}</small> : null}</span>
        <Control def={d} value={s.valueOf(n, k)} label={label} onChange={(v) => s.setParam(n, k, v)} />
        {d.live && d.type !== 'text' && <button class={`key ${key}`} aria-label={key === 'here' ? `Remove the key for ${label}` : `Set a key for ${label}`} title={key === 'here' ? 'Remove this key' : 'Set a key here'} onClick={() => s.toggleKey(n, k)} />}
      </div>;
    })}</section>)}
    <section class="actions"><button disabled={!Object.keys(n.params ?? {}).length} onClick={() => s.edit([{ op: 'update-node', node: n.id, value: { params: {} } }], `Reset ${n.label ?? n.id}`)}>Reset all</button>
      <button onClick={() => s.edit([...(s.document.output.some((o) => o.node === n.id) ? [{ op: 'set-output' as const, value: s.document.output.filter((o) => o.node !== n.id) }] : []), { op: 'remove-node', node: n.id }], `Remove ${n.label ?? n.id}`)}>Remove</button></section>
  </div>;
}
