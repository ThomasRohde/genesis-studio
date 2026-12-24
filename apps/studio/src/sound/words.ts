import type { Step, Goal, Short } from '@genesis/agent/sound';
import type { NetworkBox, NetworkValue, ValueSpec } from '@genesis/sound';

/** Numbers and sentences of the sound panels. Nothing here touches the page, so tests can read it. */
export const hertz = (x: number): string => (x >= 1000 ? `${(x / 1000).toFixed(1)} kHz` : `${Math.round(x)} Hz`);
export const digits = (v: number, s: ValueSpec): string => (s.whole ? String(Math.round(v)) : s.log ? String(+v.toPrecision(3)) : v.toFixed(2));
export const amount = (v: number, s: ValueSpec): string => `${digits(v, s)}${s.unit ? ` ${s.unit}` : ''}`;
const tidy = (v: number, s: ValueSpec): number => Math.min(s.max, Math.max(s.min, Number(digits(v, s))));
/** The value after the mouse moved so many pixels. 300 pixels cross the whole range, and ten times as many with Shift. Without Shift, numbers of a wide range land on two digits. */
export function dragged(from: number, s: ValueSpec, pixels: number, fine = false): number {
  const way = pixels / (fine ? 3000 : 300);
  const to = s.log ? from * (s.max / s.min) ** way : from + (s.max - s.min) * way;
  return tidy(s.log && !fine ? Number(to.toPrecision(2)) : to, s);
}
/** One press of an arrow key. It always changes the number that is shown. */
export function stepped(from: number, s: ValueSpec, by: number): number {
  if (s.whole) return tidy(from + by, s);
  if (!s.log) return tidy(from + by * 0.01, s);
  const next = tidy(from * 1.03 ** by, s);
  return next !== tidy(from, s) ? next : tidy(from + Math.sign(by) * 10 ** (Math.floor(Math.log10(from)) - 2), s);
}

/** What a change did to the numbers of a sound, without a judgement. */
export function difference(a: Short, b: Short): string {
  const said: string[] = [], louder = b.loudness - a.loudness;
  if (a.brightness > 0 && b.brightness > 0 && Math.abs(Math.log(b.brightness / a.brightness)) > 0.03 && hertz(a.brightness) !== hertz(b.brightness)) said.push(`${b.brightness < a.brightness ? 'Darker' : 'Brighter'}: ${hertz(a.brightness)} to ${hertz(b.brightness)}`);
  if (Math.abs(louder) >= 0.3) said.push(`${Math.abs(louder).toFixed(1)} dB ${louder < 0 ? 'quieter' : 'louder'}`);
  if (a.pitch > 0 && b.pitch > 0 && Math.abs(Math.log(b.pitch / a.pitch)) > 0.02 && hertz(a.pitch) !== hertz(b.pitch)) said.push(`strongest tone ${hertz(a.pitch)} to ${hertz(b.pitch)}`);
  return said.length ? `${said.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : 'No difference that can be measured.';
}
const MEASURES: Record<Goal['measure'], [string, (x: number) => string]> = { brightness: ['Brightness', hertz], pitch: ['Strongest tone', hertz], loudness: ['Loudness', (x) => `${x.toFixed(1)} LUFS`], peak: ['Highest peak', (x) => `${x.toFixed(1)} dB`] };
export function goalText(g: Goal, title: string, now: { value: number; met: boolean } | null): string {
  const [name, say] = MEASURES[g.measure], range = g.min !== undefined && g.max !== undefined ? `from ${say(g.min)} to ${say(g.max)}` : g.min !== undefined ? `at least ${say(g.min)}` : `at most ${say(g.max!)}`;
  return `${name} of ${title}: ${range}.${now ? ` It is ${say(now.value)} now, so this is ${now.met ? 'reached' : 'not reached yet'}.` : ''}`;
}

export interface Named { readonly part: string; readonly value: string | null; readonly spec: NetworkValue | null }
/** Titles for an id such as `teeth` or `teeth.hardness`. Streams have a dot in their own name, so whole boxes come first. */
export function named(boxes: readonly NetworkBox[], id: string): Named {
  const whole = boxes.find((b) => b.id === id);
  if (whole) return { part: whole.title, value: null, spec: null };
  for (const b of boxes) { const v = b.values.find((x) => x.id === id); if (v) return { part: b.title, value: v.label, spec: v }; }
  return { part: id, value: null, spec: null };
}
export const title = (n: Named): string => (n.value ? `${n.part}, ${n.value.toLowerCase()}` : n.part);
export function outcome(x: Step): string {
  if (x.state === 'measuring') return 'Measuring';
  if (x.state === 'failed') return `It did not run, so it was taken back. ${x.reason ?? ''}`.trim();
  if (x.state === 'undone') return 'You took this back.';
  if (x.state === 'rejected') return `The agent took this back: ${x.reason ?? 'no reason given'}`;
  return x.before && x.after ? difference(x.before, x.after) : x.reason ?? '';
}
export const minutes = (ms: number): string => { const m = Math.round(ms / 60_000); return m < 60 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : `${Math.round(m / 60)} ${Math.round(m / 60) === 1 ? 'hour' : 'hours'}`; };
/** An agent that works or waits gives a sign at least this often. */
export const QUIET_MS = 180_000;
export const timeOf = (at: number): string => new Date(at).toTimeString().slice(0, 5);
