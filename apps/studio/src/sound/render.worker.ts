import { measure, mixDown, renderVoice, type Measured, type Plan, type Stereo, type Voice } from '@genesis/sound';

/** Synthesis away from the window. The sounds of this state, of the one before and of one more stay in memory, so turning a level takes a moment only. */
export interface Asked { readonly id: number; readonly plan: Plan; readonly only: string | null }
export interface Rendered { readonly left: Float32Array<ArrayBuffer>; readonly right: Float32Array<ArrayBuffer>; readonly measured: Measured; /** Highest sample of each of `peaks.length` equal parts. */ readonly peaks: Float32Array }
export type Answer = { readonly id: number; readonly ok: true; readonly sound: Rendered } | { readonly id: number; readonly ok: false; readonly message: string };
const PEAKS = 2400;
const known = new Map<string, Stereo>();
function voiceOf(v: Voice, plan: Plan): Stereo {
  const { level: _, title: _t, ...sounding } = v, key = JSON.stringify([sounding, plan.duration, plan.loop]), had = known.get(key), s = had ?? renderVoice(v, plan);
  known.delete(key); known.set(key, s);
  for (const k of known.keys()) { if (known.size <= 3 * plan.voices.length) break; known.delete(k); }
  return s;
}
onmessage = ({ data: { id, plan, only } }: MessageEvent<Asked>) => {
  let answer: Answer;
  try {
    const s = mixDown(plan, new Map(plan.voices.filter((v) => only === null || v.id === only).map((v) => [v.id, voiceOf(v, plan)])), only), n = s.left.length, peaks = new Float32Array(PEAKS);
    for (let i = 0; i < n; i++) { const k = Math.floor((i * PEAKS) / n), a = Math.max(Math.abs(s.left[i]), Math.abs(s.right[i])); if (a > peaks[k]) peaks[k] = a; }
    answer = { id, ok: true, sound: { left: s.left as Float32Array<ArrayBuffer>, right: s.right as Float32Array<ArrayBuffer>, measured: measure(s), peaks } };
  } catch (e) { answer = { id, ok: false, message: e instanceof Error ? e.message : String(e) }; }
  postMessage(answer, { transfer: answer.ok ? [answer.sound.left.buffer, answer.sound.right.buffer] : [] });
};
