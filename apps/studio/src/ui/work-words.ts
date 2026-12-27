import type { EditStep, Past, SourceStep, WorkView } from '@genesis/agent/work';
import { changeText, overtaken, placeName } from '@genesis/agent/work-changes';
import type { SceneDocument } from '@genesis/sdk';

/** Sentences of the Agent view. Nothing here touches the page, so tests can read it. */
export const QUIET_MS = 180_000;
/** An agent that asked for news this recently is still there, even between two calls. */
const NEAR_MS = 60_000;
export function keptFiles({ left, whyLeft }: Pick<Past, 'left' | 'whyLeft'>): string {
  return left?.map((path) => {
    const file = path.split('/').at(-1), why = whyLeft?.[path];
    if (path.startsWith('out/sound/versions/')) return `The mix stays. Undo could not safely remove ${file}.`;
    if (why) return `Kept ${file}. ${why.replace(/^./, (c) => c.toUpperCase())}.`;
    return `Undo could not safely change ${file}.`;
  }).join(' ') ?? '';
}
export const timeOf = (at: number): string => new Date(at).toTimeString().slice(0, 5);
export const span = (ms: number): string => { const m = Math.max(1, Math.round(ms / 60_000)), h = Math.round(m / 60); return m < 60 ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : `${h} ${h === 1 ? 'hour' : 'hours'}`; };
export interface Status { readonly text: string; /** For the bar, where there is little room. */ readonly short: string; readonly tone: 'off' | 'on' | 'wait' }
export function statusOf(v: Pick<WorkView, 'round' | 'paused' | 'status' | 'seen' | 'listening' | 'tasks'> | null, name: string | null = null, now = Date.now(), ended = false): Status {
  if (!v) return { text: 'No connection to the host', short: 'Agent', tone: 'off' };
  if (v.paused !== null) return { text: `Paused by you at ${timeOf(v.paused)}`, short: 'Agent paused', tone: 'wait' };
  const the = name ?? 'The agent', near = v.listening > 0 || (!ended && v.seen !== null && now - v.seen < NEAR_MS);
  if (!v.round) return near ? { text: v.tasks.length ? `${the} is about to take your task` : `${name ?? 'An agent'} waits for a task`, short: v.tasks.length ? 'Agent starts' : 'Agent ready', tone: 'on' } : { text: v.tasks.length ? 'Your task waits for an agent' : 'No agent is connected', short: v.tasks.length ? 'Task waits' : 'Agent', tone: v.tasks.length ? 'wait' : 'off' };
  if (v.status === 'review') return { text: `${the} asks you to look`, short: 'Please look', tone: 'wait' };
  if (ended) return { text: `${the} has ended its work`, short: 'Agent ended', tone: 'wait' };
  const quiet = now - Math.max(v.seen ?? 0, v.round.at);
  return quiet > QUIET_MS && v.listening === 0 ? { text: `No sign of ${name ?? 'the agent'} for ${span(quiet)}`, short: 'Agent is quiet', tone: 'wait' } : { text: `${the} works`, short: 'Agent works', tone: 'on' };
}
/** What a change of code made, such as "New generator: Glass jellyfish". The name of a file says little to a person. */
export function madeOf(x: Pick<SourceStep, 'generators' | 'before' | 'path'>): string {
  const fresh = x.generators?.filter((g) => g.new) ?? [], old = x.generators?.filter((g) => !g.new) ?? [], names = (l: typeof fresh): string => l.map((g) => g.title).join(', ');
  if (fresh.length) return `${fresh.length === 1 ? 'New generator' : 'New generators'}: ${names(fresh)}`;
  if (old.length) return `New code for ${names(old)}`;
  return `${x.before === null ? 'New file' : 'Changed file'}: ${x.path.split('/').at(-1)}`;
}
/** What became of a step, or nothing when it stands as it was made. */
export function fateOf(x: Pick<EditStep, 'state' | 'reason'>): string {
  if (x.state === 'undone') return 'You took this back.';
  if (x.state === 'rejected') return `The agent took this back${x.reason ? `: ${x.reason}` : '.'}`;
  return '';
}
/** Places that something changed again after the step, so that the step cannot go back alone. */
export const laterOf = (x: EditStep, d: SceneDocument): number => (x.state === 'done' ? overtaken(d, x.changes).length : 0);
export const linesOf = (x: EditStep, labels: (id: string) => string | undefined, usual?: (place: string) => unknown): string[] => {
  // A node that came or went takes its settings with it.
  const whole = new Set(x.changes.filter((c) => !c.place.startsWith('~') && !c.place.includes('.') && (c.was === null || c.now === null)).map((c) => c.place));
  return x.changes.filter((c) => !whole.has(c.place.split('.')[0]) || !c.place.includes('.')).map((c) => `${placeName(c.place, labels)}: ${changeText(c, usual)}`);
};
/** 0:07 and 12:30, for a clock that runs. */
export const clockOf = (ms: number): string => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** For something that is over. */
export const spent = (ms: number): string => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${clockOf(ms)} min`);
const PARTS = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:[^'\\\n]|\\.)*'?|"(?:[^"\\\n]|\\.)*"?)|\b(import|export|from|const|let|return|if|else|for|while|function|new|type|interface|as|of|in|fn|var|struct|true|false|null)\b/g;
/** Code in pieces with their kind, light enough to run several times a second. The code editor is too heavy for that. */
export function tint(code: string): (readonly [kind: '' | 'comment' | 'string' | 'keyword', text: string])[] {
  const out: (readonly ['' | 'comment' | 'string' | 'keyword', string])[] = [];
  let at = 0;
  for (const m of code.matchAll(PARTS)) { if (m.index > at) out.push(['', code.slice(at, m.index)]); out.push([m[1] !== undefined ? 'comment' : m[2] !== undefined ? 'string' : 'keyword', m[0]]); at = m.index + m[0].length; }
  if (at < code.length) out.push(['', code.slice(at)]);
  return out;
}
