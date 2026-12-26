import type { Picture, WorkView } from '@genesis/agent/work';
import { aimsOf, type Dot } from './ink.ts';
import { under, type Scenery } from './under.ts';

/** Words of a person at one place of the picture, and what the agent said to them. */
export interface Pin { readonly picture: Picture; readonly number: string; readonly spot: Dot; readonly text: string; readonly answer: string | null; readonly waits: string }
type Mark = NonNullable<Picture['marks']>[number];
export const spotIn = (p: Picture): Mark | undefined => p.marks?.find((m) => m.kind === 'spot');

/** The pins of the work that is open. They live in the tasks and notes themselves, so they go when the round is decided. */
export function pinsOf(v: WorkView | null): readonly Pin[] {
  if (!v) return [];
  const all: Pin[] = [], add = (pictures: readonly Picture[] | undefined, text: string, answer: string | null, waits: string): void => {
    for (const p of pictures ?? []) { const m = spotIn(p); if (m) all.push({ picture: p, number: m.text ?? '', spot: [m.at[0], m.at[1]], text, answer, waits }); }
  };
  for (const t of v.tasks) add(t.pictures, t.text, null, 'It waits for an agent.');
  if (v.round) {
    const { at, words, pictures } = v.round;
    add(pictures, words ?? '', v.status === 'review' ? v.says : null, 'The agent works on it.');
    for (const n of v.notes) if (n.at >= at || n.answer === undefined) add(n.pictures, n.text, n.answer ?? null, n.read ? 'The agent has read this.' : 'Not read yet.');
  }
  return all;
}
export const nextNumber = (all: readonly Pin[]): string => String(Math.max(0, ...all.map((p) => Number(p.number) || 0)) + 1);

const near = (a: readonly number[], b: readonly number[], by: number): boolean => a.every((x, i) => Math.abs(x - b[i]) <= by);
/** Whether the camera stands where it stood for a picture. */
export function sameView(p: Picture, now: Scenery): boolean {
  const c = p.camera, { pose } = now;
  if (!c || p.scene !== now.document.name) return false;
  const by = 0.002 + 0.0005 * Math.hypot(...c.position.map((x, i) => x - c.target[i]));
  return near(c.position, pose.position, by) && near(c.target, pose.target, by) && Math.abs(c.focalLength - pose.focalLength) < 0.02;
}
/** Whether a pin still points at what the person meant. A thing that moved away, or that something else covers, loses its pin until it is back. */
export function stillThere(p: Picture, now: Scenery): boolean {
  if (!sameView(p, now)) return false;
  const m = p.marks?.find((x) => x.on?.length && (x.kind === 'spot' || x.kind === 'box')), was = m?.on?.[0];
  if (!m || !was) return Math.abs((p.time ?? 0) - now.time) < 1e-3;
  const aims = aimsOf({ kind: m.kind, dots: [[m.at[0], m.at[1]], [m.at[2], m.at[3]]] });
  try { return under(now, m.kind === 'spot' ? aims.slice(0, 1) : aims).some((u) => u.node === was.node && u.label === was.label); } catch { return false; }
}
