/** The shader compiler of the browser, used as a reader: nothing that it compiles here ever runs. */

export interface Complaint { readonly severity: 'error' | 'warning'; readonly message: string; readonly from: number; readonly to: number }
export type Check = (code: string) => Promise<readonly Complaint[]>;

const LABEL = 'code view';
export function createCheck(device: () => GPUDevice): Check {
  const kept = new Map<string, Promise<readonly Complaint[]>>();
  return (code) => {
    let answer = kept.get(code);
    if (!answer) {
      if (kept.size > 80) kept.delete(kept.keys().next().value!);
      const d = device();
      d.pushErrorScope('validation');
      const module = d.createShaderModule({ label: LABEL, code }), scope = d.popErrorScope();
      answer = Promise.all([module.getCompilationInfo(), scope]).then(([info]) => info.messages.filter((m) => m.type !== 'info').map((m) => ({ severity: m.type === 'error' ? 'error' : 'warning', message: m.message, from: m.offset, to: m.offset + m.length })));
      answer.catch(() => kept.delete(code));
      kept.set(code, answer);
    }
    return answer;
  };
}

/** Finished shaders of this window, the newest last. They show what the holes of a template hold. */
const seen = new Set<string>();
let version = 0;
export const shaders = (): readonly string[] => [...seen].reverse();
export const shadersVersion = (): number => version;
/** Listens to every shader that the window compiles. Call it before the engine starts. */
export function recordShaders(): void {
  const make = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (d) {
    if (d.label !== LABEL && d.label !== 'draft' && !seen.has(d.code)) { seen.add(d.code); version++; if (seen.size > 60) seen.delete(seen.values().next().value!); }
    return make.call(this, d);
  };
}
