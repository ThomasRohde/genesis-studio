import type { Diagnostic, SceneDocument } from '@genesis/sdk';
import type { TrialReport } from '../trial/report.ts';

export interface TrialBundle { readonly path: string; readonly code: string; readonly map: { readonly sources: readonly string[]; readonly mappings: string } }
export interface Problem { readonly severity: 'error' | 'warning'; readonly message: string; readonly line?: number; readonly column?: number; readonly endLine?: number; readonly endColumn?: number; /** The studio's own explanation. */ readonly say?: string; readonly hint?: string; readonly where?: string }
export interface TrialResult { readonly problems: readonly Problem[]; readonly programs: ReadonlyMap<string, string>; readonly kernels: TrialReport['kernels']; readonly alone: readonly string[]; readonly skipped: readonly string[]; readonly ms: number }

/**
 * Runs a bundled draft in a worker inside a sandboxed frame. The frame has no origin, so the draft sees neither the
 * host's token nor storage, and its policy forbids every connection. Only a classic worker starts without an origin. Removing the frame ends the worker, whatever it does.
 */
const FRAME = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:"><script>
addEventListener('message', (e) => {
  const tell = (m) => parent.postMessage(m, '*');
  try {
    const w = new Worker(URL.createObjectURL(new Blob([e.data.code], { type: 'text/javascript' })));
    w.onmessage = (m) => tell({ report: m.data });
    w.onerror = (x) => { x.preventDefault(); tell({ broken: String(x.message), line: x.lineno, column: x.colno }); };
    w.postMessage(e.data.document);
  } catch (x) { tell({ broken: String(x) }); }
}, { once: true });
</script>`;

export function runTrial(bundle: TrialBundle, document_: SceneDocument, limit = 12_000): Promise<TrialResult> {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.hidden = true;
    const none = { programs: new Map<string, string>(), kernels: [], alone: [], skipped: [], ms: 0 };
    const end = (r: TrialResult): void => { clearTimeout(timer); removeEventListener('message', hear); frame.remove(); resolve(r); };
    const hear = (e: MessageEvent): void => {
      if (e.source !== frame.contentWindow) return;
      const m = e.data as { report?: TrialReport; broken?: string; line?: number; column?: number };
      if (m.report) end(judge(bundle, m.report));
      else end({ ...none, problems: [{ severity: 'error', message: String(m.broken ?? 'the draft stopped'), ...place(bundle, m.line && m.column ? [[m.line, m.column]] : []) }] });
    };
    const timer = setTimeout(() => end({ ...none, problems: [{ severity: 'error', message: `The draft did not finish within ${limit / 1000} seconds and was stopped.`, hint: 'look for a loop without an end' }] }), limit);
    addEventListener('message', hear);
    frame.onload = () => frame.contentWindow!.postMessage({ code: bundle.code, document: document_ }, '*');
    frame.srcdoc = FRAME;
    document.body.append(frame);
  });
}

function judge(bundle: TrialBundle, r: TrialReport): TrialResult {
  const list = <T>(x: unknown): readonly T[] => (Array.isArray(x) ? (x as T[]) : []);
  return {
    problems: list<Diagnostic>(r.problems).filter((d) => d.severity !== 'info').map((d) => {
      const text = String(d.message), frames = [...text.matchAll(/:(\d+):(\d+)\)?$/gm)].map((m): [number, number] => [Number(m[1]), Number(m[2])]);
      return { severity: d.severity === 'error' ? 'error' : 'warning', message: text.split('\n')[0], ...(d.hint ? { hint: String(d.hint) } : {}), ...(d.path ? { where: String(d.path) } : {}), ...place(bundle, frames) };
    }),
    programs: new Map(list<{ id: string; wgsl: string }>(r.programs).filter((p) => typeof p?.id === 'string' && typeof p.wgsl === 'string').map((p) => [p.id, p.wgsl])),
    kernels: list<TrialReport['kernels'][number]>(r.kernels).filter((k) => typeof k?.code === 'string' && k.code.length < 4_000_000).slice(0, 40).map((k) => ({ code: k.code, programs: list<string>(k.programs).map(String) })), alone: list<string>(r.alone).map(String),
    skipped: list<string>(r.skipped).map(String), ms: Number(r.ms) || 0,
  };
}

/** The innermost frame of a stack that lies in the draft. Lines and columns count from 1. */
function place(bundle: TrialBundle, frames: readonly (readonly [number, number])[]): { line?: number; column?: number } {
  if (frames.length === 0) return {};
  const wanted = bundle.map.sources.findIndex((s) => s.endsWith(bundle.path)), table = decode(bundle.map.mappings);
  for (const [line, column] of frames) {
    let best: Segment | undefined;
    for (const s of table[line - 1] ?? []) if (s[0] <= column - 1) best = s;
    if (best && best[1] === wanted) return { line: best[2] + 1, column: best[3] + 1 };
  }
  return {};
}
/** Column in the bundle, source index, line and column in the source, all from 0. */
export type Segment = readonly [number, number, number, number];
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Reads the mappings of a source map, version 3. */
export function decode(mappings: string): Segment[][] {
  let source = 0, line = 0, column = 0;
  return mappings.split(';').map((row) => {
    let at = 0;
    return row.split(',').flatMap((text): Segment[] => {
      const n: number[] = [];
      for (let i = 0, value = 0, shift = 0; i < text.length; i++) { const d = DIGITS.indexOf(text[i]); value += (d & 31) * 2 ** shift; shift += 5; if (!(d & 32)) { n.push(value % 2 ? -(value - 1) / 2 : value / 2); value = 0; shift = 0; } }
      if (n.length === 0) return [];
      at += n[0];
      if (n.length < 4) return [];
      source += n[1]; line += n[2]; column += n[3];
      return [[at, source, line, column]];
    });
  });
}
