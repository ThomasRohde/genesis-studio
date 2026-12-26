import type { JSX } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { Lane } from '@genesis/agent/mix';
import type { Cutting } from './cut.ts';

/** Use another row for overlaps. A continuous production sound stays on the same row across cuts. */
export function stackLanes(lanes: Lane[]): Lane[][] {
  const rows: Lane[][] = [];
  for (const t of lanes) {
    const row = t.role === 'scene' && rows.find((r) => r[0].role === 'scene' && r.at(-1)!.at + r.at(-1)!.frames <= t.at);
    if (row) row.push(t); else rows.push([t]);
  }
  return rows;
}
function Wave({ values }: { values: number[] }): JSX.Element {
  const path = useMemo(() => values.map((v, i) => `M${i + .5} ${128 - v / 2}v${Math.max(1, v)}`).join(''), [values]);
  return <svg viewBox={`0 0 ${values.length} 256`} preserveAspectRatio="none" aria-hidden="true"><path d={path} stroke="currentColor" /></svg>;
}
function Stripe({ c, lane: v }: { c: Cutting; lane: Lane }): JSX.Element {
  const { ears, film } = c, { total } = film.timing, { last } = ears, [move, drag] = useState<number | null>(null);
  const linked = v.role === 'scene', from = move ?? v.at, length = Math.min(v.frames, total - from);
  const wave = last?.base === film.content && last.tracks.find((w) => w.id === v.id)?.wave;
  const pct = (f: number) => f / total * 100 + '%';
  const info = `${linked ? 'Scene' : v.role} · ${v.title} · ${v.at}–${v.at + v.frames} · ${v.mute ? 'Muted' : v.gain + ' dB'}`;
  const start = (e: PointerEvent) => {
    if (c.blocked || e.button !== 0 || linked) return;
    const button = e.currentTarget as HTMLButtonElement, width = button.parentElement!.getBoundingClientRect().width;
    const at = e.clientX, base = film.base, where = (x: number) => Math.min(total - 1, Math.max(0, v.at + Math.round((x - at) * total / width)));
    button.setPointerCapture(e.pointerId);
    button.onpointermove = (ev) => drag(where(ev.clientX));
    button.onlostpointercapture = () => { drag(null); button.onpointermove = button.onpointerup = null; };
    button.onpointerup = (ev) => {
      const t = where(ev.clientX);
      if (c.live && c.film.base === base && t !== v.at) {
        ears.selected = v.id; void ears.change({ op: 'set', track: v.id, at: t });
      }
    };
  };
  if (length <= 0) return <></>;
  return <button aria-pressed={ears.track?.id === v.id} aria-label={info} title={info} class={`sound-row ${v.role}${v.mute ? ' muted' : ''}`}
    style={{ left: pct(from), width: pct(length) }} onPointerDown={start} onClick={() => { ears.selected = v.id; c.tick(); }}>
    {wave && <Wave values={wave} />}
    {v.fadeIn > (v.before ?? 0) && <span class="attack" style={{ left: -100 * (v.before ?? 0) / length + '%', width: 100 * v.fadeIn / length + '%' }} />}
    {v.fadeOut > (v.after ?? 0) && <span class="release" style={{ right: -100 * (v.after ?? 0) / length + '%', width: 100 * v.fadeOut / length + '%' }} />}
    <b>{move === null ? (v.mute ? 'Muted · ' : '') + v.title : 'Frame ' + move}</b>
    {v.points.map((k) => <i key={k.frame} style={{ left: 100 * k.frame / length + '%' }} />)}
  </button>;
}
export function SoundRows({ c, rows }: { c: Cutting; rows: Lane[][] }): JSX.Element {
  return <div class="sound-rows">{rows.map((row, i) => <div key={i}>
    {row.map((v) => <Stripe key={v.id} lane={v} c={c} />)}
  </div>)}</div>;
}
